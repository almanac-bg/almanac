package play

import (
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/store"
)

// eveningClock sets the world's clock to a moment of today's evening: `at` after its 21:00.
func (w *world) eveningClock(at time.Duration) {
	w.t.Helper()
	w.clock.set(time.UnixMilli(eveningStarts(w.g.Today())).Add(at))
}

// stepClock sets the clock `at` into step k's question.
func (w *world) stepClock(k int, at time.Duration) {
	w.eveningClock(time.Duration(k)*EveningStep + at)
}

// sit puts a player in today's hall now.
func (w *world) sit(user int64) Evening {
	w.t.Helper()
	e, err := w.g.EveningSit(w.t.Context(), user)
	if err != nil {
		w.t.Fatal(err)
	}
	return e
}

// tonight is today's evening as stored.
func (w *world) tonight() *evening {
	w.t.Helper()
	e, err := loadEvening(w.t.Context(), w.db.Read, w.g.Today())
	if err != nil {
		w.t.Fatal(err)
	}
	return e
}

// eveningAnswers answers step k now for each player: right (true), wrong (false), each after `ms` on their screen.
func (w *world) eveningAnswers(k int, answers map[int64]bool, ms map[int64]float64) {
	w.t.Helper()
	if _, err := w.g.EveningOf(w.t.Context(), 0); err != nil { // dealt by the first look after 21:00
		w.t.Fatal(err)
	}
	c := w.tonight().deck[k]
	for user, right := range answers {
		pick := c.Right
		if !right {
			pick = (c.Right + 1) % max(len(c.Options), 2)
		}
		if err := w.g.EveningAnswer(w.t.Context(), user, k, pick, ms[user]); err != nil {
			w.t.Fatalf("user %d, step %d: %v", user, k, err)
		}
	}
}

// looker makes the player who looks at the evening without a seat (settledTo), having played the day: made now, so
// that what a test counts after (facts) isn't theirs.
func (w *world) looker() int64 {
	if w.eye == 0 {
		w.eye = w.user()
		w.playDay(w.eye)
	}
	return w.eye
}

// settled settles the evening as of step k's end (its answer shown), as one who has played the day, with no seat,
// sees it.
func (w *world) settledTo(k int) Evening {
	w.t.Helper()
	eye := w.looker()
	w.stepClock(k, eveningSettle+time.Second)
	e, err := w.g.EveningOf(w.t.Context(), eye)
	if err != nil {
		w.t.Fatal(err)
	}
	return e
}

// seatOf is a player's seat tonight: the round they went out at (0: in) and their place (0: none yet).
func (w *world) seatOf(user int64) (out, place int) {
	w.t.Helper()
	if err := w.db.Read.QueryRow(`SELECT coalesce(out, 0), coalesce(place, 0) FROM evening_seats WHERE day = ? AND user_id = ?`,
		w.g.Today(), user).Scan(&out, &place); err != nil {
		w.t.Fatal(err)
	}
	return out, place
}

// hall is n players who have played today's issue and sat down in the hall before 21:00, in order.
func (w *world) hall(n int) []int64 {
	w.t.Helper()
	var ids []int64
	for range n {
		id := w.user()
		w.playDay(id)
		ids = append(ids, id)
	}
	w.eveningClock(-5 * time.Minute)
	for i, id := range ids {
		w.eveningClock(-5*time.Minute + time.Duration(i)*time.Second)
		w.sit(id)
	}
	return ids
}

// Rounds are halvings to two, counted from the seats at 21:00 („Кръг 2 от 5“ for 37); two go straight to the final.
func TestEveningRounds(t *testing.T) {
	for n, want := range map[int]int{0: 0, 1: 0, 2: 0, 3: 1, 4: 1, 5: 2, 8: 2, 9: 3, 37: 5, 1000: 9} {
		if got := eveningRounds(n); got != want {
			t.Errorf("%d seats: %d rounds, want %d", n, got, want)
		}
	}
	if s := eveningSlots(5); len(s) != 5+EveningFinalMost {
		t.Errorf("a deck of five rounds: %v", s)
	}
}

