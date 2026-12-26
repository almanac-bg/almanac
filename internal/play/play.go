// Package play is the game: runs through a set of questions (the day's, a chapter's: chapters.go, a duel's), one
// question at a time, against the server's clock; duels, kept as runs; and friends.
//
// A question's time runs only while it's shown: Show starts it, Answer stops it. How long it is is the server's
// (Limit): by how much the question gives to read, at a slow reader's pace, never under its kind's floor; an answer the
// player's screen timed within it is taken if the line brings it late, up to LateGrace (late.go). A question with
// pictures waits for them: Show starts its time PictureWait later, and Start sooner, once the player's screen has them
// in, so that a slow line doesn't eat the time, and the server still says when it runs. Until its time runs, the screen
// gets the pictures only (bank.PicturesView): its words and options come with its time, and an answer before it is
// refused, so that nobody reads a question off the clock. Between questions a player reads the answer and its fact for
// as long as they like; a question of the day's ten dealt on its own date („На този ден“) shows its day's line with
// them (dealtOn). A question left showing past its time counts as unanswered, kept when its time ran out, by the run's
// own clock alone, never by when or whether it's looked at: a day's run is settled by the server's sweep within the
// minute, or sooner by any look, the player's Днес first of all (SettleLeft); one shown before its day closed gets its
// full time past the close, as its answer would (lastClose, settles). A question is graded against
// the version of it that showed, whatever the bank has become meanwhile (versions.go); the day's ten hold still for their day, and one found wrong during it counts for nobody that day (day.go). Everything a
// run does goes through the database, so a refresh, a second tab or a restart of the server changes nothing. A run left
// half-way goes on where it stopped: the day's when the player comes back to it that day (a run of the day's questions
// ends with its day, DayGrace after: dayOver); a chapter's only on the page that played it, by its id (a reload): left
// for another page, it's over, and the chapter starts anew (StartChapter). A game played quicker than a person plays counts for its player alone (fair.go).
//
// No game deals a player again what they've played, in any game, while the bank has questions they haven't: a
// chapter's, a duel's are drawn for all their players, those none of them has seen first, then those the fewest have
// (choose, seenAmong; seenBy). One repeats by design: the day (the same ten for everyone). TestNothingPlayedAgain holds it, for
// every way a game starts.
//
// A guest who signs in to their account brings everything along (Merge), and a player who goes leaves others'
// history whole (Forget): merge.go, checked against the schema so that no table of a player's is left out.
package play

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"math/rand/v2"
	"strconv"
	"time"
	_ "time/tzdata" // Bulgaria's days, wherever the server runs

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/store"
)

const (
	// Length is how many questions a run has.
	Length = 10
	// Grace is how late an answer may arrive and still count: the trip from the player's screen to the server, on a
	// slow phone's line too.
	Grace = 2 * time.Second
	// PictureWait is the longest a question's time waits for its pictures to come in (four of them, on a slow line),
	// and so the most anyone gets to look before it runs.
	PictureWait = 8 * time.Second
)

// Limit is how long a question is shown before its time runs out: the server's clock, the same for everyone. It is a
// base for its kind (thinking, and the taps or the typing it asks) and the time a slow reader takes to read it
// (bank.Reading at SlowReading), never under its kind's floor (limits) nor over LongestLimit, in whole seconds. The
// floors hold for most questions; a long one gets its reading time on top, and the bank's length rule keeps those few.
func Limit(q bank.Question) time.Duration {
	k, ok := limits[q.Base().Type]
	if !ok {
		k = limits["choice"]
	}
	read := time.Duration(float64(bank.Reading(q)) / SlowReading * float64(time.Second))
	return min(max(k.base+read, k.floor), LongestLimit).Round(time.Second)
}

// SlowReading is how many letters and digits a second a slow reader reads (bank.Reading): about the tenth percentile
// of adults reading silently (some 175 words a minute), here on a phone, in a game.
const SlowReading = 12.0

// limits are each kind's base and floor (Limit). The floors are set from the answer times the game keeps, so that
// under 2% of people's answers run out of time (/admin shows the share by kind): a
// true-or-not 20 s, a choice (a choice of pictures among them) or a number 35 s, an order, a match or a split (four
// taps or more after reading) 60 s. Clues come bank.ClueEvery apart, the last 20 s in, then a choice: 60 s. A quick
// player loses nothing: nothing is paid for speed.
var limits = map[string]struct{ base, floor time.Duration }{
	"truefalse": {8 * time.Second, 20 * time.Second},
	"choice":    {12 * time.Second, 35 * time.Second},
	"number":    {15 * time.Second, 35 * time.Second},
	"order":     {28 * time.Second, 60 * time.Second},
	"match":     {28 * time.Second, 60 * time.Second},
	"split":     {28 * time.Second, 60 * time.Second},
	"clues":     {20 * time.Second, 60 * time.Second},
}

