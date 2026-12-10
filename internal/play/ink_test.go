package play

import (
	"encoding/json"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

// The browser tests write a player's book by the rule the server does (e2e/play.ts, playedFair, after they've made
// their quick games a person's): the same text, so that it can't drift.
func TestE2EFactsRule(t *testing.T) {
	src, err := os.ReadFile("../../e2e/play.ts")
	if err != nil {
		t.Fatal(err)
	}
	_, after, ok := strings.Cut(string(src), "const factsRule = `")
	rule, _, ok2 := strings.Cut(after, "`;")
	if !ok || !ok2 {
		t.Fatal("e2e/play.ts has no factsRule")
	}
	if got, want := strings.Join(strings.Fields(rule), " "), strings.Join(strings.Fields(factsRule), " "); got != want {
		t.Fatalf("e2e/play.ts's rule:\n%s\nthe server's:\n%s", got, want)
	}
}

// The book's rewrite (factsRule) and metBefore run inside the one writer, and go from the player's runs to their own
// answers by its key whatever the statistics say: with none (a new database), and with statistics that make a
// question's answers look few (a young database's, kept on a grown one: `PRAGMA optimize` analyses again only at ten
// times the rows). Left to the planner, they went by the question to everyone's answers to it (answers_question):
// 88 ms against 7 ms for one player's book on a seeded database (audit 24 Nov 2026, C-34). The CROSS JOINs and the `+`
// in them hold the order; this holds them.
func TestHistoryQueriesGoByThePlayer(t *testing.T) {
	w := setup(t)
	db := w.db.Write // one connection: the statistics set below are the ones it plans by
	plan := func(q string, args ...any) string {
		t.Helper()
		rows, err := db.Query("EXPLAIN QUERY PLAN "+q, args...)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var steps []string
		for rows.Next() {
			var id, parent, unused int
			var detail string
			if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
				t.Fatal(err)
			}
			steps = append(steps, detail)
		}
		return strings.Join(steps, "\n")
	}
	const byKey = "SEARCH a USING PRIMARY KEY (run_id=?)"
	check := func(stats string) {
		t.Helper()
		if p := plan(factsRule, 1); strings.Contains(p, "answers_question") || strings.Count(p, byKey) != 2 {
			t.Errorf("%s: factsRule goes by everyone's answers to a question:\n%s", stats, p)
		}
		if p := plan(recallDueSQL, 1, 0); strings.Contains(p, "answers_question") || !strings.Contains(p, byKey) {
			t.Errorf("%s: recallDueSQL goes by everyone's answers to a question:\n%s", stats, p)
		}
		// Its first half goes by the question on purpose (the few answers before the day); the second, by the player.
		if p := plan(metBeforeSQL, "his-001", 1, 0, 0, 1); strings.Count(p, "answers_question") > 1 ||
			!strings.Contains(p, byKey) {
			t.Errorf("%s: metBefore goes by everyone's answers to a question:\n%s", stats, p)
		}
		// The Арена's part of both goes from the player's matches to what each served, by its key.
		for name, p := range map[string]string{"metBefore": plan(metBeforeSQL, "his-001", 1, 0, 0, 1),
			"arenaMetRule": plan(arenaMetRule, 1)} {
			if strings.Contains(p, "arena_answers_question") || !strings.Contains(p, "SEARCH x USING PRIMARY KEY (match_id=?)") {
				t.Errorf("%s: %s goes by everyone's Арена answers to a question:\n%s", stats, name, p)
			}
		}
	}
	check("no statistics")
	for _, s := range []string{
		`ANALYZE`,
		`DELETE FROM sqlite_stat1`,
		`INSERT INTO sqlite_stat1 (tbl, idx, stat) VALUES ('answers', 'answers', '1000000 10 1'),
			('answers', 'answers_question', '1000000 1 1'), ('runs', 'runs_user', '100000 100 1'),
			('arena_answers', 'arena_answers_question', '1000000 1'), ('arena_matches', 'arena_matches_user', '100000 100 1')`,
		`ANALYZE sqlite_schema`, // read again
	} {
		if _, err := db.Exec(s); err != nil {
			t.Fatal(err)
		}
	}
	check("a question's answers looking few")
}

// book is a player's book as kept: by question, ink (true) or pencil (false).
func (w *world) book(user int64) map[string]bool {
	w.t.Helper()
	rows, err := w.db.Read.Query(`SELECT question_id, ink FROM facts WHERE user_id = ?`, user)
	if err != nil {
		w.t.Fatal(err)
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		var ink bool
		if err := rows.Scan(&id, &ink); err != nil {
			w.t.Fatal(err)
		}
		out[id] = ink
	}
	return out
}

