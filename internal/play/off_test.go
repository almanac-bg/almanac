package play

import (
	"slices"
	"testing"

	"github.com/almanac-bg/almanac/internal/bank"
)

// „Подсказки“ are dealt (DECISIONS.md, „Points“): one in every day's issue, in the medium band, and in chapter games
// and duels by turns with the split (sharedKinds).
func TestCluesDealt(t *testing.T) {
	w := setup(t)
	w.use(biggerSample(t, 20))
	ctx := t.Context()
	b := w.inPlay.Load()
	if !bank.KindOn("clues") {
		t.Fatal("clues are off")
	}
	clues := func(picks []Pick) int {
		n := 0
		for _, p := range picks {
			if q, ok := b.Get(p.ID); ok && q.Base().Type == "clues" {
				n++
			}
		}
		return n
	}
	if err := w.g.EnsureDays(ctx); err != nil {
		t.Fatal(err)
	}
	rows, err := w.db.Read.Query(`SELECT day, questions FROM days`)
	if err != nil {
		t.Fatal(err)
	}
	days := 0
	for rows.Next() {
		var day, s string
		_ = rows.Scan(&day, &s)
		days++
		if n := clues(mustPicks(t, s)); n != 1 {
			t.Errorf("the day %s deals %d clues, not one", day, n)
		}
	}
	rows.Close()
	if days < 2 {
		t.Fatalf("%d days drawn", days)
	}
	dealt := 0
	for _, c := range b.Categories {
		for range 2 {
			s, err := w.g.StartChapter(ctx, w.user(), c.ID)
			if err != nil {
				t.Fatal(err)
			}
			dealt += clues(w.picks(s.ID))
		}
	}
	for range 6 {
		a, o := w.user(), w.user()
		w.befriend(a, o)
		id, err := w.g.DuelFriend(ctx, a, o)
		if err != nil {
			t.Fatal(err)
		}
		dealt += clues(w.picks(w.playSide(a, id, nil)))
	}
	if dealt == 0 {
		t.Error("no chapter game nor duel dealt clues")
	}
}

// A day ahead whose question changed its kind since it was drawn (a choice made a match again) is drawn again after
// tomorrow, by the day's shape; tomorrow, and today, stay as drawn.
func TestDayShapeKeptAhead(t *testing.T) {
	w := setup(t)
	w.use(biggerSample(t, 20))
	ctx := t.Context()
	if err := w.g.EnsureDays(ctx); err != nil {
		t.Fatal(err)
	}
	b := w.inPlay.Load()
	read := func(day string) []Pick {
		var s string
		if err := w.db.Read.QueryRow(`SELECT questions FROM days WHERE day = ?`, day).Scan(&s); err != nil {
			t.Fatalf("%s: %v", day, err)
		}
		return mustPicks(t, s)
	}
	today := w.g.Today()
	tomorrow, after := DayShift(today, 1), DayShift(today, 2)
	before := map[string][]Pick{tomorrow: read(tomorrow), after: read(after)}
	for _, day := range []string{tomorrow, after} {
		if !shaped(b, before[day]) {
			t.Fatalf("%s isn't of the day's kinds as drawn", day)
		}
	}
	// A choice of each day turns into a true-or-not: the day's kinds aren't its shape any more.
	turned := map[string]string{}
	for _, day := range []string{tomorrow, after} {
		for _, p := range before[day] {
			if q, _ := b.Get(p.ID); q.Base().Type == "choice" && !bank.HasPictures(q) {
				turned[day] = p.ID
				break
			}
		}
	}
	qs := slices.Clone(b.Questions)
	for i, q := range qs {
		for _, id := range turned {
			if q.Base().ID == id {
				c := q.(*bank.Choice)
				qs[i] = &bank.TrueFalse{Head: bank.Head{ID: id, Type: "truefalse", Difficulty: c.Difficulty,
					Text: "Твърдение.", Category: c.Category}, Answer: true, Tail: c.Tail}
			}
		}
	}
	changed := bank.Of(b.Categories, qs)
	if shaped(changed, before[after]) {
		t.Fatal("a day with a choice turned into a true-or-not still has the day's kinds")
	}
	w.swap(changed)
	if err := w.g.EnsureDays(ctx); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(read(tomorrow), before[tomorrow]) {
		t.Error("tomorrow was drawn again")
	}
	if again := read(after); slices.Equal(again, before[after]) || !shaped(changed, again) {
		t.Errorf("the day after tomorrow, misshapen, wasn't drawn again by the day's kinds: %v", again)
	}
}