// LongestLimit is the longest any question is shown (Limit).
const LongestLimit = 60 * time.Second

// Bulgaria is where the game's days begin and end.
var Bulgaria, _ = time.LoadLocation("Europe/Sofia")

// Errors a player may cause.
var (
	ErrNoRun      = errors.New("no such run")
	ErrNoChapter  = errors.New("no such chapter")
	ErrOutOfStep  = errors.New("not the question now")
	ErrBadAnswer  = errors.New("an answer the question can't take")
	ErrNoQuestion = errors.New("no questions to play")
	// ErrDayOver is a run of the day's questions played on after its day (dayOver).
	ErrDayOver = errors.New("the run's day is over")
	// ErrReviewOver is a game gone over after its day (Review: never a duel).
	ErrReviewOver = errors.New("the game's review is over")
	// ErrNoPeriod is a period statistics aren't of (IsPeriod).
	ErrNoPeriod = errors.New("no such period")
)

// Game plays runs.
type Game struct {
	DB *store.DB
	// Bank is the bank now (it may be reloaded while the game runs).
	Bank func() *bank.Bank
	// Now is the clock (tests set their own).
	Now func() time.Time
	// CrowdMin, if set, is how many answers a question needs before how players answered it shows, the day's
	// players' and everyone's (CrowdFrom, DayCrowdFrom when 0; the browser tests make it 1).
	CrowdMin int
	// DuelNews, if set, tells a player a duel's news another player caused (duels.go: sent to them, or played back).
	DuelNews func(context.Context, DuelNews)

	hard      snapshot[*hardnesses] // how hard each question is (mastery.go)
	crowds    snapshot[crowds]      // how players have answered each question (crowd.go)
	dayCrowds dayCrowdCache         // how the day's players have answered its questions (crowd.go)
	boards    boardCache            // the days' boards (board.go)
	daysAhead daysCache             // today's questions and the days ahead's (ahead.go)
	drawn     func(day string)      // if set, told of each day ahead drawn (tests make the drawing slow with it)
	versions  versions              // the questions' versions kept (versions.go)

	later  laters                  // what follows the runs just finished, under way (after.go)
	skills memo[skillsKey, skills] // each player's abilities, kept while their games stand (memo.go)
}

func New(db *store.DB, b func() *bank.Bank) *Game {
	return &Game{DB: db, Bank: b, Now: time.Now}
}

// Today is the day it is in Bulgaria, as the days are kept (2026-11-12).
func (g *Game) Today() string { return g.Now().In(Bulgaria).Format(time.DateOnly) }

// Pick is a question as a run holds it: which one, how it's dealt, and, once it's shown, which version of it showed
// (bank.Version: versions.go); the day's ten hold it from the day's start (day.go).
type Pick struct {
	ID   string `json:"id"`
	Seed uint64 `json:"seed"`
	V    string `json:"v,omitempty"`
	// Void is a question of the day's ten that counts for nobody that day (day.go): found untrue, or changed, while
	// the day was played.
	Void bool `json:"void,omitempty"`
}

// run is a run as the database has it.
type run struct {
	id, userID   int64
	kind         string
	day, chapter string
	picks        []Pick
	at           int
	shownAt      sql.NullInt64
	rights       int
	points       int // the score (board.go): each answer's points, those that count (day.go)
	finished     bool
	shadow       int  // why it counts for its player alone (fair.go: ShadowScript…), 0 if it doesn't
	pencil       bool // a day's issue played a second time in one browser: writes pencil only (ink.go)
}

const runColumns = `id, user_id, kind, coalesce(day, ''), coalesce(chapter, ''), questions,
	at, shown_at, rights, points, finished_at IS NOT NULL, shadow, pencil <> 0`

type scanner interface{ Scan(...any) error }

func scanRun(row scanner) (*run, error) {
	var r run
	var picks string
	err := row.Scan(&r.id, &r.userID, &r.kind, &r.day, &r.chapter, &picks,
		&r.at, &r.shownAt, &r.rights, &r.points, &r.finished, &r.shadow, &r.pencil)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNoRun
	}
	if err != nil {
		return nil, err
	}
	return &r, json.Unmarshal([]byte(picks), &r.picks)
}

// loadPlayed reads a player's run to play on: a day's whose day is over (dayOver) is over, and a duel's whose time is
// up (duelOver). Past its day, a day's run is settled by its own clock first (settles), as any look settles it: one
// whose last question's time ran out before the day closed comes back finished, with its result, not over; ended says
// that this ended it (the caller follows it with finished, once the transaction is done).
func (g *Game) loadPlayed(tx *sql.Tx, userID, runID int64) (r *run, ended bool, err error) {
	if r, err = load(tx, userID, runID); err != nil {
		return nil, false, err
	}
	if r.dayOver(g.Now()) {
		if ended, err = g.settle(tx, r); err != nil {
			return nil, false, err
		}
		if !r.finished {
			return nil, false, ErrDayOver // what it settled (a question before the last) waits for a look, or the sweep
		}
		return r, ended, nil
	}
	if over, err := g.duelOver(tx, r); err != nil {
		return nil, false, err
	} else if over {
		return nil, false, ErrDuelOver
	}
	return r, false, nil
}

