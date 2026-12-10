package play

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/store"
)

// Вечерта (almanac.bg/evening) is the day's live hall: every day at 21:00 in Bulgaria (EveningHour), everyone who has
// finished the day's issue and sat down by then plays one game, a question at a time, until one is left. The day comes
// first, always: the hall is only for one who has played it (ErrEveningDayFirst). It opens EveningOpen before (a seat
// is taken by coming then); who comes after 21:00 watches, with no seat. There are no simulated players: every face
// in the hall is a person's, and with fewer than two seats at 21:00 there's no game (the page says so).
//
// The rounds: one question each, on a 15-second clock (EveningClock), a choice or a true-or-not without pictures (one
// tap on any screen), drawn as the Арена's are (drawArena: playable, never the day's or the days ahead's, those the
// hall has seen least first), and never a fact in pencil of anyone in the hall (it would give a Повторение's answer
// away). After its clock (and Grace), its answer shows, and of those still in the better half go on (ceil(n/2)): right
// before wrong or none, then the faster (the time the screen says, clamped as the Арена's: ArenaClamp), then the
// earlier seat. Those out at a cut take its places in its order. With two left, the final: a question at a time, the
// faster right answer wins; neither right, another; after EveningFinalMost, the faster answer of the last wins, and if
// neither answered, both are first. A player who sends nothing (left the page) has no answer and goes out by the rule.
// The rounds are counted from the seats at 21:00 („Кръг 2 от 5“: halvings to two).
//
// It runs on a fixed timeline from its start: step k (a question) is served at starts + k·EveningStep, closes after
// EveningClock, and is settled (its answer, the cut) EveningClock+Grace after it was served, by whichever call comes
// first after that moment (a player's look, an answer, or the server's minute: EveningTidy), in one write of the one
// writer. Everything is in the database (evenings, evening_seats, evening_answers: migration 0136): a restart loses
// nothing, and no goroutine plays it. What every look shares (the hall, the question, its outcome) is kept a second
// (eveningShared), so a hall of thousands asking every second costs a read a second.
//
// What it keeps: each seat's place, and the questions it served each person in the hall (evening_answers, answered or
// watched), which are met as any question played is (seenBy; metBefore and eveningMetRule: never ink later; the days
// ahead prefer questions nobody met). It writes nothing in the Алманах, and adds nothing to the day, its board, the
// streak, the grades or the month among friends. The next day's cover says a player's place („Снощи във Вечерта: 4-то
// място от 37.“: EveningLineOf); no push, no mail.

const (
	// EveningHour is when the game starts, in Bulgaria.
	EveningHour = 21
	// EveningOpen is how long before it the hall opens.
	EveningOpen = 10 * time.Minute
	// EveningClock is every question's time.
	EveningClock = 15 * time.Second
	// EveningStep is a question's whole turn: its clock, its Grace, its answer and the cut.
	EveningStep = 25 * time.Second
	// EveningFinalMost is how many questions the final has at most.
	EveningFinalMost = 5
	// eveningSettle is when after its start a question is settled: past its clock and the line's Grace.
	eveningSettle = EveningClock + Grace
	// eveningRing is how many faces the hall shows (its count says the rest).
	eveningRing = 48
	// eveningSeen is how many of the hall's seats the deck is drawn by (the questions they've seen): enough to tell
	// what most of a hall knows, without reading every history of a full one in the writer.
	eveningSeen = 200
)

// Errors of the evening, a player's to cause.
var (
	ErrEveningClosed   = errors.New("the hall isn't open")
	ErrEveningDayFirst = errors.New("the day's issue first")
	ErrEveningStep     = errors.New("not the evening's question now")
	ErrEveningOut      = errors.New("not in the evening's game")
)

// eveningCard is a question of an evening's deck, as it's served to everyone: its words and options kept as dealt, so
// that a bank reloaded mid-game changes nothing. Right is the right option's index as shown (a true-or-not's options
// are true, then false).
type eveningCard struct {
	ID      string   `json:"id"`
	Chapter string   `json:"chapter"`
	Text    string   `json:"text"`
	Options []string `json:"options,omitempty"`
	TF      bool     `json:"tf,omitempty"`
	Right   int      `json:"right"`
}

// evening is an evening's row: stored once someone has come (eveningRow), else as it would be.
type evening struct {
	day     string
	stored  bool
	starts  int64
	seats   *int
	deck    []eveningCard
	settled int
	final   *int
	ended   *int
}

// eveningStarts is the moment a day's evening starts: 21:00 in Bulgaria.
func eveningStarts(day string) int64 {
	t, err := time.ParseInLocation(time.DateOnly, day, Bulgaria)
	if err != nil {
		return 0
	}
	return time.Date(t.Year(), t.Month(), t.Day(), EveningHour, 0, 0, 0, Bulgaria).UnixMilli()
}

