package play

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"strconv"
	"strings"

	"github.com/almanac-bg/almanac/internal/bank"
)

// The day's ten are one game for everyone who plays them that day, compared on one board: so
// they hold still for their day. As the day begins (the first time its questions are read on it, pinDay), each of
// them is kept as it is then, its version (Pick.V), in the day's own questions, which
// every run of the day copies: a reload of the bank later that day changes nothing of how they're dealt or graded, for
// anyone.
//
// But a question can turn out wrong in the middle of its day (a player reports it, and its keeper retires it as untrue
// or puts its answer right), and then the day's players, those before the fix and those after it, can't all be graded
// on one key: those before got the wrong one. So such a question counts for nobody that day (void): one of the day
// that left play as untrue (bank.Tail.Untrue), left the bank, or changed in what it asks (another version) since the
// day began. Every run of the day, whenever it was played, plays the day as if it had nine (voidDay):
//
//   - who hasn't reached it passes over it, and never sees it;
//   - who is on it now goes on to the next;
//   - who answered it keeps the answer (its history, what it taught them), but not in the score: the run's right
//     answers, and what breaks a tie between them (tiebreak), are counted again without it, the row of right answers
//     going over it as if it weren't there (it neither adds to a row nor breaks one), and the run's right answers are
//     out of the questions that count.
//
// So the day's results stay comparable: everyone's is of the same questions, the same way. Voiding rather than
// regrading those who answered against the new key: the old answer was given to another question (its options, its
// order, its wording), and regraded it would say what the player never chose. A change to a day's question that isn't
// a fix (a typo) voids it all the same: the program can't tell a fix from a polish, and a day one question short
// is a far smaller harm than a day graded on two keys. A question is voided on its day only, as the day is kept up
// with each bank (EnsureDays); the days ahead are drawn again instead (ahead.go). More than maxVoid of a day at once
// is not a fix but a mistake (a version that moved for every question, say): then none is voided, and the log says
// so.

// maxVoid is the most of a day's questions that a bank may void at once; more, and it's taken as a mistake.
const maxVoid = Length / 2

// pinDay keeps a day's questions as they are now, on the day itself (today): the version and the difficulty of each
// that has none yet (those drawn ahead, or a day drawn this moment), in the day's questions, for every run of the day
// to copy. A question gone from the bank keeps none, and is void (voidDay).
func (g *Game) pinDay(tx *sql.Tx, day string, picks []Pick, b *bank.Bank) ([]Pick, error) {
	if day != g.Today() {
		return picks, nil
	}
	pinned := false
	for i, p := range picks {
		if p.V != "" {
			continue
		}
		if q, ok := b.Get(p.ID); ok {
			picks[i].V = bank.Version(q)
			pinned = true
		}
	}
	if !pinned {
		return picks, nil
	}
	data, _ := json.Marshal(picks)
	_, err := tx.Exec(`UPDATE days SET questions = ? WHERE day = ?`, string(data), day)
	return picks, err
}

// voidDay voids the questions of a day, kept as the day began (pinDay), that b no longer plays as they were: retired
// as untrue, gone, or of another version now. Each is voided for every run of the day (voidQuestion). Only by the bank
// in play: one that has moved on since (a reload meanwhile) may be older than what the day was kept as, and the next
// keeping of the days (EnsureDays) comes with the newer one.
func (g *Game) voidDay(tx *sql.Tx, day string, b *bank.Bank) error {
	if b != g.Bank() {
		return nil
	}
	var stored string
	if err := tx.QueryRow(`SELECT questions FROM days WHERE day = ?`, day).Scan(&stored); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	var picks []Pick
	if err := json.Unmarshal([]byte(stored), &picks); err != nil {
		return err
	}
	var void []int
	already := 0
	for n, p := range picks {
		if p.Void {
			already++
			continue
		}
		q, ok := b.Get(p.ID)
		if !ok || q.Extra().Untrue() || p.V != "" && bank.Version(q) != p.V {
			void = append(void, n)
		}
	}
	if len(void) == 0 {
		return nil
	}
	if already+len(void) > maxVoid {
		slog.Error("the bank would void more of the day's questions than a fix does: none voided", "day", day,
			"void", already, "more", len(void))
		return nil
	}
	for _, n := range void {
		slog.Warn("a question of the day voided: it counts for nobody today", "day", day, "n", n+1,
			"question", picks[n].ID)
		if err := g.voidQuestion(tx, day, n); err != nil {
			return err
		}
	}
	return nil
}

