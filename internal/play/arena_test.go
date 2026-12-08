package play

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// arenaStart starts a match for a player, and says its id.
func (w *world) arenaStart(user int64) int64 {
	w.t.Helper()
	s, err := w.g.ArenaStart(w.t.Context(), user, nil)
	if err != nil {
		w.t.Fatal(err)
	}
	return s.ID
}

// arena is a match as it stands.
func (w *world) arena(id int64) arenaMatch {
	w.t.Helper()
	var state string
	if err := w.db.Read.QueryRow(`SELECT state FROM arena_matches WHERE id = ?`, id).Scan(&state); err != nil {
		w.t.Fatal(err)
	}
	var m arenaMatch
	if err := json.Unmarshal([]byte(state), &m); err != nil {
		w.t.Fatal(err)
	}
	return m
}

// arenaRig changes a match as it stands (what the others know, say).
func (w *world) arenaRig(id int64, change func(*arenaMatch)) {
	w.t.Helper()
	m := w.arena(id)
	change(&m)
	state, _ := json.Marshal(m)
	if _, err := w.db.Write.Exec(`UPDATE arena_matches SET state = ? WHERE id = ?`, string(state), id); err != nil {
		w.t.Fatal(err)
	}
}

// sure makes every other seat of a match answer every question right (an edge of 1), or every one wrong (-1).
func sure(edge float64) func(*arenaMatch) {
	return func(m *arenaMatch) {
		for i := range m.Seats {
			if !m.Seats[i].You {
				m.Seats[i].Edge = edge
			}
		}
	}
}

// arenaPlay plays a match to its end: each question the player is in for, answered by answer (its pick, or -1 for
// none, and when) after the clock has run past every answer; the reveals said, in order.
func (w *world) arenaPlay(user, id int64, answer func(m arenaMatch) (int, float64)) []ArenaReveal {
	w.t.Helper()
	ctx := w.t.Context()
	var out []ArenaReveal
	for range 40 {
		n, err := w.g.ArenaNextQuestion(ctx, user, id)
		if err != nil {
			w.t.Fatal(err)
		}
		if n.Over {
			return out
		}
		w.wait(10 * time.Second) // past every other seat's answer (8,5 s × 1,15 at most)
		if m := w.arena(id); m.playing() {
			if pick, at := answer(m); pick >= 0 {
				if err := w.g.ArenaAnswer(ctx, user, id, pick, at, false); err != nil {
					w.t.Fatal(err)
				}
			}
		}
		w.wait(6 * time.Second)
		r, err := w.g.ArenaRevealed(ctx, user, id)
		if err != nil {
			w.t.Fatal(err)
		}
		out = append(out, r)
	}
	w.t.Fatal("a match of more than 40 questions")
	return nil
}

// arenaWatch plays a match to its end with no answer from the player.
func (w *world) arenaWatch(user, id int64) []ArenaReveal {
	return w.arenaPlay(user, id, func(arenaMatch) (int, float64) { return -1, 0 })
}

// sameReveal is whether two reveals say the same.
func sameReveal(a, b ArenaReveal) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

// sameDone is whether two counts say the same.
func sameDone(a, b *ArenaDone) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

// rightNow answers every question right, in the second.
func rightNow(m arenaMatch) (int, float64) { return m.Ask.Right, 1 }

// arenaRow is a player's row: their опит and matches.
func (w *world) arenaRow(user int64) (exp, games int) {
	w.t.Helper()
	if err := w.db.Read.QueryRow(`SELECT exp, games FROM arena_players WHERE user_id = ?`, user).Scan(&exp, &games); err != nil {
		w.t.Fatal(err)
	}
	return exp, games
}

// arenaSet gives a player опит, matches, and a last match on the day `daysAgo` before today.
func (w *world) arenaSet(user int64, exp, games, daysAgo int) {
	w.t.Helper()
	if err := w.db.Tx(w.t.Context(), func(tx *sql.Tx) error { return w.g.arenaJoin(tx, user) }); err != nil {
		w.t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`UPDATE arena_players SET exp = ?, games = ?, last_day = ?, reached = ? WHERE user_id = ?`,
		exp, games, bgDay(w.clock.now())-daysAgo, user, user); err != nil {
		w.t.Fatal(err)
	}
}

func TestArenaPoints(t *testing.T) {
	for at, want := range map[float64]int{0: 200, 15: 100, 7.5: 150, 3.41: 177, 14.99: 100, 16: 100, 0.005: 200} {
		if got := arenaPoints(at); got != want {
			t.Errorf("a right answer at %v s: %d points, want %d", at, got, want)
		}
	}
}

// The standing: points, then less time over the round's right answers, then the seat.
func TestArenaStanding(t *testing.T) {
	m := arenaMatch{Seats: []arenaSeat{
		{Score: 300, Time: 9}, {Score: 300, Time: 8.5}, {Score: 400, Time: 20}, {Score: 300, Time: 8.5}, {Score: 0},
	}}
	if got := m.standing([]int{0, 1, 2, 3, 4}); !slices.Equal(got, []int{2, 1, 3, 0, 4}) {
		t.Fatalf("standing %v", got)
	}
}

// A round's cut: those under the line go, their places counted from the bottom of those still in, in the standing's
// order; the rest start again from nought. After round 3, the final's two, the player first.
func TestArenaCut(t *testing.T) {
	m := arenaMatch{Seats: make([]arenaSeat, ArenaSeats)}
	for i := range m.Seats {
		m.Seats[i].Score = 100 * i // the last seat first
	}
	m.Seats[10].You = true
	cut, placed := m.cut()
	if len(cut) != 8 || placed {
		t.Fatalf("round 1's cut: %v, the player placed %v", cut, placed)
	}
	for n, c := range cut {
		if c.Seat != 7-n || c.Place != 13+n || m.Seats[c.Seat].Out != 1 {
			t.Fatalf("round 1's cut: %v", cut)
		}
	}
	if m.Round != 1 || m.Seats[19].Score != 0 || len(m.alive()) != 12 {
		t.Fatalf("after the cut: round %d, %+v", m.Round, m.Seats[19])
	}
	// Round 2: the player last of the twelve, on time against seat 8 with the same points.
	for _, i := range m.alive() {
		m.Seats[i].Score, m.Seats[i].Time = 100*i, 1
	}
	m.Seats[8].Score = 300
	m.Seats[10].Score, m.Seats[10].Time = 300, 2
	cut, placed = m.cut()
	if !placed || m.Seats[10].Place != 12 || m.Seats[8].Place != 11 || len(cut) != 6 {
		t.Fatalf("round 2's cut: %v, the player at %d", cut, m.Seats[10].Place)
	}
	// Round 3, the player back in (for the test): the final's two.
	m.Seats[10].Out, m.Seats[10].Place = 0, 0
	m.Seats[10].Score, m.Seats[19].Score = 200, 300
	m.cut()
	if m.Round != finalRound || !slices.Equal(m.Duel, []int{10, 19}) || m.Lead != 19 {
		t.Fatalf("the final: %v, lead %d", m.Duel, m.Lead)
	}
}