// The hall: shut before 20:50, open for one who has played the day; a seat before 21:00, after it a place to watch.
func TestEveningWho(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.playDay(ana)
	w.eveningClock(-EveningOpen - time.Minute)
	if _, err := w.g.EveningSit(ctx, ana); !errors.Is(err, ErrEveningClosed) {
		t.Fatalf("before the hall opens: %v", err)
	}
	w.eveningClock(-EveningOpen)
	if _, err := w.g.EveningSit(ctx, bo); !errors.Is(err, ErrEveningDayFirst) {
		t.Fatalf("without the day played: %v", err)
	}
	e := w.sit(ana)
	if !e.Played || e.Me == nil || !e.Me.Seat || e.Me.Late || e.Seats != 1 || e.Dealt {
		t.Fatalf("a seat at 20:50: %+v %+v", e, e.Me)
	}
	w.sit(ana) // again: the same seat
	if n := w.count(`SELECT count(*) FROM evening_seats`); n != 1 {
		t.Fatalf("%d seats for one player", n)
	}
	// Вечерният брой is the day's: shown only to one who has played it.
	if seen, _ := w.g.EveningOf(ctx, bo); seen.Paper != nil || seen.Played {
		t.Errorf("one who hasn't played sees the paper: %+v", seen)
	}
}

// Fewer than two at 21:00: no game, said honestly, and nobody's place is kept.
func TestEveningFew(t *testing.T) {
	w := setup(t)
	ana := w.hall(1)[0]
	w.eveningClock(time.Second)
	e, err := w.g.EveningOf(t.Context(), ana)
	if err != nil {
		t.Fatal(err)
	}
	if !e.Dealt || e.Seats != 1 || e.Ended == nil || *e.Ended != 0 || e.Q != nil {
		t.Fatalf("one in the hall at 21:00: %+v", e.eveningShared)
	}
	if _, place := w.seatOf(ana); place != 0 {
		t.Fatalf("a place with no game: %d", place)
	}
	if line, _ := w.g.EveningLineOf(t.Context(), ana, w.g.Today()); line.Ends != line.Starts {
		t.Errorf("the line of an evening too few played: %+v", line)
	}
}

// The cut: of those still in, the better half go on: right before wrong or none, then the faster, then the earlier
// seat; those out take their places in that order. The final: the faster right answer; neither right, another.
func TestEveningCutAndFinal(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	p := w.hall(5)
	a, b, c, d, e := p[0], p[1], p[2], p[3], p[4]
	w.stepClock(0, 4*time.Second)
	if ev, _ := w.g.EveningOf(ctx, a); ev.Q == nil || ev.Q.Round != 1 || ev.Q.Left != 5 || ev.Rounds != 2 || ev.Q.Right != nil {
		t.Fatalf("the first question: %+v %+v", ev.eveningShared, ev.Q)
	}
	// a and b right (b slower), c and d wrong (c faster), e nothing
	w.eveningAnswers(0, map[int64]bool{a: true, b: true, c: false, d: false},
		map[int64]float64{a: 1000, b: 3000, c: 500, d: 2000})
	ev := w.settledTo(0)
	if ev.Q == nil || ev.Q.Right == nil || ev.Q.Out == nil || *ev.Q.Out != 2 || ev.In != 3 {
		t.Fatalf("the first cut: %+v %+v", ev.eveningShared, ev.Q)
	}
	for user, want := range map[int64][2]int{a: {0, 0}, b: {0, 0}, c: {0, 0}, d: {1, 4}, e: {1, 5}} {
		if out, place := w.seatOf(user); out != want[0] || place != want[1] {
			t.Errorf("seat %d after round 1: out %d, place %d; want %v", user, out, place, want)
		}
	}
	// round 2 of 2: three in, two go on: b right, a wrong, c nothing
	w.stepClock(1, 2*time.Second)
	if q := w.tonight(); q.settled != 1 {
		t.Fatalf("settled %d", q.settled)
	}
	w.eveningAnswers(1, map[int64]bool{a: false, b: true}, map[int64]float64{a: 1000, b: 1500})
	if ev := w.settledTo(1); ev.In != 2 || len(ev.Two) != 2 {
		t.Fatalf("to the final: %+v", ev.eveningShared)
	}
	if out, place := w.seatOf(c); out != 2 || place != 3 {
		t.Errorf("out in round 2: %d %d", out, place)
	}
	// the final: neither right, another question
	w.stepClock(2, time.Second)
	if ev, _ := w.g.EveningOf(ctx, a); ev.Q == nil || ev.Q.Round != 0 || ev.Q.Left != 2 {
		t.Fatalf("the final's question: %+v", ev.Q)
	}
	w.eveningAnswers(2, map[int64]bool{a: false}, map[int64]float64{a: 1000})
	if ev := w.settledTo(2); ev.Ended != nil {
		t.Fatalf("a final with neither right ended: %+v", ev.eveningShared)
	}
	// both right: the faster wins
	w.stepClock(3, time.Second)
	w.eveningAnswers(3, map[int64]bool{a: true, b: true}, map[int64]float64{a: 2000, b: 2500})
	ev = w.settledTo(3)
	if ev.Ended == nil || *ev.Ended != 4 || len(ev.Winners) != 1 || ev.Winners[0].Face != faceOf(w, a) {
		t.Fatalf("the end: %+v", ev.eveningShared)
	}
	if _, place := w.seatOf(a); place != 1 {
		t.Errorf("the winner's place: %d", place)
	}
	if out, place := w.seatOf(b); out != 4 || place != 2 {
		t.Errorf("the final's other: %d %d", out, place)
	}
	// the place is kept, and the next day's cover says it
	w.clock.set(w.clock.now().Add(12 * time.Hour))
	line, err := w.g.EveningLineOf(ctx, d, w.g.Today())
	if err != nil || line.Last == nil || line.Last.Place != 4 || line.Last.Of != 5 {
		t.Fatalf("the next day's line: %+v %v", line, err)
	}
}

