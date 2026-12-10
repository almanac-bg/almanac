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

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/bank"
)

// arenaJoin takes a player into the room gathering (or opens one), and says it.
func (w *world) arenaJoin(user int64) ArenaRoom {
	w.t.Helper()
	r, err := w.g.ArenaStart(w.t.Context(), user, nil, nil)
	if err != nil {
		w.t.Fatal(err)
	}
	return r
}

// arenaStart starts a match for a player alone, at once („Почни веднага“), and says its id (theirs).
func (w *world) arenaStart(user int64) int64 {
	w.t.Helper()
	r := w.arenaJoin(user)
	if _, err := w.g.ArenaStartNow(w.t.Context(), user, r.ID); err != nil {
		w.t.Fatal(err)
	}
	return r.ID
}

// roomOf is the room of a person's match (id: theirs).
func (w *world) roomOf(id int64) int64 {
	w.t.Helper()
	var room int64
	if err := w.db.Read.QueryRow(`SELECT room_id FROM arena_matches WHERE id = ?`, id).Scan(&room); err != nil {
		w.t.Fatal(err)
	}
	return room
}

// arena is a match as it stands, by a person's id of it.
func (w *world) arena(id int64) arenaMatch {
	w.t.Helper()
	var state string
	if err := w.db.Read.QueryRow(`SELECT state FROM arena_rooms WHERE id = ?`, w.roomOf(id)).Scan(&state); err != nil {
		w.t.Fatal(err)
	}
	var m arenaMatch
	if err := json.Unmarshal([]byte(state), &m); err != nil {
		w.t.Fatal(err)
	}
	return m
}

// arenaN is the number of the question a match is on.
func (w *world) arenaN(id int64) int {
	w.t.Helper()
	m := w.arena(id)
	return m.N
}

// part is a person's part of a match.
func (w *world) part(id int64) arenaPart {
	w.t.Helper()
	var state string
	if err := w.db.Read.QueryRow(`SELECT state FROM arena_matches WHERE id = ?`, id).Scan(&state); err != nil {
		w.t.Fatal(err)
	}
	var p arenaPart
	if err := json.Unmarshal([]byte(state), &p); err != nil {
		w.t.Fatal(err)
	}
	return p
}

// samePlan is whether two plans sent say the same.
func samePlan(a, b ArenaPlan) bool {
	return a.Seat == b.Seat && (a.At == nil) == (b.At == nil) && (a.At == nil || *a.At == *b.At)
}

// arenaRig changes a match as it stands (what the others know, say).
func (w *world) arenaRig(id int64, change func(*arenaMatch)) {
	w.t.Helper()
	m := w.arena(id)
	change(&m)
	state, _ := json.Marshal(m)
	if _, err := w.db.Write.Exec(`UPDATE arena_rooms SET state = ? WHERE id = ?`, string(state), w.roomOf(id)); err != nil {
		w.t.Fatal(err)
	}
}

// sure makes every simulated seat of a match answer every question right (an edge of 1), or every one wrong (-1).
func sure(edge float64) func(*arenaMatch) {
	return func(m *arenaMatch) {
		for i := range m.Seats {
			if m.Seats[i].Match == 0 {
				m.Seats[i].Theta = edge * arenaSure
			}
		}
	}
}

// arenaPlay plays a match to its end for its one person: each question they're in for, answered by answer (its pick,
// or -1 for none, and when) after the clock has run past every answer; the reveals said, in order.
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
		w.wait(10 * time.Second) // past most others' answers (those who guess may come up to 14.6 s)
		if m := w.arena(id); m.Seats[m.seatOf(id)].Out == 0 {
			if pick, at := answer(m); pick >= 0 {
				if err := w.g.ArenaAnswer(ctx, user, id, w.arenaN(id), pick, at, false); err != nil {
					w.t.Fatal(err)
				}
			}
		}
		w.wait(7 * time.Second) // past the clock and ArenaClamp
		r, err := w.g.ArenaRevealed(ctx, user, id, w.arenaN(id))
		if err != nil {
			w.t.Fatal(err)
		}
		out = append(out, r)
	}
	w.t.Fatal("a match of more than 40 questions")
	return nil
}

// arenaQuestion plays a question of a match for the people given (users, and their ids of it): each asks for it (the
// first waiting for the rest), a second in each still in answers by answer (k: which of them; its pick, or -1 for
// none, and when), the clock runs out, and each asks for the reveal, said by person. Over: the match had ended.
func (w *world) arenaQuestion(users, ids []int64, answer func(m arenaMatch, k int) (int, float64)) ([]ArenaReveal, bool) {
	w.t.Helper()
	ctx := w.t.Context()
	waiting := make([]int, len(users))
	for k := range waiting {
		waiting[k] = k
	}
	for tries := 0; len(waiting) > 0; tries++ {
		if tries > 2 {
			w.t.Fatal("next: still waiting, everyone asked")
		}
		var again []int
		for _, k := range waiting {
			n, err := w.g.ArenaNextQuestion(ctx, users[k], ids[k])
			if err != nil {
				w.t.Fatal(err)
			}
			if n.Over {
				return nil, true
			}
			if n.Wait > 0 {
				again = append(again, k)
			}
		}
		waiting = again
	}
	w.wait(time.Second)
	m := w.arena(ids[0])
	for k := range users {
		if m.Seats[m.seatOf(ids[k])].Out != 0 {
			continue
		}
		if pick, at := answer(m, k); pick >= 0 {
			if err := w.g.ArenaAnswer(ctx, users[k], ids[k], w.arenaN(ids[k]), pick, at, false); err != nil {
				w.t.Fatal(err)
			}
		}
	}
	w.wait(ArenaClock + ArenaClamp)
	var out []ArenaReveal
	for k := range users {
		r, err := w.g.ArenaRevealed(ctx, users[k], ids[k], w.arenaN(ids[k]))
		if err != nil {
			w.t.Fatal(err)
		}
		out = append(out, r)
	}
	return out, false
}

// arenaTogether takes people into one room and starts it, as its moment comes: their ids of it.
func (w *world) arenaTogether(users ...int64) []int64 {
	w.t.Helper()
	var ids []int64
	room := int64(0)
	for _, u := range users {
		r := w.arenaJoin(u)
		if room != 0 && w.roomOf(r.ID) != room {
			w.t.Fatal("not in one room")
		}
		room = w.roomOf(r.ID)
		ids = append(ids, r.ID)
	}
	w.wait(ArenaGatherMost)
	if r, err := w.g.ArenaRoomOf(w.t.Context(), users[0], ids[0]); err != nil || !r.Started {
		w.t.Fatalf("the room, its moment come: %+v %v", r, err)
	}
	return ids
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
	if _, err := w.db.Write.Exec(`UPDATE arena_players SET exp = ?1, rating = ?1, games = ?2, last_day = ?3, reached = ?4 WHERE user_id = ?5`,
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
// order; the rest start the next round from nought. After round 3, the final's two, the one ahead first.
func TestArenaCut(t *testing.T) {
	m := arenaMatch{Seats: make([]arenaSeat, ArenaSeats)}
	for i := range m.Seats {
		m.Seats[i].Score = 100 * i // the last seat first
	}
	cut := m.cut()
	if len(cut) != 8 {
		t.Fatalf("round 1's cut: %v", cut)
	}
	for n, c := range cut {
		if c.Seat != 7-n || c.Place != 13+n || m.Seats[c.Seat].Out != 1 {
			t.Fatalf("round 1's cut: %v", cut)
		}
	}
	if m.Round != 1 || m.Seats[19].Score != 0 || len(m.alive()) != 12 {
		t.Fatalf("after the cut: round %d, %+v", m.Round, m.Seats[19])
	}
	// Round 2: seat 10 last of the twelve, on time against seat 8 with the same points.
	for _, i := range m.alive() {
		m.Seats[i].Score, m.Seats[i].Time = 100*i, 1
	}
	m.Seats[8].Score = 300
	m.Seats[10].Score, m.Seats[10].Time = 300, 2
	cut = m.cut()
	if m.Seats[10].Place != 12 || m.Seats[8].Place != 11 || len(cut) != 6 {
		t.Fatalf("round 2's cut: %v, seat 10 at %d", cut, m.Seats[10].Place)
	}
	// Round 3, seat 10 back in (for the test): the final's two, the one ahead first.
	m.Seats[10].Out, m.Seats[10].Place = 0, 0
	m.Seats[10].Score, m.Seats[19].Score = 200, 300
	m.cut()
	if m.Round != finalRound || !slices.Equal(m.Duel, []int{19, 10}) || m.Lead != 19 {
		t.Fatalf("the final: %v, lead %d", m.Duel, m.Lead)
	}
}

// finalMatch is a final between a person (seat 0) and seat 1, the one ahead after round 3, the rest out.
func finalMatch() *arenaMatch {
	m := &arenaMatch{Seats: make([]arenaSeat, ArenaSeats), Round: finalRound, Duel: []int{1, 0}, Lead: 1}
	m.Seats[0].Match = 1
	for i := 2; i < ArenaSeats; i++ {
		m.Seats[i].Out, m.Seats[i].Place = 1, i+1
	}
	for range 9 {
		m.Deck = append(m.Deck, arenaCard{})
	}
	return m
}

// askFinal puts a final's question on: the other's answer (at, right) and the person's (pick 0 right, 1 wrong; -1
// none).
func (m *arenaMatch) askFinal(otherAt float64, otherRight bool, pick int, at float64) {
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}, Plans: []arenaPlan{{Seat: 1, At: otherAt, OK: otherRight}}}
	if pick >= 0 {
		m.Ask.Answers = map[int]*arenaAnswer{0: {Answered: true, Pick: &pick, At: at}}
	}
}