// finalMatch is a final between the player (seat 0) and seat 1, the rest out.
func finalMatch() *arenaMatch {
	m := &arenaMatch{Seats: make([]arenaSeat, ArenaSeats), Round: finalRound, Duel: []int{0, 1}, Lead: 1}
	m.Seats[0].You = true
	for i := 2; i < ArenaSeats; i++ {
		m.Seats[i].Out, m.Seats[i].Place = 1, i+1
	}
	for range 9 {
		m.Deck = append(m.Deck, arenaCard{})
	}
	return m
}

// ask puts a final's question on: the other's answer (at, right) and the player's (pick 0 right, 1 wrong; -1 none).
func (m *arenaMatch) askFinal(otherAt float64, otherRight bool, pick int, at float64) {
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}, Plans: []arenaPlan{{Seat: 1, At: otherAt, OK: otherRight}}}
	if pick >= 0 {
		m.Ask.Answered, m.Ask.Pick, m.Ask.At = true, &pick, at
	}
}

// The final: each point to the faster right answer, nobody's when neither is right; first to three wins; at the cap,
// the one ahead, or level, the less time over right answers in it, or level again, the one ahead after round 3.
func TestArenaFinal(t *testing.T) {
	m := finalMatch()
	m.askFinal(3, true, 0, 2.5)
	if r, _ := m.reveal(); r.Point == nil || *r.Point != 0 || !r.First || !slices.Equal(r.Pts, []int{1, 0}) {
		t.Fatalf("the player faster: %+v", r)
	}
	m.askFinal(2, true, 0, 2.5)
	if r, _ := m.reveal(); r.Point == nil || *r.Point != 1 || r.First {
		t.Fatalf("the other faster: %+v", r)
	}
	m.askFinal(2, false, 1, 2.5)
	if r, _ := m.reveal(); r.Point != nil || !slices.Equal(r.Pts, []int{1, 1}) {
		t.Fatalf("neither right: %+v", r)
	}
	m.askFinal(5, false, 0, 9)
	m.reveal()
	m.askFinal(5, false, 0, 9)
	if r, placed := m.reveal(); r.Winner == nil || *r.Winner != 0 || !placed || m.Seats[0].Place != 1 ||
		m.Seats[1].Place != 2 || !m.Over {
		t.Fatalf("to three: %+v", r)
	}
	if n := len(m.Turns); n != 5 || !m.Turns[0].Point || m.Turns[1].Point {
		t.Fatalf("the player's turns: %+v", m.Turns)
	}

	// The cap: nine questions, nobody's point but one each: level, the less time over right answers wins.
	m = finalMatch()
	m.askFinal(4, true, 1, 1)
	m.reveal()
	m.askFinal(4, false, 0, 3)
	m.reveal()
	for i := range 7 {
		m.askFinal(4, false, -1, 0)
		if r, _ := m.reveal(); i < 6 && r.Winner != nil {
			t.Fatalf("decided before the cap: %+v", r)
		}
	}
	if !m.Over || m.Seats[0].Place != 1 {
		t.Fatalf("at the cap: over %v, the player %d (times %v, %v)", m.Over, m.Seats[0].Place, m.Seats[0].FinalTime, m.Seats[1].FinalTime)
	}
	// Level in all: the one ahead after round 3.
	m = finalMatch()
	for range ArenaFinalMost {
		m.askFinal(4, false, -1, 0)
		m.reveal()
	}
	if !m.Over || m.Seats[1].Place != 1 || m.Seats[0].Place != 2 {
		t.Fatalf("level at the cap: %+v", m.Seats[:2])
	}
}

// The jokers, once a match each: „Двойно“ not in the final, „50 на 50“ not on a true-or-not, neither after the
// answer; „Двойно“ doubles the gain.
func TestArenaJokers(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	m := &arenaMatch{Seats: make([]arenaSeat, ArenaSeats)}
	m.Seats[0].You = true
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}, Right: 2}
	gone, err := m.half(time.Second, r)
	if err != nil || len(gone) != 2 || slices.Contains(gone, 2) {
		t.Fatalf("50 на 50: %v %v", gone, err)
	}
	if err := m.answer(time.Second, gone[0], 1, false); !errors.Is(err, ErrBadAnswer) {
		t.Fatalf("an option gone, picked: %v", err)
	}
	if err := m.answer(3*time.Second, 2, 3, true); err != nil {
		t.Fatal(err)
	}
	if again, err := m.half(time.Second, r); err != nil || !slices.Equal(again, gone) {
		t.Fatalf("50 на 50 asked again: %v %v", again, err)
	}
	if err := m.answer(3*time.Second, 2, 3, true); err != nil {
		t.Fatalf("the same answer again (a retry): %v", err)
	}
	if err := m.answer(3*time.Second, 3, 3, false); !errors.Is(err, ErrAnswered) {
		t.Fatalf("a second answer: %v", err)
	}
	out, _ := m.reveal()
	if g := out.Picks[0].Gain; g != 2*arenaPoints(3) {
		t.Fatalf("doubled: %d", g)
	}
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}}
	if err := m.answer(time.Second, 0, 1, true); !errors.Is(err, ErrJoker) {
		t.Fatalf("Двойно twice: %v", err)
	}
	if _, err := m.half(time.Second, r); !errors.Is(err, ErrJoker) {
		t.Fatalf("50 на 50 twice: %v", err)
	}
	m.Halved = false
	m.Ask = &arenaAsk{Options: []string{arenaTrue, arenaFalse}, TF: true}
	if _, err := m.half(time.Second, r); !errors.Is(err, ErrJoker) {
		t.Fatalf("50 на 50 on a true-or-not: %v", err)
	}
	f := finalMatch()
	f.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}}
	if err := f.answer(time.Second, 0, 1, true); !errors.Is(err, ErrJoker) {
		t.Fatalf("Двойно in the final: %v", err)
	}
}