// faceOf is a player's face as the game shows it.
func faceOf(w *world, user int64) int {
	w.t.Helper()
	var f int
	if err := w.db.Read.QueryRow(`SELECT `+faceColumn+` FROM users u WHERE id = ?`, user).Scan(&f); err != nil {
		w.t.Fatal(err)
	}
	return f
}

// Two at 21:00 go straight to the final. After five questions with neither right, the faster answer of the last wins;
// had neither answered, both would be first.
func TestEveningFinalOfFive(t *testing.T) {
	for _, answered := range []bool{true, false} {
		w := setup(t)
		p := w.hall(2)
		a, b := p[0], p[1]
		for k := range EveningFinalMost {
			w.stepClock(k, time.Second)
			if k == EveningFinalMost-1 && answered {
				w.eveningAnswers(k, map[int64]bool{a: false, b: false}, map[int64]float64{a: 3000, b: 900})
			}
			w.settledTo(k)
		}
		ev := w.tonight()
		if ev.ended == nil || *ev.ended != EveningFinalMost {
			t.Fatalf("answered %v: ended %v", answered, ev.ended)
		}
		_, pa := w.seatOf(a)
		_, pb := w.seatOf(b)
		if answered && (pa != 2 || pb != 1) || !answered && (pa != 1 || pb != 1) {
			t.Errorf("answered %v: places %d, %d", answered, pa, pb)
		}
	}
}