// The final: each point to the faster right answer, nobody's when neither is right; first to three wins; at the cap,
// the one ahead, or level, the less time over right answers in it, or level again, the one ahead after round 3. Each
// of the two sees themselves first.
func TestArenaFinal(t *testing.T) {
	m := finalMatch()
	part := &arenaPart{}
	parts := map[int]*arenaPart{0: part}
	reveal := func() (ArenaReveal, bool) {
		s := m.reveal(parts)
		return s.view(0, part), slices.Contains(s.Placed, 0)
	}
	m.askFinal(3, true, 0, 2.5)
	if r, _ := reveal(); r.Point == nil || *r.Point != 0 || !r.First || !slices.Equal(r.Pts, []int{1, 0}) ||
		!slices.Equal(r.Duel, []int{0, 1}) {
		t.Fatalf("the person faster: %+v", r)
	}
	m.askFinal(2, true, 0, 2.5)
	if r, _ := reveal(); r.Point == nil || *r.Point != 1 || r.First {
		t.Fatalf("the other faster: %+v", r)
	}
	m.askFinal(2, false, 1, 2.5)
	if r, _ := reveal(); r.Point != nil || !slices.Equal(r.Pts, []int{1, 1}) {
		t.Fatalf("neither right: %+v", r)
	}
	m.askFinal(5, false, 0, 9)
	reveal()
	m.askFinal(5, false, 0, 9)
	s := m.reveal(parts)
	if r := s.view(1, nil); !slices.Equal(r.Duel, []int{1, 0}) || !slices.Equal(r.Pts, []int{1, 3}) {
		t.Fatalf("as the other sees it: %+v", r)
	}
	if r := s.view(0, part); r.Winner == nil || *r.Winner != 0 || !slices.Contains(s.Placed, 0) ||
		!slices.Contains(s.Placed, 1) || m.Seats[0].Place != 1 || m.Seats[1].Place != 2 || !m.Over {
		t.Fatalf("to three: %+v", r)
	}
	if n := len(part.Turns); n != 5 || !part.Turns[0].Point || part.Turns[1].Point {
		t.Fatalf("the person's turns: %+v", part.Turns)
	}

	// The cap: nine questions, nobody's point but one each: level, the less time over right answers wins.
	m = finalMatch()
	m.askFinal(4, true, 1, 1)
	m.reveal(parts)
	m.askFinal(4, false, 0, 3)
	m.reveal(parts)
	for i := range 7 {
		m.askFinal(4, false, -1, 0)
		if r := m.reveal(parts); i < 6 && r.Winner != nil {
			t.Fatalf("decided before the cap: %+v", r)
		}
	}
	if !m.Over || m.Seats[0].Place != 1 {
		t.Fatalf("at the cap: over %v, the person %d (times %v, %v)", m.Over, m.Seats[0].Place, m.Seats[0].FinalTime, m.Seats[1].FinalTime)
	}
	// Level in all: the one ahead after round 3.
	m = finalMatch()
	for range ArenaFinalMost {
		m.askFinal(4, false, -1, 0)
		m.reveal(parts)
	}
	if !m.Over || m.Seats[1].Place != 1 || m.Seats[0].Place != 2 {
		t.Fatalf("level at the cap: %+v", m.Seats[:2])
	}
	// One of the two gone during a question: the other wins as it's revealed, the one who left said as left.
	m = finalMatch()
	m.askFinal(4, true, -1, 0)
	if place, placed := m.leave(0); place != 2 || placed != nil || m.Over {
		t.Fatalf("left the final: place %d, %v, over %v", place, placed, m.Over)
	}
	if r := m.reveal(nil); r.Winner == nil || *r.Winner != 1 || !m.Over || m.Seats[1].Place != 1 ||
		!slices.Equal(r.Placed, []int{1}) || !slices.Equal(r.Left, []ArenaOut{{Seat: 0, Place: 2}}) {
		t.Fatalf("the other, left alone in the final: %+v", r)
	}
	// Between questions: at once.
	m = finalMatch()
	m.askFinal(4, true, -1, 0)
	m.reveal(nil)
	if place, placed := m.leave(0); place != 2 || !slices.Equal(placed, []int{1}) || !m.Over || m.Seats[1].Place != 1 {
		t.Fatalf("left the final between questions: place %d, %v, over %v", place, placed, m.Over)
	}
	// Both, during a question: one first, one second, the match over with its reveal.
	m = finalMatch()
	m.Seats[1].Match = 2
	m.askFinal(4, true, -1, 0)
	m.leave(1)
	m.leave(0)
	if r := m.reveal(nil); !m.Over || r.Winner != nil || len(r.Left) != 2 {
		t.Fatalf("both left: %+v", r)
	}
	if places := m.places(); places[0].Place == places[1].Place {
		t.Fatalf("both left: places %v", places)
	}
}

// A match with one seat or none left in ends: at a cut, at a reveal, or as the last but one leaves between questions;
// the one left in first. No final of one.
func TestArenaLastOneIn(t *testing.T) {
	m := &arenaMatch{Seats: make([]arenaSeat, ArenaSeats), Round: 2, K: 2}
	for i := range m.Seats {
		m.Seats[i].Match = int64(i + 1)
	}
	for i := 1; i < ArenaSeats; i++ {
		m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}}
		if i < ArenaSeats-1 {
			m.Ask.Revealed = true
		}
		m.leave(i)
	}
	if m.Over {
		t.Fatal("over with a question open")
	}
	r := m.reveal(nil)
	if !m.Over || r.Winner == nil || *r.Winner != 0 || m.Seats[0].Place != 1 || len(r.Left) != ArenaSeats-1 {
		t.Fatalf("the last one in: %+v", r)
	}
	seen := map[int]bool{}
	for _, p := range m.places() {
		if seen[p.Place] {
			t.Fatalf("two at place %d: %v", p.Place, m.places())
		}
		seen[p.Place] = true
	}
	// A cut with one in: no final, the match over.
	m = &arenaMatch{Seats: make([]arenaSeat, ArenaSeats), Round: 2, K: 2}
	for i := 1; i < ArenaSeats; i++ {
		m.Seats[i].Out, m.Seats[i].Place = 1, i+1
	}
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}}
	if r := m.reveal(nil); !m.Over || r.Winner == nil || *r.Winner != 0 || len(m.Duel) != 1 {
		t.Fatalf("a cut with one in: %+v, duel %v", r, m.Duel)
	}
}

// The jokers, once a match each, each person's own, and one a question: „Двойно“ not in the final, „50 на 50“ not on
// a true-or-not, neither after the answer; „Двойно“ doubles the gain.
func TestArenaJokers(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	m := &arenaMatch{Seats: make([]arenaSeat, ArenaSeats)}
	m.Seats[0].Match, m.Seats[1].Match = 1, 2
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}, Right: 2}
	gone, err := m.half(0, time.Second, r)
	if err != nil || len(gone) != 2 || slices.Contains(gone, 2) {
		t.Fatalf("50 на 50: %v %v", gone, err)
	}
	if err := m.answer(0, time.Second, gone[0], 1, false); !errors.Is(err, ErrBadAnswer) {
		t.Fatalf("an option gone, picked: %v", err)
	}
	if err := m.answer(0, 3*time.Second, 2, 3, true); !errors.Is(err, ErrJoker) {
		t.Fatalf("Двойно on a question 50 на 50 took two off (one joker a question): %v", err)
	}
	if err := m.answer(0, 3*time.Second, 2, 3, false); err != nil {
		t.Fatal(err)
	}
	if again, err := m.half(0, time.Second, r); err != nil || !slices.Equal(again, gone) {
		t.Fatalf("50 на 50 asked again: %v %v", again, err)
	}
	if err := m.answer(0, 3*time.Second, 2, 3, false); err != nil {
		t.Fatalf("the same answer again (a retry): %v", err)
	}
	if err := m.answer(0, 3*time.Second, 3, 3, false); !errors.Is(err, ErrAnswered) {
		t.Fatalf("a second answer: %v", err)
	}
	if err := m.answer(1, 3*time.Second, 2, 3, false); err != nil {
		t.Fatalf("the other person's answer: %v", err)
	}
	if m.reveal(nil).Picks[0].Gain != arenaPoints(3) {
		t.Fatal("a right answer with 50 на 50: not its points")
	}
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}, Right: 2}
	if err := m.answer(0, 3*time.Second, 2, 3, true); err != nil {
		t.Fatalf("Двойно on the next question: %v", err)
	}
	if err := m.answer(1, 3*time.Second, 2, 3, false); err != nil {
		t.Fatalf("the other person's answer: %v", err)
	}
	out := m.reveal(nil)
	if g := out.Picks[0].Gain; g != 2*arenaPoints(3) || out.Picks[1].Gain != arenaPoints(3) {
		t.Fatalf("doubled: %d, the other's %d", g, out.Picks[1].Gain)
	}
	m.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}}
	if err := m.answer(0, time.Second, 0, 1, true); !errors.Is(err, ErrJoker) {
		t.Fatalf("Двойно twice: %v", err)
	}
	if _, err := m.half(0, time.Second, r); !errors.Is(err, ErrJoker) {
		t.Fatalf("50 на 50 twice: %v", err)
	}
	if _, err := m.half(1, time.Second, r); err != nil {
		t.Fatalf("50 на 50, the other person's first: %v", err)
	}
	m.Seats[0].Halved = false
	m.Ask = &arenaAsk{Options: []string{arenaTrue, arenaFalse}, TF: true}
	if _, err := m.half(0, time.Second, r); !errors.Is(err, ErrJoker) {
		t.Fatalf("50 на 50 on a true-or-not: %v", err)
	}
	f := finalMatch()
	f.Ask = &arenaAsk{Options: []string{"а", "б", "в", "г"}}
	if err := f.answer(0, time.Second, 0, 1, true); !errors.Is(err, ErrJoker) {
		t.Fatalf("Двойно in the final: %v", err)
	}
}