// DayGrace is how long after its day a run of the day's questions can still be played on: one begun before midnight
// is finished after it, at a player's pace, between its questions too.
const DayGrace = 15 * time.Minute

// dayLate includes the wait for the pictures of a question opened just before DayGrace ends (dayOver).
const dayLate = DayGrace + PictureWait + LongestLimit + LateGrace

// dayOver is whether a run of the day's questions can't be played on any more: its day ended DayGrace ago, and no
// question shown before then is still in its time. It stays as it was left: unfinished, it counts for nothing (the
// day's board), and nothing more of it shows. So a day can't be kept open (a run
// started and left) and played days later, its answers known by then, to move a past board.
func (r *run) dayOver(now time.Time) bool {
	if r.kind != "day" || r.finished {
		return false
	}
	return r.pastClose(r.dayCloses(), now)
}

// dayCloses is when a run of the day's questions closes: DayGrace after its day.
func (r *run) dayCloses() time.Time {
	_, end := dayBounds(r.day)
	return time.UnixMilli(end).Add(DayGrace)
}

// pastClose is whether a run that closes at `closes` (its day's: dayOver; its duel's: duelOver) can't be played on at
// `now`: past its last close (lastClose).
func (r *run) pastClose(closes, now time.Time) bool {
	return now.After(r.lastClose(closes))
}

// lastClose is when a run that closes at `closes` is closed to every answer: then, or, with a question shown before
// it, once that question's time is over, the longest a question's can be (LongestLimit), and the LateGrace its answer
// has to arrive in. A question shown before the close gets its full time: its answer is taken then (pastClose), and,
// a day's, its time run out with nobody there counts as the screen's null would (settles).
func (r *run) lastClose(closes time.Time) time.Time {
	// shown_at is the clock's start, up to PictureWait after Show opened the question (also in SettleDue).
	if shown := time.UnixMilli(r.shownAt.Int64); r.shownAt.Valid && shown.Before(closes.Add(PictureWait)) &&
		shown.Add(LongestLimit+LateGrace).After(closes) {
		return shown.Add(LongestLimit + LateGrace)
	}
	return closes
}

// closes is when a run closes, if it does: a day's (dayCloses), a duel's while the duel is on (duelCloses); zero for
// any other game, played on whenever.
func (g *Game) closes(tx *sql.Tx, r *run) (time.Time, error) {
	switch r.kind {
	case "day":
		return r.dayCloses(), nil
	case "duel":
		return duelCloses(tx, r.id)
	}
	return time.Time{}, nil
}

// dealtOn is the day a run's questions are dealt for, as „На този ден“ goes: the day's questions' date, "" for any
// other game (a question that belongs to a date is that day's only in the day's ten).
func (r *run) dealtOn() string {
	if r.kind == "day" {
		return r.day
	}
	return ""
}

// load reads a player's run (another player's is as good as missing).
func load(q interface {
	QueryRow(string, ...any) *sql.Row
}, userID, runID int64) (*run, error) {
	return scanRun(q.QueryRow(`SELECT `+runColumns+` FROM runs WHERE id = ? AND user_id = ?`, runID, userID))
}

// State is a run as a player sees it.
type State struct {
	ID      int64  `json:"id"`
	Kind    string `json:"kind"`
	Day     string `json:"day,omitempty"`
	Chapter string `json:"chapter,omitempty"`
	Total   int    `json:"total"`
	// Void is how many of the Total count for nobody (day.go): the run is of Total − Void questions.
	Void   int `json:"void,omitempty"`
	At     int `json:"at"`
	Rights int `json:"rights"`
	// Points is the score: the points of the answers so far, out of bank.MaxPoints a question
	// that counts.
	Points int `json:"points"`
	// Trail is how each answered question went, in order.
	Trail []Mark `json:"trail"`
	// Question is the one shown now, if one is.
	Question *Shown `json:"question,omitempty"`
	Done     bool   `json:"done"`
	// Against is, in a duel played second (the friend's side finished), how the other side's
	// answers went as far as the player has come, and no further (duelAgainst): each question the player has answered,
	// nothing of the one shown. How it went for them waits for the player's own answer, and when they answered is
	// never said: a duel isn't a race.
	Against []DuelMark `json:"against,omitempty"`
}

// Mark is how one answer went: right, or close („близо“: closeAnswer), with its points, or that its question counts
// for nobody (Void: day.go), answered or not.
type Mark struct {
	Right  bool `json:"right"`
	Close  bool `json:"close,omitempty"`
	Points int  `json:"points,omitempty"`
	Void   bool `json:"void,omitempty"`
	// QuestionType tells apart a right estimate and a later clue, both worth 50 points.
	// Only on the player's own result with all answers right but short of full points.
	QuestionType string `json:"questionType,omitempty"`
}