// The clock is the server's: an answer is taken at the time the screen says, no later than the server's clock, no
// earlier than ArenaClamp before it; past the clock and its grace, it's no answer. A reveal waits for every answer
// still due.
func TestArenaClock(t *testing.T) {
	m := &arenaMatch{Seats: make([]arenaSeat, 2)}
	m.Seats[0].You = true
	for _, c := range []struct {
		elapsed time.Duration
		at      float64
		want    float64 // -1: none
	}{
		{10 * time.Second, 9.2, 9.2},
		{10 * time.Second, 12, 10}, // later than the server's clock
		{10 * time.Second, 9, 9},
		{10 * time.Second, 1, 8.8}, // earlier than the line allows
		{10 * time.Second, 0, 8.8}, // a script that held the question
		{10 * time.Second, -3, 10}, // nonsense: the server's
		{16 * time.Second, 14.9, 14.9},
		{16 * time.Second, 14.2, 14.8}, // a line slower than the clamp: the clamp's
		{16 * time.Second, 15.5, -1},   // after the clock, by the screen's own
		{18 * time.Second, 14, -1},     // past the grace
	} {
		m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}}
		if err := m.answer(c.elapsed, 1, c.at, false); err != nil {
			t.Fatal(err)
		}
		switch {
		case c.want < 0 && m.Ask.Pick != nil, c.want >= 0 && (m.Ask.Pick == nil || m.Ask.At != c.want):
			t.Errorf("at %v by the screen, %v by the server: %v, want %v", c.at, c.elapsed, m.Ask.At, c.want)
		}
	}

	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	id := w.arenaStart(ana)
	if _, err := w.g.ArenaRevealed(ctx, ana, id); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("a reveal before a question: %v", err)
	}
	n, err := w.g.ArenaNextQuestion(ctx, ana, id)
	if err != nil || n.Q == nil || len(n.Plans) != ArenaSeats-1 {
		t.Fatalf("the first question: %+v %v", n, err)
	}
	last := 0.0
	for _, p := range n.Plans {
		last = max(last, p.At)
	}
	// in whole milliseconds, as the server keeps a question's time: a clock left between two would make 3 s read 3,001
	w.wait(time.Duration(math.Ceil(last*1000)) * time.Millisecond)
	if _, err := w.g.ArenaRevealed(ctx, ana, id); !errors.Is(err, ErrTooEarly) {
		t.Fatalf("a reveal while the player's clock runs: %v", err)
	}
	if again, _ := w.g.ArenaNextQuestion(ctx, ana, id); again.Q.Text != n.Q.Text || !slices.Equal(again.Plans, n.Plans) {
		t.Fatalf("next again: another question, %+v", again)
	}
	w.wait(ArenaClock + Grace)
	if err := w.g.ArenaAnswer(ctx, ana, id, 0, 1, false); err != nil {
		t.Fatal(err)
	}
	r, err := w.g.ArenaRevealed(ctx, ana, id)
	if err != nil {
		t.Fatal(err)
	}
	m2 := w.arena(id)
	for _, p := range r.Picks {
		if p.Seat == m2.you() && (p.Pick != nil || p.At != nil || p.Right) {
			t.Fatalf("a late answer counted: %+v", p)
		}
	}
	if again, err := w.g.ArenaRevealed(ctx, ana, id); err != nil || !sameReveal(again, r) {
		t.Fatalf("a reveal asked again: %+v %v", again, err)
	}
	if err := w.g.ArenaAnswer(ctx, ana, id, 0, 1, false); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("an answer after the reveal: %v", err)
	}
	// The next question: the others all answer at once, the player at once: revealed at once (within the slack).
	w.g.ArenaNextQuestion(ctx, ana, id)
	w.arenaRig(id, func(m *arenaMatch) {
		for i := range m.Ask.Plans {
			m.Ask.Plans[i].At = 0.3
		}
	})
	if err := w.g.ArenaAnswer(ctx, ana, id, 0, 0.1, false); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.ArenaRevealed(ctx, ana, id); err != nil {
		t.Fatalf("everyone answered: %v", err)
	}
	// An answer that waits for the writer (another's write) is on the clock as it came, not as it was written.
	if _, err := w.g.ArenaNextQuestion(ctx, ana, id); err != nil {
		t.Fatal(err)
	}
	w.wait(3 * time.Second)
	writer, err := w.db.Write.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	waits := w.db.Write.Stats().WaitCount
	answered := make(chan error)
	go func() { answered <- w.g.ArenaAnswer(ctx, ana, id, 0, 99, false) }()
	for w.db.Write.Stats().WaitCount == waits {
		time.Sleep(time.Millisecond)
	}
	w.wait(5 * time.Second)
	writer.Close()
	if err := <-answered; err != nil {
		t.Fatal(err)
	}
	if m := w.arena(id); m.Ask.Pick == nil || m.Ask.At != 3 {
		t.Fatalf("an answer that waited: at %v", m.Ask.At)
	}
}