// eveningRounds is how many rounds a game of n seats has: halvings to two (37 → 19 → 10 → 5 → 3 → 2: five).
func eveningRounds(n int) int {
	r := 0
	for ; n > 2; n = (n + 1) / 2 {
		r++
	}
	return r
}

// eveningSlots are the deck's difficulties: the rounds easy, then medium, then hard as the hall thins, and the final's
// questions medium.
func eveningSlots(rounds int) []bank.Difficulty {
	var out []bank.Difficulty
	for i := range rounds {
		switch {
		case 3*i < rounds:
			out = append(out, bank.Easy)
		case 3*i < 2*rounds:
			out = append(out, bank.Medium)
		default:
			out = append(out, bank.Hard)
		}
	}
	for range EveningFinalMost {
		out = append(out, bank.Medium)
	}
	return out
}

// loadEvening reads a day's evening (as it would be, if nobody has come yet).
func loadEvening(ctx context.Context, db querier, day string) (*evening, error) {
	e := &evening{day: day, starts: eveningStarts(day)}
	var seats, final, ended sql.NullInt64
	var deck sql.NullString
	err := db.QueryRowContext(ctx, `SELECT starts, seats, deck, settled, final, ended FROM evenings WHERE day = ?`, day).
		Scan(&e.starts, &seats, &deck, &e.settled, &final, &ended)
	if errors.Is(err, sql.ErrNoRows) {
		return e, nil
	}
	if err != nil {
		return nil, err
	}
	e.stored = true
	e.seats, e.final, e.ended = intOf(seats), intOf(final), intOf(ended)
	if deck.Valid {
		if err := json.Unmarshal([]byte(deck.String), &e.deck); err != nil {
			return nil, err
		}
	}
	return e, nil
}

func intOf(n sql.NullInt64) *int {
	if !n.Valid {
		return nil
	}
	v := int(n.Int64)
	return &v
}

// save writes an evening back.
func (e *evening) save(tx *sql.Tx) error {
	var deck any
	if e.deck != nil {
		raw, err := json.Marshal(e.deck)
		if err != nil {
			return err
		}
		deck = string(raw)
	}
	_, err := tx.Exec(`UPDATE evenings SET seats = ?, deck = ?, settled = ?, final = ?, ended = ? WHERE day = ?`,
		e.seats, deck, e.settled, e.final, e.ended, e.day)
	return err
}

// served is when step k's question is served.
func (e *evening) served(k int) int64 { return e.starts + int64(k)*EveningStep.Milliseconds() }

// stepAt is the step at a moment (-1 before the start).
func (e *evening) stepAt(now int64) int {
	if now < e.starts {
		return -1
	}
	return int((now - e.starts) / EveningStep.Milliseconds())
}

// due is how many steps are to be settled by now: those whose clock and Grace have passed, of those it deals.
func (e *evening) due(now int64) int {
	if now < e.starts+eveningSettle.Milliseconds() {
		return 0
	}
	return min(int((now-e.starts-eveningSettle.Milliseconds())/EveningStep.Milliseconds())+1, len(e.deck))
}

// idle is whether an evening has nothing to settle by now: not stored (nobody came), not started, or settled as far
// as it's due.
func (e *evening) idle(now int64) bool {
	return !e.stored || now < e.starts || e.seats != nil && (e.ended != nil || e.settled >= e.due(now))
}

// endsBy is when an evening ends: exactly, once it has; else the latest it can, by the seats it has (or will have).
func (e *evening) endsBy(seated int) int64 {
	switch {
	case e.ended != nil:
		return e.served(*e.ended)
	case e.seats != nil:
		return e.served(len(e.deck))
	case seated < 2:
		return e.starts
	}
	return e.served(eveningRounds(seated) + EveningFinalMost)
}

// settleEvening plays a day's evening as far as it's due by now, in the writer's transaction: deals it once it has
// started (its seats counted then), then settles each step whose time is past, in order.
func (g *Game) settleEvening(ctx context.Context, tx *sql.Tx, day string, now int64) (*evening, error) {
	e, err := loadEvening(ctx, tx, day)
	if err != nil || e.idle(now) {
		return e, err
	}
	if e.seats == nil {
		if err := g.dealEvening(ctx, tx, e); err != nil {
			return nil, err
		}
	}
	for k := e.settled; e.ended == nil && k < e.due(now); k++ {
		if err := settleStep(tx, e, k); err != nil {
			return nil, err
		}
		e.settled = k + 1
	}
	return e, e.save(tx)
}