// markOf is the mark of an answer of a score.
func markOf(score float64, right bool) Mark {
	return Mark{Right: right, Close: closeAnswer(score, right), Points: bank.Points(score)}
}

// closeAnswer is whether an answer of a score is close („близо“): worth some points, but not right (a number short of
// bank.RightFrom, an order, a match or a split with some of it in place, never all). It writes no ink.
func closeAnswer(score float64, right bool) bool { return bank.Points(score) > 0 && !right }

// Shown is the question on screen, with the time it has left.
type Shown struct {
	N       int    `json:"n"`
	Chapter string `json:"chapter"`
	View    any    `json:"view"`
	LimitMs int64  `json:"limitMs"`
	LeftMs  int64  `json:"leftMs"`
	// MoreMs is how soon more of the question shows (the next clue): look again then. 0 for nothing more.
	MoreMs int64 `json:"moreMs,omitempty"`
	// StartsMs is how soon its time starts by itself, while it waits for its pictures: the screen starts it sooner
	// (Start), once they're in. 0 once it runs.
	StartsMs int64 `json:"startsMs,omitempty"`
	// OnThisDay is a day's question that belongs to its date („На този ден“: bank.Tail.On).
	OnThisDay bool `json:"onThisDay,omitempty"`
}

// Result is how an answer went, the answer itself, and the run after it.
type Result struct {
	Score float64 `json:"score"`
	// Points is what the answer was worth (bank.Points of its Score).
	Points int  `json:"points"`
	Right  bool `json:"right"`
	Exact  bool `json:"exact,omitempty"`
	// Ink is a right answer that wrote its fact in the Алманах in ink (writeFact: in the issue, met there first): the
	// run says „Записано с мастило“.
	Ink      bool `json:"ink,omitempty"`
	TimedOut bool `json:"timedOut,omitempty"`
	// Given is the answer as it shows (the player's screen has it already).
	Given json.RawMessage `json:"-"`
	// Taken is, of an answer sent again (again), the answer the server took the first time, as it shows (null: none,
	// the time up or the question given up), which the screen shows: it may not be the one sent now (the same question
	// answered in another tab first).
	Taken  json.RawMessage `json:"taken,omitempty"`
	Reveal any             `json:"reveal"`
	State  State           `json:"state"`
}

// state builds what a player sees of a run.
func (g *Game) state(tx *sql.Tx, r *run) (State, error) {
	s := State{
		ID: r.id, Kind: r.kind, Day: r.day, Chapter: r.chapter, Total: len(r.picks), Void: len(r.picks) - r.counted(),
		At: r.at, Rights: r.rights, Points: r.points, Done: r.finished,
	}
	rows, err := tx.Query(`SELECT n, score, is_right FROM answers WHERE run_id = ? ORDER BY n`, r.id)
	if err != nil {
		return s, err
	}
	defer rows.Close()
	var marks []markAt
	for rows.Next() {
		var a markAt
		var score float64
		if err := rows.Scan(&a.n, &score, &a.m.Right); err != nil {
			return s, err
		}
		a.m = markOf(score, a.m.Right)
		marks = append(marks, a)
	}
	if err := rows.Err(); err != nil {
		return s, err
	}
	// Explain the score from the questions as played, without waiting for a separate review.
	// Never infer a kind from the points alone or use a corrected question in place of its original.
	if s.Done && s.Rights == s.Total-s.Void && s.Points < bank.MaxPoints*s.Rights {
		for i, a := range marks {
			if !a.m.Right || a.m.Points == bank.MaxPoints || a.n < 0 || a.n >= len(r.picks) || r.picks[a.n].Void {
				continue
			}
			if q, ok := g.question(tx, r.picks[a.n]); ok {
				marks[i].m.QuestionType = q.Base().Type
			}
		}
	}
	s.Trail = trailOf(r.picks, r.at, marks)
	if r.shownAt.Valid && !r.finished && !r.voidNow() {
		d, ok := g.deal(tx, r.picks[r.at])
		if ok {
			limit := Limit(d.Question())
			since := g.Now().Sub(time.UnixMilli(r.shownAt.Int64))
			s.Question = &Shown{
				N: r.at, Chapter: d.Question().Base().Category, View: bank.ViewAt(d, max(0, since)),
				LimitMs: limit.Milliseconds(), LeftMs: max(0, min(limit, limit-since).Milliseconds()),
				MoreMs: bank.NextStep(d, max(0, since)).Milliseconds(), StartsMs: max(0, -since.Milliseconds()),
				OnThisDay: r.dealtOn() != "" && d.Question().Extra().OnDay(r.dealtOn()),
			}
			if since < 0 { // waiting for its pictures: those only, until its time runs
				s.Question.View, s.Question.MoreMs = bank.PicturesView(d), 0
			}
		}
	}
	if r.kind == "duel" {
		var err error
		if s.Against, err = duelAgainst(tx, r.id, r.at); err != nil {
			return s, err
		}
	}
	return s, nil
}