// met makes a player one who met a question long before (a wrong answer, in a game of their own), its fact in their
// book in grey, as the answer wrote it.
func (w *world) met(user int64, id string) {
	w.t.Helper()
	res, err := w.db.Write.Exec(`INSERT INTO runs (user_id, kind, questions, started_at, finished_at) VALUES (?, 'chapter', '[]', 0, 0)`, user)
	if err != nil {
		w.t.Fatal(err)
	}
	run, _ := res.LastInsertId()
	if _, err := w.db.Write.Exec(`INSERT INTO answers (run_id, n, question_id, given, score, is_right, ms, at)
		VALUES (?, 0, ?, '{}', 0, 0, 3000, 0)`, run, id); err != nil {
		w.t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`INSERT INTO facts (user_id, question_id, ink, at, run_id) VALUES (?, ?, 0, 0, ?)`,
		user, id, run); err != nil {
		w.t.Fatal(err)
	}
}

// The day's issue writes in ink each right answer to a question the player meets there first; a wrong one is in the
// book in grey, as met; a question met before (even answered wrong) is grey; any other game writes grey, right or not;
// and a fact is written once: grey never turns to ink. The book's ink, by chapter, and a game's news say the same, the
// news with the issue's right answers met before („1 вече срещан“).
func TestInkAndGrey(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	s, err := w.g.StartDay(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	picks := w.picks(s.ID)
	w.met(ana, picks[1].ID) // met long before its issue
	answers := repeat(w.right, Length)
	answers[2] = w.wrong
	w.play(ana, s.ID, answers...)
	book := w.book(ana)
	for n, p := range picks {
		ink, written := book[p.ID]
		switch n {
		case 1:
			if !written || ink {
				t.Errorf("met before its issue, right in it: written %v, ink %v; want grey", written, ink)
			}
		case 2:
			if !written || ink {
				t.Errorf("wrong in the issue: written %v, ink %v; want grey", written, ink)
			}
		default:
			if !ink {
				t.Errorf("question %d, right in its issue: written %v, ink %v", n+1, written, ink)
			}
		}
	}
	news, err := w.g.NewsOf(ctx, ana, s.ID)
	if err != nil || news.Ink != w.inkShown(picks, 0, 3, 4, 5, 6, 7, 8, 9) ||
		news.MetBefore != w.inkShown(picks, 1) {
		t.Fatalf("the day's news: %+v %v", news, err)
	}
	ink, err := w.g.InkOf(ctx, ana)
	if err != nil || inkTotal(ink) != news.Ink {
		t.Fatalf("the book's ink: %v %v, want %d", ink, err, news.Ink)
	}
	// The day's ink by chapter, each once, in the order the issue asked them: the book's own, as it was empty before.
	byChapter, order := map[string]int{}, []string{}
	for _, c := range news.Chapters {
		if _, twice := byChapter[c.Chapter]; twice || c.Ink < 1 || len(c.Facts) != c.Ink {
			t.Errorf("the news's chapters: %+v", news.Chapters)
		}
		// Each chapter's facts written, by their ids: the chapter's own, and in ink in the book.
		for _, id := range c.Facts {
			if q, ok := w.b.Get(id); !ok || q.Base().Category != c.Chapter || !w.book(ana)[id] {
				t.Errorf("the news's fact %s of %s: not that chapter's in ink", id, c.Chapter)
			}
		}
		byChapter[c.Chapter] = c.Ink
		order = append(order, c.Chapter)
	}
	if !maps.Equal(byChapter, ink) {
		t.Errorf("the news's ink by chapter %v, the book's %v", byChapter, ink)
	}
	var asked []string
	for _, p := range picks {
		if q, _ := w.g.Bank().Get(p.ID); byChapter[q.Base().Category] > 0 && !slices.Contains(asked, q.Base().Category) {
			asked = append(asked, q.Base().Category)
		}
	}
	if !slices.Equal(order, asked) {
		t.Errorf("the news's chapters in the order %v, the issue asked them %v", order, asked)
	}

	// Another game: grey only, right or wrong; and the issue's wrong one, right now, stays grey.
	chapter, err := w.g.StartChapter(ctx, ana, "history")
	if err != nil {
		t.Fatal(err)
	}
	w.play(ana, chapter.ID, append(repeat(w.right, Length/2), repeat(w.wrong, Length/2)...)...)
	book = w.book(ana)
	for _, p := range w.picks(chapter.ID) {
		if ink, written := book[p.ID]; !written || ink {
			t.Errorf("a chapter's answer: written %v, ink %v", written, ink)
		}
	}
	if n, _ := w.g.NewsOf(ctx, ana, chapter.ID); n.Ink != 0 || n.MetBefore != 0 {
		t.Fatalf("a chapter's news: %+v", n)
	}
	if again, _ := w.g.InkOf(ctx, ana); !maps.Equal(again, ink) {
		t.Fatalf("a chapter's game moved the ink: %v, was %v", again, ink)
	}
	w.consistent(ana)
}

// An answer says whether it wrote its fact in ink (Result.Ink: the run's „Записано с мастило“), as the book has it:
// a right one in the issue met there first, never a wrong one, one met before, or any in another game; and an answer
// sent again (its reply lost) says the same.
func TestAnswerSaysItsInk(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	s, err := w.g.StartDay(ctx, ana)
	if err != nil {
		t.Fatal(err)
	}
	picks := w.picks(s.ID)
	w.met(ana, picks[1].ID)
	for n := range Length {
		answer := w.right
		if n == 2 {
			answer = w.wrong
		}
		w.show(ana, s.ID)
		w.wait(3 * time.Second)
		res, err := w.answer(ana, s.ID, n, answer(s.ID, n))
		if err != nil {
			t.Fatal(err)
		}
		if want := w.book(ana)[picks[n].ID]; res.Ink != want || res.Ink != (n != 1 && n != 2) {
			t.Errorf("question %d: ink said %v, the book has %v", n+1, res.Ink, want)
		}
		if n == 0 {
			again, err := w.answer(ana, s.ID, n, answer(s.ID, n))
			if err != nil || !again.Ink {
				t.Errorf("the first answer sent again: ink %v, %v", again.Ink, err)
			}
		}
	}
	chapter, err := w.g.StartChapter(ctx, ana, "history")
	if err != nil {
		t.Fatal(err)
	}
	w.show(ana, chapter.ID)
	w.wait(3 * time.Second)
	if res, err := w.answer(ana, chapter.ID, 0, w.right(chapter.ID, 0)); err != nil || res.Ink {
		t.Fatalf("a chapter's right answer: ink %v, %v", res.Ink, err)
	}
}

// inkShown is how many of these picks' questions the book shows (a fact, so): those its ink counts.
func (w *world) inkShown(picks []Pick, of ...int) int {
	n := 0
	for _, i := range of {
		if q, ok := w.b.Get(picks[i].ID); ok && writtenShows(q) {
			n++
		}
	}
	return n
}

// consistent checks that the book as written answer by answer is the book the whole rule writes (factsRule).
func (w *world) consistent(user int64) {
	w.t.Helper()
	asPlayed := w.book(user)
	w.rewrite(user)
	if byRule := w.book(user); !maps.Equal(asPlayed, byRule) {
		w.t.Fatalf("the book as played:\n%v\nby the rule:\n%v", asPlayed, byRule)
	}
}

// A day played at a script's speed writes nothing, not even what it wrote before it was found to be one; a question
// that counts for nobody writes nothing either.
func TestScriptWritesNothing(t *testing.T) {
	w := setup(t)
	gal := w.user()
	run := w.dayGame(gal, scriptPace)
	if !w.scripted(run) {
		t.Fatal("not a script's")
	}
	if b := w.book(gal); len(b) != 0 {
		t.Fatalf("a script's day wrote %v", b)
	}
	if n, err := w.g.NewsOf(t.Context(), gal, run); err != nil || n.Ink != 0 || n.MetBefore != 0 {
		t.Fatalf("a script's day's news: %+v %v", n, err)
	}
	w.consistent(gal)
}

// The book as the answers write it, one by one, is the book the whole rule writes from them, through days, chapters and
// a duel; and a guest's book brought to an account is written again with it: ink once at most.
func TestFactsAsTheRule(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	for day := range 3 {
		mixed := make([]func(int64, int) json.RawMessage, Length)
		for n := range mixed {
			mixed[n] = w.right
			if (n+day)%3 == 0 {
				mixed[n] = w.wrong
			}
		}
		w.dayGame(ana, nil, mixed...)
		w.game(ana, nil, mixed...)
		w.wait(24 * time.Hour)
	}
	w.consistent(ana)
	// A guest who played today's issue too, and a chapter's game, brought to Ana's account: her ink stays hers, the
	// guest's chapter comes as pencil, and nothing else is lost.
	w.dayGame(ana, nil)
	before := w.book(ana)
	w.since(ana, 30*24*time.Hour)
	w.dayGame(bo, nil)
	chapter := w.game(bo, nil)
	w.fold(bo, ana)
	after := w.book(ana)
	for id, ink := range before {
		if after[id] != ink {
			t.Errorf("%s: %v before the guest came, %v after", id, ink, after[id])
		}
	}
	for _, p := range w.picks(chapter) {
		if ink, written := after[p.ID]; !written || ink && !before[p.ID] {
			t.Errorf("the guest's chapter, %s: written %v, ink %v", p.ID, written, ink)
		}
	}
	w.consistent(ana)
	if _, err := w.g.AlmanacOf(ctx, ana, AlmanacQuery{Limit: AlmanacPage}); err != nil {
		t.Fatal(err)
	}

	// A guest who signs in mid-issue to an account that was there already goes on writing ink for the rest of it, as
	// answer by answer and by the rule (review 2026-11-20: it wrote nothing).
	w.wait(24 * time.Hour)
	cy, guest := w.user(), w.user()
	w.since(cy, 30*24*time.Hour)
	s, err := w.g.StartDay(ctx, guest)
	if err != nil {
		t.Fatal(err)
	}
	w.playOn(guest, s.ID, 0, repeat(w.right, 4)...)
	w.fold(guest, cy)
	w.playOn(cy, s.ID, 4, repeat(w.right, Length-4)...)
	book := w.book(cy)
	for n, p := range w.picks(s.ID) {
		if !book[p.ID] {
			t.Errorf("question %d of the issue, right, signed in at the fifth: ink %v", n+1, book[p.ID])
		}
	}
	w.consistent(cy)
}

// The issue played a second time in one browser (SecondPlay) writes pencil only, as the answers then and by the
// whole rule; a chapter's game is no second play of anything.
func TestSecondPlayWritesGrey(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	s, err := w.g.StartDay(SecondPlay(ctx, ana), ana)
	if err != nil {
		t.Fatal(err)
	}
	w.play(ana, s.ID, repeat(w.right, Length)...)
	book := w.book(ana)
	if len(book) == 0 {
		t.Fatal("nothing written")
	}
	for id, ink := range book {
		if ink {
			t.Fatalf("%s in ink from a second play", id)
		}
	}
	w.consistent(ana)
	if n := w.count(`SELECT count(*) FROM runs WHERE user_id = ? AND pencil`, ana); n != 1 {
		t.Fatalf("%d runs of pencil", n)
	}
	// Its grey is its own rule's, not questions met before: the news says neither.
	if n, err := w.g.NewsOf(ctx, ana, s.ID); err != nil || n.Ink != 0 || n.MetBefore != 0 {
		t.Fatalf("a second play's news: %+v %v", n, err)
	}
}

// A guest's day brought to an account that hasn't met its questions is ink, as it was the guest's: one person.
func TestMergeKeepsAGuestsInk(t *testing.T) {
	w := setup(t)
	owner, guest := w.user(), w.user()
	w.since(owner, 30*24*time.Hour)
	w.dayGame(guest, nil)
	want := w.book(guest)
	w.fold(guest, owner)
	if got := w.book(owner); !maps.Equal(got, want) || len(got) == 0 {
		t.Fatalf("the account's book: %v, the guest's was %v", got, want)
	}
}

// A question of the day voided in the middle of its day (day.go) takes back what its answers wrote: the book has it no
// more, as the whole rule would have it.
func TestVoidTakesBackItsFact(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	w.reload(w.b)
	ana := w.user()
	s := w.dayAs(ana, -1, func(int) func(int64, int) json.RawMessage { return w.right })
	target := w.picks(s.ID)[4].ID
	if !w.book(ana)[target] {
		t.Fatal("not in ink before")
	}
	w.reload(editedSample(t, func(id string, q map[string]any) {
		if id == target {
			q["retired"], q["retiredWhy"] = true, "wrong"
		}
	}))
	if err := w.g.EnsureDays(ctx); err != nil {
		t.Fatal(err)
	}
	if _, there := w.book(ana)[target]; there {
		t.Fatal("the void question's fact stayed")
	}
	w.consistent(ana)
}

// inkTotal is a book's ink in all its chapters.
func inkTotal(ink map[string]int) int {
	n := 0
	for _, c := range ink {
		n += c
	}
	return n
}