// dealEvening starts an evening: its seats counted, and, with two or more, its deck dealt by what the hall has seen
// (eveningSeen of them) and has in pencil; with fewer, it's over before it began.
func (g *Game) dealEvening(ctx context.Context, tx *sql.Tx, e *evening) error {
	var n int
	if err := tx.QueryRow(`SELECT count(*) FROM evening_seats WHERE day = ? AND NOT late`, e.day).Scan(&n); err != nil {
		return err
	}
	e.seats = &n
	if n < 2 {
		zero := 0
		e.ended = &zero
		return nil
	}
	rows, err := tx.Query(`SELECT user_id FROM evening_seats WHERE day = ? AND NOT late ORDER BY sat, id LIMIT ?`,
		e.day, eveningSeen)
	if err != nil {
		return err
	}
	var people []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		people = append(people, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	stale := map[string]int{}
	for _, id := range people {
		one := map[string]bool{}
		if err := seenBy(ctx, tx, id, one); err != nil {
			return err
		}
		for q := range one {
			stale[q]++
		}
	}
	bars, err := g.days(tx)
	if err != nil {
		return err
	}
	barred := map[string]bool{}
	for id := range bars.all {
		barred[id] = true
	}
	// Never a fact in pencil of anyone in the hall: its answer shown here would give a Повторение away.
	pencil, err := tx.Query(`SELECT DISTINCT f.question_id FROM evening_seats s JOIN facts f ON f.user_id = s.user_id
		WHERE s.day = ? AND NOT s.late AND NOT f.ink`, e.day)
	if err != nil {
		return err
	}
	for pencil.Next() {
		var id string
		if err := pencil.Scan(&id); err != nil {
			pencil.Close()
			return err
		}
		barred[id] = true
	}
	pencil.Close()
	if err := pencil.Err(); err != nil {
		return err
	}
	var hard *hardnesses
	if last := g.hard.peek(g.Now(), g.Bank(), g.hardCounter()); last != nil {
		hard = last.v
	}
	rnd := rand.New(rand.NewPCG(newSeed(), newSeed()))
	slots := eveningSlots(eveningRounds(n))
	drawn := drawArena(g.Bank(), slots, stale, barred, bars.met, nil, hard, rnd)
	if len(drawn) < len(slots) {
		return ErrNoQuestion
	}
	b := g.Bank()
	for _, c := range drawn {
		q, _ := b.Get(c.ID)
		e.deck = append(e.deck, eveningCardOf(q, rnd))
	}
	return nil
}

// eveningCardOf is a question as the evening serves it: a choice's options shuffled, the right one's place kept.
func eveningCardOf(q bank.Question, rnd *rand.Rand) eveningCard {
	c := eveningCard{ID: q.Base().ID, Chapter: q.Base().Category, Text: q.Base().Text}
	switch q := q.(type) {
	case *bank.Choice:
		options := append([]string{q.Answer}, q.Wrong...)
		for i, o := range rnd.Perm(len(options)) {
			c.Options = append(c.Options, options[o])
			if o == 0 {
				c.Right = i
			}
		}
	case *bank.TrueFalse:
		c.TF = true
		if !q.Answer {
			c.Right = 1
		}
	}
	return c
}

// eveningAnswer is a seat's answer to a step, as the cut reads it.
type eveningAnswer struct {
	seat     int64
	answered bool
	right    bool
	ms       int64
}

// eveningOrder orders a step's answers as the cut does: right first, then the faster (an answer before none), then
// the earlier seat (their order as given).
func eveningOrder(a []eveningAnswer) {
	slices.SortStableFunc(a, func(x, y eveningAnswer) int {
		if x.right != y.right {
			if x.right {
				return -1
			}
			return 1
		}
		if x.answered != y.answered {
			if x.answered {
				return -1
			}
			return 1
		}
		return cmp.Compare(x.ms, y.ms)
	})
}

// settleStep settles step k: its question kept as met by everyone in the hall by then, and the cut (or the final's
// question) as eveningOrder orders those still in.
func settleStep(tx *sql.Tx, e *evening, k int) error {
	card := e.deck[k]
	if _, err := tx.Exec(`INSERT OR IGNORE INTO evening_answers (seat_id, n, question_id, at)
		SELECT id, ?, ?, ? FROM evening_seats WHERE day = ? AND sat < ?`,
		k, card.ID, e.served(k), e.day, e.served(k)+eveningSettle.Milliseconds()); err != nil {
		return err
	}
	rows, err := tx.Query(`SELECT s.id, x.pick IS NOT NULL, coalesce(x.is_right, 0), coalesce(x.ms, 0)
		FROM evening_seats s LEFT JOIN evening_answers x ON x.seat_id = s.id AND x.n = ?
		WHERE s.day = ? AND NOT s.late AND s.out IS NULL ORDER BY s.sat, s.id`, k, e.day)
	if err != nil {
		return err
	}
	var in []eveningAnswer
	for rows.Next() {
		var a eveningAnswer
		if err := rows.Scan(&a.seat, &a.answered, &a.right, &a.ms); err != nil {
			rows.Close()
			return err
		}
		in = append(in, a)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	eveningOrder(in)
	place := func(a eveningAnswer, place int, out bool) error {
		var round any
		if out {
			round = k + 1
		}
		_, err := tx.Exec(`UPDATE evening_seats SET place = ?, out = ? WHERE id = ?`, place, round, a.seat)
		return err
	}
	end := func() { e.ended = new(k + 1) }
	switch n := len(in); {
	case n == 0:
		end()
	case n == 1: // the rest gone (players deleted): the one left wins
		end()
		return place(in[0], 1, false)
	case n > 2:
		for i := (n + 1) / 2; i < n; i++ {
			if err := place(in[i], i+1, true); err != nil {
				return err
			}
		}
	default:
		if e.final == nil {
			e.final = new(k)
		}
		last := k-*e.final >= EveningFinalMost-1 || k == len(e.deck)-1
		win, lose := in[0], in[1]
		switch {
		case win.right || last && win.answered:
			end()
			if err := place(win, 1, false); err != nil {
				return err
			}
			return place(lose, 2, true)
		case last: // neither answered the last: both first
			end()
			if err := place(win, 1, false); err != nil {
				return err
			}
			return place(lose, 1, false)
		}
	}
	return nil
}

// eveningDue settles a day's evening if anything of it is due (read first: a look at an evening settled as far as it
// goes waits on no write).
func (g *Game) eveningDue(ctx context.Context, day string, now int64) error {
	e, err := loadEvening(ctx, g.DB.Read, day)
	if err != nil || e.idle(now) {
		return err
	}
	return g.DB.Tx(ctx, func(tx *sql.Tx) error {
		_, err := g.settleEvening(ctx, tx, day, now)
		return err
	})
}

// EveningTidy settles every evening due (the server's minute): one nobody looked at after it ended still gets its
// places, for the next day's cover.
func (g *Game) EveningTidy(ctx context.Context) error {
	now := store.Ms(g.Now())
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT day FROM evenings WHERE ended IS NULL AND starts <= ?`, now)
	if err != nil {
		return err
	}
	var days []string
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			rows.Close()
			return err
		}
		days = append(days, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, d := range days {
		if err := g.eveningDue(ctx, d, now); err != nil {
			return err
		}
	}
	return nil
}

// Evening is the evening as a player sees it now (GET /api/evening): its times (ms; now is the server's), whether the
// player has finished the day's issue (Played: the hall is theirs only then), the hall, the question showing and,
// once settled, its outcome, the final's two and the winners, the player's own part, their friends in the hall, and
// Вечерният брой.
type Evening struct {
	Day    string `json:"day"`
	Now    int64  `json:"now"`
	Opens  int64  `json:"opens"`
	Starts int64  `json:"starts"`
	Clock  int64  `json:"clock"`
	Step   int64  `json:"step"`
	Settle int64  `json:"settle"`
	Played bool   `json:"played"`
	eveningShared
	Me      *EveningMe    `json:"me,omitempty"`
	Friends []string      `json:"friends,omitempty"`
	Paper   *EveningPaper `json:"paper,omitempty"`
}

// eveningShared is what every look at an evening shares, kept a second (eveningCache): the seats (so far, before it
// starts), those watching, whether it's dealt, its rounds, those still in, the final's start and the end, the hall's
// faces, the question of the step now (Q) with its outcome once settled, the final's two, and the winners.
type eveningShared struct {
	Seats    int              `json:"seats"`
	Watching int              `json:"watching"`
	Dealt    bool             `json:"dealt"`
	Rounds   int              `json:"rounds"`
	In       int              `json:"in"`
	Final    *int             `json:"final,omitempty"`
	Ended    *int             `json:"ended,omitempty"`
	Ring     []EveningFace    `json:"ring"`
	Q        *EveningQuestion `json:"q,omitempty"`
	Two      []EveningWho     `json:"two,omitempty"`
	Winners  []EveningWho     `json:"winners,omitempty"`
}

// EveningFace is a seat in the hall's ring: its face, and the round it went out at (0: still in).
type EveningFace struct {
	Face int `json:"face"`
	Out  int `json:"out,omitempty"`
}

// EveningWho is a player the hall names: the final's two, the winners.
type EveningWho struct {
	Name string `json:"name"`
	Face int    `json:"face"`
}

// EveningQuestion is the question of a step: its number (n, from 0), its round (0: the final's), how many were in as
// it was asked, its chapter, words and options (Type choice or truefalse); once settled, the right one (its index: a
// true-or-not's 0 true, 1 false) and how many went out at it.
type EveningQuestion struct {
	N       int      `json:"n"`
	Round   int      `json:"round"`
	Left    int      `json:"left"`
	Chapter string   `json:"chapter"`
	Text    string   `json:"text"`
	Type    string   `json:"type"`
	Choices []string `json:"choices,omitempty"`
	Right   *int     `json:"right,omitempty"`
	Out     *int     `json:"out,omitempty"`
}

// EveningMe is the player's part: their face; with a seat, whether it's late (watching), the round they went out at
// and their place; their answer to the question now (its index), and once settled whether it was right.
type EveningMe struct {
	Face  int   `json:"face"`
	Seat  bool  `json:"seat"`
	Late  bool  `json:"late,omitempty"`
	Out   int   `json:"out,omitempty"`
	Place int   `json:"place,omitempty"`
	Pick  *int  `json:"pick,omitempty"`
	Right *bool `json:"right,omitempty"`
}

// eveningCache keeps the shared part of the latest look, a second, by the evening's day, its settled steps and its
// step now.
type eveningCache struct {
	mu  sync.Mutex
	key string
	at  int64
	v   eveningShared
}

// EveningOf is the evening as the player sees it now (0: a visitor), settled first as far as it's due.
func (g *Game) EveningOf(ctx context.Context, userID int64) (Evening, error) {
	now := store.Ms(g.Now())
	day := g.Today()
	if err := g.eveningDue(ctx, day, now); err != nil {
		return Evening{}, err
	}
	return g.eveningView(ctx, userID, day, now)
}

// eveningView is the evening of a day as the player sees it at now, read alone.
func (g *Game) eveningView(ctx context.Context, userID int64, day string, now int64) (Evening, error) {
	out := Evening{Day: day, Now: now, Clock: EveningClock.Milliseconds(), Step: EveningStep.Milliseconds(),
		Settle: eveningSettle.Milliseconds()}
	err := g.read(ctx, func(tx *sql.Tx) error {
		e, err := loadEvening(ctx, tx, day)
		if err != nil {
			return err
		}
		out.Starts, out.Opens = e.starts, e.starts-EveningOpen.Milliseconds()
		k := e.stepAt(now)
		if e.seats == nil || k >= len(e.deck) || e.ended != nil && k >= *e.ended {
			k = -1
		}
		if out.eveningShared, err = g.eveningCached(ctx, tx, e, k, now); err != nil {
			return err
		}
		if userID == 0 { // a visitor sees the hall, never who is in it by name
			out.Two, out.Winners = nameless(out.Two), nameless(out.Winners)
			return nil
		}
		if out.Played, err = finishedDay(ctx, tx, userID, day); err != nil {
			return err
		}
		if out.Me, err = eveningMe(ctx, tx, e, userID, k); err != nil {
			return err
		}
		if !e.stored || e.seats == nil {
			out.Friends, err = eveningFriends(ctx, tx, day, userID)
		}
		return err
	})
	if err != nil || !out.Played || now >= out.Starts {
		return out, err
	}
	out.Paper, err = g.eveningPaper(ctx, day)
	return out, err
}

// eveningCached is the shared part of a look, from the last second's if it's of the same step settled the same.
func (g *Game) eveningCached(ctx context.Context, tx *sql.Tx, e *evening, k int, now int64) (eveningShared, error) {
	key := strings.Join([]string{e.day, strconv.Itoa(e.settled), strconv.Itoa(k), strconv.Itoa(len(e.deck))}, " ")
	c := &g.evenings
	c.mu.Lock()
	if c.key == key && now-c.at < time.Second.Milliseconds() && now >= c.at {
		v := c.v
		c.mu.Unlock()
		return v, nil
	}
	c.mu.Unlock()
	v, err := eveningSharedOf(ctx, tx, e, k)
	if err != nil {
		return v, err
	}
	c.mu.Lock()
	c.key, c.at, c.v = key, now, v
	c.mu.Unlock()
	return v, nil
}

// nameless is players as a visitor sees them: their faces alone.
func nameless(who []EveningWho) []EveningWho {
	var out []EveningWho
	for _, w := range who {
		out = append(out, EveningWho{Face: w.Face})
	}
	return out
}

// eveningSeat is a seat as the shared part reads it.
type eveningSeat struct {
	name        string
	face        int
	late        bool
	out, place  int
	sat, userID int64
}

// eveningSharedOf reads the shared part of an evening at step k (-1: none showing).
func eveningSharedOf(ctx context.Context, tx *sql.Tx, e *evening, k int) (eveningShared, error) {
	out := eveningShared{Ring: []EveningFace{}, Dealt: e.seats != nil, Final: e.final, Ended: e.ended}
	if !e.stored {
		return out, nil
	}
	rows, err := tx.QueryContext(ctx, `SELECT u.name, `+faceColumn+`, s.late, coalesce(s.out, 0), coalesce(s.place, 0),
			s.sat, s.user_id
		FROM evening_seats s JOIN users u ON u.id = s.user_id WHERE s.day = ? ORDER BY s.sat, s.id`, e.day)
	if err != nil {
		return out, err
	}
	var seats []eveningSeat
	for rows.Next() {
		var s eveningSeat
		if err := rows.Scan(&s.name, &s.face, &s.late, &s.out, &s.place, &s.sat, &s.userID); err != nil {
			rows.Close()
			return out, err
		}
		if s.late {
			out.Watching++
		} else {
			seats = append(seats, s)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Seats = len(seats)
	if e.seats != nil {
		out.Rounds = eveningRounds(*e.seats)
	}
	// still in: seats not out (the winner's place is 1 with no out); the ring, those still in first, then the rest
	// by their places
	ring := slices.Clone(seats)
	slices.SortStableFunc(ring, func(a, b eveningSeat) int {
		if (a.out == 0) != (b.out == 0) {
			if a.out == 0 {
				return -1
			}
			return 1
		}
		return cmp.Compare(a.place, b.place)
	})
	for _, s := range ring {
		if s.out == 0 {
			out.In++
		}
		if len(out.Ring) < eveningRing {
			out.Ring = append(out.Ring, EveningFace{Face: s.face, Out: s.out})
		}
	}
	who := func(s eveningSeat) EveningWho { return EveningWho{Name: s.name, Face: s.face} }
	if e.ended != nil {
		for _, s := range ring {
			if s.place == 1 {
				out.Winners = append(out.Winners, who(s))
			}
			if s.place == 1 || s.place == 2 {
				out.Two = append(out.Two, who(s))
			}
		}
		if len(out.Two) < 2 {
			out.Two = nil
		}
	} else if e.seats != nil && out.In == 2 {
		for _, s := range ring[:2] {
			out.Two = append(out.Two, who(s))
		}
	}
	if k < 0 {
		return out, nil
	}
	c := e.deck[k]
	q := &EveningQuestion{N: k, Chapter: c.Chapter, Text: c.Text, Type: "choice", Choices: c.Options}
	if c.TF {
		q.Type, q.Choices = "truefalse", nil
	}
	outAt := 0
	for _, s := range seats {
		if s.out == 0 || s.out > k {
			q.Left++
		}
		if s.out == k+1 {
			outAt++
		}
	}
	if e.final == nil || k < *e.final {
		if q.Left > 2 {
			q.Round = k + 1
		}
	}
	if k < e.settled {
		q.Right, q.Out = new(c.Right), new(outAt)
	}
	out.Q = q
	return out, nil
}

// eveningMe is the player's part of an evening at step k (nil: a player gone).
func eveningMe(ctx context.Context, tx *sql.Tx, e *evening, userID int64, k int) (*EveningMe, error) {
	me := &EveningMe{}
	var seat, out, place sql.NullInt64
	var late sql.NullBool
	err := tx.QueryRowContext(ctx, `SELECT `+faceColumn+`, s.id, s.late, s.out, s.place FROM users u
		LEFT JOIN evening_seats s ON s.user_id = u.id AND s.day = ? WHERE u.id = ?`, e.day, userID).
		Scan(&me.Face, &seat, &late, &out, &place)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil || !seat.Valid {
		return me, err
	}
	me.Seat, me.Late, me.Out, me.Place = true, late.Bool, int(out.Int64), int(place.Int64)
	if k < 0 || me.Late {
		return me, nil
	}
	var pick sql.NullInt64
	var right bool
	err = tx.QueryRowContext(ctx, `SELECT pick, is_right FROM evening_answers WHERE seat_id = ? AND n = ?`, seat.Int64, k).
		Scan(&pick, &right)
	if errors.Is(err, sql.ErrNoRows) {
		return me, nil
	}
	if err != nil {
		return nil, err
	}
	if pick.Valid {
		me.Pick = new(int(pick.Int64))
		if k < e.settled {
			me.Right = new(right)
		}
	}
	return me, nil
}

// eveningFriends are the names of the player's friends with a seat in the hall.
func eveningFriends(ctx context.Context, tx *sql.Tx, day string, userID int64) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `SELECT u.name FROM friends f JOIN evening_seats s ON s.user_id = f.friend_id
		JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND s.day = ? AND NOT s.late ORDER BY s.sat`, userID, day)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// finishedDay is whether a player has finished a day's issue.
func finishedDay(ctx context.Context, db querier, userID int64, day string) (bool, error) {
	var done bool
	err := db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM runs WHERE user_id = ? AND kind = 'day' AND day = ?
		AND finished_at IS NOT NULL)`, userID, day).Scan(&done)
	return done, err
}

// EveningSit puts the player in today's hall: a seat while it's open, before 21:00; after, watching (late, no seat).
// Only for one who has finished the day's issue; once the evening is over, nobody comes in.
func (g *Game) EveningSit(ctx context.Context, userID int64) (Evening, error) {
	now := store.Ms(g.Now())
	day := g.Today()
	was, err := loadEvening(ctx, g.DB.Read, day)
	if err != nil {
		return Evening{}, err
	}
	starts := was.starts
	if now < starts-EveningOpen.Milliseconds() {
		return Evening{}, ErrEveningClosed
	}
	played, err := finishedDay(ctx, g.DB.Read, userID, day)
	if err != nil {
		return Evening{}, err
	}
	if !played {
		return Evening{}, ErrEveningDayFirst
	}
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO evenings (day, starts) VALUES (?, ?)`, day, starts); err != nil {
			return err
		}
		e, err := g.settleEvening(ctx, tx, day, now)
		if err != nil {
			return err
		}
		if e.ended != nil && now >= e.served(*e.ended) {
			return ErrEveningClosed
		}
		late := now >= e.starts || e.seats != nil
		res, err := tx.Exec(`INSERT OR IGNORE INTO evening_seats (day, user_id, sat, late) VALUES (?, ?, ?, ?)`,
			day, userID, now, late)
		if err != nil {
			return err
		}
		// Come during a question or its answer: it's met.
		if n, _ := res.RowsAffected(); n == 1 && e.seats != nil {
			if k := e.stepAt(now); k >= 0 && k < len(e.deck) {
				seat, _ := res.LastInsertId()
				_, err = tx.Exec(`INSERT OR IGNORE INTO evening_answers (seat_id, n, question_id, at) VALUES (?, ?, ?, ?)`,
					seat, k, e.deck[k].ID, e.served(k))
			}
		}
		return err
	})
	if err != nil {
		return Evening{}, err
	}
	return g.eveningView(ctx, userID, day, now)
}

// EveningAnswer takes the player's answer to the question now (n, its step): the option's index as shown (a
// true-or-not's 0 true, 1 false), and when their screen says it was given (ms since it showed), taken no later than
// the server's clock and no earlier than ArenaClamp before it; none past the clock and Grace. Once a question. It's on
// the clock as it came, before it waits for the writer.
func (g *Game) EveningAnswer(ctx context.Context, userID int64, n, pick int, at float64) error {
	came := store.Ms(g.Now())
	day := g.Today()
	return g.DB.Tx(ctx, func(tx *sql.Tx) error {
		e, err := g.settleEvening(ctx, tx, day, came)
		if err != nil {
			return err
		}
		if e.seats == nil || n < 0 || n >= len(e.deck) || n != e.stepAt(came) || e.settled > n ||
			e.ended != nil && n >= *e.ended {
			return ErrEveningStep
		}
		elapsed := came - e.served(n)
		if elapsed > (EveningClock + Grace).Milliseconds() {
			return ErrEveningStep
		}
		var seat int64
		var late bool
		var out sql.NullInt64
		err = tx.QueryRow(`SELECT id, late, out FROM evening_seats WHERE day = ? AND user_id = ?`, day, userID).
			Scan(&seat, &late, &out)
		if errors.Is(err, sql.ErrNoRows) || err == nil && (late || out.Valid) {
			return ErrEveningOut
		}
		if err != nil {
			return err
		}
		c := e.deck[n]
		options := len(c.Options)
		if c.TF {
			options = 2
		}
		if pick < 0 || pick >= options {
			return ErrBadAnswer
		}
		var given sql.NullInt64
		switch err := tx.QueryRow(`SELECT pick FROM evening_answers WHERE seat_id = ? AND n = ?`, seat, n).Scan(&given); {
		case err == nil && given.Valid && int(given.Int64) == pick:
			return nil // the same answer again: a retry
		case err == nil && given.Valid:
			return ErrAnswered
		case err != nil && !errors.Is(err, sql.ErrNoRows):
			return err
		}
		taken := float64(elapsed)
		if !math.IsNaN(at) && !math.IsInf(at, 0) && at >= 0 {
			taken = min(at, taken)
		}
		taken = max(taken, float64(elapsed-ArenaClamp.Milliseconds()), 0)
		if taken > float64(EveningClock.Milliseconds()) {
			return nil // past the clock: no answer
		}
		_, err = tx.Exec(`INSERT INTO evening_answers (seat_id, n, question_id, pick, is_right, ms, at)
			VALUES (?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (seat_id, n) DO UPDATE SET pick = excluded.pick, is_right = excluded.is_right, ms = excluded.ms
			WHERE evening_answers.pick IS NULL`,
			seat, n, c.ID, pick, pick == c.Right, int64(math.Round(taken)), e.served(n))
		return err
	})
}

// EveningLine is the evening as Днес says it (GET /api/day): today's start and when it ends (exactly once it has, else
// the latest it can), and the place the player had last night, if they had one.
type EveningLine struct {
	Starts int64         `json:"starts"`
	Ends   int64         `json:"ends"`
	Last   *EveningPlace `json:"last,omitempty"`
}

// EveningPlace is a place of an evening: „4-то място от 37“.
type EveningPlace struct {
	Place int `json:"place"`
	Of    int `json:"of"`
}

// EveningLineOf is the evening of a day as Днес says it to a player (0: a visitor), read alone.
func (g *Game) EveningLineOf(ctx context.Context, userID int64, day string) (EveningLine, error) {
	var out EveningLine
	err := g.read(ctx, func(tx *sql.Tx) error {
		e, err := loadEvening(ctx, tx, day)
		if err != nil {
			return err
		}
		var seated int
		if e.seats == nil {
			if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM evening_seats WHERE day = ? AND NOT late`, day).
				Scan(&seated); err != nil {
				return err
			}
		}
		out.Starts, out.Ends = e.starts, e.endsBy(seated)
		if userID == 0 {
			return nil
		}
		t, err := time.ParseInLocation(time.DateOnly, day, Bulgaria)
		if err != nil {
			return err
		}
		var p EveningPlace
		err = tx.QueryRowContext(ctx, `SELECT s.place, e.seats FROM evening_seats s JOIN evenings e ON e.day = s.day
			WHERE s.user_id = ? AND s.day = ? AND s.place IS NOT NULL AND e.seats IS NOT NULL`,
			userID, t.AddDate(0, 0, -1).Format(time.DateOnly)).Scan(&p.Place, &p.Of)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		out.Last = &p
		return err
	})
	return out, err
}