// A match is counted once, when the player's place is decided: out at a cut (then watching, finishing, leaving
// change nothing), the final's end, or leaving (at the last place of those still in: free before the first
// question).
func TestArenaCountedOnce(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	w.arenaSet(ana, 100, 3, 0)

	// Out at the first cut: the others all right, the player never.
	id := w.arenaStart(ana)
	w.arenaRig(id, sure(1))
	var dones []*ArenaDone
	reveals := w.arenaPlay(ana, id, func(arenaMatch) (int, float64) { return -1, 0 })
	for _, r := range reveals {
		if r.Done != nil {
			dones = append(dones, r.Done)
		}
	}
	if len(dones) != 1 || dones[0].Place != ArenaSeats || dones[0].Move != -15 || dones[0].Exp != 85 || len(reveals) < 10 {
		t.Fatalf("out at the first cut: %+v (%d questions)", dones, len(reveals))
	}
	if r := reveals[3]; r.Done == nil || len(r.Cut) != 8 {
		t.Fatalf("the cut's reveal: %+v", r)
	}
	f, err := w.g.ArenaFinish(ctx, ana, id)
	if err != nil || !sameDone(f.Done, dones[0]) {
		t.Fatalf("finish: %+v %v", f, err)
	}
	places := map[int]bool{}
	for _, p := range f.Places {
		places[p.Place] = true
	}
	if len(places) != ArenaSeats || places[0] {
		t.Fatalf("every seat's place: %v", f.Places)
	}
	if d, err := w.g.ArenaLeave(ctx, ana, id); err != nil || !sameDone(d, dones[0]) {
		t.Fatalf("leave after: %+v %v", d, err)
	}
	if exp, games := w.arenaRow(ana); exp != 85 || games != 4 {
		t.Fatalf("after one match: %d опит, %d matches", exp, games)
	}

	// Won: the others never right.
	id = w.arenaStart(ana)
	w.arenaRig(id, sure(-1))
	reveals = w.arenaPlay(ana, id, rightNow)
	last := reveals[len(reveals)-1]
	if last.Winner == nil || last.Done == nil || last.Done.Place != 1 || last.Done.Exp != 135 || len(reveals) != 13 {
		t.Fatalf("won: %+v (%d questions)", last, len(reveals))
	}
	if _, err := w.g.ArenaNextQuestion(ctx, ana, id); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.ArenaFinish(ctx, ana, id); err != nil {
		t.Fatal(err)
	}
	if exp, games := w.arenaRow(ana); exp != 135 || games != 5 {
		t.Fatalf("after the win: %d опит, %d matches", exp, games)
	}

	// Left before the first question: free, and the match is gone (said again, the same); so is one started over.
	id = w.arenaStart(ana)
	if d, err := w.g.ArenaLeave(ctx, ana, id); err != nil || d != nil {
		t.Fatalf("left in the room: %+v %v", d, err)
	}
	if d, err := w.g.ArenaLeave(ctx, ana, id); err != nil || d != nil {
		t.Fatalf("left in the room, again: %+v %v", d, err)
	}
	unplayed := w.arenaStart(ana)
	w.arenaStart(ana)
	var kept int
	if err := w.db.Read.QueryRow(`SELECT count(*) FROM arena_matches WHERE id IN (?, ?)`, id, unplayed).
		Scan(&kept); err != nil || kept != 0 {
		t.Fatalf("matches left in the room kept: %d %v", kept, err)
	}
	if _, games := w.arenaRow(ana); games != 5 {
		t.Fatalf("matches left in the room counted: %d", games)
	}
	// Left after it: the last of those still in, once; the note says it.
	id = w.arenaStart(ana)
	w.g.ArenaNextQuestion(ctx, ana, id)
	d, err := w.g.ArenaLeave(ctx, ana, id)
	if err != nil || d == nil || d.Place != ArenaSeats || d.Exp != 120 {
		t.Fatalf("left: %+v %v", d, err)
	}
	if again, _ := w.g.ArenaLeave(ctx, ana, id); !sameDone(again, d) {
		t.Fatalf("left twice: %+v", again)
	}
	if _, err := w.g.ArenaNextQuestion(ctx, ana, id); !errors.Is(err, ErrMatchOver) {
		t.Fatalf("next after leaving: %v", err)
	}
	front, err := w.g.ArenaFrontOf(ctx, ana)
	if err != nil || front.Me.Note == nil || *front.Me.Note != "Напусна мача: 20‑о място, −15 опит" || front.Me.Games != 6 {
		t.Fatalf("the front page after leaving: %+v %v", front.Me, err)
	}
	// A match left open: counted as left when the player next opens the Арена; a new one says nothing of it.
	id = w.arenaStart(ana)
	if f, _ := w.g.ArenaFrontOf(ctx, ana); f.Me.Note != nil {
		t.Fatalf("a new match: the note still said: %v", *f.Me.Note)
	}
	w.g.ArenaNextQuestion(ctx, ana, id)
	w.wait(time.Minute)
	if f, _ := w.g.ArenaFrontOf(ctx, ana); f.Me.Games != 6 || f.Online != 1 {
		t.Fatalf("a match a minute old: %+v, online %d", f.Me, f.Online)
	}
	w.wait(ArenaIdle)
	f2, err := w.g.ArenaFrontOf(ctx, ana)
	if err != nil || f2.Me.Games != 7 || f2.Me.Note == nil || f2.Online != 0 {
		t.Fatalf("a match left open: %+v %v", f2.Me, err)
	}
	// Left by its page after it was closed: what it was counted with, so that the page can say what it cost.
	if d, err := w.g.ArenaLeave(ctx, ana, id); err != nil || d == nil || !sameDone(d, w.arena(id).Done) || d.Place != ArenaSeats {
		t.Fatalf("leaving a match closed: %+v %v", d, err)
	}
	// Started while one is open: the open one is counted as left.
	id = w.arenaStart(ana)
	w.g.ArenaNextQuestion(ctx, ana, id)
	w.arenaStart(ana)
	if _, games := w.arenaRow(ana); games != 8 {
		t.Fatalf("a match started over an open one: %d matches", games)
	}
	if err := w.g.ArenaAnswer(ctx, ana, id, 0, 1, false); !errors.Is(err, ErrMatchOver) {
		t.Fatalf("an answer to the match left: %v", err)
	}
	// The numbers: a line point for each match, and the places, the latest first.
	front, _ = w.g.ArenaFrontOf(ctx, ana)
	if len(front.Stats.Log) != 5 || front.Stats.Places[0] != ArenaSeats || front.Stats.Places[3] != 1 ||
		front.Stats.Log[1].Place != 1 || front.Stats.Log[1].Rank == nil || front.Stats.Reached != [3]int{1, 1, 1} {
		t.Fatalf("the numbers: %+v", front.Stats)
	}
	if front.Stats.Answers != 17 || front.Stats.Right != 13 || front.Stats.Firsts != 13 || front.Stats.Cats == nil {
		t.Fatalf("the answers counted: %+v", front.Stats.ArenaNumbers)
	}
}