// An answer is the server's clock's: none before its question, none past its clock and Grace, the time the screen
// says no earlier than ArenaClamp before the server's; once a question (the same again is a retry); only from a seat
// still in. Who comes after 21:00 watches: no answer, but what they see is met.
func TestEveningAnswersAndWatching(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	p := w.hall(3)
	a, b := p[0], p[1]
	late := w.user()
	w.playDay(late)
	w.stepClock(0, 5*time.Second)
	if e := w.sit(late); e.Me == nil || !e.Me.Late {
		t.Fatalf("after 21:00: %+v", e.Me)
	}
	c := w.tonight().deck[0] // dealt by the late one's coming
	if err := w.g.EveningAnswer(ctx, late, 0, c.Right, 100); !errors.Is(err, ErrEveningOut) {
		t.Fatalf("one watching answers: %v", err)
	}
	if err := w.g.EveningAnswer(ctx, a, 1, c.Right, 100); !errors.Is(err, ErrEveningStep) {
		t.Fatalf("an answer to the next question: %v", err)
	}
	if err := w.g.EveningAnswer(ctx, a, 0, 9, 100); !errors.Is(err, ErrBadAnswer) {
		t.Fatalf("an option it hasn't: %v", err)
	}
	// the screen says at once, five seconds in: taken ArenaClamp before the server's clock
	if err := w.g.EveningAnswer(ctx, a, 0, c.Right, 0); err != nil {
		t.Fatal(err)
	}
	if err := w.g.EveningAnswer(ctx, a, 0, c.Right, 0); err != nil {
		t.Fatalf("the same answer again: %v", err)
	}
	if err := w.g.EveningAnswer(ctx, a, 0, (c.Right+1)%2, 0); !errors.Is(err, ErrAnswered) {
		t.Fatalf("another answer: %v", err)
	}
	if ms := w.count(`SELECT x.ms FROM evening_answers x JOIN evening_seats s ON s.id = x.seat_id WHERE s.user_id = ?`, a); ms !=
		int((5*time.Second - ArenaClamp).Milliseconds()) {
		t.Errorf("taken at %d ms", ms)
	}
	w.stepClock(0, EveningClock+Grace+100*time.Millisecond)
	if err := w.g.EveningAnswer(ctx, b, 0, c.Right, 100); !errors.Is(err, ErrEveningStep) {
		t.Fatalf("past the clock and Grace: %v", err)
	}
	w.settledTo(0)
	// the question is met by all four: the three seats (in as it was settled) and the one watching (who came during it)
	if n := w.count(`SELECT count(*) FROM evening_answers WHERE n = 0 AND question_id = ?`, c.ID); n != 4 {
		t.Errorf("met by %d", n)
	}
	// the next: met by those still in as it's settled, and by one out only once a look shows it them
	w.stepClock(1, time.Second)
	w.eveningAnswers(1, map[int64]bool{a: true}, map[int64]float64{a: 100})
	w.settledTo(1)
	var gone int64
	for _, id := range p {
		if out, _ := w.seatOf(id); out == 1 {
			gone = id
		}
	}
	metBy := func(user int64) bool {
		return w.count(`SELECT count(*) FROM evening_answers x JOIN evening_seats s ON s.id = x.seat_id
			WHERE s.user_id = ? AND x.n = 1`, user) == 1
	}
	if gone == 0 || metBy(gone) || !metBy(a) {
		t.Errorf("met by one out who never looked (%v), or not by one in (%v)", metBy(gone), metBy(a))
	}
	if metBy(late) {
		t.Error("met by one watching who never looked")
	}
	w.stepClock(1, 20*time.Second)
	for _, id := range []int64{gone, late} {
		if e, err := w.g.EveningOf(ctx, id); err != nil || e.Q == nil || e.Q.N != 1 {
			t.Fatalf("a look at the next question: %+v %v", e.Q, err)
		}
		if !metBy(id) {
			t.Errorf("player %d shown the question hasn't met it", id)
		}
	}
	seen := map[string]bool{}
	if err := seenBy(ctx, w.db.Read, late, seen); err != nil || !seen[c.ID] {
		t.Errorf("what one watching saw isn't seen: %v", err)
	}
}

// Nothing of the evening goes in the book: no fact, ink or pencil, and its questions are met (never ink later), as
// the Арена's are; the deck is never the day's or the days ahead's, nor a fact in pencil of anyone in the hall.
func TestEveningWritesNothingAndIsMet(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	p := w.hall(3)
	w.looker()
	// Half the bank's choices and true-or-nots in pencil for the first, met a week ago: due back in Повторение.
	pencil := map[string]bool{}
	old := store.Ms(w.g.Now()) - 8*24*time.Hour.Milliseconds()
	for i, q := range w.b.Live("", "") {
		if i%2 == 0 {
			pencil[q.Base().ID] = true
			if _, err := w.db.Write.Exec(`INSERT OR IGNORE INTO facts (user_id, question_id, ink, at) VALUES (?, ?, 0, ?)`,
				p[0], q.Base().ID, old); err != nil {
				t.Fatal(err)
			}
		}
	}
	facts := w.count(`SELECT count(*) FROM facts`)
	w.stepClock(0, time.Second)
	w.eveningAnswers(0, map[int64]bool{p[0]: true, p[1]: true, p[2]: true}, map[int64]float64{})
	w.settledTo(0)
	if n := w.count(`SELECT count(*) FROM facts`); n != facts {
		t.Errorf("the evening wrote %d facts", n-facts)
	}
	e := w.tonight()
	var bars dayBars
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error {
		var err error
		bars, err = w.g.days(tx)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	for _, c := range e.deck {
		if bars.all[c.ID] || pencil[c.ID] {
			t.Errorf("dealt %s: a day's, or due back in Повторение", c.ID)
		}
	}
	r := &run{userID: p[0], day: w.g.Today(), id: -1}
	var met bool
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error {
		var err error
		met, err = metBefore(tx, r, e.deck[0].ID)
		return err
	}); err != nil || !met {
		t.Errorf("a question the evening served isn't met: %v", err)
	}
}

