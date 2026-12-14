package play

import (
	"testing"
	"time"
)

// A game that ended without its news on screen waits for Днес, once; news told with a game tells every game
// finished before it too, and one too old is let go.
func TestUntold(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	untold := func() int64 {
		t.Helper()
		id, err := w.g.Untold(ctx, ana)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	if id := untold(); id != 0 {
		t.Fatalf("before a game: %d", id)
	}
	// The day, its last question let run out (its result never shown): its news waits, and isn't told by news of no
	// game.
	s, _ := w.g.StartDay(ctx, ana)
	w.play(ana, s.ID, repeat(w.right, Length)...)
	if id := untold(); id != s.ID {
		t.Fatalf("the day untold: %d, not %d", id, s.ID)
	}
	w.g.NewsOf(ctx, ana, 0)
	if id := untold(); id != s.ID {
		t.Fatalf("told by news of no game: %d", id)
	}
	n, err := w.g.NewsOf(ctx, ana, s.ID)
	if err != nil || n.Ink == 0 || !n.FirstInk {
		t.Fatalf("the day's news: %+v, %v", n, err)
	}
	if again, err := w.g.NewsOf(ctx, ana, s.ID); err != nil || again.FirstInk || again.Ink != n.Ink {
		t.Fatalf("the same result on a second visit: %+v, %v", again, err)
	}
	if id := untold(); id != 0 {
		t.Fatalf("told, still untold: %d", id)
	}
	// Two games, the news of the second: both told.
	a, _ := w.g.StartChapter(ctx, ana, "history")
	w.play(ana, a.ID, repeat(w.wrong, Length)...)
	w.wait(time.Minute)
	b, _ := w.g.StartChapter(ctx, ana, "history")
	w.play(ana, b.ID, repeat(w.wrong, Length)...)
	if id := untold(); id != b.ID {
		t.Fatalf("the latest untold: %d, not %d", id, b.ID)
	}
	if n, _ := w.g.NewsOf(ctx, ana, b.ID); n.Ink != 0 || n.MetBefore != 0 {
		t.Fatalf("a game of wrong answers: %+v", n)
	}
	if id := untold(); id != 0 {
		t.Fatalf("the earlier game still untold: %d", id)
	}
	// A game too long ago is let go.
	c, _ := w.g.StartChapter(ctx, ana, "history")
	w.play(ana, c.ID, repeat(w.wrong, Length)...)
	w.wait(UntoldWithin + time.Hour)
	if id := untold(); id != 0 {
		t.Fatalf("an old game untold: %d", id)
	}
}

// Two devices asking for the same result see the same count. Only one sees the first ink.
func TestFirstInkOnce(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	for day := range 3 {
		s, err := w.g.StartDay(ctx, ana)
		if err != nil {
			t.Fatal(err)
		}
		answer := w.right
		if day == 0 {
			answer = w.wrong // A book of grey facts has yet to see its first ink.
		}
		w.play(ana, s.ID, repeat(answer, Length)...)
		type result struct {
			n   News
			err error
		}
		results := make(chan result, 2)
		for range 2 {
			go func() {
				n, err := w.g.NewsOf(ctx, ana, s.ID)
				results <- result{n, err}
			}()
		}
		a, b := <-results, <-results
		if a.err != nil || b.err != nil || a.n.Ink != b.n.Ink || (a.n.Ink > 0) != (day > 0) ||
			(a.n.FirstInk || b.n.FirstInk) != (day == 1) || a.n.FirstInk && b.n.FirstInk {
			t.Fatalf("day %d: %+v, %+v", day, a, b)
		}
		w.wait(24 * time.Hour)
	}
}

// A game's news counts the facts it put in the almanac (a question's first right answer, once), says of the player's
// first game that it's the first, and tells a bad game nothing it didn't bring.
func TestNewsFacts(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	right, wrong := w.right, w.wrong
	s, _ := w.g.StartChapter(ctx, ana, "history")
	w.play(ana, s.ID, right, right, right, wrong, wrong, wrong, wrong, wrong, wrong, wrong)
	n, err := w.g.NewsOf(ctx, ana, s.ID)
	if err != nil {
		t.Fatal(err)
	}
	if n.Ink != 0 || n.MetBefore != 0 {
		t.Fatalf("a first game, three right: %+v", n)
	}
	s, _ = w.g.StartChapter(ctx, ana, "history")
	w.play(ana, s.ID, repeat(wrong, Length)...)
	n, _ = w.g.NewsOf(ctx, ana, s.ID)
	if n.Ink != 0 || n.Rose != nil {
		t.Fatalf("a second game, all wrong: %+v", n)
	}
}