// Time away: the two days after a match's day cost nothing, each after it 2 % (one at least); applied to everyone as
// the day turns, so a player who looks and one who doesn't rank the same, and the one who looks is told.
func TestArenaFall(t *testing.T) {
	if left, lost := fallOf(1000, 1); left != 980 || lost != 20 {
		t.Fatalf("a day: %d, %d", left, lost)
	}
	if left, lost := fallOf(30, 3); left != 27 || lost != 3 {
		t.Fatalf("a little: %d, %d", left, lost)
	}
	if left, _ := fallOf(2, 5); left != 0 {
		t.Fatalf("never under nought: %d", left)
	}
	w := setup(t)
	ctx := t.Context()
	ana, bo, viewer := w.user(), w.user(), w.user()
	w.arenaSet(ana, 1000, 5, 0)
	w.arenaSet(bo, 1000, 5, 0)
	w.arenaSet(viewer, 990, 5, 0)
	w.wait(2 * 24 * time.Hour)
	if f, _ := w.g.ArenaFrontOf(ctx, ana); f.Me.Exp != 1000 || f.Me.Away != nil {
		t.Fatalf("two days away: %+v", f.Me)
	}
	w.wait(8 * 24 * time.Hour) // ten days: eight fell
	want, lost := fallOf(1000, 8)
	f, err := w.g.ArenaFrontOf(ctx, ana)
	if err != nil || f.Me.Exp != want || f.Me.Away == nil || *f.Me.Away != [2]int{10, lost} {
		t.Fatalf("ten days away: %+v %v", f.Me, err)
	}
	if exp, _ := w.arenaRow(bo); exp != want {
		t.Fatalf("one who didn't look: %d, want %d", exp, want)
	}
	b, err := w.g.ArenaBoardOf(ctx, viewer)
	if err != nil || b.Top[0].Place != 1 || b.Top[1].Place != 1 || b.Top[0].Exp != want || b.Me.Place != 3 {
		t.Fatalf("the board: %+v %v", b, err)
	}
	if n := len(f.Stats.Log); n != 1 || f.Stats.Log[0].Place != 0 || f.Stats.Log[0].D != -lost {
		t.Fatalf("the line: %+v", f.Stats.Log)
	}
	// Another day: the same point of the line moves on.
	w.wait(24 * time.Hour)
	f, _ = w.g.ArenaFrontOf(ctx, ana)
	if n := len(f.Stats.Log); n != 1 || f.Stats.Log[0].Exp != f.Me.Exp || *f.Me.Away != [2]int{11, 1000 - f.Me.Exp} {
		t.Fatalf("a day more: %+v, %v", f.Stats.Log, *f.Me.Away)
	}
	// A match stops it, and the front page says nothing of it.
	w.arenaWatch(ana, w.arenaStart(ana))
	if f, _ := w.g.ArenaFrontOf(ctx, ana); f.Me.Away != nil {
		t.Fatalf("after a match: %+v", f.Me)
	}
}

// A place in Bulgaria: one after everyone with more опит, of those who have played; none before a match. The board:
// the ten, the player's place with two either side, what passes the one above, what a win would give.
func TestArenaBoard(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	var ids []int64
	for i := range 16 {
		u := w.user()
		ids = append(ids, u)
		w.arenaSet(u, 1000-50*i, 1, 0)
	}
	w.arenaSet(ids[15], 900, 1, 0) // level with the third
	newcomer := w.user()
	f, err := w.g.ArenaFrontOf(ctx, newcomer)
	if err != nil || f.Me.Place != nil || f.Me.Players != 16 {
		t.Fatalf("a newcomer: %+v %v", f.Me, err)
	}
	b, err := w.g.ArenaBoardOf(ctx, newcomer)
	if err != nil || b.Me != nil || len(b.Around) != 0 || b.Win == nil || *b.Win != 17 {
		t.Fatalf("a newcomer's board: %+v %v", b, err)
	}
	if f, _ := w.g.ArenaFrontOf(ctx, ids[15]); f.Me.Place == nil || *f.Me.Place != 3 {
		t.Fatalf("level with the third: %+v", f.Me)
	}
	b, err = w.g.ArenaBoardOf(ctx, ids[12])
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Top) != 10 || b.Top[2].Place != 3 || b.Top[3].Place != 3 || b.Top[3].Exp != 900 || b.Top[4].Place != 5 {
		t.Fatalf("the top: %+v", b.Top)
	}
	if b.Me == nil || b.Me.Place != 14 || b.Me.Exp != 400 || len(b.Around) != 5 || !b.Around[2].You ||
		b.Around[0].Place != 12 || b.Around[4].Place != 16 || *b.Up != 51 || *b.UpTo != 13 || *b.Win != 13 {
		t.Fatalf("the player's: %+v, around %+v, up %v to %v, win %v", b.Me, b.Around, *b.Up, *b.UpTo, *b.Win)
	}
	// Up past a place shared (fifth, under two third): the third, not the fourth.
	if b, _ := w.g.ArenaBoardOf(ctx, ids[3]); b.Up == nil || *b.Up != 51 || b.UpTo == nil || *b.UpTo != 3 {
		t.Fatalf("up past the shared third: both said %v, %+v", b.Up != nil && b.UpTo != nil, b)
	}
	b, _ = w.g.ArenaBoardOf(ctx, ids[0])
	if len(b.Around) != 0 || b.Up != nil || b.Win != nil || !b.Top[0].You {
		t.Fatalf("the first: %+v", b)
	}
	// Friends: those who have played, and the player.
	w.befriend(ids[12], ids[1])
	w.befriend(ids[12], newcomer)
	b, _ = w.g.ArenaBoardOf(ctx, ids[12])
	if len(b.Friends) != 2 || b.Friends[0].Exp != 950 || !b.Friends[1].You {
		t.Fatalf("friends: %+v", b.Friends)
	}
}

