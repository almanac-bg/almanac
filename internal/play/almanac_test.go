package play

import (
	"database/sql"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/almanac-bg/almanac/internal/bank"
)

// knows gives a player right answers to these questions, in a game of their own (as many games would), one after
// another from the start of time: their book written as the rule writes it (pencil: ink.go).
func (w *world) knows(user int64, ids ...string) {
	w.t.Helper()
	w.knowsAt(user, 0, ids...)
}

// knowsAt is knows from a time on.
func (w *world) knowsAt(user, at int64, ids ...string) {
	w.t.Helper()
	res, err := w.db.Write.Exec(`INSERT INTO runs (user_id, kind, questions, started_at, finished_at) VALUES (?, 'chapter', '[]', 0, 0)`, user)
	if err != nil {
		w.t.Fatal(err)
	}
	run, _ := res.LastInsertId()
	for n, id := range ids {
		if _, err := w.db.Write.Exec(`INSERT INTO answers (run_id, n, question_id, given, score, is_right, ms, at)
			VALUES (?, ?, ?, '{}', 1, 1, 3000, ?)`, run, n, id, at+int64(n)); err != nil {
			w.t.Fatal(err)
		}
	}
	w.rewrite(user)
}

// rewrite writes a player's book again from their answers (rewriteFacts), as after answers put in by hand.
func (w *world) rewrite(user int64) {
	w.t.Helper()
	if err := w.db.Tx(w.t.Context(), func(tx *sql.Tx) error { return rewriteFacts(tx, user) }); err != nil {
		w.t.Fatal(err)
	}
}

// The almanac has every fact met, once: a question with a fact, answered right or wrong, or let run out, in grey
// outside the day's issue; never one without a fact; and a question met again is the same entry.
func TestFactsCollected(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	run, err := w.g.StartChapter(ctx, ana, "history")
	if err != nil {
		t.Fatal(err)
	}
	answers := make([]func(int64, int) json.RawMessage, Length)
	for n := range answers {
		answers[n] = w.right
		if n%2 == 1 {
			answers[n] = w.wrong
		}
	}
	w.play(ana, run.ID, answers...)
	want := 0
	var ids []string
	for _, p := range w.picks(run.ID) {
		if q, _ := w.b.Get(p.ID); q.Extra().Fact != "" {
			want++
			ids = append(ids, p.ID)
		}
	}
	alm, err := w.g.AlmanacOf(ctx, ana, AlmanacQuery{Limit: AlmanacPage})
	if err != nil || len(alm.Facts) != want || alm.Found != want || len(alm.Ink) != 0 ||
		slices.ContainsFunc(alm.Facts, func(l Learned) bool { return l.Ink }) {
		t.Fatalf("%d facts in the almanac after a chapter's game half right, want %d in grey (ink %v, %v)",
			len(alm.Facts), want, alm.Ink, err)
	}
	w.knows(ana, ids...)
	if alm, _ := w.g.AlmanacOf(ctx, ana, AlmanacQuery{Limit: AlmanacPage}); alm.Found != want {
		t.Fatalf("the almanac: %d facts, want %d: one met again is one entry", alm.Found, want)
	}
}

// The almanac reads in the order the facts were learned; a statement is its own headline (no question), marked if it
// isn't so.
func TestAlmanacEntries(t *testing.T) {
	w := setup(t)
	ana := w.user()
	var truth, untruth, choice string
	for _, q := range w.b.Live("", "") {
		if q.Extra().Fact == "" {
			continue
		}
		switch tf, ok := q.(*bank.TrueFalse); {
		case ok && tf.Answer && truth == "":
			truth = q.Base().ID
		case ok && !tf.Answer && untruth == "":
			untruth = q.Base().ID
		case !ok && choice == "" && q.Base().Type == "choice":
			choice = q.Base().ID
		}
	}
	if truth == "" || untruth == "" || choice == "" {
		t.Fatal("the sample lacks a true statement, an untrue one or a choice, each with a fact")
	}
	w.knowsAt(ana, 2000, truth, untruth)
	w.knowsAt(ana, 1000, choice)
	alm, err := w.g.AlmanacOf(t.Context(), ana, AlmanacQuery{Limit: AlmanacPage})
	if err != nil || len(alm.Facts) != 3 {
		t.Fatalf("%d facts (%v)", len(alm.Facts), err)
	}
	if got := []string{alm.Facts[0].ID, alm.Facts[1].ID, alm.Facts[2].ID}; !slices.Equal(got, []string{untruth, truth, choice}) {
		t.Fatalf("not the latest learned first: %v", got)
	}
	byID := map[string]Learned{}
	for _, f := range alm.Facts {
		byID[f.ID] = f
	}
	if f := byID[choice]; f.Question == "" {
		t.Fatalf("a choice: %+v", f)
	}
	if f := byID[truth]; f.Question != "" || f.Untrue {
		t.Fatalf("a true statement: %+v", f)
	}
	if f := byID[untruth]; f.Question != "" || !f.Untrue || f.Answer == "Невярно" {
		t.Fatalf("an untrue statement: %+v", f)
	}
}