// The clock is the server's: an answer is taken at the time the screen says, no later than the server's clock, no
// earlier than ArenaClamp before it; past the clock and its grace, it's no answer. A reveal waits for every answer
// still due.
func TestArenaClock(t *testing.T) {
	m := &arenaMatch{Seats: make([]arenaSeat, 2)}
	m.Seats[0].Match = 1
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
		if err := m.answer(0, c.elapsed, 1, c.at, false); err != nil {
			t.Fatal(err)
		}
		a := m.Ask.Answers[0]
		switch {
		case c.want < 0 && a.Pick != nil, c.want >= 0 && (a.Pick == nil || a.At != c.want):
			t.Errorf("at %v by the screen, %v by the server: %v, want %v", c.at, c.elapsed, a.At, c.want)
		}
	}

	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	id := w.arenaStart(ana)
	if _, err := w.g.ArenaRevealed(ctx, ana, id, w.arenaN(id)); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("a reveal before a question: %v", err)
	}
	n, err := w.g.ArenaNextQuestion(ctx, ana, id)
	if err != nil || n.Q == nil || len(n.Plans) != ArenaSeats-1 || n.StartsIn != 0 {
		t.Fatalf("the first question, alone (its clock at once): %+v %v", n, err)
	}
	last := 0.0
	for _, p := range n.Plans {
		if p.At != nil {
			last = max(last, *p.At)
		}
	}
	// in whole milliseconds, as the server keeps a question's time: a clock left between two would make 3 s read 3,001
	w.wait(time.Duration(math.Ceil(last*1000)) * time.Millisecond)
	if _, err := w.g.ArenaRevealed(ctx, ana, id, w.arenaN(id)); !errors.Is(err, ErrTooEarly) {
		t.Fatalf("a reveal while the player's clock runs: %v", err)
	}
	if again, _ := w.g.ArenaNextQuestion(ctx, ana, id); again.Q.Text != n.Q.Text || !slices.EqualFunc(again.Plans, n.Plans, samePlan) ||
		again.StartsIn != -int64(math.Ceil(last*1000)) {
		t.Fatalf("next again: another question, %+v", again)
	}
	w.wait(ArenaClock + Grace)
	if err := w.g.ArenaAnswer(ctx, ana, id, w.arenaN(id), 0, 1, false); err != nil {
		t.Fatal(err)
	}
	r, err := w.g.ArenaRevealed(ctx, ana, id, w.arenaN(id))
	if err != nil {
		t.Fatal(err)
	}
	m2 := w.arena(id)
	seat := m2.seatOf(id)
	for _, p := range r.Picks {
		if p.Seat == seat && (p.Pick != nil || p.At != nil || p.Right) {
			t.Fatalf("a late answer counted: %+v", p)
		}
	}
	if again, err := w.g.ArenaRevealed(ctx, ana, id, w.arenaN(id)); err != nil || !sameReveal(again, r) {
		t.Fatalf("a reveal asked again: %+v %v", again, err)
	}
	if err := w.g.ArenaAnswer(ctx, ana, id, w.arenaN(id), 0, 1, false); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("an answer after the reveal: %v", err)
	}
	// The next question: the others all answer at once, the player at once: revealed at once (within the slack).
	w.g.ArenaNextQuestion(ctx, ana, id)
	w.arenaRig(id, func(m *arenaMatch) {
		for i := range m.Ask.Plans {
			m.Ask.Plans[i].At = 0.3
		}
	})
	if err := w.g.ArenaAnswer(ctx, ana, id, w.arenaN(id), 0, 0.1, false); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.ArenaRevealed(ctx, ana, id, w.arenaN(id)); err != nil {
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
	go func() { answered <- w.g.ArenaAnswer(ctx, ana, id, w.arenaN(id), 0, 99, false) }()
	for w.db.Write.Stats().WaitCount == waits {
		time.Sleep(time.Millisecond)
	}
	w.wait(5 * time.Second)
	writer.Close()
	if err := <-answered; err != nil {
		t.Fatal(err)
	}
	if a := w.arena(id).Ask.Answers[seat]; a == nil || a.Pick == nil || a.At != 3 {
		t.Fatalf("an answer that waited: %+v", a)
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
	if len(dones) != 1 || dones[0].Place != ArenaSeats || dones[0].From != 100 || dones[0].Move >= 0 ||
		dones[0].Exp != dones[0].From+dones[0].Move || len(reveals) < 10 {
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
	if exp, games := w.arenaRow(ana); exp != dones[0].Exp || games != 4 {
		t.Fatalf("after one match: %d опит, %d matches", exp, games)
	}

	// Won: the others never right.
	id = w.arenaStart(ana)
	w.arenaRig(id, sure(-1))
	reveals = w.arenaPlay(ana, id, rightNow)
	last := reveals[len(reveals)-1]
	if last.Winner == nil || last.Done == nil || last.Done.Place != 1 || last.Done.From != dones[0].Exp ||
		last.Done.Move <= 0 || len(reveals) != 13 {
		t.Fatalf("won: %+v (%d questions)", last, len(reveals))
	}
	if _, err := w.g.ArenaNextQuestion(ctx, ana, id); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.ArenaFinish(ctx, ana, id); err != nil {
		t.Fatal(err)
	}
	if exp, games := w.arenaRow(ana); exp != last.Done.Exp || games != 5 {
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
	if err != nil || d == nil || d.Place != ArenaSeats || d.Move >= 0 || d.Exp != d.From+d.Move {
		t.Fatalf("left: %+v %v", d, err)
	}
	if again, _ := w.g.ArenaLeave(ctx, ana, id); !sameDone(again, d) {
		t.Fatalf("left twice: %+v", again)
	}
	if _, err := w.g.ArenaNextQuestion(ctx, ana, id); !errors.Is(err, ErrMatchOver) {
		t.Fatalf("next after leaving: %v", err)
	}
	front, err := w.g.ArenaFrontOf(ctx, ana, false)
	if err != nil || front.Me.Note == nil || *front.Me.Note != leftNote(ArenaSeats, d.Move) || front.Me.Games != 6 {
		t.Fatalf("the front page after leaving: %+v %v", front.Me, err)
	}
	// A match left open: counted as left when the player next opens the Арена; a new one says nothing of it.
	id = w.arenaStart(ana)
	if f, _ := w.g.ArenaFrontOf(ctx, ana, false); f.Me.Note != nil {
		t.Fatalf("a new match: the note still said: %v", *f.Me.Note)
	}
	w.g.ArenaNextQuestion(ctx, ana, id)
	w.wait(time.Minute)
	if f, _ := w.g.ArenaFrontOf(ctx, ana, false); f.Me.Games != 6 || f.Online != 1 {
		t.Fatalf("a match a minute old: %+v, online %d", f.Me, f.Online)
	}
	w.wait(ArenaIdle)
	f2, err := w.g.ArenaFrontOf(ctx, ana, false)
	if err != nil || f2.Me.Games != 7 || f2.Me.Note == nil || f2.Online != 0 {
		t.Fatalf("a match left open: %+v %v", f2.Me, err)
	}
	// Left by its page after it was closed: what it was counted with, so that the page can say what it cost.
	if d, err := w.g.ArenaLeave(ctx, ana, id); err != nil || d == nil || !sameDone(d, w.part(id).Done) || d.Place != ArenaSeats {
		t.Fatalf("leaving a match closed: %+v %v", d, err)
	}
	// Started while one is open: the open one is counted as left.
	id = w.arenaStart(ana)
	w.g.ArenaNextQuestion(ctx, ana, id)
	w.arenaStart(ana)
	if _, games := w.arenaRow(ana); games != 8 {
		t.Fatalf("a match started over an open one: %d matches", games)
	}
	if err := w.g.ArenaAnswer(ctx, ana, id, w.arenaN(id), 0, 1, false); !errors.Is(err, ErrMatchOver) {
		t.Fatalf("an answer to the match left: %v", err)
	}
	// The numbers: a line point for each match, and the places, the latest first.
	front, _ = w.g.ArenaFrontOf(ctx, ana, false)
	if len(front.Stats.Log) != 5 || front.Stats.Places[0] != ArenaSeats || front.Stats.Places[3] != 1 ||
		front.Stats.Log[1].Place != 1 || front.Stats.Log[1].Rank == nil || front.Stats.Reached != [3]int{1, 1, 1} {
		t.Fatalf("the numbers: %+v", front.Stats)
	}
	if front.Stats.Answers != 17 || front.Stats.Right != 13 || front.Stats.Firsts != 13 || front.Stats.Cats == nil {
		t.Fatalf("the answers counted: %+v", front.Stats.ArenaNumbers)
	}
}

// The rating: a match is nineteen meetings, each moving опит by what came of it less what was expected. Against
// seats of one's own опит, a win is +arenaK/2 and the last place as much down; a new player moves twice as fast,
// but only at the pace of the others against a person who isn't new. Among people alone it adds no опит; against
// the simulated seats, coming where one is expected to holds it there, and the higher it is, the more slowly a run
// of wins lifts it.
func TestArenaRating(t *testing.T) {
	room := func(place int) *arenaMatch {
		m := &arenaMatch{Seats: make([]arenaSeat, ArenaSeats)}
		for i := range m.Seats {
			m.Seats[i].Exp, m.Seats[i].Place = ArenaFirst, i+1
		}
		m.Seats[0].Place, m.Seats[place-1].Place = place, 1
		return m
	}
	for _, c := range []struct {
		place int
		isNew bool
		want  float64
	}{
		{1, false, 50}, {ArenaSeats, false, -50}, {10, false, 100.0 / 19 / 2}, {1, true, 100}, {ArenaSeats, true, -100},
	} {
		if got := arenaMove(room(c.place), 0, ArenaFirst, c.isNew); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("place %d, new %v: %.3f, want %.3f", c.place, c.isNew, got, c.want)
		}
	}
	// Still in when the player went out: above them.
	m := room(ArenaSeats)
	m.Seats[1].Place = 0
	if got := arenaMove(m, 0, ArenaFirst, false); math.Abs(got+50) > 1e-9 {
		t.Errorf("one still in: %.3f", got)
	}
	// A new person meeting one who isn't: the slower pace, both ways.
	m = room(1)
	m.Seats[1].Match = 7
	if got, want := arenaMove(m, 0, ArenaFirst, true), 100-float64(arenaKNew-arenaK)/19/2; math.Abs(got-want) > 1e-9 {
		t.Errorf("a new person above an old one: %.3f, want %.3f", got, want)
	}
	// Twenty people of all опит, in any order: what one gains, the others lose.
	r := rand.New(rand.NewPCG(3, 4))
	m = &arenaMatch{Seats: make([]arenaSeat, ArenaSeats)}
	for i, p := range r.Perm(ArenaSeats) {
		m.Seats[i] = arenaSeat{Match: int64(i + 1), Exp: 800 + r.IntN(2000), Place: p + 1}
	}
	var sum float64
	for i, s := range m.Seats {
		sum += arenaMove(m, i, float64(s.Exp), false)
	}
	if math.Abs(sum) > 1e-6 {
		t.Errorf("people alone: %.6f опит made", sum)
	}
	// Against the simulated seats at ArenaFirst, always fourth: it settles where fourth is expected.
	settle := func(place, matches int) float64 {
		m, rating := room(place), float64(ArenaFirst)
		for range matches {
			rating += arenaMove(m, 0, rating, false)
		}
		return rating
	}
	fourth := ArenaFirst + arenaScale*math.Log10(16.0/3)
	if got := settle(4, 300); math.Abs(got-fourth) > 1 {
		t.Errorf("always fourth: %.0f, want %.0f", got, fourth)
	}
	if got := settle(10, 300); math.Abs(got-(ArenaFirst+arenaScale*math.Log10(10.0/9))) > 1 {
		t.Errorf("always tenth: %.0f", got)
	}
	// Always first: no ceiling, but a thousand wins in a row still don't make 4000.
	if got := settle(1, 1000); got > 4000 || got < 3000 {
		t.Errorf("a thousand wins: %.0f", got)
	}
	// A win's move, for the board: what a room of seats at ArenaFirst gives.
	if got := arenaWinMove(ArenaFirst, false); got != 50 {
		t.Errorf("a win's move: %.3f", got)
	}
}

// Time away takes no опит; a player who hasn't played a match in ArenaActiveDays is on no board and in no count of
// places, until their next match.
func TestArenaAway(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.arenaSet(ana, 1800, 5, ArenaActiveDays-1)
	w.arenaSet(bo, 1600, 5, 0)
	if b, err := w.g.ArenaBoardOf(ctx, bo); err != nil || b.Players != 2 || b.Me.Place != 2 || len(b.Top) != 2 {
		t.Fatalf("both active: %+v %v", b, err)
	}
	w.wait(24 * time.Hour)
	b, err := w.g.ArenaBoardOf(ctx, bo)
	if err != nil || b.Players != 1 || b.Me.Place != 1 || len(b.Top) != 1 || !b.Top[0].You || b.Up != nil {
		t.Fatalf("Ана away %d days: %+v %v", ArenaActiveDays, b, err)
	}
	f, err := w.g.ArenaFrontOf(ctx, ana, false)
	if err != nil || f.Me.Exp != 1800 || f.Me.Place == nil || *f.Me.Place != 1 || f.Me.Players != 1 {
		t.Fatalf("Ана's own page, away: %+v %v", f.Me, err)
	}
	w.arenaWatch(ana, w.arenaStart(ana))
	if b, _ := w.g.ArenaBoardOf(ctx, bo); b.Players != 2 || b.Top[0].You {
		t.Fatalf("Ана back: %+v", b)
	}
}

// A place in Bulgaria: one after everyone with more опит, of those active; none before a match. The board: the ten,
// the player's place with two either side, what passes the one above, what a win would give.
func TestArenaBoard(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	var ids []int64
	for i := range 16 {
		u := w.user()
		ids = append(ids, u)
		w.arenaSet(u, 2000-50*i, 1, 0)
	}
	w.arenaSet(ids[15], 1900, 1, 0) // level with the third
	newcomer := w.user()
	f, err := w.g.ArenaFrontOf(ctx, newcomer, false)
	if err != nil || f.Me.Place != nil || f.Me.Players != 16 {
		t.Fatalf("a newcomer: %+v %v", f.Me, err)
	}
	b, err := w.g.ArenaBoardOf(ctx, newcomer)
	// a win from ArenaFirst, new: +100, above nine
	if err != nil || b.Me != nil || len(b.Around) != 0 || b.Win == nil || *b.Win != 10 {
		t.Fatalf("a newcomer's board: %+v %v", b, err)
	}
	if f, _ := w.g.ArenaFrontOf(ctx, ids[15], false); f.Me.Place == nil || *f.Me.Place != 3 {
		t.Fatalf("level with the third: %+v", f.Me)
	}
	b, err = w.g.ArenaBoardOf(ctx, ids[12])
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Top) != 10 || b.Top[2].Place != 3 || b.Top[3].Place != 3 || b.Top[3].Exp != 1900 || b.Top[4].Place != 5 {
		t.Fatalf("the top: %+v", b.Top)
	}
	// a win from 1400, new: +111, above eleven
	if b.Me == nil || b.Me.Place != 14 || b.Me.Exp != 1400 || len(b.Around) != 5 || !b.Around[2].You ||
		b.Around[0].Place != 12 || b.Around[4].Place != 16 || *b.Up != 51 || *b.UpTo != 13 || *b.Win != 12 {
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
	if len(b.Friends) != 2 || b.Friends[0].Exp != 1950 || !b.Friends[1].You {
		t.Fatalf("friends: %+v", b.Friends)
	}
}

// Every player in the Арена has a face nobody else has: the lowest free as they come, another free one if they ask.
func TestArenaFaces(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	face := func(u int64) int {
		f, err := w.g.ArenaFrontOf(ctx, u, false)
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
	if _, err := w.g.ArenaFrontOf(busy, a, false); err != nil {
		t.Fatalf("the front page, the writer busy: %v", err)
	}
}

// The server's players show faces no player has: the front page's ring gets such faces, and those it showed come
// into the room by the faces it showed them by, unless a player has one now (or another seat does), when another is
// drawn; the rest are drawn too, none twice in a room.
func TestArenaBotFaces(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	for _, u := range []int64{ana, bo} { // faces 0 and 1, then Бо's 7
		if _, err := w.g.ArenaFrontOf(ctx, u, false); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.g.ArenaSetFace(ctx, bo, 7); err != nil {
		t.Fatal(err)
	}
	held := map[int]bool{0: true, 7: true}
	f, err := w.g.ArenaFrontOf(ctx, ana, false)
	if err != nil || len(f.Ring) != arenaRingSize {
		t.Fatalf("the ring: %+v %v", f.Ring, err)
	}
	named := map[string]bool{}
	for _, o := range f.Ring {
		if held[o.Face] || o.Face < 0 || o.Face >= FaceCount || named[o.Name] || !slices.Contains(arenaNames, o.Name) {
			t.Fatalf("one of the ring: %+v", o)
		}
		named[o.Name] = true
	}
	// the first by a free face, the second by Бо's, the third by the first's again
	first := f.Ring[0]
	r, err := w.g.ArenaStart(ctx, ana, []string{first.Name, f.Ring[1].Name, f.Ring[2].Name}, []int{first.Face, 7, first.Face})
	if err != nil {
		t.Fatal(err)
	}
	seen := map[int]bool{}
	for _, s := range r.Seats {
		if s.You {
			continue
		}
		if s.Face == nil || held[*s.Face] || seen[*s.Face] || s.Person {
			t.Fatalf("a seat of the server's: %+v", s)
		}
		seen[*s.Face] = true
		if s.Name == first.Name && *s.Face != first.Face {
			t.Fatalf("%s came by another face: %d, shown %d", s.Name, *s.Face, first.Face)
		}
	}
	if len(seen) != len(r.Seats)-1 {
		t.Fatalf("faces: %d of %d seats", len(seen), len(r.Seats))
	}
	// Бо comes and goes before the start: one of the server's takes his seat, by a face of its own
	b := w.arenaJoin(bo)
	if _, err := w.g.ArenaLeave(ctx, bo, b.ID); err != nil {
		t.Fatal(err)
	}
	w.wait(ArenaGatherMost)
	if r, err = w.g.ArenaRoomOf(ctx, ana, r.ID); err != nil || !r.Started {
		t.Fatalf("started: %+v %v", r, err)
	}
	seen = map[int]bool{}
	for _, s := range r.Seats {
		if !s.You && (s.Face == nil || held[*s.Face] || seen[*s.Face] || s.Person) {
			t.Fatalf("a seat of the server's, Бо gone: %+v", s)
		}
		if !s.You {
			seen[*s.Face] = true
		}
	}
	if m := w.arena(r.ID); m.Seats[r.Seat].Face != nil {
		t.Fatalf("a face kept for the person's seat: %d", *m.Seats[r.Seat].Face)
	}
}

// How many are in the Арена now counts those waiting in a room for its first question too.
func TestArenaOnlineCountsTheWaiting(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	if f, _ := w.g.ArenaFrontOf(ctx, bo, true); f.Online != 0 {
		t.Fatalf("nobody: %d", f.Online)
	}
	w.arenaJoin(ana)
	if f, _ := w.g.ArenaFrontOf(ctx, bo, false); f.Online != 1 {
		t.Fatalf("Ана waiting: %d", f.Online)
	}
}

// A seat of the server's that lets the clock run out answers nothing, and the question waits for it no more than for
// the clock: its plan says no time (nil), nobody hears it answer, and the reveal shows it without an answer.
func TestArenaSeatLetsTheClockRun(t *testing.T) {
	m := arenaMatch{Seats: make([]arenaSeat, 3)}
	m.Ask = &arenaAsk{Options: make([]string, 4), Right: 0, Plans: []arenaPlan{
		{Seat: 0, At: 3, OK: true}, {Seat: 1, None: true}, {Seat: 2, At: 9, Pick: 2},
	}}
	if !m.open(8*time.Second) || m.open(9*time.Second) {
		t.Fatal("open: till the last answer due, never for one that lets the clock run out")
	}
	r := m.reveal(nil)
	for _, p := range r.Picks {
		if p.Seat == 1 && (p.Pick != nil || p.At != nil || p.Right) {
			t.Fatalf("the silent seat: %+v", p)
		}
	}
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	id := w.arenaStart(ana)
	if _, err := w.g.ArenaNextQuestion(ctx, ana, id); err != nil {
		t.Fatal(err)
	}
	w.arenaRig(id, func(m *arenaMatch) {
		m.Ask.Plans[0].None, m.Ask.Plans[0].At = true, 0.5
		m.Ask.Plans[1].None, m.Ask.Plans[1].At = false, 3
	})
	n, err := w.g.ArenaNextQuestion(ctx, ana, id)
	if err != nil || n.Plans[0].At != nil || n.Plans[1].At == nil {
		t.Fatalf("the plans sent: %+v %v", n.Plans, err)
	}
	w.wait(ArenaClock)
	a, err := w.g.ArenaAnsweredOf(ctx, ana, id)
	answering := 0
	for _, p := range n.Plans {
		if p.At != nil {
			answering++
		}
	}
	if err != nil || slices.Contains(a.Seats, n.Plans[0].Seat) || len(a.Seats) != answering {
		t.Fatalf("heard: %+v %v", a, err)
	}
}

// The seats: those the front page showed first (of the names free, none twice), then the player, then others of the
// names free to the twenty; no two alike, each showing the опит it plays at. With players holding nearly all the
// names, the seats still get twenty different ones.
func TestArenaSeats(t *testing.T) {
	for seed := range uint64(50) {
		r := rand.New(rand.NewPCG(seed, 7))
		free := arenaNames[:40]
		seats, you := arenaSeatsFor("Мария", 500, []string{"Енигма", "Деси", "Енигма", "Мария", arenaNames[45], "Зенит"},
			nil, ArenaSeats-1, free, r)
		if len(seats) != ArenaSeats || seats[0].Name != "Енигма" || seats[1].Name != "Зенит" || you != 2 ||
			seats[2].Name != "" || seats[2].Exp != 500 {
			t.Fatalf("seats: %+v, the person's %d", seats[:3], you)
		}
		names := map[string]bool{}
		for i, s := range seats {
			if i == you {
				continue
			}
			if names[s.Name] || !slices.Contains(free, s.Name) {
				t.Fatalf("%s twice, or not free", s.Name)
			}
			names[s.Name] = true
			if s.Exp != int(jsRound(ArenaFirst+arenaBotScale*(s.Theta-arenaMid))) || s.Theta < arenaMid-5*arenaWide ||
				s.Theta > arenaMid+5*arenaWide || s.WPS < 3 || s.WPS > 4.4 {
				t.Fatalf("a seat: %+v", s)
			}
		}
		// no more than atOnce of those shown before the person, the rest just after
		seats, you = arenaSeatsFor("Мария", 500, []string{"Енигма", "Деси", "Зенит", "Енигма", arenaNames[5]}, nil, 1,
			arenaNames, r)
		if you != 1 || seats[0].Name != "Енигма" || seats[1].Name != "" || seats[2].Name != "Зенит" ||
			seats[3].Name != arenaNames[5] || len(seats) != ArenaSeats {
			t.Fatalf("one at once: %+v, the person's %d", seats[:4], you)
		}
		// five names free: the rest of arenaNames, none twice
		seats, you = arenaSeatsFor("Мария", 500, nil, nil, ArenaSeats-1, arenaNames[:5], r)
		names = map[string]bool{}
		for i, s := range seats {
			if i != you && (names[s.Name] || !slices.Contains(arenaNames, s.Name)) {
				t.Fatalf("%s twice, or none of the names", s.Name)
			}
			names[s.Name] = true
		}
	}
}

// The server's players' names are abstract and theirs: never a name a player has (one player's: account.NameKey), on
// the front page's ring or in a room, however the front page asks.
func TestArenaNamesNotAPlayers(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	taken := []string{"Енигма", "Зенит", "Призма"}
	for i, n := range []string{"ЕНИГМА", "зенит", "При-зма"} {
		if _, err := w.db.Write.Exec(`UPDATE users SET name = ?, name_key = ? WHERE id = ?`, n, account.NameKey(n),
			[]int64{ana, bo, w.user()}[i]); err != nil {
			t.Fatal(err)
		}
	}
	for range 20 {
		f, err := w.g.ArenaFrontOf(ctx, ana, false)
		if err != nil {
			t.Fatal(err)
		}
		for _, o := range f.Ring {
			if slices.Contains(taken, o.Name) {
				t.Fatalf("the ring shows a player's name: %s", o.Name)
			}
		}
	}
	r, err := w.g.ArenaStart(ctx, bo, taken, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range r.Seats {
		if !s.You && (slices.Contains(taken, s.Name) || !slices.Contains(arenaNames, s.Name)) {
			t.Fatalf("a seat of the server's by %s", s.Name)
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
	if f, _ := w.g.ArenaFrontOf(ctx, w.user(), false); f.Me.Face != 0 {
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

// A match left open counts on the day it was played, minutes after its last call (the server's minute: ArenaTidy),
// or, the server down then, as the player next opens the Арена: both ways on its own day, a point of the line at it.
func TestArenaLeftOpenCountsWhenPlayed(t *testing.T) {
	for _, loop := range []bool{true, false} {
		w := setup(t)
		ctx := t.Context()
		ana := w.user()
		w.arenaSet(ana, 1500, 5, 0)
		w.wait(10 * 24 * time.Hour)
		id := w.arenaStart(ana)
		if _, err := w.g.ArenaNextQuestion(ctx, ana, id); err != nil {
			t.Fatal(err)
		}
		played, day := w.clock.now(), bgDay(w.clock.now())
		w.wait(ArenaIdle + time.Minute)
		if loop {
			if err := w.g.ArenaTidy(ctx); err != nil {
				t.Fatal(err)
			}
			if p := w.part(id); p.Done == nil {
				t.Fatal("a match left open, not counted by the server's minute")
			}
		}
		w.wait(10 * 24 * time.Hour)
		f, err := w.g.ArenaFrontOf(ctx, ana, false)
		if err != nil {
			t.Fatal(err)
		}
		m := w.part(id)
		if m.Done == nil || m.Done.From != 1500 || f.Me.Note == nil || f.Me.Exp != m.Done.Exp {
			t.Fatalf("loop %v: closed: %+v, counted %+v", loop, f.Me, m.Done)
		}
		var last int
		if err := w.db.Read.QueryRow(`SELECT last_day FROM arena_players WHERE user_id = ?`, ana).Scan(&last); err != nil ||
			last != day {
			t.Fatalf("loop %v: its day %d (%v); want %d", loop, last, err, day)
		}
		if log := f.Stats.Log; len(log) != 1 || log[0].At != played.UnixMilli() || log[0].Place != ArenaSeats ||
			log[0].D != m.Done.Move || log[0].Exp != m.Done.Exp {
			t.Fatalf("loop %v: the line: %+v", loop, log)
		}
	}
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
	if err := w.g.ArenaTidy(ctx); err != nil {
		t.Fatal(err)
	}
	first, second := w.part(earlier).Done, w.part(later).Done
	if first == nil || second == nil || first.From != 500 || second.From != first.Exp {
		t.Fatalf("counted %+v, then %+v", first, second)
	}
}

// The simulated seats answer as people do. One that knows the question answers once it has read it and its options at
// a person's pace, and thought, longer on a harder one; one that doesn't guesses late, or now and then lets the clock
// run out, and goes wrong where the players who got it wrong went. How often they know it is their ability over its
// hardness as the game counts it (its label's until its answers say), less what the clock takes.
func TestArenaSeatsAnswerAsPeople(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	seats := make([]arenaSeat, 4000)
	for i := range seats {
		seats[i] = arenaOpponent("Иво", r)
	}
	type tally struct{ median, fastest, right, none, rightMedian, wrongMedian float64 }
	play := func(q arenaQ) tally {
		var ats, rights, wrongs []float64
		ok, none := 0, 0
		for i, s := range seats {
			p := arenaPlanOf(s, i, q, 4, 0, r)
			if p.None {
				none++
				continue
			}
			ats = append(ats, p.At)
			if p.OK {
				ok++
				rights = append(rights, p.At)
			} else {
				wrongs = append(wrongs, p.At)
			}
			if p.At >= ArenaClock.Seconds() {
				t.Fatalf("an answer past the clock: %v", p.At)
			}
		}
		for _, x := range [][]float64{ats, rights, wrongs} {
			slices.Sort(x)
		}
		n := float64(len(seats))
		return tally{ats[len(ats)/2], ats[0], float64(ok) / n, float64(none) / n, rights[len(rights)/2], wrongs[len(wrongs)/2]}
	}
	easy := play(arenaQ{D: bank.Easy, Words: 14, Hard: hardnessOf(labelKnown[bank.Easy])})
	t.Logf("easy, 14 words: %+v", easy)
	// a short easy question (ten words and four one-word options): those who know it read it in about four seconds;
	// most know it, the clock takes some, a quarter of the rest guess it right
	if easy.rightMedian < 4.5 || easy.rightMedian > 7.5 || easy.fastest < 3.5 || easy.right < 0.6 || easy.right > 0.8 ||
		easy.wrongMedian < easy.rightMedian+0.5 || easy.none > 0.01 {
		t.Fatalf("easy: %+v", easy)
	}
	hard := play(arenaQ{D: bank.Hard, Words: 14, Hard: hardnessOf(labelKnown[bank.Hard])})
	t.Logf("hard, 14 words: %+v", hard)
	if hard.rightMedian <= easy.rightMedian || hard.right > 0.45 || hard.right < 0.2 || hard.none < 0.005 || hard.none > 0.03 {
		t.Fatalf("hard: %+v (easy %+v)", hard, easy)
	}
	tf := play(arenaQ{D: bank.Medium, TF: true, Words: 14, Hard: hardnessOf(labelKnown[bank.Medium])})
	t.Logf("medium true-or-false, 14 words: %+v", tf)
	// a longer question takes longer to read
	if long := play(arenaQ{D: bank.Easy, Words: 30, Hard: hardnessOf(labelKnown[bank.Easy])}); long.rightMedian < easy.rightMedian+3 {
		t.Fatalf("thirty words: %+v, fourteen: %+v", long, easy)
	}
	// a question lasts till the last of the nineteen answers: as a rule, well before the clock
	last := func(q arenaQ) float64 {
		var lasts []float64
		for range 400 {
			slow := 0.0
			for i := range 19 {
				p := arenaPlanOf(seats[r.IntN(len(seats))], i, q, 4, 0, r)
				slow = max(slow, p.At)
				if p.None {
					slow = ArenaClock.Seconds()
				}
			}
			lasts = append(lasts, slow)
		}
		slices.Sort(lasts)
		return lasts[len(lasts)/2]
	}
	easyLast := last(arenaQ{D: bank.Easy, Words: 14, Hard: hardnessOf(labelKnown[bank.Easy])})
	hardLast := last(arenaQ{D: bank.Hard, Words: 18, Hard: hardnessOf(labelKnown[bank.Hard])})
	t.Logf("the last of nineteen: easy, 14 words, %.1f s; hard, 18 words, %.1f s", easyLast, hardLast)
	if easyLast > 11 || hardLast > 13.5 {
		t.Fatalf("the last of nineteen: easy %.1f s, hard %.1f s", easyLast, hardLast)
	}
	// what players did with the question counts over its label
	if known := play(arenaQ{D: bank.Easy, Words: 14, Hard: hardnessOf(0.07)}); known.right > 0.4 {
		t.Fatalf("an easy-labelled question few know: %+v", known)
	}
	// a wrong answer goes where the players' wrong answers went: the trap most
	trap := [4]int{}
	for i := range 3000 {
		p := arenaPlanOf(arenaSeat{Theta: -arenaSure}, i, arenaQ{D: bank.Easy, Words: 14}, 4, 2, r)
		trap[p.Pick]++
	}
	if trap[2] != 0 || trap[0] < 700 || trap[1] < 700 || trap[3] < 700 {
		t.Fatalf("wrong picks with none counted, alike: %v", trap)
	}
	trap = [4]int{}
	for i := range 3000 {
		p := arenaPlanOf(arenaSeat{Theta: -arenaSure}, i, arenaQ{D: bank.Easy, Words: 14, Wrong: []float64{90, 8, 0, 0}}, 4, 2, r)
		trap[p.Pick]++
	}
	if trap[2] != 0 || trap[0] < 2400 || trap[3] < 10 {
		t.Fatalf("wrong picks where players went (90, 8, right, 0): %v", trap)
	}
	// a seat sure of everything is always right; one sure of nothing always answers, wrong
	for i := range 200 {
		if p := arenaPlanOf(arenaSeat{Theta: arenaSure}, i, arenaQ{D: bank.Hard, Words: 14, Hard: 5}, 4, 0, r); !p.OK || p.None {
			t.Fatalf("a sure seat: %+v", p)
		}
		if p := arenaPlanOf(arenaSeat{Theta: -arenaSure}, i, arenaQ{D: bank.Easy, Words: 14, Hard: -5}, 4, 0, r); p.OK || p.None {
			t.Fatalf("a seat sure of nothing: %+v", p)
		}
	}
}

// A room gathers the people who press ИГРАЙ near the same time. Alone, with nobody about, it starts in ArenaAlone;
// each person who joins puts it off to ArenaGather and ArenaJoined each, never past ArenaGatherMost; someone on the
// front page when it opens makes it wait for them. A person takes a seat none has sat in yet, never one another
// person has; their name and face show to the others, and on the front page. A second tab has the same seat; „Почни
// веднага“ is only for one alone; leaving before the start is free, and the room goes with its last person.
func TestArenaRoomGathers(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cy, dee, eve := w.user(), w.user(), w.user(), w.user(), w.user()
	w.arenaSet(bo, 400, 2, 0)

	a := w.arenaJoin(ana)
	if a.StartsIn != ArenaAlone.Milliseconds() || !a.Alone || a.Started || len(a.Seats) != 1 || !a.Seats[0].You ||
		a.Seats[0].Face == nil || a.Seats[0].Name == "" {
		t.Fatalf("alone, nobody about: %+v", a)
	}
	w.wait(2 * time.Second)
	if f, err := w.g.ArenaFrontOf(ctx, dee, false); err != nil || f.Room == nil || len(f.Room.People) != 1 ||
		f.Room.People[0].Name != a.Seats[0].Name || f.Room.N < 1 {
		t.Fatalf("the front page, a room gathering: %+v %v", f.Room, err)
	}
	b := w.arenaJoin(bo)
	if w.roomOf(b.ID) != w.roomOf(a.ID) || b.Seat == a.Seat || b.Alone ||
		b.StartsIn != (ArenaGather+2*ArenaJoined-2*time.Second).Milliseconds() {
		t.Fatalf("Бо joins: %+v", b)
	}
	mine := slices.IndexFunc(b.Seats, func(s ArenaSeat) bool { return s.You })
	if mine < 0 || b.Seats[mine].Seat != b.Seat || b.Seats[mine].Exp != 400 || b.Seats[mine].At != 2000 {
		t.Fatalf("Бо's seat: %+v", b.Seats)
	}
	again := w.arenaJoin(bo) // a second tab
	if again.ID != b.ID || again.Seat != b.Seat {
		t.Fatalf("a second tab: %+v, was %+v", again, b)
	}
	if _, err := w.g.ArenaStartNow(ctx, ana, a.ID); !errors.Is(err, ErrNotAlone) {
		t.Fatalf("„Почни веднага“ with another in: %v", err)
	}
	a, err := w.g.ArenaRoomOf(ctx, ana, a.ID)
	if err != nil || a.Alone || !slices.ContainsFunc(a.Seats, func(s ArenaSeat) bool {
		return s.Seat == b.Seat && s.Face != nil && s.Exp == 400 && !s.You
	}) {
		t.Fatalf("Ана sees Бо: %+v %v", a, err)
	}
	c := w.arenaJoin(cy)
	if w.roomOf(c.ID) != w.roomOf(a.ID) || c.StartsIn != (ArenaGather+3*ArenaJoined-2*time.Second).Milliseconds() {
		t.Fatalf("Цв joins: %+v", c)
	}
	// The simulated seats all sit before it starts, none over a person.
	m := w.arena(a.ID)
	for i, s := range m.Seats {
		if s.Match == 0 && s.Sat > m.Starts-m.Opened-ArenaLast.Milliseconds() {
			t.Fatalf("seat %d sits at %d, the room starting at %d", i, s.Sat, m.Starts-m.Opened)
		}
	}
	if len(m.persons()) != 3 || m.Seats[a.Seat].Match != a.ID || m.Seats[b.Seat].Match != b.ID ||
		m.Seats[c.Seat].Match != c.ID || m.Seats[c.Seat].Name != "" {
		t.Fatalf("the people's seats: %+v", m.Seats)
	}
	// Цв leaves: free, the seat another's (a simulated one, later), the room waits as it was.
	if d, err := w.g.ArenaLeave(ctx, cy, c.ID); err != nil || d != nil {
		t.Fatalf("Цв leaves the room: %+v %v", d, err)
	}
	if m := w.arena(a.ID); m.Seats[c.Seat].Match != 0 || m.Seats[c.Seat].Name == "" || len(m.persons()) != 2 {
		t.Fatalf("Цв's seat: %+v", m.Seats[c.Seat])
	}
	// The room's moment: started, twenty seats, a deck; no one joins it now.
	w.wait(ArenaGatherMost)
	a, err = w.g.ArenaRoomOf(ctx, ana, a.ID)
	if err != nil || !a.Started || len(a.Seats) != ArenaSeats || a.StartsIn != 0 || len(w.arena(a.ID).Deck) == 0 {
		t.Fatalf("its moment come: %+v %v", a, err)
	}
	if again := w.arenaJoin(bo); again.ID == b.ID || w.roomOf(again.ID) == w.roomOf(a.ID) {
		t.Fatalf("a room started, joined: %+v", again)
	}
	// Бо left the started room for a new one: before its first question, free; Ана plays on alone. The seat stays
	// Бо's, left (the others saw them sit), never a simulated one's.
	if m := w.arena(a.ID); len(m.persons()) != 1 || m.Seats[b.Seat].Match != b.ID || !m.Seats[b.Seat].Left ||
		m.Seats[b.Seat].Out == 0 || m.Seats[b.Seat].Name != "" {
		t.Fatalf("Бо's seat in the started room: %+v", m.Seats[b.Seat])
	}
	if _, games := w.arenaRow(bo); games != 2 {
		t.Fatalf("Бо counted for a room left before its first question: %d", games)
	}

	// Someone about (the front page in the last ArenaAbout, not in a match): a new room waits for them.
	w.wait(ArenaAbout)
	if _, err := w.g.ArenaFrontOf(ctx, dee, false); err != nil { // a refresh behind: not looking
		t.Fatal(err)
	}
	if e := w.arenaJoin(eve); e.StartsIn != ArenaAlone.Milliseconds() {
		t.Fatalf("Ева, Дея's page refreshed behind: starts in %d", e.StartsIn)
	} else if _, err := w.g.ArenaLeave(ctx, eve, e.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.ArenaFrontOf(ctx, dee, true); err != nil {
		t.Fatal(err)
	}
	e := w.arenaJoin(eve)
	if e.StartsIn != (ArenaGather + ArenaJoined).Milliseconds() {
		t.Fatalf("Ева, Дея about: starts in %d", e.StartsIn)
	}
	// Ева leaves, the room's last person: it's gone.
	if _, err := w.g.ArenaLeave(ctx, eve, e.ID); err != nil {
		t.Fatal(err)
	}
	var rooms int
	if err := w.db.Read.QueryRow(`SELECT count(*) FROM arena_rooms WHERE started = 0`).Scan(&rooms); err != nil ||
		rooms != 1 { // Бо's, opened as the first started
		t.Fatalf("rooms gathering: %d %v", rooms, err)
	}
	// Бо's room, its moment past with nobody to start it: no one joins it, and it isn't shown.
	if f, _ := w.g.ArenaFrontOf(ctx, dee, false); f.Room != nil {
		t.Fatalf("the front page: %+v", f.Room)
	}
}

// The server's players give way to people: in a room whose simulated seats have all sat down, a person who joins takes
// the seat of the one that sat last (of their own name, if one has sat), and the room starts when it would: nobody
// watches a full room wait. With someone about, a new room seats half of those the front page showed at once, the
// rest over the wait, so it fills as it waits.
func TestArenaRoomMakesRoom(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cy, dee := w.user(), w.user(), w.user(), w.user()
	shown := arenaNames[:ArenaSeats-1]

	a, err := w.g.ArenaStart(ctx, ana, shown, nil)
	if err != nil || len(a.Seats) != ArenaSeats || !a.Alone || a.StartsIn != ArenaAlone.Milliseconds() {
		t.Fatalf("alone, nobody about, the ring sat: %+v %v", a, err)
	}
	w.wait(2 * time.Second)
	m := w.arena(a.ID)
	last := -1
	for i, s := range m.Seats {
		if s.Match == 0 && (last < 0 || s.Sat >= m.Seats[last].Sat) {
			last = i
		}
	}
	b := w.arenaJoin(bo)
	if w.roomOf(b.ID) != w.roomOf(a.ID) || b.Seat != last || b.Alone {
		t.Fatalf("Бо, the room full of the server's players: %+v (the last to sit: %d)", b, last)
	}
	a, err = w.g.ArenaRoomOf(ctx, ana, a.ID)
	if err != nil || a.Alone || len(a.Seats) != ArenaSeats || !slices.ContainsFunc(a.Seats, func(s ArenaSeat) bool {
		return s.Seat == b.Seat && s.Person && s.Face != nil && !s.You
	}) || a.StartsIn != (ArenaAlone-2*time.Second).Milliseconds() {
		t.Fatalf("Ана sees Бо in the place of one of the server's, the start as it was: %+v %v", a, err)
	}
	// Ева, named as one of the server's players who has sat: she takes that one's seat
	eve := w.user()
	sat := w.arena(a.ID).Seats[0]
	if _, err := w.db.Write.Exec(`UPDATE users SET name = ? WHERE id = ?`, sat.Name, eve); err != nil {
		t.Fatal(err)
	}
	if e := w.arenaJoin(eve); w.roomOf(e.ID) != w.roomOf(a.ID) || e.Seat != 0 {
		t.Fatalf("Ева, named as seat 0: %+v", e)
	}
	w.wait(ArenaAlone)
	if a, err = w.g.ArenaRoomOf(ctx, ana, a.ID); err != nil || !a.Started {
		t.Fatalf("started when it would: %+v %v", a, err)
	}

	// Дея on the front page: Цв's new room seats half of the ring at once, the rest come over the wait
	w.wait(ArenaGatherMost)
	if _, err := w.g.ArenaFrontOf(ctx, dee, true); err != nil {
		t.Fatal(err)
	}
	c, err := w.g.ArenaStart(ctx, cy, shown, nil)
	if err != nil || w.roomOf(c.ID) == w.roomOf(a.ID) || c.Seat != ArenaSeats/2 || len(c.Seats) != ArenaSeats/2+1 ||
		c.StartsIn != (ArenaGather+ArenaJoined).Milliseconds() {
		t.Fatalf("Цв, Дея about: %+v %v", c, err)
	}
	if m := w.arena(c.ID); m.Seats[c.Seat+1].Name != shown[ArenaSeats/2] {
		t.Fatalf("the rest of the ring, first to come: %+v", m.Seats[c.Seat+1])
	}
	w.wait(ArenaGather / 2)
	if c, err = w.g.ArenaRoomOf(ctx, cy, c.ID); err != nil || len(c.Seats) <= ArenaSeats/2+1 || len(c.Seats) >= ArenaSeats {
		t.Fatalf("the room filling as it waits: %d seats, %v", len(c.Seats), err)
	}
	w.wait(ArenaGather/2 + ArenaJoined)
	if c, err = w.g.ArenaRoomOf(ctx, cy, c.ID); err != nil || len(c.Seats) != ArenaSeats {
		t.Fatalf("the room full as it starts: %d seats, %v", len(c.Seats), err)
	}
}

// Twenty people in a room: it starts at once, all of them in it, no simulated seat.
func TestArenaRoomFull(t *testing.T) {
	w := setup(t)
	var last ArenaRoom
	for range ArenaSeats {
		last = w.arenaJoin(w.user())
	}
	m := w.arena(last.ID)
	if !last.Started || len(m.persons()) != ArenaSeats || len(last.Seats) != ArenaSeats {
		t.Fatalf("twenty people: %+v", last)
	}
	if next := w.arenaJoin(w.user()); w.roomOf(next.ID) == w.roomOf(last.ID) {
		t.Fatal("a twenty-first in a full room")
	}
}

// Two people play one match: each question served for both once both have asked, its clock ArenaLead later for
// both; the reveal waits for both and is the same for both, but whose it is (First, Done, the final's two with
// them first); each counted at their own place. A final of the two.
func TestArenaTwoPeople(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.arenaSet(ana, 100, 1, 0)
	w.arenaSet(bo, 100, 1, 0)
	ids := w.arenaTogether(ana, bo)
	w.arenaRig(ids[0], sure(-1))
	m := w.arena(ids[0])
	seats := []int{m.seatOf(ids[0]), m.seatOf(ids[1])}

	// the first to ask waits; the second has it, its clock ArenaLead off; the first again, the same
	if n, err := w.g.ArenaNextQuestion(ctx, ana, ids[0]); err != nil || n.Wait != ArenaWait.Milliseconds() || n.Q != nil {
		t.Fatalf("Ана first: %+v %v", n, err)
	}
	w.wait(100 * time.Millisecond)
	nb, err := w.g.ArenaNextQuestion(ctx, bo, ids[1])
	if err != nil || nb.Q == nil || nb.StartsIn != ArenaLead.Milliseconds() || len(nb.Plans) != ArenaSeats-2 {
		t.Fatalf("Бо then: %+v %v", nb, err)
	}
	w.wait(100 * time.Millisecond)
	na, err := w.g.ArenaNextQuestion(ctx, ana, ids[0])
	if err != nil || na.Q == nil || na.Q.Text != nb.Q.Text || na.StartsIn != ArenaLead.Milliseconds()-100 {
		t.Fatalf("Ана again: %+v %v", na, err)
	}
	// who has answered: none, then Ана (never what)
	w.arenaRig(ids[0], func(m *arenaMatch) {
		for i := range m.Ask.Plans {
			m.Ask.Plans[i].At = 5
		}
	})
	w.wait(time.Second)
	if got, err := w.g.ArenaAnsweredOf(ctx, bo, ids[1]); err != nil || len(got.Seats) != 0 || len(got.Gone) != 0 {
		t.Fatalf("answered, none yet: %+v %v", got, err)
	}
	right := w.arena(ids[0]).Ask.Right
	if err := w.g.ArenaAnswer(ctx, ana, ids[0], w.arenaN(ids[0]), right, 0.5, false); err != nil {
		t.Fatal(err)
	}
	if got, _ := w.g.ArenaAnsweredOf(ctx, bo, ids[1]); !slices.Equal(got.Seats, []int{seats[0]}) {
		t.Fatalf("answered, Ана: %+v", got)
	}
	w.wait(5 * time.Second)
	if got, _ := w.g.ArenaAnsweredOf(ctx, bo, ids[1]); len(got.Seats) != ArenaSeats-1 {
		t.Fatalf("answered, all but Бо: %+v", got)
	}
	if _, err := w.g.ArenaRevealed(ctx, ana, ids[0], w.arenaN(ids[0])); !errors.Is(err, ErrTooEarly) {
		t.Fatalf("a reveal, Бо yet to answer: %v", err)
	}
	if err := w.g.ArenaAnswer(ctx, bo, ids[1], w.arenaN(ids[1]), right, 0.9, false); err != nil {
		t.Fatal(err)
	}
	ra, err := w.g.ArenaRevealed(ctx, ana, ids[0], w.arenaN(ids[0]))
	if err != nil {
		t.Fatalf("a reveal, both answered: %v", err)
	}
	rb, err := w.g.ArenaRevealed(ctx, bo, ids[1], w.arenaN(ids[1]))
	pa, _ := json.Marshal(ra.Picks)
	pb, _ := json.Marshal(rb.Picks)
	if err != nil || !ra.First || rb.First || string(pa) != string(pb) {
		t.Fatalf("the reveal, Ана's %+v, Бо's %+v (%v)", ra, rb, err)
	}

	// The rest: both right, Ана faster; the others never: a final of the two, Ана's.
	var last [2]ArenaReveal
	for range 30 {
		rs, over := w.arenaQuestion([]int64{ana, bo}, ids, func(m arenaMatch, k int) (int, float64) {
			return m.Ask.Right, []float64{0.2, 0.6}[k]
		})
		if over {
			break
		}
		last = [2]ArenaReveal{rs[0], rs[1]}
		if len(rs[0].Duel) == 2 && rs[0].Winner == nil {
			if !slices.Equal(rs[0].Duel, seats) || !slices.Equal(rs[1].Duel, []int{seats[1], seats[0]}) {
				t.Fatalf("the final's two, each first to themselves: %v, %v", rs[0].Duel, rs[1].Duel)
			}
		}
	}
	ra, rb = last[0], last[1]
	if ra.Winner == nil || *ra.Winner != seats[0] || rb.Winner == nil || *rb.Winner != seats[0] ||
		!slices.Equal(ra.Pts, []int{3, 0}) || !slices.Equal(rb.Pts, []int{0, 3}) {
		t.Fatalf("the final's end: Ана's %+v, Бо's %+v", ra, rb)
	}
	if ra.Done == nil || ra.Done.Place != 1 || ra.Done.From != 100 || ra.Done.Move <= 0 || rb.Done == nil ||
		rb.Done.Place != 2 || rb.Done.Move <= 0 || rb.Done.Move >= ra.Done.Move {
		t.Fatalf("counted: Ана %+v, Бо %+v", ra.Done, rb.Done)
	}
	for k, u := range []int64{ana, bo} {
		f, err := w.g.ArenaFinish(ctx, u, ids[k])
		if err != nil || len(f.Places) != ArenaSeats {
			t.Fatalf("finished: %+v %v", f, err)
		}
	}
	if _, games := w.arenaRow(bo); games != 2 {
		t.Fatalf("Бо's matches: %d", games)
	}
	// Each person's questions are theirs: seen, as served.
	var served int
	w.db.Read.QueryRow(`SELECT count(*) FROM arena_answers WHERE match_id IN (?, ?)`, ids[0], ids[1]).Scan(&served)
	if served != 2*13 {
		t.Fatalf("questions kept as seen: %d", served)
	}
	// An hour on, ended for both, the room goes; their parts stay, their counts said again.
	w.wait(time.Hour)
	if err := w.g.ArenaTidy(ctx); err != nil {
		t.Fatal(err)
	}
	var rooms, linked int
	w.db.Read.QueryRow(`SELECT count(*) FROM arena_rooms`).Scan(&rooms)
	w.db.Read.QueryRow(`SELECT count(*) FROM arena_matches WHERE room_id IS NOT NULL`).Scan(&linked)
	if rooms != 0 || linked != 0 {
		t.Fatalf("an hour on: %d rooms, %d parts in one", rooms, linked)
	}
	if d, err := w.g.ArenaLeave(ctx, bo, ids[1]); err != nil || d == nil || d.Place != 2 {
		t.Fatalf("leave, the room gone: %+v %v", d, err)
	}
}

// Each step names its question (n): an answer or „50 на 50“ for another is refused; a reveal of the one before the
// question now (the others went on without the player: ArenaSync) is said as it was, of one older, ErrBehind.
func TestArenaQuestionNumbers(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	ids := w.arenaTogether(ana, bo)
	w.g.ArenaNextQuestion(ctx, ana, ids[0])
	n, _ := w.g.ArenaNextQuestion(ctx, bo, ids[1])
	if n.N != 1 {
		t.Fatalf("the first question's number: %d", n.N)
	}
	w.wait(time.Second)
	if err := w.g.ArenaAnswer(ctx, ana, ids[0], 2, 0, 1, false); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("an answer to the next: %v", err)
	}
	if _, err := w.g.ArenaHalf(ctx, ana, ids[0], 0); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("50 на 50 on the one before: %v", err)
	}
	w.wait(ArenaClock + ArenaClamp)
	first, err := w.g.ArenaRevealed(ctx, ana, ids[0], 1)
	if err != nil {
		t.Fatal(err)
	}
	// Ана goes on; Бо, slow, ArenaSync behind.
	w.g.ArenaNextQuestion(ctx, ana, ids[0])
	w.wait(ArenaSync)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.N != 2 || n.StartsIn != ArenaLead.Milliseconds() {
		t.Fatalf("the second: %+v", n)
	}
	w.wait(ArenaLead)
	if r, err := w.g.ArenaRevealed(ctx, bo, ids[1], 1); err != nil || !sameReveal(r, first) {
		t.Fatalf("Бо's reveal of the one before: %+v %v", r, err)
	}
	if err := w.g.ArenaAnswer(ctx, bo, ids[1], 1, 0, 1, false); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("an answer to the one before: %v", err)
	}
	w.wait(ArenaClock + ArenaClamp)
	if _, err := w.g.ArenaRevealed(ctx, ana, ids[0], 2); err != nil {
		t.Fatal(err)
	}
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.N != 3 {
		t.Fatalf("the third, Бо not waited for: %+v", n)
	}
	if _, err := w.g.ArenaRevealed(ctx, bo, ids[1], 1); !errors.Is(err, ErrBehind) {
		t.Fatalf("a reveal two behind: %v", err)
	}
	if _, err := w.g.ArenaRevealed(ctx, bo, ids[1], 4); !errors.Is(err, ErrArenaStep) {
		t.Fatalf("a reveal ahead: %v", err)
	}
}

// One of the final's two leaving between questions ends it at once: the other, a person still in, has won, and is
// told so by next (over) and finish.
func TestArenaFinalLeft(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	ids := w.arenaTogether(ana, bo)
	w.arenaRig(ids[0], sure(-1))
	for range 10 {
		w.arenaQuestion([]int64{ana, bo}, ids, func(m arenaMatch, k int) (int, float64) {
			return m.Ask.Right, []float64{0.2, 0.6}[k]
		})
	}
	if m := w.arena(ids[0]); len(m.Duel) != 2 || m.Over {
		t.Fatalf("not a final of the two: %v", m.Duel)
	}
	if d, err := w.g.ArenaLeave(ctx, bo, ids[1]); err != nil || d == nil || d.Place != 2 {
		t.Fatalf("Бо leaves the final: %+v %v", d, err)
	}
	if n, err := w.g.ArenaNextQuestion(ctx, ana, ids[0]); err != nil || !n.Over {
		t.Fatalf("Ана's next: %+v %v", n, err)
	}
	if f, err := w.g.ArenaFinish(ctx, ana, ids[0]); err != nil || f.Done == nil || f.Done.Place != 1 ||
		len(f.Places) != ArenaSeats {
		t.Fatalf("Ана's finish: %+v %v", f, err)
	}
}

// A question waits for every person to ask for it, ArenaSync at most: one gone quiet holds the others once, then
// isn't waited for until they ask again; one who leaves mid-question is counted at once, at the last place of those
// still in, and nobody waits for them (answered's gone).
func TestArenaSync(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cy := w.user(), w.user(), w.user()
	ids := w.arenaTogether(ana, bo, cy)
	users := []int64{ana, bo, cy}
	w.arenaQuestion(users, ids, func(arenaMatch, int) (int, float64) { return -1, 0 })

	// Цв goes quiet: Ана and Бо wait for them ArenaSync.
	for k := range 2 {
		if n, _ := w.g.ArenaNextQuestion(ctx, users[k], ids[k]); n.Wait == 0 {
			t.Fatalf("%d: not waiting for Цв: %+v", k, n)
		}
	}
	w.wait(ArenaSync - time.Millisecond)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Wait == 0 {
		t.Fatalf("served before ArenaSync: %+v", n)
	}
	w.wait(time.Millisecond)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Q == nil || n.StartsIn != ArenaLead.Milliseconds() {
		t.Fatalf("served after ArenaSync: %+v", n)
	}
	// Цв, in but silent, holds the reveal till the clock.
	w.arenaRig(ids[0], func(m *arenaMatch) {
		for i := range m.Ask.Plans {
			m.Ask.Plans[i].At = 1
		}
	})
	w.wait(2 * time.Second)
	for k := range 2 {
		if err := w.g.ArenaAnswer(ctx, users[k], ids[k], w.arenaN(ids[k]), 0, 1, false); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := w.g.ArenaRevealed(ctx, ana, ids[0], w.arenaN(ids[0])); !errors.Is(err, ErrTooEarly) {
		t.Fatalf("a reveal, Цв in and silent: %v", err)
	}
	w.wait(ArenaClock)
	if _, err := w.g.ArenaRevealed(ctx, ana, ids[0], w.arenaN(ids[0])); err != nil {
		t.Fatal(err)
	}
	// The next: Бо is waited for, Цв, who didn't ask for the last, isn't.
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Wait == 0 {
		t.Fatalf("not waiting for Бо: %+v", n)
	}
	if n, _ := w.g.ArenaNextQuestion(ctx, bo, ids[1]); n.Q == nil {
		t.Fatalf("waiting for one gone quiet, again: %+v", n)
	}
	// Бо leaves mid-question: the last of those still in, at once; gone for the others.
	m := w.arena(ids[0])
	in := len(m.alive())
	d, err := w.g.ArenaLeave(ctx, bo, ids[1])
	if err != nil || d == nil || d.Place != in {
		t.Fatalf("Бо leaves: %+v %v (%d in)", d, err, in)
	}
	got, err := w.g.ArenaAnsweredOf(ctx, ana, ids[0])
	if err != nil || !slices.Equal(got.Gone, []int{m.seatOf(ids[1])}) {
		t.Fatalf("answered, Бо gone: %+v %v", got, err)
	}
	if _, err := w.g.ArenaNextQuestion(ctx, bo, ids[1]); !errors.Is(err, ErrMatchOver) {
		t.Fatalf("Бо's next, gone: %v", err)
	}
	// The question's reveal says Бо left, and every one after it.
	rs, _ := w.arenaQuestion(users[:1], ids[:1], func(arenaMatch, int) (int, float64) { return -1, 0 })
	if !slices.Equal(rs[0].Left, []ArenaOut{{Seat: m.seatOf(ids[1]), Place: in}}) {
		t.Fatalf("the reveal's left: %+v", rs[0].Left)
	}
	// Цв, idle past ArenaIdle: counted as left, gone too; Ана plays on, waiting for nobody.
	w.wait(ArenaIdle)
	w.arenaQuestion(users[:1], ids[:1], func(arenaMatch, int) (int, float64) { return -1, 0 })
	if err := w.g.ArenaTidy(ctx); err != nil {
		t.Fatal(err)
	}
	m = w.arena(ids[0])
	if s := m.Seats[m.seatOf(ids[2])]; !s.Gone || s.Out == 0 || w.part(ids[2]).Done == nil {
		t.Fatalf("Цв, idle: %+v", s)
	}
	if got, _ := w.g.ArenaAnsweredOf(ctx, ana, ids[0]); len(got.Gone) != 2 {
		t.Fatalf("answered, both gone: %+v", got)
	}
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Q == nil || n.StartsIn != 0 {
		t.Fatalf("Ана alone now, at once: %+v", n)
	}
}

// One out and done watching while another person still plays is told what's decided so far, and the match goes on;
// with no person left in it, finishing plays the rest out at once, every seat placed.
func TestArenaFinishWhileOthersPlay(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	ids := w.arenaTogether(ana, bo)
	users := []int64{ana, bo}
	w.arenaRig(ids[0], sure(1))
	m := w.arena(ids[0])
	boSeat := m.seatOf(ids[1])
	// Ана never answers: out at the first cut. Бо answers right at once.
	for q := range 4 {
		rs, _ := w.arenaQuestion(users, ids, func(m arenaMatch, k int) (int, float64) {
			if k == 0 {
				return -1, 0
			}
			return m.Ask.Right, 0.1
		})
		if q == 3 && (rs[0].Done == nil || rs[0].Done.Place != ArenaSeats || rs[1].Done != nil) {
			t.Fatalf("the cut: Ана's %+v, Бо's %+v", rs[0].Done, rs[1].Done)
		}
	}
	// Ана, out, watching, never holds the next question; asking while Бо, the one still in, is silent, she waits
	// for him ArenaSync at most.
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Wait == 0 {
		t.Fatalf("Ана watching, before Бо asked: %+v", n)
	}
	w.wait(ArenaSync - time.Millisecond)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Wait == 0 {
		t.Fatalf("Ана watching, served before ArenaSync: %+v", n)
	}
	w.wait(time.Millisecond)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Q == nil || n.StartsIn != ArenaLead.Milliseconds() {
		t.Fatalf("Ана watching, Бо silent, after ArenaSync: %+v", n)
	}
	if n, _ := w.g.ArenaNextQuestion(ctx, bo, ids[1]); n.Q == nil || n.StartsIn != ArenaLead.Milliseconds() {
		t.Fatalf("Бо, Ана watching: %+v", n)
	}
	// The next: Бо asks first, served at once, Ана watching not waited for.
	w.wait(time.Second)
	if err := w.g.ArenaAnswer(ctx, bo, ids[1], w.arenaN(ids[1]), w.arena(ids[1]).Ask.Right, 0.1, false); err != nil {
		t.Fatal(err)
	}
	w.wait(ArenaClock + ArenaClamp)
	if _, err := w.g.ArenaRevealed(ctx, bo, ids[1], w.arenaN(ids[1])); err != nil {
		t.Fatal(err)
	}
	if n, _ := w.g.ArenaNextQuestion(ctx, bo, ids[1]); n.Q == nil {
		t.Fatalf("Бо first, Ана watching: %+v", n)
	}
	w.wait(time.Second)
	if err := w.g.ArenaAnswer(ctx, bo, ids[1], w.arenaN(ids[1]), w.arena(ids[1]).Ask.Right, 0.1, false); err != nil {
		t.Fatal(err)
	}
	w.wait(ArenaClock + ArenaClamp)
	if _, err := w.g.ArenaRevealed(ctx, bo, ids[1], w.arenaN(ids[1])); err != nil {
		t.Fatal(err)
	}
	f, err := w.g.ArenaFinish(ctx, ana, ids[0])
	if err != nil || f.Done == nil || f.Done.Place != ArenaSeats || len(f.Places) != 8 || w.arena(ids[0]).Over {
		t.Fatalf("Ана finishes, Бо in: %+v %v", f, err)
	}
	if got, _ := w.g.ArenaAnsweredOf(ctx, bo, ids[1]); !slices.Equal(got.Gone, []int{m.seatOf(ids[0])}) {
		t.Fatalf("Ана gone: %+v", got)
	}
	// Бо, alone: out at the next cut by answering nothing, and finishes: the rest played out.
	for range 3 {
		w.arenaQuestion(users[1:], ids[1:], func(arenaMatch, int) (int, float64) { return -1, 0 })
	}
	m = w.arena(ids[0])
	if m.Seats[boSeat].Out != 2 {
		t.Fatalf("Бо: %+v", m.Seats[boSeat])
	}
	f, err = w.g.ArenaFinish(ctx, bo, ids[1])
	if err != nil || f.Done == nil || len(f.Places) != ArenaSeats || !w.arena(ids[0]).Over {
		t.Fatalf("Бо finishes, nobody in: %+v %v", f, err)
	}
}

// A person gone from the game mid-match (their account deleted): their seat is gone, shown as „Играч“, and the others
// play on without waiting for them.
func TestArenaPersonDeleted(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	ids := w.arenaTogether(ana, bo)
	w.arenaQuestion([]int64{ana, bo}, ids, func(arenaMatch, int) (int, float64) { return -1, 0 })
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return Forget(tx, bo) }); err != nil {
		t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`DELETE FROM users WHERE id = ?`, bo); err != nil {
		t.Fatal(err)
	}
	m := w.arena(ids[0])
	seat := slices.IndexFunc(m.Seats, func(s arenaSeat) bool { return s.Match == ids[1] })
	r, err := w.g.ArenaRoomOf(ctx, ana, ids[0])
	if err != nil || r.Seats[seat].Name != "Играч" || r.Seats[seat].Face != nil || !r.Alone {
		t.Fatalf("the room, Бо gone: %+v %v", r.Seats[seat], err)
	}
	if got, _ := w.g.ArenaAnsweredOf(ctx, ana, ids[0]); !slices.Equal(got.Gone, []int{seat}) {
		t.Fatalf("answered: %+v", got)
	}
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Q == nil || n.StartsIn != 0 {
		t.Fatalf("Ана, alone now: %+v", n)
	}
}

// One whose page never asked for a question (a line lost as the room gathered) leaves free, even once the others have
// had their first: they played nothing. One who asked pays the last place.
func TestArenaLeaveBeforeTheirFirst(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cy := w.user(), w.user(), w.user()
	ids := w.arenaTogether(ana, bo, cy)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Wait == 0 {
		t.Fatalf("not waiting for the others: %+v", n)
	}
	if n, _ := w.g.ArenaNextQuestion(ctx, cy, ids[2]); n.Wait == 0 {
		t.Fatalf("not waiting for Бо: %+v", n)
	}
	w.wait(ArenaSync)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Q == nil || n.N != 1 {
		t.Fatalf("the first question, Бо silent: %+v", n)
	}
	d, err := w.g.ArenaLeave(ctx, bo, ids[1])
	if err != nil || d != nil {
		t.Fatalf("Бо, who never asked, leaves: %+v %v (want free)", d, err)
	}
	m := w.arena(ids[0])
	got, err := w.g.ArenaAnsweredOf(ctx, ana, ids[0])
	if err != nil || !slices.Contains(got.Gone, m.seatOf(ids[1])) {
		t.Fatalf("answered, Бо gone: %+v %v", got, err)
	}
	d, err = w.g.ArenaLeave(ctx, cy, ids[2])
	if err != nil || d == nil || d.Place == 0 {
		t.Fatalf("Цв, who asked, leaves: %+v %v (want counted)", d, err)
	}
}

// One counted already (cut while their page was gone, never having asked) who leaves after keeps the count and the
// place they were given: a leave is never free once a place is counted. One closed as left asks for nothing more.
func TestArenaLeaveAfterCounted(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	ids := w.arenaTogether(ana, bo)
	if n, _ := w.g.ArenaNextQuestion(ctx, ana, ids[0]); n.Wait == 0 {
		t.Fatalf("not waiting for Бо: %+v", n)
	}
	w.wait(ArenaSync)
	// the first round with Бо silent: last of all, without an answer
	for range 4 {
		w.arenaQuestion([]int64{ana}, ids[:1], func(arenaMatch, int) (int, float64) { return -1, 0 })
	}
	m := w.arena(ids[0])
	boSeat := m.seatOf(ids[1])
	if m.Seats[boSeat].Out == 0 {
		t.Fatalf("Бо, silent through round 1, still in: %+v", m.Seats[boSeat])
	}
	place := m.Seats[boSeat].Place
	d, err := w.g.ArenaLeave(ctx, bo, ids[1])
	if err != nil || d == nil || d.Place != place {
		t.Fatalf("Бо, counted at %d, leaves: %+v %v", place, d, err)
	}
	if got := w.arena(ids[0]).Seats[boSeat]; got.Place != place || got.Out != m.Seats[boSeat].Out {
		t.Fatalf("Бо's seat after the leave: %+v, was %+v", got, m.Seats[boSeat])
	}
}

// The first round's easiest (arenaVeryEasy) are easy questions among the third of them the most players know, as the
// game counts it; before it has counted, any easy one. The card dealt says easy.
func TestArenaVeryEasy(t *testing.T) {
	w := setup(t)
	b := w.g.Bank()
	r := rand.New(rand.NewPCG(3, 4))
	var easy []bank.Question
	for _, q := range b.Live("", "") {
		if arenaPlayable(q) && q.Base().Difficulty == bank.Easy {
			easy = append(easy, q)
		}
	}
	if len(easy) < 9 {
		t.Fatalf("the sample has %d easy questions for the Арена", len(easy))
	}
	// counted: each easy one a hardness of its own round the label's, the first third of them the easiest
	hard := &hardnesses{byID: map[string]float64{}}
	prior := hardnessOf(labelKnown[bank.Easy])
	at := func(i int) float64 { return prior - 1 + 0.01*float64(i) }
	for i, q := range easy {
		hard.byID[q.Base().ID] = at(i)
	}
	cut := at(len(easy) / 3)
	slots := []bank.Difficulty{arenaVeryEasy, arenaVeryEasy, arenaVeryEasy}
	for range 20 {
		for _, c := range drawArena(b, slots, nil, nil, nil, nil, hard, r) {
			q, _ := b.Get(c.ID)
			if c.D != bank.Easy || q.Base().Difficulty != bank.Easy || hard.of(q) > cut {
				t.Fatalf("an easiest card: %+v, its hardness %v (the easiest third: up to %v)", c, hard.of(q), cut)
			}
		}
	}
	// every one of the easiest seen already: an easy one not seen, never one seen again while those are left
	seen := map[string]int{}
	for _, q := range easy[:len(easy)/3+1] {
		seen[q.Base().ID] = 1
	}
	for range 20 {
		for _, c := range drawArena(b, slots, seen, nil, nil, nil, hard, r) {
			if seen[c.ID] > 0 {
				t.Fatalf("an easiest card seen again, unseen easy ones left: %+v", c)
			}
		}
	}
	// not counted yet: easy ones
	for _, c := range drawArena(b, slots, nil, nil, nil, nil, nil, r) {
		if q, _ := b.Get(c.ID); c.D != bank.Easy || q.Base().Difficulty != bank.Easy {
			t.Fatalf("an easiest card, nothing counted: %+v", c)
		}
	}
	// the rounds start with three of the easiest, and the final is medium
	if s := arenaSlots(); s[0] != arenaVeryEasy || s[3] != bank.Easy || s[len(s)-1] != bank.Medium {
		t.Fatalf("the slots: %v", s)
	}
}

// arenaModelQ is a question of a match's slot as a model of a match draws it: its hardness spread round its label's
// (the easiest slots' among the easiest third of the easy), a quarter of them true or false, of 12 to 24 words.
func arenaModelQ(d bank.Difficulty, final bool, r *rand.Rand) (arenaQ, int) {
	veryEasy := d == arenaVeryEasy
	if veryEasy { // an easy question, as the deal makes it (drawArena)
		d = bank.Easy
	}
	base := hardnessOf(labelKnown[d])
	h := base + 0.8*r.NormFloat64()
	for veryEasy && h > base-0.8*0.43 {
		h = base + 0.8*r.NormFloat64()
	}
	q := arenaQ{D: d, TF: r.Float64() < 0.25, Words: 12 + r.IntN(13), Hard: h, Final: final}
	if q.TF {
		return q, 2
	}
	return q, 4
}

// arenaModelMatch plays a model of a match through: twenty simulated seats of the server's abilities but seat 0, a
// person who knows as much as the average player (knows a question as a seat of ability nought, what the clock takes
// taken, and answers it in about `median` seconds; else guesses between 6 and 14.5 s) and takes no joker; median 0:
// seat 0 is a simulated seat too.
func arenaModelMatch(median float64, r *rand.Rand) arenaMatch {
	m := arenaMatch{}
	for range ArenaSeats {
		m.Seats = append(m.Seats, arenaOpponent("", r))
	}
	for _, d := range arenaSlots() {
		m.Deck = append(m.Deck, arenaCard{D: d})
	}
	for !m.Over && m.card() < len(m.Deck) {
		q, options := arenaModelQ(m.Deck[m.card()].D, m.Round >= finalRound, r)
		plans := m.plans(q, options, 0, r)
		if median > 0 && m.Seats[0].Out == 0 {
			plans = slices.DeleteFunc(plans, func(p arenaPlan) bool { return p.Seat == 0 })
			p := arenaPlan{Seat: 0, Pick: 1}
			if r.Float64() < sigmoid(-q.Hard)*arenaClockKnown {
				p.OK, p.At = true, ms(min(14.9, median*math.Exp(0.4*r.NormFloat64())))
			} else {
				p.At = ms(6 + 8.5*r.Float64())
				p.OK = r.IntN(options) == 0
			}
			plans = append(plans, p)
		}
		m.Ask = &arenaAsk{Options: make([]string, options), Plans: plans}
		m.reveal(nil)
	}
	return m
}

// The simulated seats are as hard to come through as they were before they knew questions as people do (the owner's
// easing, 8 Dec 2026): a model of an average person, at a quick, a usual and a slow pace, comes through the first round,
// to the final and to a win as often as against the seats before (their own model's numbers on this model of a match,
// measured then), and the seats differ as much as those did.
func TestArenaSeatsAsHard(t *testing.T) {
	// and they differ as much as those did: their опит, as it says how they play, spread about 159 either way then
	if sd := arenaBotScale * arenaWide; math.Abs(sd-159) > 16 {
		t.Errorf("the seats' опит spreads %.0f either way, those before %d", sd, 159)
	}
	r := rand.New(rand.NewPCG(3, 4))
	for _, c := range []struct{ median, round1, final, win float64 }{
		{3, 0.834, 0.273, 0.200},
		{4.5, 0.792, 0.224, 0.150},
		{6.5, 0.657, 0.121, 0.062},
	} {
		const n = 20000
		var round1, final, win float64
		for range n {
			s := arenaModelMatch(c.median, r).Seats[0]
			if s.Out == 0 || s.Out > 1 {
				round1++
			}
			if s.Place <= 2 {
				final++
			}
			if s.Place == 1 {
				win++
			}
		}
		round1, final, win = round1/n, final/n, win/n
		t.Logf("%.1f s: through round 1 %.3f (before %.3f), to the final %.3f (%.3f), a win %.3f (%.3f)",
			c.median, round1, c.round1, final, c.final, win, c.win)
		if math.Abs(round1-c.round1) > 0.015 || math.Abs(final-c.final) > 0.012 || math.Abs(win-c.win) > 0.01 {
			t.Errorf("%.1f s: %.3f, %.3f, %.3f against %+v", c.median, round1, final, win, c)
		}
	}
}

// A simulated seat's опит says how it plays: of two seats a gap of опит apart, the one above places above the other as
// often as the rating expects of the gap (arenaExpect), so that a match against them is counted fairly.
func TestArenaSeatsShowTheirOpit(t *testing.T) {
	r := rand.New(rand.NewPCG(5, 6))
	type bin struct{ n, above, expect float64 }
	bins := make([]bin, 6)
	for range 4000 {
		m := arenaModelMatch(0, r)
		for i, a := range m.Seats {
			for _, b := range m.Seats[i+1:] {
				hi, lo := a, b
				if b.Exp > a.Exp {
					hi, lo = b, a
				}
				k := (hi.Exp - lo.Exp) / 50
				if k >= len(bins) {
					continue
				}
				bins[k].n++
				bins[k].expect += arenaExpect(float64(hi.Exp), float64(lo.Exp))
				if hi.Place < lo.Place {
					bins[k].above++
				}
			}
		}
	}
	for k, b := range bins {
		above, expect := b.above/b.n, b.expect/b.n
		t.Logf("a gap of %d–%d: above %.3f, expected %.3f (%.0f pairs)", k*50, k*50+49, above, expect, b.n)
		if b.n > 5000 && math.Abs(above-expect) > 0.012 {
			t.Errorf("a gap of %d–%d: above %.3f, the rating expects %.3f", k*50, k*50+49, above, expect)
		}
	}
}