// EveningPaper is Вечерният брой: the question of the day's issue the fewest got right, by the day's crowd as counted
// (crowd.go), with how many knew it (Known, a whole percent), the most common wrong answer when at least 30 % gave it
// (a choice's), and the right answer: a choice's option, a true-or-not's truth, a number with its unit.
type EveningPaper struct {
	Text       string   `json:"text"`
	Type       string   `json:"type"`
	Known      int      `json:"known"`
	Wrong      string   `json:"wrong,omitempty"`
	WrongShare int      `json:"wrongShare,omitempty"`
	Right      string   `json:"right,omitempty"`
	Truth      *bool    `json:"truth,omitempty"`
	Number     *float64 `json:"number,omitempty"`
	Unit       string   `json:"unit,omitempty"`
}

// paperWrongFrom is the share a wrong answer needs to be named.
const paperWrongFrom = 0.3

// eveningPaper is a day's Вечерният брой (nil while no question of it has a crowd), kept as counted for a minute.
func (g *Game) eveningPaper(ctx context.Context, day string) (*EveningPaper, error) {
	now := g.Now()
	g.paper.mu.Lock()
	if g.paper.day == day && now.Sub(g.paper.at) < time.Minute && !now.Before(g.paper.at) {
		p := g.paper.v
		g.paper.mu.Unlock()
		return p, nil
	}
	g.paper.mu.Unlock()
	var raw string
	err := g.DB.Read.QueryRowContext(ctx, `SELECT questions FROM days WHERE day = ?`, day).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var picks []Pick
	if err := json.Unmarshal([]byte(raw), &picks); err != nil {
		return nil, err
	}
	b := g.Bank()
	var best *EveningPaper
	least := 2.0
	for _, p := range picks {
		q, ok := b.Get(p.ID)
		if !ok || p.Void {
			continue
		}
		paper := &EveningPaper{Text: q.Base().Text, Type: q.Base().Type}
		switch q := q.(type) {
		case *bank.Choice:
			if len(q.Pictures) > 0 {
				continue
			}
			paper.Right = q.Answer
		case *bank.TrueFalse:
			paper.Truth = new(q.Answer)
		case *bank.Number:
			paper.Number, paper.Unit = new(q.Answer), q.Unit
		default:
			continue
		}
		c, err := g.dayCrowd(ctx, g.DB.Read, day, q, 0)
		if err != nil {
			return nil, err
		}
		if c == nil || c.Right >= least {
			continue
		}
		least, best = c.Right, paper
		paper.Known = int(math.Round(c.Right * 100))
		if ch, ok := q.(*bank.Choice); ok && len(c.Picks) == len(ch.Wrong)+1 {
			for i, w := range ch.Wrong {
				if share := c.Picks[i+1]; share >= paperWrongFrom && share*100 > float64(paper.WrongShare) {
					paper.Wrong, paper.WrongShare = w, int(math.Round(share*100))
				}
			}
		}
	}
	g.paper.mu.Lock()
	g.paper.day, g.paper.at, g.paper.v = day, now, best
	g.paper.mu.Unlock()
	return best, nil
}

// paperCache keeps a day's Вечерният брой a minute.
type paperCache struct {
	mu  sync.Mutex
	day string
	at  time.Time
	v   *EveningPaper
}