// Every player in the Арена has a face nobody else has: the lowest free as they come, another free one if they ask.
func TestArenaFaces(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	face := func(u int64) int {
		f, err := w.g.ArenaFrontOf(ctx, u)
		if err != nil {
			t.Fatal(err)
		}
		return f.Me.Face
	}
	a, b, c, d := w.user(), w.user(), w.user(), w.user()
	if face(a) != 0 || face(b) != 1 || face(c) != 2 {
		t.Fatal("the first faces")
	}
	if err := w.g.ArenaSetFace(ctx, b, 5); err != nil || face(b) != 5 {
		t.Fatalf("another face: %v", err)
	}
	if face(d) != 1 {
		t.Fatalf("the lowest free: %d", face(d))
	}
	if err := w.g.ArenaSetFace(ctx, a, 5); !errors.Is(err, ErrFaceTaken) {
		t.Fatalf("a face someone has: %v", err)
	}
	if err := w.g.ArenaSetFace(ctx, a, FaceCount); !errors.Is(err, ErrNoFace) {
		t.Fatalf("no such face: %v", err)
	}
	if err := w.g.ArenaSetFace(ctx, a, 0); err != nil {
		t.Fatalf("one's own face again: %v", err)
	}
	// Opened again, with nothing to write (a face, no match left open), the front page waits on no write.
	writer, err := w.db.Write.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	busy, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	if _, err := w.g.ArenaFrontOf(busy, a); err != nil {
		t.Fatalf("the front page, the writer busy: %v", err)
	}
}

// The seats: those the front page showed first (people's names only, none twice), then the player, then people to 14–17,
// then nicknames; twenty, no two alike, near the player's опит.
func TestArenaSeats(t *testing.T) {
	var exps, edges []float64
	defer func() {
		// The опит shown says nothing of how a seat plays: no more than chance ties the two (the mockup's, about 0,8).
		if c := correlation(exps, edges); math.Abs(c) > 0.2 {
			t.Errorf("a seat's edge goes with the опит it shows: %.2f", c)
		}
	}()
	for seed := range uint64(50) {
		r := rand.New(rand.NewPCG(seed, 7))
		seats := arenaSeatsFor("Мария", 500, []string{"Деси", "Енигма", "Деси", "Мария", "Ники"}, r)
		if len(seats) != ArenaSeats || seats[0].Name != "Деси" || seats[1].Name != "Ники" || !seats[2].You {
			t.Fatalf("seats: %+v", seats[:3])
		}
		names := map[string]bool{}
		people := 0
		for _, s := range seats {
			if names[s.Name] {
				t.Fatalf("%s twice", s.Name)
			}
			names[s.Name] = true
			if !s.You && slices.Contains(arenaNames, s.Name) {
				people++
			}
			if s.Exp < 350 || s.Exp > 650 || !s.You && (s.Edge < -0.12 || s.Edge > 0.12 || s.WPS < 3 || s.WPS > 4.4) {
				t.Fatalf("a seat: %+v", s)
			}
			if !s.You {
				exps, edges = append(exps, float64(s.Exp)), append(edges, s.Edge)
			}
		}
		if people < 14 || people > 17 {
			t.Fatalf("%d people", people)
		}
		for i, s := range seats[3:] {
			if slices.Contains(arenaNicks, s.Name) && i+3 < len(seats)-1 && slices.Contains(arenaNames, seats[i+4].Name) {
				t.Fatalf("a nickname before people: %v", seats)
			}
		}
	}
}

// A note on leaving says the place and the опит as the mockup did.
func TestLeftNote(t *testing.T) {
	for _, c := range []struct {
		place, move int
		want        string
	}{
		{20, -15, "Напусна мача: 20‑о място, −15 опит"},
		{1, 50, "Напусна мача: 1‑во място, +50 опит"},
		{12, 1, "Напусна мача: 12‑о място, +1 опит"},
		{13, 0, "Напусна мача: 13‑о място, опитът е същият"},
		{2, 30, "Напусна мача: 2‑ро място, +30 опит"},
		{100, 0, "Напусна мача: 100‑тно място, опитът е същият"},
	} {
		if got := leftNote(c.place, c.move); got != c.want {
			t.Errorf("%d, %d: %s", c.place, c.move, got)
		}
	}
}

// A guest who signs in brings their Арена along: the row with more matches is kept, with its face, the other's face
// is free again; every match comes along. A player who goes takes it all with them.
func TestArenaMergeAndDelete(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	guest, owner := w.user(), w.user()
	w.arenaSet(owner, 300, 1, 0)
	w.arenaSet(guest, 700, 3, 0)
	w.arenaWatch(guest, w.arenaStart(guest))
	w.arenaWatch(owner, w.arenaStart(owner))
	guestExp, _ := w.arenaRow(guest)
	merge := func(from, to int64) {
		if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return w.g.Merge(tx, from, to) }); err != nil {
			t.Fatal(err)
		}
		if _, err := w.db.Write.Exec(`DELETE FROM users WHERE id = ?`, from); err != nil {
			t.Fatal(err)
		}
	}
	merge(guest, owner)
	exp, games := w.arenaRow(owner)
	if exp != guestExp || games != 4 {
		t.Fatalf("the account after the merge: %d опит, %d matches", exp, games)
	}
	var face, matches, faces int
	w.db.Read.QueryRow(`SELECT face FROM arena_players WHERE user_id = ?`, owner).Scan(&face)
	w.db.Read.QueryRow(`SELECT count(*) FROM arena_matches WHERE user_id = ?`, owner).Scan(&matches)
	w.db.Read.QueryRow(`SELECT count(*) FROM arena_players`).Scan(&faces)
	if face != 1 || matches != 2 || faces != 1 {
		t.Fatalf("face %d, %d matches, %d rows", face, matches, faces)
	}
	if f, _ := w.g.ArenaFrontOf(ctx, w.user()); f.Me.Face != 0 {
		t.Fatalf("the account's old face isn't free: %d", f.Me.Face)
	}
	// A guest with fewer matches: the account's stays.
	g2 := w.user()
	w.arenaSet(g2, 5000, 1, 0)
	merge(g2, owner)
	if exp, games := w.arenaRow(owner); exp != guestExp || games != 4 {
		t.Fatalf("a guest with fewer: %d, %d", exp, games)
	}
	// Gone: nothing of theirs is left.
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return Forget(tx, owner) }); err != nil {
		t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`DELETE FROM users WHERE id = ?`, owner); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"arena_players", "arena_log", "arena_matches", "arena_answers"} {
		var n int
		w.db.Read.QueryRow(`SELECT count(*) FROM ` + table).Scan(&n)
		if table == "arena_players" {
			n-- // the newcomer's
		}
		if n != 0 {
			t.Errorf("%s: %d rows left", table, n)
		}
	}
}

