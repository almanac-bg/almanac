package play

import (
	"errors"
	"slices"
	"testing"
	"time"
)

// A fact missed in the issue comes back a week after, once the day's ten are played, a few a day: right, it's in ink
// (as the whole rule writes the book too); missed, it stays in pencil and comes back a week after that answer. One
// recall a day; one left half-way goes on.
func TestRecall(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	day := 24 * time.Hour
	// The day's ten and an old chapter's game, all missed: their facts in pencil.
	w.dayGame(ana, nil, repeat(w.wrong, Length)...)
	w.oldGame(ana, func(int) bool { return false })
	pencil := []string{}
	for id, ink := range w.book(ana) {
		if q, ok := w.b.Get(id); ok && !ink && q.Extra().Fact != "" {
			pencil = append(pencil, id)
		}
	}
	if len(pencil) < 2*RecallMost {
		t.Fatalf("the day wrote %d facts in pencil", len(pencil))
	}
	due := func() int {
		t.Helper()
		n, err := w.g.RecallDue(ctx, ana)
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	noRecall := func(when string) {
		t.Helper()
		if _, err := w.g.StartRecall(ctx, ana); !errors.Is(err, ErrNoRecall) {
			t.Fatalf("%s: a recall (%v)", when, err)
		}
	}
	if due() != 0 {
		t.Fatal("back the same day")
	}
	noRecall("the same day")

	// Six days on, nothing yet.
	w.wait(6 * day)
	w.dayGame(ana, nil)
	if due() != 0 {
		t.Fatal("back after six days")
	}
	// A week on: nothing before the day's ten are played, then RecallMost of them.
	w.wait(day)
	if due() != 0 {
		t.Fatal("back before the day's ten")
	}
	noRecall("before the day's ten")
	w.dayGame(ana, nil)
	if n := due(); n != RecallMost {
		t.Fatalf("%d back, want %d", n, RecallMost)
	}
	s, err := w.g.StartRecall(ctx, ana)
	if err != nil || s.Kind != "recall" || s.Total != RecallMost {
		t.Fatalf("the recall: %+v %v", s, err)
	}
	picks := w.picks(s.ID)
	for _, p := range picks {
		if !slices.Contains(pencil, p.ID) {
			t.Fatalf("recalled %s, not a fact in pencil from a week ago", p.ID)
		}
	}
	// Each says since when its fact is in pencil: the day it was last met, a week ago.
	if shown, err := w.g.Show(ctx, ana, s.ID); err != nil || shown.Question == nil ||
		shown.Question.Pencilled != DayShift(w.g.Today(), -RecallAfter) {
		t.Fatalf("the first recalled in pencil since %+v (%v), want %s", shown.Question, err, DayShift(w.g.Today(), -RecallAfter))
	}
	// Left after its first answer, it goes on where it was.
	w.play(ana, s.ID, w.right)
	again, err := w.g.StartRecall(ctx, ana)
	if err != nil || again.ID != s.ID || again.At != 1 {
		t.Fatalf("the recall again: %+v %v", again, err)
	}
	if r, err := w.g.RecalledOn(ctx, ana, w.g.Today()); err != nil || r != nil {
		t.Fatalf("recalled, half-way: %+v %v", r, err)
	}
	w.playOn(ana, s.ID, 1, w.wrong, w.right)
	w.g.AfterWait(ctx, ana)
	// Finished, the day's result says how it went: two of the three in ink.
	if r, err := w.g.RecalledOn(ctx, ana, w.g.Today()); err != nil || r == nil || r.Right != 2 || r.Of != RecallMost {
		t.Fatalf("recalled: %+v %v", r, err)
	}
	book := w.book(ana)
	if !book[picks[0].ID] || book[picks[1].ID] || !book[picks[2].ID] {
		t.Fatalf("after the recall (right, wrong, right): %v %v %v", book[picks[0].ID], book[picks[1].ID],
			book[picks[2].ID])
	}
	w.consistent(ana)
	if due() != 0 {
		t.Fatal("a second recall the same day")
	}
	noRecall("after today's")

	// The next day, the next three; the one missed again waits a week from its miss.
	w.wait(day)
	w.dayGame(ana, nil)
	next, err := w.g.StartRecall(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range w.picks(next.ID) {
		if slices.ContainsFunc(picks, func(q Pick) bool { return q.ID == p.ID }) {
			t.Fatalf("%s back again the day after", p.ID)
		}
	}
	w.play(ana, next.ID, repeat(w.right, RecallMost)...)
	// Day after day, all recalled right, the longest waiting first: the one missed again comes back a week after its
	// miss at the soonest, never before.
	for k := 2; ; k++ {
		w.wait(day)
		w.dayGame(ana, nil)
		if k > 3*RecallAfter {
			t.Fatal("the fact missed again never back")
		}
		s, err := w.g.StartRecall(ctx, ana)
		if errors.Is(err, ErrNoRecall) {
			continue // nothing due today: a fact met again (the day's ten may deal one met before) waits anew
		}
		if err != nil {
			t.Fatalf("day %d after the miss: %v", k, err)
		}
		back := slices.ContainsFunc(w.picks(s.ID), func(q Pick) bool { return q.ID == picks[1].ID })
		if back && k < RecallAfter {
			t.Fatalf("the fact missed again back %d days after", k)
		}
		w.play(ana, s.ID, repeat(w.right, s.Total)...)
		if back {
			break
		}
	}
}

// A recall's ink counts toward the chapters' grades, as the issue's does.
func TestRecallCountsTowardGrades(t *testing.T) {
	lowLadder(t) // a grade from a first fact in ink: every chapter's ink is kept
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	w.dayGame(ana, nil, repeat(w.wrong, Length)...)
	w.oldGame(ana, func(int) bool { return false })
	w.wait(7 * 24 * time.Hour)
	w.dayGame(ana, nil)
	w.g.AfterWait(ctx, ana)
	inkOf := func() int {
		t.Helper()
		ranks, err := w.g.RanksOf(ctx, ana)
		if err != nil {
			t.Fatal(err)
		}
		n := 0
		for _, r := range ranks {
			n += r.Ink
		}
		return n
	}
	before := inkOf()
	s, err := w.g.StartRecall(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	w.play(ana, s.ID, repeat(w.right, s.Total)...)
	w.g.AfterWait(ctx, ana)
	if got := inkOf(); got != before+s.Total {
		t.Fatalf("ink %d after a recall of %d, from %d", got, s.Total, before)
	}
}

// A fact recalled stays in ink when the book is written again by the whole rule (a merge, a game found a script's),
// though the Арена served its question before: in pencil for that, recalled right, it's known.
func TestRecallInkKeptByTheRule(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	w.dayGame(ana, nil, repeat(w.wrong, Length)...)
	w.oldGame(ana, func(int) bool { return false })
	// The Арена served every fact in pencil before it was written.
	res, err := w.db.Write.Exec(`INSERT INTO arena_matches (user_id, created, touched, ended, state) VALUES (?, 0, 0, 0, '{}')`, ana)
	if err != nil {
		t.Fatal(err)
	}
	match, _ := res.LastInsertId()
	n := 0
	for id, ink := range w.book(ana) {
		if !ink {
			if _, err := w.db.Write.Exec(`INSERT INTO arena_answers (match_id, n, question_id, pick, is_right, ms, at)
				VALUES (?, ?, ?, 0, 0, 1000, 0)`, match, n, id); err != nil {
				t.Fatal(err)
			}
			n++
		}
	}
	w.wait(7 * 24 * time.Hour)
	w.dayGame(ana, nil)
	s, err := w.g.StartRecall(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	w.play(ana, s.ID, repeat(w.right, s.Total)...)
	for _, p := range w.picks(s.ID) {
		if !w.book(ana)[p.ID] {
			t.Fatalf("%s recalled right, not in ink", p.ID)
		}
	}
	w.consistent(ana)
}

// A recall left half-way counts what it wrote in ink toward the grades once its day is over, as a day's issue left
// does: its seal never stays behind its ink.
func TestRecallLeftCountsOnceItsDayIsOver(t *testing.T) {
	lowLadder(t)
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	w.dayGame(ana, nil, repeat(w.wrong, Length)...)
	w.oldGame(ana, func(int) bool { return false })
	w.wait(7 * 24 * time.Hour)
	w.dayGame(ana, nil)
	w.g.AfterWait(ctx, ana)
	s, err := w.g.StartRecall(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	w.play(ana, s.ID, w.right) // and left
	inkOf := func() int {
		t.Helper()
		ranks, err := w.g.RanksOf(ctx, ana)
		if err != nil {
			t.Fatal(err)
		}
		n := 0
		for _, r := range ranks {
			n += r.Ink
		}
		return n
	}
	before := inkOf()
	w.wait(24 * time.Hour)
	w.dayGame(ana, nil, repeat(w.wrong, Length)...) // the next day's issue counts the grades again, all missed
	w.g.AfterWait(ctx, ana)
	if got := inkOf(); got != before+1 {
		t.Fatalf("ink %d after a recall left with one right, from %d", got, before)
	}
}