// settle counts a question whose time ran out as unanswered (or one gone from the bank as skipped), and passes over
// one that counts for nobody (day.go), so the run can go on. It reports whether that ended the run: then, once the
// transaction is done, the caller follows it with finished, as an answer that ends a run does.
func (g *Game) settle(tx *sql.Tx, r *run) (bool, error) {
	if due, err := g.settles(tx, r); err != nil || !due {
		return false, err
	}
	if r.voidNow() {
		err := g.passVoid(tx, r)
		return err == nil && r.finished, err
	}
	d, ok := g.deal(tx, r.picks[r.at])
	ms, at := int64(0), g.Now()
	if ok {
		limit := Limit(d.Question())
		ms = limit.Milliseconds()
		// Kept at the moment its time ran out, the run's, not the look's: a past day's is that day's (markActive).
		if ran := time.UnixMilli(r.shownAt.Int64).Add(limit); ran.Before(at) {
			at = ran
		}
	}
	_, err := g.record(tx, r, bank.Graded{}, ms, at)
	return err == nil && r.finished, err
}

// settles says whether settle has anything to do: a question showing past its time, or gone from the bank; or one that
// counts for nobody, where the run stands. Its question is read through tx, the transaction the caller holds.
//
// What it does hangs on the run's own clock, never on when the run is looked at. A day's question whose time ran out
// before its run closed for good (lastClose: one shown before the close has its full time past it, as its answer, a
// timed-out one too, is taken then: dayOver) counted as unanswered then, so it's settled at the next look, or by the
// sweep (SettleLeft), past its close too: a day's run whose tenth ran out in its time is finished, and counts for its
// day, whether it's looked at at 23:59, the next morning, or never, as it would with its tab open. A duel's is
// settled by a look only before its week ends (duelCloses): past it nothing else is settled (dayOver, duelOver), and
// a duel past its time is the sweep's, which ends it as it stood (SettleDue): nobody is told it was played.
func (g *Game) settles(tx *sql.Tx, r *run) (bool, error) {
	if r.finished || !r.shownAt.Valid && !r.voidNow() {
		return false, nil
	}
	closes, err := g.closes(tx, r)
	if err != nil || r.kind == "duel" && closes.IsZero() {
		return false, err
	}
	open := closes.IsZero() || !r.pastClose(closes, g.Now())
	if r.voidNow() {
		return open, nil
	}
	d, ok := g.deal(tx, r.picks[r.at])
	if !ok {
		return open, nil
	}
	// A question's answer may still come, timed within its limit by the screen, until LateGrace after it (late.go).
	ends := time.UnixMilli(r.shownAt.Int64).Add(Limit(d.Question()) + LateGrace)
	switch {
	case !g.Now().After(ends):
		return false, nil
	case closes.IsZero():
		return true, nil
	case r.kind == "day":
		return !ends.After(r.lastClose(closes)), nil
	case ends.After(closes):
		return false, nil
	}
	return open, nil
}