// Everything is in the database: a game made again (a restart) mid-evening plays on as it was.
func TestEveningSurvivesARestart(t *testing.T) {
	w := setup(t)
	p := w.hall(3)
	w.stepClock(0, time.Second)
	w.eveningAnswers(0, map[int64]bool{p[0]: true, p[1]: true}, map[int64]float64{p[0]: 100, p[1]: 200})
	w.g = w.newGame()
	ev := w.settledTo(0)
	if ev.In != 2 {
		t.Fatalf("after a restart: %+v", ev.eveningShared)
	}
	if out, place := w.seatOf(p[2]); out != 1 || place != 3 {
		t.Errorf("out: %d %d", out, place)
	}
	// and one nobody looks at is settled by the server's minute
	w.stepClock(EveningFinalMost+2, 0)
	if err := w.g.EveningTidy(t.Context()); err != nil {
		t.Fatal(err)
	}
	if e := w.tonight(); e.ended == nil {
		t.Errorf("the evening left unsettled: %+v", e)
	}
}

// The question, and the final's names, are only for one who has played the day: a visitor and one who hasn't see the
// hall and its faces.
func TestEveningShownOnlyToPlayers(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	p := w.hall(2)
	stranger := w.user()
	w.stepClock(0, time.Second)
	for _, id := range []int64{0, stranger} {
		e, err := w.g.EveningOf(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if e.Q != nil || len(e.Ring) != 2 {
			t.Errorf("player %d sees the question (%+v) or not the hall (%d)", id, e.Q, len(e.Ring))
		}
		for _, who := range e.Two {
			if who.Name != "" {
				t.Errorf("player %d sees a finalist's name", id)
			}
		}
	}
	if e, _ := w.g.EveningOf(ctx, p[0]); e.Q == nil || len(e.Two) != 2 || e.Two[0].Name == "" {
		t.Errorf("one in the final doesn't see the question or the names: %+v %+v", e.Q, e.Two)
	}
	if n := w.count(`SELECT count(*) FROM evening_answers x JOIN evening_seats s ON s.id = x.seat_id
		WHERE s.user_id = ?`, stranger); n != 0 {
		t.Errorf("one who hasn't played has met %d", n)
	}
}

// A server away for more than a step mid-game calls the evening off: nobody could answer, and a cut by seat order
// alone would be no game. Away for a step, it settles as ever.
func TestEveningOffAfterAnOutage(t *testing.T) {
	w := setup(t)
	p := w.hall(5)
	w.stepClock(0, time.Second)
	w.eveningAnswers(0, map[int64]bool{p[0]: true, p[1]: true, p[2]: true}, map[int64]float64{})
	w.settledTo(0)
	// back a step and a half later: the one step missed is settled
	w.g = w.newGame()
	w.stepClock(1, eveningSettle+time.Second)
	if e := w.settledTo(1); e.Off || e.Ended != nil {
		t.Fatalf("a step missed calls it off: %+v", e.eveningShared)
	}
	// away for three: off, ended where it was, with the places it had
	w.g = w.newGame()
	w.stepClock(5, time.Second)
	e := w.settledTo(5)
	if !e.Off || e.Ended == nil || *e.Ended != 2 {
		t.Fatalf("after an outage: %+v", e.eveningShared)
	}
	if out, place := w.seatOf(p[4]); out != 1 || place == 0 {
		t.Errorf("a place had before the outage: %d %d", out, place)
	}
}

// A deal comes up short of questions with the facts due back kept out: dealt without that bar rather than no game.
func TestEveningDealsWhenTheBarIsTooMuch(t *testing.T) {
	w := setup(t)
	p := w.hall(2)
	old := store.Ms(w.g.Now()) - 8*24*time.Hour.Milliseconds()
	for _, q := range w.b.Live("", "") {
		if _, err := w.db.Write.Exec(`INSERT OR IGNORE INTO facts (user_id, question_id, ink, at) VALUES (?, ?, 0, ?)`,
			p[0], q.Base().ID, old); err != nil {
			t.Fatal(err)
		}
	}
	w.stepClock(0, time.Second)
	if e := w.settledTo(0); e.Off || !e.Dealt {
		t.Fatalf("a hall whose every question is due back: %+v", e.eveningShared)
	}
}

// A guest who sat in the hall signs in to an account that sat there too: the account's seat stays, and what the
// guest's met is met by the account (copied as met, never as its answers).
func TestEveningMerge(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	p := w.hall(3)
	guest, account := p[2], p[0]
	w.stepClock(0, time.Second)
	w.eveningAnswers(0, map[int64]bool{account: true, p[1]: true}, map[int64]float64{})
	// the guest watched step 0 and answered step 1; the account (out after step 1) never met step 1
	w.settledTo(0)
	w.stepClock(1, time.Second)
	w.eveningAnswers(1, map[int64]bool{p[1]: true}, map[int64]float64{})
	w.settledTo(1)
	q1 := w.tonight().deck[1].ID
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error {
		_, err := tx.Exec(`INSERT OR IGNORE INTO evening_answers (seat_id, n, question_id, at)
			SELECT id, 1, ?, 0 FROM evening_seats WHERE user_id = ?`, q1, guest)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	_, _ = w.db.Write.Exec(`DELETE FROM evening_answers WHERE n = 1 AND seat_id = (SELECT id FROM evening_seats WHERE user_id = ?)`,
		account)
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return w.g.Merge(tx, guest, account) }); err != nil {
		t.Fatal(err)
	}
	if n := w.count(`SELECT count(*) FROM evening_seats WHERE user_id = ?`, account); n != 1 {
		t.Fatalf("the account's seats: %d", n)
	}
	if n := w.count(`SELECT count(*) FROM evening_answers x JOIN evening_seats s ON s.id = x.seat_id
		WHERE s.user_id = ? AND x.n = 1 AND x.pick IS NULL`, account); n != 1 {
		t.Errorf("what the guest met isn't the account's: %d", n)
	}
	seen := map[string]bool{}
	if err := seenBy(ctx, w.db.Read, account, seen); err != nil || !seen[q1] {
		t.Errorf("the guest's question isn't seen by the account: %v", err)
	}
}

