package play

import "testing"

// Yesterday's issue is still played on for DayGrace after midnight: until then no other game deals its questions, or a
// player with it half-way meets one, with its answer, before the issue asks it.
func TestYesterdaysQuestionsKeptOutInTheGrace(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	w.at(29, 23, 58, 0) // the sample's questions are old by then (NewHeld aside)
	if err := w.g.EnsureDays(ctx); err != nil {
		t.Fatal(err)
	}
	s, err := w.g.StartDay(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	w.playOn(ana, s.ID, 0, repeat(w.right, 4)...)
	left := map[string]bool{}
	for _, p := range w.picks(s.ID)[4:] {
		left[p.ID] = true
	}
	w.at(30, 0, 5, 0)
	if err := w.g.EnsureDays(ctx); err != nil {
		t.Fatal(err)
	}
	if open, err := w.g.Unfinished(ctx, ana); err != nil || open == nil {
		t.Fatalf("yesterday's issue isn't open: %v %v", open, err)
	}
	games, met := 0, 0
	for _, c := range w.b.Categories {
		for range 5 {
			g, err := w.g.StartChapter(ctx, ana, c.ID)
			if err != nil {
				t.Fatal(err)
			}
			games++
			if n := overlap(w.picks(g.ID), left); n > 0 {
				met++
			}
		}
	}
	if met > 0 {
		t.Errorf("%d of %d chapter games dealt a question the open issue hasn't asked yet", met, games)
	}
}