// record keeps an answer (its points the run's), and moves the run to the next
// question (or its end), as kept at `at`: when it came, or when its time ran out (settle). It says whether the answer wrote
// its fact in ink (writeFact).
func (g *Game) record(tx *sql.Tx, r *run, gr bank.Graded, ms int64, at time.Time) (bool, error) {
	var given, shown any
	if gr.Given != nil {
		given, shown = string(gr.Given), string(gr.Shown)
	}
	now := store.Ms(at)
	p := r.picks[r.at]
	if _, err := tx.Exec(`INSERT INTO answers (run_id, n, question_id, given, shown, score, is_right, ms, at, version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, r.id, r.at, p.ID, given, shown, gr.Score, gr.Right, ms, now,
		g.versionOf(p)); err != nil {
		return false, err
	}
	if err := g.markActive(tx, r.userID, at); err != nil {
		return false, err
	}
	if err := g.judgeAnswer(tx, r, gr, ms); err != nil {
		return false, err
	}
	ink, err := g.writeFact(tx, r, now, gr.Right)
	if err != nil {
		return false, err
	}
	r.points += gr.Points()
	r.at++
	if gr.Right {
		r.rights++
	}
	r.shownAt = sql.NullInt64{}
	r.skipVoid()
	if r.at >= len(r.picks) {
		return ink, g.finish(tx, r, at)
	}
	_, err = tx.Exec(`UPDATE runs SET at = ?, shown_at = NULL, rights = ?, points = ? WHERE id = ?`,
		r.at, r.rights, r.points, r.id)
	return ink, err
}

// finish ends a run where it is, at `at` (its last answer's), and notes that what follows it is due (after.go).
func (g *Game) finish(tx *sql.Tx, r *run, at time.Time) error {
	r.finished = true
	_, err := tx.Exec(`UPDATE runs SET at = ?, shown_at = NULL, rights = ?, points = ?, finished_at = ? WHERE id = ?`,
		r.at, r.rights, r.points, store.Ms(at), r.id)
	if err != nil {
		return err
	}
	return g.afterDue(tx, r.id)
}

// read runs fn in a transaction of the read pool: what it reads is one moment's, and it waits on no write.
func (g *Game) read(ctx context.Context, fn func(*sql.Tx) error) error {
	tx, err := g.DB.Read.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // a read: nothing to keep
	return fn(tx)
}

// State is a player's run as it stands. It's read alongside everything else, and takes the one writer only when
// there's something to write: a question whose time has run out (settle).
func (g *Game) State(ctx context.Context, userID, runID int64) (State, error) {
	var s State
	write := false
	err := g.read(ctx, func(tx *sql.Tx) error {
		r, err := load(tx, userID, runID)
		if err != nil {
			return err
		}
		if write, err = g.settles(tx, r); err != nil || write {
			return err
		}
		s, err = g.state(tx, r)
		return err
	})
	if err != nil || !write {
		return s, err
	}
	ended := false
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		r, err := load(tx, userID, runID)
		if err != nil {
			return err
		}
		if ended, err = g.settle(tx, r); err != nil {
			return err
		}
		s, err = g.state(tx, r)
		return err
	})
	if err == nil && ended {
		g.finished(ctx, userID, runID)
	}
	return s, err
}

// Show puts the next question on screen and starts its time (the one already showing keeps its time); a question
// with pictures, PictureWait later at most (Start).
func (g *Game) Show(ctx context.Context, userID, runID int64) (State, error) {
	var s State
	ended := false
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		r, settled, err := g.loadPlayed(tx, userID, runID)
		if err != nil {
			return err
		}
		if ended, err = g.settle(tx, r); err != nil {
			return err
		}
		ended = ended || settled
		if !r.finished && !r.shownAt.Valid {
			// A question settled above could run past the close. Its extra time is never the next one's.
			closes, err := g.closes(tx, r)
			if err != nil {
				return err
			}
			start := g.Now()
			if !closes.IsZero() && !start.Before(closes) {
				if r.kind == "duel" {
					return ErrDuelOver
				}
				return ErrDayOver
			}
			d, ok := g.deal(tx, r.picks[r.at])
			if ok && bank.HasPictures(d.Question()) {
				start = start.Add(PictureWait)
			}
			if err := r.showAt(tx, start, d); err != nil {
				return err
			}
		}
		s, err = g.state(tx, r)
		return err
	})
	if err == nil && ended {
		g.finished(ctx, userID, runID)
	}
	return s, err
}

// Start starts the time of question n, shown and waiting for its pictures, now that the player's screen has them in.
func (g *Game) Start(ctx context.Context, userID, runID int64, n int) (State, error) {
	var s State
	ended := false
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		var r *run
		var err error
		if r, ended, err = g.loadPlayed(tx, userID, runID); err != nil {
			return err
		}
		now := g.Now()
		if !r.finished && r.at == n && r.shownAt.Valid && r.shownAt.Int64 > now.UnixMilli() {
			if err := r.startAt(tx, now); err != nil {
				return err
			}
		}
		s, err = g.state(tx, r)
		return err
	})
	if err == nil && ended {
		g.finished(ctx, userID, runID)
	}
	return s, err
}

// showAt shows the question now, d (nil: none to show, gone from the bank), its time starting at t: the run keeps
// which version of it shows (Pick.V), so that it's graded against that one, whatever the bank becomes meanwhile. A
// pick that holds it already (the day's, from the day's start) keeps it.
func (r *run) showAt(tx *sql.Tx, t time.Time, d bank.Dealt) error {
	if d == nil {
		return r.startAt(tx, t)
	}
	p := &r.picks[r.at]
	v := bank.Version(d.Question())
	if v == p.V {
		return r.startAt(tx, t)
	}
	at := store.Ms(t)
	if _, err := tx.Exec(`UPDATE runs SET shown_at = ?, questions = json_set(questions, ?, ?) WHERE id = ?`,
		at, "$["+strconv.Itoa(r.at)+"].v", v, r.id); err != nil {
		return err
	}
	p.V = v
	r.shownAt = sql.NullInt64{Int64: at, Valid: true}
	return nil
}

// startAt keeps when the question showing starts its time.
func (r *run) startAt(tx *sql.Tx, t time.Time) error {
	at := store.Ms(t)
	if _, err := tx.Exec(`UPDATE runs SET shown_at = ? WHERE id = ?`, at, r.id); err != nil {
		return err
	}
	r.shownAt = sql.NullInt64{Int64: at, Valid: true}
	return nil
}

// Answer grades an answer to question n, the one showing. A null answer gives up on it. An answer to the question just
// answered (the one before, past any that count for nobody the run went on over: day.go) is one sent again, its reply
// lost on the way (a line that dropped, a server restarting): it gets the answer taken the first time, as it was, and
// changes nothing (again). One before the question's time runs (still waiting for its pictures) is out of step. It
// counts if it arrives within Grace of the question's time; AnswerTimed takes one the screen timed within it later.
func (g *Game) Answer(ctx context.Context, userID, runID int64, n int, answer json.RawMessage) (Result, error) {
	return g.answer(ctx, userID, runID, n, answer, false, g.Now())
}

// AnswerTimed is Answer for an answer the player's screen timed within the question's limit, or not (inTime): one
// that did is taken while it arrives within LateGrace of the limit's end (late.go).
func (g *Game) AnswerTimed(ctx context.Context, userID, runID int64, n int, answer json.RawMessage, inTime bool) (Result, error) {
	return g.answer(ctx, userID, runID, n, answer, inTime, g.Now())
}

// answer grades an answer that arrived at at, against the version of its question the run showed (Pick.V).
func (g *Game) answer(ctx context.Context, userID, runID int64, n int, answer json.RawMessage, inTime bool, at time.Time) (Result, error) {
	var res Result
	var r *run
	var d bank.Dealt
	finished := false
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		var err error
		if r, finished, err = g.loadPlayed(tx, userID, runID); err != nil {
			return err
		}
		if r.justBefore(n) {
			res, d, err = g.again(tx, r, n)
			return err
		}
		if r.finished || n != r.at || r.voidNow() {
			return ErrOutOfStep
		}
		defer func() { finished = r.finished }()
		var ok bool
		if d, ok = g.deal(tx, r.picks[r.at]); !ok || !r.shownAt.Valid {
			return ErrOutOfStep
		}
		shownAt := time.UnixMilli(r.shownAt.Int64)
		since := at.Sub(shownAt)
		if since < 0 { // still waiting for its pictures: its words aren't on screen yet
			return ErrOutOfStep
		}
		limit := Limit(d.Question())
		took, due := since, shownAt.Add(limit)
		var gr bank.Graded
		late := at.Sub(due)
		switch {
		case late > Grace && (!inTime || late > LateGrace):
			res.TimedOut = true
		case len(answer) == 0 || string(answer) == "null":
		default:
			if gr, err = bank.GradeAt(d, answer, since); err != nil {
				return ErrBadAnswer
			}
		}
		if late > Grace && gr.Given == nil {
			res.TimedOut = true // only an answer is taken late: no answer late is the time run out (late.go)
		}
		kept := g.Now()
		if res.TimedOut && due.Before(kept) {
			kept = due // its time ran out: kept then, as settle keeps it, not when the screen said so
		}
		if res.Ink, err = g.record(tx, r, gr, min(took, limit).Milliseconds(), kept); err != nil {
			return err
		}
		if err := g.markByLink(ctx, tx, r); err != nil {
			return err
		}
		res.Score, res.Points, res.Right, res.Exact, res.Given = gr.Score, gr.Points(), gr.Right, gr.Exact, gr.Shown
		res.State, err = g.state(tx, r)
		return err
	})
	if err != nil {
		return res, err
	}
	// How other players answered it: counted once the answer is kept, outside the write, which it never waits on. The
	// answer is kept whatever happens here: a count that fails shows none.
	crowd, err := g.crowdOf(ctx, g.DB.Read, r, d.Question())
	if err != nil {
		slog.Warn("counting a question's crowd", "question", d.Question().Base().ID, "err", err)
	}
	res.Reveal = bank.RevealOn(d, crowd, r.dealtOn())
	if finished {
		g.finished(ctx, userID, runID)
	}
	return res, nil
}

// again is an answer to question n, the run's last answered, sent again: its reply was lost on the way, so the screen
// never showed it. What it gets is what the answer taken the first time got (its verdict, the answer and its fact),
// and the run as it stands; nothing changes. A question that ran out of time, or was given up on, gives
// that: no answer, and timed out if its time ran out.
func (g *Game) again(tx *sql.Tx, r *run, n int) (Result, bank.Dealt, error) {
	var res Result
	d, ok := g.deal(tx, r.picks[n])
	if !ok {
		return res, nil, ErrOutOfStep
	}
	var given, shown sql.NullString
	var ms int64
	// Its fact in ink: written so by this answer (writeFact), as the book has it.
	err := tx.QueryRow(`SELECT a.given, a.shown, a.score, a.is_right, a.ms, coalesce(f.ink, 0) FROM answers a
		LEFT JOIN facts f ON f.user_id = ?3 AND f.question_id = a.question_id AND f.run_id = a.run_id
		WHERE a.run_id = ?1 AND a.n = ?2`, r.id, n, r.userID).
		Scan(&given, &shown, &res.Score, &res.Right, &ms, &res.Ink)
	if errors.Is(err, sql.ErrNoRows) {
		return res, nil, ErrOutOfStep
	}
	if err != nil {
		return res, nil, err
	}
	res.Points = bank.Points(res.Score)
	took := time.Duration(ms) * time.Millisecond
	res.Taken = json.RawMessage("null")
	if given.Valid {
		res.Given = json.RawMessage(shown.String)
		res.Taken = res.Given
		if gr, err := bank.GradeAt(d, json.RawMessage(given.String), took); err == nil {
			res.Exact = gr.Exact
		}
	} else {
		res.TimedOut = took >= Limit(d.Question())
	}
	res.State, err = g.state(tx, r)
	return res, d, err
}

// newSeed is a deal's seed.
func newSeed() uint64 { return rand.Uint64() }

// Reviewed is a question of a finished run, gone over: as it was shown, its answer, and what the player gave.
type Reviewed struct {
	N       int             `json:"n"`
	Chapter string          `json:"chapter"`
	View    any             `json:"view"`
	Reveal  any             `json:"reveal"`
	Given   json.RawMessage `json:"given"` // as shown; null: no answer
	Right   bool            `json:"right"`
	Close   bool            `json:"close,omitempty"`
	Points  int             `json:"points"`
	// Void is an answer to a question that counts for nobody (day.go): in no score.
	Void bool `json:"void,omitempty"`
}

// reviewOpen says whether a finished run can still be gone over (Review: a duel's on any day): until the end of the
// day it ended on, in Bulgaria, and DayGrace after it at least (one ended at 23:59 is gone over after), however it
// ended: by its answers, or as its last question's time ran out (kept as it ran out: settle).
func (g *Game) reviewOpen(ctx context.Context, r *run) (bool, error) {
	var ended int64
	if err := g.DB.Read.QueryRowContext(ctx, `SELECT finished_at FROM runs WHERE id = ?`, r.id).Scan(&ended); err != nil {
		return false, err
	}
	_, dayEnd := dayBounds(dayOf(time.UnixMilli(ended)))
	return store.Ms(g.Now()) < max(dayEnd, ended+DayGrace.Milliseconds()), nil
}

// Review goes over a finished run, question by question (an unfinished one would give answers away). The day's issue
// and a chapter's game on their own day only (ErrReviewOver after): such a game is gone over right after it, not
// looked up again days later (past days' questions aren't kept to go back to). A duel's
// own questions on any day: its card stays in Приятели with its score, and the other side
// plays it when they can, often on another day, so its questions are there to go over when its result comes.
func (g *Game) Review(ctx context.Context, userID, runID int64) ([]Reviewed, error) {
	r, err := scanRun(g.DB.Read.QueryRowContext(ctx, `SELECT `+runColumns+` FROM runs WHERE id = ? AND user_id = ?`, runID, userID))
	if err != nil {
		return nil, err
	}
	if !r.finished {
		return nil, ErrOutOfStep
	}
	if r.kind != "duel" {
		if open, err := g.reviewOpen(ctx, r); err != nil {
			return nil, err
		} else if !open {
			return nil, ErrReviewOver
		}
	}
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT n, shown, given, score, is_right FROM answers WHERE run_id = ? ORDER BY n`, r.id)
	if err != nil {
		return nil, err
	}
	var all []Reviewed
	logged := map[int]json.RawMessage{} // the answers in the bank's terms, for a deal that shows them anew (Reshower)
	for rows.Next() {
		var it Reviewed
		var shown, given sql.NullString
		var score float64
		if err := rows.Scan(&it.N, &shown, &given, &score, &it.Right); err != nil {
			rows.Close()
			return nil, err
		}
		it.Close, it.Points = closeAnswer(score, it.Right), bank.Points(score)
		it.Given = json.RawMessage("null")
		if shown.Valid {
			it.Given = json.RawMessage(shown.String)
		}
		if given.Valid {
			logged[it.N] = json.RawMessage(given.String)
		}
		all = append(all, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := []Reviewed{}
	for _, it := range all {
		d, ok := g.deal(g.DB.Read, r.picks[it.N])
		if !ok {
			continue // gone from the bank since
		}
		// An order dealt anew since (bank.Order.Deal) shows the answer by its items, not by where they were shown.
		if re, ok := d.(bank.Reshower); ok && logged[it.N] != nil {
			if shown, err := re.Reshow(logged[it.N]); err == nil {
				it.Given = shown
			}
		}
		// An answer the question as dealt now can't take (its kind or its deal changed under it: an order of three
		// before all four were dealt again) would show a question with an answer it never had: passed over too.
		if string(it.Given) != "null" {
			if _, err := d.Grade(it.Given); err != nil {
				continue
			}
		}
		crowd, err := g.crowdOf(ctx, g.DB.Read, r, d.Question())
		if err != nil {
			return nil, err
		}
		it.Chapter, it.View, it.Reveal = d.Question().Base().Category, d.View(), bank.RevealOn(d, crowd, r.dealtOn())
		it.Void = r.picks[it.N].Void
		out = append(out, it)
	}
	return out, nil
}