// voidQuestion makes question n of a day count for nobody: the day's questions and every run's say so, a run on it goes
// on past it, and a run that answered it is counted again without it (recount).
func (g *Game) voidQuestion(tx *sql.Tx, day string, n int) error {
	path := "$[" + strconv.Itoa(n) + "].void"
	if _, err := tx.Exec(`UPDATE days SET questions = json_set(questions, ?, json('true')) WHERE day = ?`, path, day); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE runs SET questions = json_set(questions, ?, json('true')) WHERE kind = 'day' AND day = ?`,
		path, day); err != nil {
		return err
	}
	// What its answers wrote in the players' books goes (ink.go: a question that counts for nobody writes nothing).
	if _, err := tx.Exec(`DELETE FROM facts WHERE question_id = (SELECT json_extract(questions, '$[' || ?1 || '].id')
		FROM days WHERE day = ?2) AND run_id IN (SELECT id FROM runs WHERE kind = 'day' AND day = ?2)`, n, day); err != nil {
		return err
	}
	rows, err := tx.Query(`SELECT `+runColumns+` FROM runs WHERE kind = 'day' AND day = ?`, day)
	if err != nil {
		return err
	}
	var runs []*run
	for rows.Next() {
		r, err := scanRun(rows)
		if err != nil {
			rows.Close()
			return err
		}
		runs = append(runs, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, r := range runs {
		if n >= len(r.picks) {
			continue
		}
		switch {
		case r.at > r.step(n):
			err = g.recount(tx, r)
		case r.at == r.step(n) && !r.finished:
			err = g.passVoid(tx, r)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// recount counts a run's right answers, and what breaks a tie between them (tiebreak), again from its answers, without
// those to questions that count for nobody.
func (g *Game) recount(tx *sql.Tx, r *run) error {
	type answer struct {
		n     int
		right bool
		score float64
	}
	rows, err := tx.Query(`SELECT n, is_right, score FROM answers WHERE run_id = ? ORDER BY n`, r.id)
	if err != nil {
		return err
	}
	var all []answer
	for rows.Next() {
		var a answer
		if err := rows.Scan(&a.n, &a.right, &a.score); err != nil {
			rows.Close()
			return err
		}
		all = append(all, a)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	b := g.Bank()
	rights, tie := 0, tiebreak{}
	for _, a := range all {
		if a.n >= len(r.picks) || r.picks[a.n].Void {
			continue
		}
		if a.right {
			rights++
		}
		q, ok := b.Get(r.picks[a.n].ID)
		tie.add(a.score, ok && q.Base().Type == "number")
	}
	r.rights, r.tie = rights, tie
	_, err = tx.Exec(`UPDATE runs SET rights = ?, closeness = ? WHERE id = ?`, r.rights, r.tie.closeness, r.id)
	return err
}

// counted is how many of a run's questions count: all but those void.
func (r *run) counted() int {
	n := 0
	for _, p := range r.picks {
		if !p.Void {
			n++
		}
	}
	return n
}

// countedOf is, in SQL, how many of the questions in a column of picks (a run's, a day's) count: all but those void.
// Every "all right" and every "out of" of a day reads it, never the length of the picks.
func countedOf(questions string) string {
	return `(SELECT count(*) FROM json_each(` + questions + `) WHERE NOT coalesce(json_extract(value, '$.void'), 0))`
}

// voidAt is, in SQL, whether the question an answer (a) answered in its run (r) counts for nobody.
const voidAt = `coalesce(json_extract(r.questions, '$[' || a.n || '].void'), 0)`

// justBefore is whether question n is the last a run could have answered before where it stands: the one before it,
// or one before those that count for nobody it went on over since (skipVoid, passVoid).
func (r *run) justBefore(n int) bool {
	if n < 0 || n >= r.at || r.at > len(r.picks) {
		return false
	}
	for i := n + 1; i < r.at; i++ {
		if !r.picks[r.pos(i)].Void {
			return false
		}
	}
	return true
}

// voidNow is whether the question a run stands at counts for nobody.
func (r *run) voidNow() bool { return !r.finished && r.at < len(r.picks) && r.picks[r.now()].Void }

// skipVoid moves a run on past the questions where it stands that count for nobody.
func (r *run) skipVoid() {
	for r.at < len(r.picks) && r.picks[r.now()].Void {
		r.at++
	}
}

// passVoid moves a run that stands at a question that counts for nobody on to the next that counts, or to its end:
// nothing is answered, nothing shown.
func (g *Game) passVoid(tx *sql.Tx, r *run) error {
	r.skipVoid()
	r.shownAt = sql.NullInt64{}
	if r.at >= len(r.picks) {
		return g.finish(tx, r, g.Now())
	}
	_, err := tx.Exec(`UPDATE runs SET at = ?, shown_at = NULL WHERE id = ?`, r.at, r.id)
	return err
}

// markAt is an answer's mark, by the question it answered.
type markAt struct {
	n int
	m Mark
}

// trailsOf reads the trails of a day's runs, in one read of their answers: by run.
func trailsOf(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, day string, runs []int64,
) (map[int64][]Mark, error) {
	out := map[int64][]Mark{}
	if len(runs) == 0 {
		return out, nil
	}
	// The day's questions say which count for nobody (day.go), the same in every run of the day.
	var stored string
	var picks []Pick
	if err := q.QueryRowContext(ctx, `SELECT questions FROM days WHERE day = ?`, day).Scan(&stored); err == nil {
		_ = json.Unmarshal([]byte(stored), &picks)
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	ids := make([]any, len(runs))
	for i, r := range runs {
		ids[i] = r
	}
	rows, err := q.QueryContext(ctx, `SELECT run_id, n, score, is_right FROM answers
		WHERE run_id IN (`+strings.Repeat("?, ", len(ids)-1)+`?) ORDER BY run_id, n`, ids...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	of := map[int64][]markAt{}
	for rows.Next() {
		var run int64
		var a markAt
		var score float64
		if err := rows.Scan(&run, &a.n, &score, &a.m.Right); err != nil {
			return nil, err
		}
		a.m.Close = closeAnswer(score, a.m.Right)
		of[run] = append(of[run], a)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for _, r := range runs {
		out[r] = trailOf(picks, -1, len(picks), of[r])
	}
	return out, nil
}

// trailOf is a run's trail from its answers' marks (by their places in the issue: markAt.n), in the order a run that
// deals the question at place first first (-1: none, the issue's order) dealt them: each answer's, and, in its place, a
// question that counts for nobody, answered or passed over before step at.
func trailOf(picks []Pick, first, at int, marks []markAt) []Mark {
	by := make(map[int]Mark, len(marks))
	end := at
	for _, a := range marks {
		by[a.n] = a.m
		end = max(end, stepOf(a.n, first)+1)
	}
	out := []Mark{}
	for s := 0; s < end && s < len(picks); s++ {
		p := dealtAt(s, first)
		if picks[p].Void {
			out = append(out, Mark{Void: true})
		} else if m, ok := by[p]; ok {
			out = append(out, m)
		}
	}
	return out
}

// IssueTrail is a finished run's trail in the issue's order: as dealt, unless it dealt a shared link's question first
// (State.First).
func IssueTrail(s State) []Mark {
	if s.First == nil || len(s.Trail) != s.Total {
		return s.Trail
	}
	out := make([]Mark, len(s.Trail))
	for i, m := range s.Trail {
		out[dealtAt(i, *s.First)] = m
	}
	return out
}