// Many looks at once at a settle moment: one settles (and deals), the others wait for it and read; all see it settled.
func TestEveningOneSettlesAtOnce(t *testing.T) {
	w := setup(t)
	p := w.hall(4)
	w.stepClock(0, eveningSettle+time.Second)
	errs := make(chan error, 16)
	for i := range 16 {
		go func() {
			e, err := w.g.EveningOf(t.Context(), p[i%len(p)])
			if err == nil && (e.Q == nil || e.Q.Right == nil) {
				err = errors.New("a look that doesn't see the step settled")
			}
			errs <- err
		}()
	}
	for range 16 {
		if err := <-errs; err != nil {
			t.Error(err)
		}
	}
	if e := w.tonight(); e.settled != 1 || len(e.deck) == 0 {
		t.Errorf("settled %d, dealt %d", e.settled, len(e.deck))
	}
}

// Вечерният брой prints words: a question asked by its picture, or one with pictures for options, is never on it.
func TestEveningPaperHasNoPictures(t *testing.T) {
	b := setup(t).g.Bank()
	pictured, words := 0, 0
	for _, q := range b.Live("", "") {
		c, choice := q.(*bank.Choice)
		switch p := paperOf(q); {
		case q.Extra().Image != nil || choice && len(c.Pictures) > 0:
			pictured++
			if p != nil {
				t.Fatalf("%s, with a picture, on the paper", q.Base().ID)
			}
		case choice && p != nil:
			words++
			if p.Text != q.Base().Text || p.Right != c.Answer {
				t.Fatalf("%s on the paper: %+v", q.Base().ID, p)
			}
		}
	}
	if pictured == 0 || words == 0 {
		t.Fatalf("the sample has %d questions with pictures, %d choices in words", pictured, words)
	}
}
