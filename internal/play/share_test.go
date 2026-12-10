package play

import (
	"database/sql"
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// playLink plays a day's run to its end, answering each question as answers says (by its place in the issue, so that
// a run dealt from a link's question answers the same as one dealt in order), and gives its state.
func (w *world) playLink(user, runID int64, answers func(runID int64, p int) json.RawMessage) State {
	w.t.Helper()
	var s State
	for step := range Length {
		shown := w.show(user, runID)
		p := step
		if shown.First != nil {
			p = dealtAt(step, *shown.First)
		}
		w.wait(3 * time.Second)
		res, err := w.answer(user, runID, step, answers(runID, p))
		if err != nil {
			w.t.Fatalf("answer %d (%d in the issue): %v", step, p, err)
		}
		s = res.State
	}
	return s
}

// rightAt answers right the questions at the given places in the issue, the rest wrong.
func (w *world) rightAt(places ...int) func(int64, int) json.RawMessage {
	return func(runID int64, p int) json.RawMessage {
		for _, r := range places {
			if r == p {
				return w.right(runID, p)
			}
		}
		return w.wrong(runID, p)
	}
}

// A shared link carries, of the questions its sharer got right, the one the fewest have got right in the issue so far,
// the earlier of two alike; none for a day with nothing right; the sharer's first name, none for a name drawn for them.
func TestLinkPick(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cvet, dimo := w.user(), w.user(), w.user(), w.user()
	for user, right := range map[int64][]int{
		ana:  {0, 1, 2, 3, 4, 5, 6, 7, 8, 9},
		bo:   {0, 1, 2, 3, 4},
		cvet: {0, 1, 2, 7},
		dimo: nil,
	} {
		s, err := w.g.StartDay(ctx, user)
		if err != nil {
			t.Fatal(err)
		}
		w.playLink(user, s.ID, w.rightAt(right...))
	}
	if _, err := w.db.Write.Exec(`UPDATE users SET name = 'Ана Петрова' WHERE id = ?`, ana); err != nil {
		t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`UPDATE users SET name = ? WHERE id = ?`, "Тиха река", bo); err != nil {
		t.Fatal(err)
	}
	share := func(user int64) Share {
		t.Helper()
		var id int64
		if err := w.db.Read.QueryRow(`SELECT id FROM runs WHERE user_id = ?`, user).Scan(&id); err != nil {
			t.Fatal(err)
		}
		sh, err := w.g.Share(ctx, user, id)
		if err != nil {
			t.Fatal(err)
		}
		opened, err := w.g.Shared(ctx, sh.Issue, sh.Code)
		if err != nil || (opened.Asked == nil) != (sh.Asked == nil) || opened.Name != sh.Name {
			t.Fatalf("opened: %v %+v, made %+v", err, opened, sh)
		}
		return opened
	}
	// The first of places that reads from its words alone (wordless: the day's puzzle, or a picture, falls where the
	// day draws it).
	var anaRun int64
	if err := w.db.Read.QueryRow(`SELECT id FROM runs WHERE user_id = ?`, ana).Scan(&anaRun); err != nil {
		t.Fatal(err)
	}
	day := w.picks(anaRun)
	first := func(places ...int) int {
		for _, n := range places {
			if q, _ := w.b.Get(day[n].ID); !wordless(q) {
				return n
			}
		}
		return -1
	}
	// Ana's right are all ten: of them 5, 6, 8 and 9 the fewest got (one of three), and 5 is the first.
	sh := share(ana)
	if sh.Asked == nil || sh.Asked.N != first(5, 6, 8, 9) || sh.Asked.Known != -1 || sh.Name != "Ана" {
		t.Fatalf("Ana's link: %+v %+v", sh, sh.Asked)
	}
	// Bo's: 3 and 4 two of three, 3 first (else the rest, three of three); a name drawn for them is nobody's.
	if sh := share(bo); sh.Asked == nil || sh.Asked.N != first(3, 4, 0, 1, 2) || sh.Name != "" {
		t.Fatalf("Bo's link: %+v", sh)
	}
	// Dimo got none: the link is the day's score alone, and names nobody, a name of his own or not.
	if _, err := w.db.Write.Exec(`UPDATE users SET name = 'Димо Димов' WHERE id = ?`, dimo); err != nil {
		t.Fatal(err)
	}
	if sh := share(dimo); sh.Asked != nil || sh.Name != "" {
		t.Fatalf("a day with none right carries %+v, named %q", sh.Asked, sh.Name)
	}
	// A link made before links carried a question (none kept) names nobody either: it was shared on those terms.
	if _, err := w.db.Write.Exec(`UPDATE shares SET question = NULL WHERE code = ?`, sh.Code); err != nil {
		t.Fatal(err)
	}
	if old, err := w.g.Shared(ctx, sh.Issue, sh.Code); err != nil || old.Asked != nil || old.Name != "" {
		t.Fatalf("an old link: %v %+v", err, old)
	}
}

// A question asked by its picture („Чие е това знаме?“), or a puzzle („Свържи растението с напитката…“, its items
// nowhere: review 2026-12-10), reads as nothing on a card or a preview, which have only its words: a link carries it
// only when every one its sharer got right is such.
func TestLinkPickReadsWithoutAPicture(t *testing.T) {
	w := setup(t)
	var seen, plain string
	for _, q := range w.b.InCategory("geography") {
		if bank.HasPictures(q) && seen == "" {
			seen = q.Base().ID
		} else if !bank.HasPictures(q) && plain == "" {
			plain = q.Base().ID
		}
	}
	var puzzle string
	for _, k := range []string{"match", "order", "split"} {
		if live := w.b.Live("geography", k); puzzle == "" && len(live) > 0 {
			puzzle = live[0].Base().ID
		}
	}
	if seen == "" || plain == "" || puzzle == "" {
		t.Fatal("the sample bank has no geography question with a picture, a puzzle, and one of words alone")
	}
	day := dayOf(time.Now())
	for _, c := range []struct {
		picks []Pick
		shape string
		want  int
	}{
		{[]Pick{{ID: seen}, {ID: plain}}, "11", 1}, // alike, the earlier with a picture: the one without
		{[]Pick{{ID: plain}, {ID: seen}}, "11", 0},
		{[]Pick{{ID: seen}, {ID: plain}}, "10", 0}, // the only one right, picture and all
		{[]Pick{{ID: seen}, {ID: seen}}, "01", 1},
		{[]Pick{{ID: puzzle}, {ID: plain}}, "11", 1}, // a puzzle: the one of words
		{[]Pick{{ID: puzzle}, {ID: seen}}, "11", 0},  // neither reads alone: the earlier, as alike
		{[]Pick{{ID: puzzle}, {ID: plain}}, "10", 0}, // the only one right
	} {
		if got, err := w.g.linkPick(t.Context(), day, c.picks, c.shape); err != nil || got != c.want {
			t.Errorf("%v %s: %d %v, want %d", c.picks, c.shape, got, err, c.want)
		}
	}
}

// Opened the same day by someone who hasn't started the day's ten, a link deals its question first, then the other
// nine in the issue's order; the answers keep their places in the issue, and the run's trail, score, review and share
// are the issue's. A day begun before, the link's sharer's own, or another day's link: as dealt.
func TestLinkDealsFirst(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, eva, fil := w.user(), w.user(), w.user()
	s, _ := w.g.StartDay(ctx, ana)
	w.playLink(ana, s.ID, w.rightAt(2)) // the one right: the link's, picture or none
	sh, err := w.g.Share(ctx, ana, s.ID)
	if err != nil || sh.Asked == nil || sh.Asked.N != 2 {
		t.Fatalf("the link: %v %+v", err, sh)
	}
	picks := w.picks(s.ID)
	chapter := func(p int) string { q, _ := w.b.Get(picks[p].ID); return q.Base().Category }

	byLink := ByLink(ctx, sh.Issue, sh.Code)
	e, err := w.g.StartDay(byLink, eva)
	if err != nil || e.First == nil || *e.First != 2 {
		t.Fatalf("Eva's run: %v %+v", err, e)
	}
	// Dealt: 2, then 0, 1, 3, 4…: the rail counts it the first.
	for step, want := range []int{2, 0, 1, 3} {
		shown := w.show(eva, e.ID)
		if shown.Question == nil || shown.Question.N != step || shown.Question.Chapter != chapter(want) {
			t.Fatalf("step %d: %+v, want the issue's %d (%s)", step, shown.Question, want, chapter(want))
		}
		w.wait(3 * time.Second)
		answer := w.wrong(e.ID, want)
		if want == 2 || want == 3 {
			answer = w.right(e.ID, want)
		}
		res, err := w.answer(eva, e.ID, step, answer)
		if err != nil || res.Right != (want == 2 || want == 3) {
			t.Fatalf("step %d: %v %+v", step, err, res)
		}
		// Sent again (its reply lost), the same answer.
		if again, err := w.answer(eva, e.ID, step, answer); err != nil || again.Right != res.Right {
			t.Fatalf("step %d again: %v %+v", step, err, again)
		}
	}
	// Played on to its end, the rest wrong but 7.
	var end State
	for step := 4; step < Length; step++ {
		w.show(eva, e.ID)
		w.wait(3 * time.Second)
		p := dealtAt(step, 2)
		answer := w.wrong(e.ID, p)
		if p == 7 {
			answer = w.right(e.ID, p)
		}
		res, err := w.answer(eva, e.ID, step, answer)
		if err != nil {
			t.Fatal(err)
		}
		end = res.State
	}
	if !end.Done || end.Rights != 3 || len(end.Trail) != Length {
		t.Fatalf("Eva's end: %+v", end)
	}
	// As dealt, the first three marks right, wrong, wrong; in the issue's order, right at 2, 3 and 7.
	if !end.Trail[0].Right || end.Trail[1].Right || !end.Trail[3].Right {
		t.Fatalf("the trail as dealt: %+v", end.Trail)
	}
	if got := shapeOf(IssueTrail(end)); got != "0011000100" {
		t.Fatalf("the trail in the issue's order: %s", got)
	}
	rows, err := w.db.Read.Query(`SELECT n, question_id FROM answers WHERE run_id = ?`, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var n int
		var id string
		if err := rows.Scan(&n, &id); err != nil {
			t.Fatal(err)
		}
		if picks[n].ID != id {
			t.Errorf("the answer at %d is to %s, the issue's %s", n, id, picks[n].ID)
		}
	}
	rows.Close()
	if mine, err := w.g.Share(ctx, eva, e.ID); err != nil || mine.Shape != "0011000100" {
		t.Fatalf("Eva's share: %v %+v", err, mine)
	}
	review, err := w.g.Review(ctx, eva, e.ID)
	if err != nil || len(review) != Length || review[2].N != 2 || !review[2].Right || review[0].Right {
		t.Fatalf("the review: %v %+v", err, review)
	}
	marks, err := trailsOf(ctx, w.db.Read, s.Day, []int64{e.ID})
	if err != nil || shapeOf(marks[e.ID]) != "0011000100" {
		t.Fatalf("the friends' trail: %v %+v", err, marks)
	}

	// Fil began the day before he opened the link: as it was dealt. Ana's own link: her day as it is.
	f, _ := w.g.StartDay(ctx, fil)
	if again, _ := w.g.StartDay(byLink, fil); again.ID != f.ID || again.First != nil {
		t.Fatalf("a day begun, by a link: %+v", again)
	}
	if own, _ := w.g.StartDay(byLink, ana); own.ID != s.ID || own.First != nil {
		t.Fatalf("the sharer's own link: %+v", own)
	}
	// The next day, yesterday's link deals today's in its order.
	w.wait(24 * time.Hour)
	g := w.user()
	if next, err := w.g.StartDay(byLink, g); err != nil || next.First != nil {
		t.Fatalf("yesterday's link: %v %+v", err, next)
	}
}

// An answer to the question a link dealt first counts in neither the link's percentage nor the day's crowd: whoever
// opened the link had seen it on its card, and could have looked it up. Their other answers count. And the
// percentage is counted once a minute at most.
func TestLinkFirstCountsForNobody(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, eva, fil := w.user(), w.user(), w.user()
	s, _ := w.g.StartDay(ctx, ana)
	picks := w.picks(s.ID)
	// A question whose answers count now (one changed since the test's day counts none: versions.go), and another.
	at, other := -1, -1
	for p := range picks {
		q, _ := w.b.Get(picks[p].ID)
		if w.g.CountedOf(q).From <= w.g.Now().UnixMilli() && !bank.HasPictures(q) {
			if at < 0 {
				at = p
			} else if other < 0 {
				other = p
			}
		}
	}
	if other < 0 {
		t.Fatal("no two questions of the day count now")
	}
	q, _ := w.b.Get(picks[at].ID)
	qo, _ := w.b.Get(picks[other].ID)
	w.playLink(ana, s.ID, w.rightAt(at))
	sh, err := w.g.Share(ctx, ana, s.ID)
	if err != nil || sh.Asked == nil || sh.Asked.N != at {
		t.Fatalf("the link: %v %+v", err, sh)
	}
	e, _ := w.g.StartDay(ByLink(ctx, sh.Issue, sh.Code), eva)
	if e.First == nil || *e.First != at {
		t.Fatalf("Eva's run: %+v", e)
	}
	w.playLink(eva, e.ID, w.rightAt(at, other))
	w.wait(knownFresh) // the count kept since Ana shared is stale
	if n, right, err := w.g.dayKnown(ctx, s.Day, q); err != nil || n != 1 || right != 1 {
		t.Fatalf("known, without the link's first: %d of %d, %v", right, n, err)
	}
	if _, n, err := w.g.countDayCrowd(ctx, w.db.Read, s.Day, q, 0); err != nil || n != 1 {
		t.Fatalf("the day's crowd, without the link's first: %d, %v", n, err)
	}
	if n, right, err := w.g.dayKnown(ctx, s.Day, qo); err != nil || n != 2 || right != 1 {
		t.Fatalf("known of another: %d of %d, %v", right, n, err)
	}
	// Counted once a minute at most: an answer meanwhile shows once the count is a minute old.
	f, _ := w.g.StartDay(ctx, fil)
	w.playLink(fil, f.ID, w.rightAt(at))
	if n, _, _ := w.g.dayKnown(ctx, s.Day, q); n != 1 {
		t.Fatalf("counted again within a minute: %d", n)
	}
	w.wait(knownFresh)
	if n, right, _ := w.g.dayKnown(ctx, s.Day, q); n != 2 || right != 2 {
		t.Fatalf("counted again after a minute: %d of %d", right, n)
	}
}

// A question that comes to count for nobody (day.go) on a run dealt from a link: answered first, the run is counted
// again without it; and the link carries it no more.
func TestLinkQuestionVoided(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, eva := w.user(), w.user()
	s, _ := w.g.StartDay(ctx, ana)
	w.playLink(ana, s.ID, w.rightAt(4))
	sh, _ := w.g.Share(ctx, ana, s.ID)
	e, _ := w.g.StartDay(ByLink(ctx, sh.Issue, sh.Code), eva)
	w.show(eva, e.ID)
	w.wait(3 * time.Second)
	if res, err := w.answer(eva, e.ID, 0, w.right(e.ID, 4)); err != nil || !res.Right || res.State.Rights != 1 {
		t.Fatalf("the link's question: %v %+v", err, res)
	}
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return w.g.voidQuestion(tx, s.Day, 4) }); err != nil {
		t.Fatal(err)
	}
	st, err := w.g.State(ctx, eva, e.ID)
	if err != nil || st.Rights != 0 || st.At != 1 || len(st.Trail) != 1 || !st.Trail[0].Void {
		t.Fatalf("voided: %v %+v", err, st)
	}
	if opened, err := w.g.Shared(ctx, sh.Issue, sh.Code); err != nil || opened.Asked != nil {
		t.Fatalf("a link whose question counts for nobody: %v %+v", err, opened.Asked)
	}
}