// Each entry has its number in its chapter, the first written 1, the same in a search and on any page, as a book
// numbers its entries; and cites the pages it was checked on, a page's address only.
func TestAlmanacNumbersAndSources(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	var ids []string
	for _, chapter := range []string{"history", "movies"} {
		n := 0
		for _, q := range w.b.Live(chapter, "") {
			if q.Extra().Fact != "" && n < 3 {
				ids, n = append(ids, q.Base().ID), n+1
			}
		}
	}
	if len(ids) != 6 {
		t.Fatalf("the sample lacks three facts in History and three in Кино: %v", ids)
	}
	// History's three, then Кино's, one after another.
	w.knows(ana, ids...)
	mustQuestion(t, w, ids[1]).Extra().Sources = []string{"https://bg.wikipedia.org/wiki/Аспарух", "http://example.com/x",
		"javascript:alert(1)"}
	a, err := w.g.AlmanacOf(ctx, ana, AlmanacQuery{Chapter: "history", Limit: AlmanacPage})
	if err != nil || len(a.Facts) != 3 {
		t.Fatalf("history: %d facts (%v)", len(a.Facts), err)
	}
	for i, f := range a.Facts {
		if f.N != 3-i {
			t.Fatalf("entry %d of History, the latest first, is № %d, not %d", i, f.N, 3-i)
		}
	}
	if got := a.Facts[1].Sources; !slices.Equal(got, []string{"https://bg.wikipedia.org/wiki/Аспарух"}) {
		t.Fatalf("an entry's sources, a page's address only: %v", got)
	}
	if a.Facts[0].Sources != nil {
		t.Fatalf("an entry with no sources cites %v", a.Facts[0].Sources)
	}
	// Кино's count from 1, whatever History had; the book's whole, from the first written.
	if a, _ = w.g.AlmanacOf(ctx, ana, AlmanacQuery{Chapter: "movies", Limit: AlmanacPage}); a.Facts[0].N != 3 || a.Facts[2].N != 1 {
		t.Fatalf("Кино's entries: %+v", a.Facts)
	}
	if a, _ = w.g.AlmanacOf(ctx, ana, AlmanacQuery{Limit: AlmanacPage}); a.Facts[0].N != 6 {
		t.Fatalf("the book's latest entry is № %d of 6", a.Facts[0].N)
	}
	// Found by its words, or on the page after, an entry keeps its number.
	first := mustQuestion(t, w, ids[0])
	if a, _ = w.g.AlmanacOf(ctx, ana, AlmanacQuery{Chapter: "history", Search: first.Extra().Fact, Limit: AlmanacPage}); len(a.Facts) != 1 || a.Facts[0].N != 1 {
		t.Fatalf("History's first, found by its fact: %+v", a.Facts)
	}
	if a, _ = w.g.AlmanacOf(ctx, ana, AlmanacQuery{Chapter: "history", Page: 1, Limit: 2}); len(a.Facts) != 1 || a.Facts[0].N != 1 {
		t.Fatalf("History's second page of twos: %+v", a.Facts)
	}
}

// A picture question's entry shows its picture, as the play screen has it, with its credit: the one over the question,
// or a choice of pictures' answer; a question without one has none.
func TestAlmanacPictures(t *testing.T) {
	w := setup(t)
	ana := w.user()
	var over, options, plain bank.Question
	for _, q := range w.b.Live("", "") {
		if q.Extra().Fact == "" {
			continue
		}
		c, choice := q.(*bank.Choice)
		switch {
		case q.Extra().Image != nil && over == nil:
			over = q
		case choice && len(c.Pictures) > 0 && options == nil:
			options = q
		case !bank.HasPictures(q) && plain == nil:
			plain = q
		}
	}
	if over == nil || options == nil || plain == nil {
		t.Fatal("the sample lacks a picture over a question, a choice of pictures or a question without one, each with a fact")
	}
	w.knows(ana, over.Base().ID, options.Base().ID, plain.Base().ID)
	alm, err := w.g.AlmanacOf(t.Context(), ana, AlmanacQuery{Limit: AlmanacPage})
	if err != nil || len(alm.Facts) != 3 {
		t.Fatalf("%d facts (%v)", len(alm.Facts), err)
	}
	byID := map[string]Learned{}
	for _, f := range alm.Facts {
		byID[f.ID] = f
	}
	for _, c := range []struct {
		q    bank.Question
		file string
	}{{over, over.Extra().Image.File}, {options, options.(*bank.Choice).Pictures[0].File}} {
		f := byID[c.q.Base().ID]
		stem := strings.TrimSuffix(c.file, ".webp")
		if f.Image == nil || f.Credit == nil || !strings.HasPrefix(f.Image.Src, bank.ImagePath+stem) ||
			!strings.Contains(f.Image.SrcSet, bank.ImagePath+c.file) || f.Image.W == 0 || f.Image.H == 0 ||
			f.Image.Alt == "" || f.Credit.Credit == "" || f.Credit.Source == "" {
			t.Fatalf("%s: its entry's picture %+v, credit %+v; want %s", c.q.Base().ID, f.Image, f.Credit, c.file)
		}
	}
	if f := byID[plain.Base().ID]; f.Image != nil || f.Credit != nil {
		t.Fatalf("a question without a picture has one in its entry: %+v", f)
	}
}