// The deck: of the Арена's kinds only (no picture), none of the days', none twice, each of its place's difficulty
// while the bank has one.
func TestArenaDeck(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	barred, err := w.g.DayQuestions(ctx)
	if err != nil {
		t.Fatal(err)
	}
	m := w.arena(w.arenaStart(ana))
	if len(m.Deck) != 10+ArenaFinalMost {
		t.Fatalf("%d cards", len(m.Deck))
	}
	seen := map[string]bool{}
	for i, c := range m.Deck {
		q, ok := w.b.Get(c.ID)
		if !ok || !arenaPlayable(q) || barred[c.ID] || seen[c.ID] {
			t.Fatalf("card %d: %s", i, c.ID)
		}
		seen[c.ID] = true
		if q.Base().Difficulty != c.D && i < 10 {
			t.Errorf("card %d: %s, wanted %s", i, q.Base().Difficulty, c.D)
		}
	}
	// A day drawn mid-match (KeepDays) with the next card in it: the card is another as it's dealt.
	id := w.arenaStart(ana)
	first := w.arena(id).Deck[0].ID
	later := w.g.Now().In(Bulgaria).AddDate(0, 0, 30).Format(time.DateOnly)
	if _, err := w.db.Write.Exec(`INSERT INTO days (day, questions) VALUES (?, ?)`, later, `[{"id":"`+first+`"}]`); err != nil {
		t.Fatal(err)
	}
	w.g.daysAhead.mu.Lock()
	w.g.daysAhead.day = "" // as a new draw leaves it, read again
	w.g.daysAhead.mu.Unlock()
	if _, err := w.g.ArenaNextQuestion(ctx, ana, id); err != nil {
		t.Fatal(err)
	}
	if m := w.arena(id); m.Ask.ID == first || m.Deck[0].ID != m.Ask.ID {
		t.Fatalf("a card drawn for a day since: served %s (was %s)", m.Ask.ID, first)
	}
}