// A link says how many in a hundred know its question from KnownFrom answers, rounded; a name by its first word.
func TestKnownAndFirstName(t *testing.T) {
	for _, c := range []struct{ n, right, want int }{{99, 50, -1}, {100, 41, 41}, {200, 81, 41}, {300, 0, 0},
		{120, 120, 100}} {
		if got := KnownShare(c.n, c.right); got != c.want {
			t.Errorf("%d of %d: %d", c.right, c.n, got)
		}
	}
	// The cases the client's shortName answers too (web/src/game/knew.test.ts): the link's name and Днес's the same.
	b, err := os.ReadFile("testdata/first_names.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases [][2]string
	if err := json.Unmarshal(b, &cases); err != nil || len(cases) == 0 {
		t.Fatal(err, len(cases))
	}
	for _, c := range cases {
		if got := FirstName(c[0]); got != c[1] {
			t.Errorf("%q: %q, want %q", c[0], got, c[1])
		}
	}
}

// A shared day is its score and its shape: each of the ten in its place, a question that counts for nobody kept apart
// (it has no place in the score), a close answer apart from a right one and from a wrong one.
func TestShareShape(t *testing.T) {
	s := State{Trail: []Mark{
		{Right: true}, {Right: true}, {}, {Right: true}, {Void: true},
		{Right: true}, {Close: true}, {Right: true}, {Right: true}, {},
	}}
	sh := Share{Code: "k4f2m7qa", Day: "2026-11-20", Issue: Issue("2026-11-20"), Shape: shapeOf(s.Trail)}
	if sh.Shape != "1101312110" || sh.Rights() != 6 || sh.Counted() != 9 {
		t.Fatalf("shape %q, %d right of %d", sh.Shape, sh.Rights(), sh.Counted())
	}
	if got := sh.Path(); got != "/d/9-k4f2m7qa" {
		t.Fatalf("the path: %q", got)
	}
}

// An issue's day is the day whose issue it is.
func TestIssueDay(t *testing.T) {
	for _, day := range []string{FirstIssue, "2026-11-20", "2027-03-01", "2028-02-29"} {
		if got := IssueDay(Issue(day)); got != day {
			t.Errorf("%s: %s", day, got)
		}
	}
	if IssueDay(0) != "" {
		t.Error("issue 0")
	}
	if DateWords("2026-11-20") != "20 ноември" {
		t.Error(DateWords("2026-11-20"))
	}
}

// Днес's cover says what came of the question the player shared: the latest answer to it by a friend who opened the
// link (dealt it first), never a stranger's; and the result names the friends who haven't played the day yet.
func TestAnsweredAndNotPlayed(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, eva, fil, stranger := w.user(), w.user(), w.user(), w.user()
	w.befriend(ana, eva)
	w.befriend(ana, fil)
	s, _ := w.g.StartDay(ctx, ana)
	w.playLink(ana, s.ID, w.rightAt(2))
	sh, err := w.g.Share(ctx, ana, s.ID)
	if err != nil || sh.Asked == nil {
		t.Fatalf("the link: %v %+v", err, sh)
	}
	if a, err := w.g.Answered(ctx, sh.Day, ana); err != nil || a != nil {
		t.Fatalf("before anyone answered: %v %+v", err, a)
	}
	if names, err := w.g.NotPlayed(ctx, sh.Day, ana); err != nil || len(names) != 2 {
		t.Fatalf("not played: %v %v", err, names)
	}
	byLink := ByLink(ctx, sh.Issue, sh.Code)
	for _, who := range []int64{stranger, eva} {
		r, err := w.g.StartDay(byLink, who)
		if err != nil || r.First == nil || *r.First != 2 {
			t.Fatalf("by the link: %v %+v", err, r)
		}
		w.show(who, r.ID)
		w.wait(3 * time.Second)
		if _, err := w.answer(who, r.ID, 0, w.right(r.ID, 2)); err != nil {
			t.Fatal(err)
		}
	}
	a, err := w.g.Answered(ctx, sh.Day, ana)
	if err != nil || a == nil || !a.Right || a.Name == "" {
		t.Fatalf("Eva's answer: %v %+v", err, a)
	}
	// Said on the next day's cover too; Eva's day not finished, she hasn't played it yet.
	if a, err := w.g.Answered(ctx, DayShift(sh.Day, 1), ana); err != nil || a == nil {
		t.Fatalf("the next day: %v %+v", err, a)
	}
	if names, err := w.g.NotPlayed(ctx, sh.Day, ana); err != nil || len(names) != 2 {
		t.Fatalf("not played, Eva half-way: %v %v", err, names)
	}
}

// TestAnsweredOnlyByTheLink: two who share the same question (the same day, the same one right) are each told only of
// a friend who answered it by their own link, never by the other's.
func TestAnsweredOnlyByTheLink(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bob, eva := w.user(), w.user(), w.user()
	w.befriend(ana, eva)
	w.befriend(bob, eva)
	var links []Share
	for _, who := range []int64{ana, bob} {
		s, _ := w.g.StartDay(ctx, who)
		w.playLink(who, s.ID, w.rightAt(2))
		sh, err := w.g.Share(ctx, who, s.ID)
		if err != nil || sh.Asked == nil || sh.Asked.N != 2 {
			t.Fatalf("the link: %v %+v", err, sh)
		}
		links = append(links, sh)
	}
	r, err := w.g.StartDay(ByLink(ctx, links[1].Issue, links[1].Code), eva)
	if err != nil || r.First == nil || *r.First != 2 {
		t.Fatalf("by Bob's link: %v %+v", err, r)
	}
	w.show(eva, r.ID)
	w.wait(3 * time.Second)
	if _, err := w.answer(eva, r.ID, 0, w.right(r.ID, 2)); err != nil {
		t.Fatal(err)
	}
	if a, err := w.g.Answered(ctx, links[0].Day, ana); err != nil || a != nil {
		t.Fatalf("Ana hears of an answer by Bob's link: %v %+v", err, a)
	}
	if a, err := w.g.Answered(ctx, links[1].Day, bob); err != nil || a == nil || !a.Right {
		t.Fatalf("Bob's: %v %+v", err, a)
	}
}

// TestShareAgainReads: a day's link asked for again (the result's card, on every visit) is read, never written: it
// comes with the database's writer gone.
func TestShareAgainReads(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	s, _ := w.g.StartDay(ctx, ana)
	w.playLink(ana, s.ID, w.rightAt(2))
	first, err := w.g.Share(ctx, ana, s.ID)
	if err != nil {
		t.Fatal(err)
	}
	gone, err := sql.Open("sqlite", "file::memory:")
	if err != nil {
		t.Fatal(err)
	}
	gone.Close()
	writer := w.g.DB.Write
	w.g.DB.Write = gone
	again, err := w.g.Share(ctx, ana, s.ID)
	w.g.DB.Write = writer
	if err != nil || again.Code != first.Code {
		t.Fatalf("asked again: %v %+v, not %+v", err, again, first)
	}
}
