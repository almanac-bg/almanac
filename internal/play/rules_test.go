package play

import (
	"database/sql"
	"encoding/json"
	"slices"
	"testing"
)

// overlap is how many of the picks are among the questions.
func overlap(picks []Pick, questions map[string]bool) int {
	n := 0
	for _, p := range picks {
		if questions[p.ID] {
			n++
		}
	}
	return n
}

// The day's ten are among the questions kept out of every other game (the Арена's: TestArenaDeck).
func TestDayQuestionsKeptOut(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	day, err := w.g.StartDay(ctx, w.user())
	if err != nil {
		t.Fatal(err)
	}
	today, err := w.g.DayQuestions(ctx)
	// The day's ten among them, and any question new to the bank (unproven: the sample's newest are).
	if err != nil || overlap(w.picks(day.ID), today) != Length {
		t.Fatalf("today's questions: %v %v", today, err)
	}
}

func TestRunEndedByTheClock(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	// lastRunsOut plays a run to its last question, shows it and lets its time run out; the next look ends the run.
	lastRunsOut := func(user, runID int64, answer func(int64, int) json.RawMessage) {
		w.play(user, runID, repeat(answer, Length-1)...)
		w.show(user, runID)
		w.wait(pastLimit)
		if s, err := w.g.State(ctx, user, runID); err != nil || !s.Done {
			t.Fatalf("the run after its time ran out: %+v %v", s, err)
		}
	}

	// Ana's day ends on the clock, and counts for her streak.
	day, err := w.g.StartDay(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	lastRunsOut(ana, day.ID, w.right)
	if s, _ := w.g.StreakOf(ctx, ana); s.Days != 1 {
		t.Fatal("a day ended by the clock earned nothing")
	}
}

func TestMergeBringsProgress(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	guest, owner := w.user(), w.user()
	merge := func(from, to int64) {
		t.Helper()
		if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return w.g.Merge(tx, from, to) }); err != nil {
			t.Fatal(err)
		}
		_, _ = w.db.Write.Exec(`DELETE FROM users WHERE id = ?`, from) // as signing in does
	}

	// The guest's ranks: the higher of the two in each chapter, as a rank never falls.
	for _, q := range []string{
		`INSERT INTO ranks (user_id, chapter, level, ink, told) VALUES
			(?1, 'geography', 3, 18, 3), (?1, 'history', 1, 2, 1)`,
		`INSERT INTO ranks (user_id, chapter, level, ink, told) VALUES (?2, 'history', 2, 6, 2)`,
	} {
		if _, err := w.db.Write.Exec(q, guest, owner); err != nil {
			t.Fatal(err)
		}
	}
	merge(guest, owner)
	ranks, _ := w.g.RanksOf(ctx, owner)
	for _, r := range ranks {
		want := map[string]int{"geography": 3, "history": 2}[r.Chapter]
		if r.Level != want {
			t.Errorf("%s after: %+v, want level %d", r.Chapter, r, want)
		}
	}
}

// Each question has its own floor: three orders put down in a second each are no person's; three statements judged in
// a second each are.
func TestScriptPacedByFloor(t *testing.T) {
	w := setup(t)
	of := func(typ string) []Pick {
		qs := w.b.Live("", typ)
		if len(qs) == 0 {
			t.Fatalf("no %s question in the sample bank", typ)
		}
		return slices.Repeat([]Pick{{ID: qs[0].Base().ID}}, MostQuick+1)
	}
	second := map[int]int64{0: 1000, 1: 1000, 2: 1000}
	if !scriptPaced(w.b, of("order"), second) {
		t.Fatal("three orders put down in a second each count as a person's")
	}
	if scriptPaced(w.b, of("truefalse"), second) {
		t.Fatal("three statements judged in a second each count as a script's")
	}
}