// A question the Арена served a player is met: right in a day's issue later, it's grey, as it comes and by the whole
// rule (a rewrite, as a merge does), and the rest of the issue is ink as ever.
func TestArenaMeetingIsNotInk(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	s, err := w.g.StartDay(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	picks := w.picks(s.ID)
	res, err := w.db.Write.Exec(`INSERT INTO arena_matches (user_id, created, touched, ended, state) VALUES (?, 0, 0, 0, '{}')`, ana)
	if err != nil {
		t.Fatal(err)
	}
	match, _ := res.LastInsertId()
	if _, err := w.db.Write.Exec(`INSERT INTO arena_answers (match_id, n, question_id, pick, is_right, ms, at)
		VALUES (?, 0, ?, 0, 1, 3000, 0)`, match, picks[0].ID); err != nil {
		t.Fatal(err)
	}
	w.play(ana, s.ID, repeat(w.right, Length)...)
	book := w.book(ana)
	for n, p := range picks {
		if ink, written := book[p.ID]; !written || ink != (n != 0) {
			t.Errorf("question %d (the Арена's: %v), right in its issue: written %v, ink %v", n+1, n == 0, written, ink)
		}
	}
	w.consistent(ana)
}

// A match left open counts on the day it was played, minutes after its last call (the server's minute: ArenaFall), or,
// the server down then, before the next day's falls: after a long time away, both ways the same. Last match on day 0,
// one started on day 10 and left after a question, back on day 20: days 3–10 fell before it, 13–20 after it, and 11–12
// were free.
func TestArenaLeftOpenCountsWhenPlayed(t *testing.T) {
	for _, loop := range []bool{true, false} {
		w := setup(t)
		ctx := t.Context()
		ana := w.user()
		w.arenaSet(ana, 1000, 5, 0)
		w.wait(10 * 24 * time.Hour)
		id := w.arenaStart(ana)
		if _, err := w.g.ArenaNextQuestion(ctx, ana, id); err != nil {
			t.Fatal(err)
		}
		played, day := w.clock.now(), bgDay(w.clock.now())
		w.wait(ArenaIdle + time.Minute)
		if loop {
			if err := w.g.ArenaFall(ctx); err != nil {
				t.Fatal(err)
			}
			if m := w.arena(id); m.Done == nil {
				t.Fatal("a match left open, not counted by the server's minute")
			}
		}
		w.wait(10 * 24 * time.Hour)
		f, err := w.g.ArenaFrontOf(ctx, ana)
		if err != nil {
			t.Fatal(err)
		}
		before, lostBefore := fallOf(1000, 8)
		m := w.arena(id)
		if m.Done == nil || m.Done.From != before || f.Me.Note == nil {
			t.Fatalf("loop %v: closed: %+v, counted %+v", loop, f.Me, m.Done)
		}
		after, lostAfter := fallOf(before+m.Done.Move, 8)
		if f.Me.Exp != after || f.Me.Away == nil || *f.Me.Away != [2]int{10, lostAfter} {
			t.Fatalf("loop %v: %d опит, away %v; want %d, [10 %d]", loop, f.Me.Exp, f.Me.Away, after, lostAfter)
		}
		var last, faded int
		if err := w.db.Read.QueryRow(`SELECT last_day, faded FROM arena_players WHERE user_id = ?`, ana).
			Scan(&last, &faded); err != nil || last != day || faded != 8 {
			t.Fatalf("loop %v: its day %d, faded %d (%v); want %d, 8", loop, last, faded, err, day)
		}
		log := f.Stats.Log
		if len(log) != 3 || log[0].Place != 0 || log[0].D != -lostBefore || log[1].At != played.UnixMilli() ||
			log[1].Place != ArenaSeats || log[1].D != m.Done.Move || log[2].Place != 0 || log[2].D != -lostAfter ||
			log[2].Exp != after {
			t.Fatalf("loop %v: the line: %+v", loop, log)
		}
	}
}

// correlation is Pearson's r of two series as long.
func correlation(x, y []float64) float64 {
	n := float64(len(x))
	var sx, sy, sxx, syy, sxy float64
	for i := range x {
		sx, sy, sxx, syy, sxy = sx+x[i], sy+y[i], sxx+x[i]*x[i], syy+y[i]*y[i], sxy+x[i]*y[i]
	}
	return (n*sxy - sx*sy) / math.Sqrt((n*sxx-sx*sx)*(n*syy-sy*sy))
}

// Two matches left open by one player (an account's and a guest's, merged) count in the order they were played.
func TestArenaOpenMatchesCountInOrder(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, guest := w.user(), w.user()
	w.arenaSet(ana, 500, 3, 0)
	later := w.arenaStart(guest) // the lower id, played later
	earlier := w.arenaStart(ana)
	w.g.ArenaNextQuestion(ctx, ana, earlier)
	w.wait(time.Minute)
	w.g.ArenaNextQuestion(ctx, guest, later)
	if _, err := w.db.Write.Exec(`UPDATE arena_matches SET user_id = ? WHERE id = ?`, ana, later); err != nil {
		t.Fatal(err)
	}
	w.wait(ArenaIdle + time.Minute)
	if err := w.g.ArenaFall(ctx); err != nil {
		t.Fatal(err)
	}
	first, second := w.arena(earlier).Done, w.arena(later).Done
	if first == nil || second == nil || first.From != 500 || second.From != first.Exp {
		t.Fatalf("counted %+v, then %+v", first, second)
	}
}

// The simulated seats answer as people do: after reading the question and its options at a person's pace, so never
// before a player could have read it; slower on a hard question, and right about as often as players are on it (its
// hardness as the game counts it, its label's until its answers say).
func TestArenaSeatsAnswerAsPeople(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	seats := make([]arenaSeat, 2000)
	for i := range seats {
		seats[i] = arenaOpponent("Иво", 500, r)
	}
	play := func(q arenaQ) (median, fastest, right float64) {
		var ats []float64
		ok := 0
		for i, s := range seats {
			p := arenaPlanOf(s, i, q, 4, 0, r)
			ats = append(ats, p.At)
			if p.OK {
				ok++
			}
			if p.At >= ArenaClock.Seconds() {
				t.Fatalf("an answer past the clock: %v", p.At)
			}
		}
		slices.Sort(ats)
		return ats[len(ats)/2], ats[0], float64(ok) / float64(len(seats))
	}
	// a short easy question (ten words and four one-word options): read in about four seconds
	med, fast, right := play(arenaQ{D: bank.Easy, Words: 14, Known: labelKnown[bank.Easy]})
	if med < 5 || med > 8 || fast < 3.5 || right < 0.72 || right > 0.88 {
		t.Fatalf("easy: median %.1f s, fastest %.1f s, right %.2f", med, fast, right)
	}
	t.Logf("easy, 14 words: median %.1f s, fastest %.1f s, right %.0f %%", med, fast, right*100)
	hardMed, hardFast, hardRight := play(arenaQ{D: bank.Hard, Words: 14, Known: labelKnown[bank.Hard]})
	t.Logf("hard, 14 words: median %.1f s, fastest %.1f s, right %.0f %%", hardMed, hardFast, hardRight*100)
	medMed, _, medRight := play(arenaQ{D: bank.Medium, Words: 18, Known: labelKnown[bank.Medium]})
	t.Logf("medium, 18 words: median %.1f s, right %.0f %%", medMed, medRight*100)
	tfMed, _, tfRight := play(arenaQ{D: bank.Medium, TF: true, Words: 14, Known: labelKnown[bank.Medium]})
	t.Logf("medium true-or-false, 14 words: median %.1f s, right %.0f %%", tfMed, tfRight*100)
	if hardMed <= med+1 || hardRight > 0.5 || hardRight < 0.3 {
		t.Fatalf("hard: median %.1f s (easy %.1f), right %.2f", hardMed, med, hardRight)
	}
	// a longer question takes longer to read
	if longMed, _, _ := play(arenaQ{D: bank.Easy, Words: 30, Known: labelKnown[bank.Easy]}); longMed < med+3 {
		t.Fatalf("thirty words: median %.1f s, fourteen: %.1f s", longMed, med)
	}
	// a question lasts till the last of the nineteen answers: for a usual one, well before the clock
	last := func(q arenaQ) float64 {
		var lasts []float64
		for range 400 {
			slow := 0.0
			for i := range 19 {
				slow = max(slow, arenaPlanOf(seats[r.IntN(len(seats))], i, q, 4, 0, r).At)
			}
			lasts = append(lasts, slow)
		}
		slices.Sort(lasts)
		return lasts[len(lasts)/2]
	}
	easyLast, hardLast := last(arenaQ{D: bank.Easy, Words: 14, Known: labelKnown[bank.Easy]}),
		last(arenaQ{D: bank.Hard, Words: 18, Known: labelKnown[bank.Hard]})
	t.Logf("the last of nineteen: easy, 14 words, %.1f s; hard, 18 words, %.1f s", easyLast, hardLast)
	if easyLast > 11 || hardLast > 13.5 {
		t.Fatalf("the last of nineteen: easy %.1f s, hard %.1f s", easyLast, hardLast)
	}
	// what players did with the question counts over its label
	if _, _, known := play(arenaQ{D: bank.Easy, Words: 14, Known: 0.07}); known > 0.4 {
		t.Fatalf("an easy-labelled question three in ten get right: %.2f right", known)
	}
}
