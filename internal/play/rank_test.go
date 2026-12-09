package play

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// The ladder: Среден 3 at 5 facts in ink, Добър 4 at 20, Много добър 5 at 50, Отличен 6 at 150, the top; none
// under 5, and nothing past Отличен.
func TestRankLadder(t *testing.T) {
	for _, c := range []struct {
		ink, level int
		name       string
	}{
		{0, 0, ""}, {1, 0, ""}, {4, 0, ""}, {5, 1, "Среден\u00a03"}, {19, 1, "Среден\u00a03"}, {20, 2, "Добър\u00a04"},
		{49, 2, "Добър\u00a04"}, {50, 3, "Много добър\u00a05"}, {149, 3, "Много добър\u00a05"}, {150, 4, "Отличен\u00a06"},
		{1000, 4, "Отличен\u00a06"},
	} {
		if l := RankAt(c.ink); l != c.level || RankName(l) != c.name {
			t.Errorf("%d ink: level %d %q, want %d %q", c.ink, l, RankName(l), c.level, c.name)
		}
		if c.level > 0 && RankAt(RankFrom(c.level)) != c.level {
			t.Errorf("level %d starts at %d, which makes %d", c.level, RankFrom(c.level), RankAt(RankFrom(c.level)))
		}
	}
	if RankName(5) != "" || RankFrom(5) != 0 {
		t.Errorf("a level past Отличен: %q from %d", RankName(5), RankFrom(5))
	}
}

// lowLadder lowers the ladder for a test: the same four grades, from 1, 5, 15 and 40 facts in ink, so that a day's
// issue makes a grade. Call it before setup: its cleanup then puts the ladder back only after the game's background
// work is done (newGame). Never in a parallel test: Ranks is the package's.
func lowLadder(t *testing.T) {
	t.Helper()
	was := Ranks
	t.Cleanup(func() { Ranks = was })
	Ranks = []Rank{{was[0].Name, 1}, {was[1].Name, 5}, {was[2].Name, 15}, {was[3].Name, 40}}
}

// The client draws the ladder's names itself (seal.ts, rankNames), and shows the server's beside them: the two lists
// are one.
func TestRankNamesAreTheClients(t *testing.T) {
	src, err := os.ReadFile("../../web/src/seal.ts")
	if err != nil {
		t.Fatal(err)
	}
	list := regexp.MustCompile(`export const rankNames = \[([^\]]*)\]`).FindSubmatch(src)
	if list == nil {
		t.Fatal("seal.ts has no rankNames")
	}
	var client []string
	for _, m := range regexp.MustCompile(`"([^"]*)"`).FindAllSubmatch(list[1], -1) {
		client = append(client, string(m[1]))
	}
	var server []string
	for _, r := range Ranks {
		server = append(server, r.Name)
	}
	if !slices.Equal(client, server) {
		t.Errorf("seal.ts's rankNames %q, play.Ranks' %q", client, server)
	}
}

// A rank as the client gets it says the way to the next one: the ink its grade starts at, the chapter's ink and the
// ink the next starts at, the bar between them (web/src/ui.ts, standing), before a first grade too; at Отличен, the
// top, there's no next.
func TestRankSaysItsWay(t *testing.T) {
	for _, c := range []struct {
		k    keptRank
		want string
	}{
		{keptRank{}, `{"chapter":"history","level":0,"name":"","from":0,"ink":0,"next":"Среден 3","nextAt":5}`},
		{keptRank{level: 2, ink: 33}, `{"chapter":"history","level":2,"name":"Добър 4","from":20,"ink":33,` +
			`"next":"Много добър 5","nextAt":50}`},
		{keptRank{level: 4, ink: 413}, `{"chapter":"history","level":4,"name":"Отличен 6","from":150,"ink":413,` +
			`"next":"","nextAt":0}`},
	} {
		got, err := json.Marshal(chapterRank("history", c.k))
		if err != nil || string(got) != c.want {
			t.Errorf("%+v sent as %s, want %s (%v)", c.k, got, c.want, err)
		}
	}
}

// answered is one answer of a player's issue (dayHistory).
type answered struct {
	id    string
	right bool
}

// dayHistory gives a player the day's issues these answers, ten to a day, long ago, and their book written from them.
func (w *world) dayHistory(user int64, all []answered) {
	w.t.Helper()
	for d := 0; d*Length < len(all); d++ {
		these := all[d*Length : min(len(all), (d+1)*Length)]
		picks := make([]Pick, len(these))
		for i, a := range these {
			picks[i] = Pick{ID: a.id}
		}
		data, _ := json.Marshal(picks)
		day := fmt.Sprintf("2025-%02d-%02d", 1+d/28, 1+d%28)
		res, err := w.db.Write.Exec(`INSERT INTO runs (user_id, kind, day, questions, at, started_at, finished_at)
			VALUES (?, 'day', ?, ?, ?, ?, ?)`, user, day, string(data), len(these), d*1000, d*1000+500)
		if err != nil {
			w.t.Fatal(err)
		}
		run, _ := res.LastInsertId()
		for n, a := range these {
			if _, err := w.db.Write.Exec(`INSERT INTO answers (run_id, n, question_id, given, score, is_right, ms, at)
				VALUES (?, ?, ?, '{"pick":0}', ?, ?, 3000, ?)`, run, n, a.id, b2i(a.right), a.right, d*1000+n); err != nil {
				w.t.Fatal(err)
			}
		}
	}
	w.rewrite(user)
}

// countRanks counts a player's ranks as a day's issue finishing would.
func (w *world) countRanks(user int64) {
	w.t.Helper()
	if err := w.g.countRanks(w.t.Context(), user); err != nil {
		w.t.Fatal(err)
	}
}

// rankIn is a player's kept rank in a chapter.
func (w *world) rankIn(user int64, chapter string) ChapterRank {
	w.t.Helper()
	ranks, err := w.g.RanksOf(w.t.Context(), user)
	if err != nil {
		w.t.Fatal(err)
	}
	for _, r := range ranks {
		if r.Chapter == chapter {
			return r
		}
	}
	w.t.Fatalf("no chapter %q", chapter)
	return ChapterRank{}
}

// mustRanks are a player's kept ranks.
func (w *world) mustRanks(user int64) []ChapterRank {
	w.t.Helper()
	ranks, err := w.g.RanksOf(w.t.Context(), user)
	if err != nil {
		w.t.Fatal(err)
	}
	return ranks
}

// guessed are a player's issues: 20 geography facts right, and 60 other questions, right or not.
func (w *world) guessed(othersRight int) []answered {
	var all []answered
	for _, q := range w.b.Live("geography", "") {
		if q.Extra().Fact != "" && len(all) < 20 {
			all = append(all, answered{q.Base().ID, true})
		}
	}
	others := 0
	for _, q := range w.b.Live("", "") {
		if q.Base().Category != "geography" && others < 60 {
			all = append(all, answered{q.Base().ID, others < othersRight})
			others++
		}
	}
	if len(all) != 80 {
		w.t.Fatalf("the sample has %d of the 80 answers", len(all))
	}
	return all
}

// A rank is kept when a day's issue finishes, from the chapter's ink; nothing on view. There's no check of guessing: a
// blind tapper climbs by their ink as anyone does, only slowly; a rank held never falls.
func TestRanksFromInk(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	tapper, reader := w.user(), w.user()
	w.dayHistory(tapper, w.guessed(0))
	w.dayHistory(reader, w.guessed(50))
	if r := w.rankIn(reader, "geography"); r.Level != 0 {
		t.Fatalf("a rank before any day's count: %+v", r)
	}
	if ink, _ := w.g.InkOf(ctx, reader); ink["geography"] != 20 {
		t.Fatalf("geography's ink: %d", ink["geography"])
	}
	for _, u := range []int64{tapper, reader} {
		w.countRanks(u)
	}
	for _, u := range []int64{tapper, reader} {
		if r := w.rankIn(u, "geography"); r.Level != 2 || r.Name != "Добър\u00a04" || r.Ink != 20 ||
			r.Next != "Много добър\u00a05" || r.NextAt != 50 {
			t.Fatalf("player %d's geography: %+v", u, r)
		}
	}
	// The facts under a rank found untrue: the ink falls, the rank doesn't.
	var some []string
	for _, q := range w.b.Live("geography", "") {
		if q.Extra().Fact != "" && len(some) < 10 {
			some = append(some, q.Base().ID)
		}
	}
	for _, id := range some {
		q := mustQuestion(t, w, id)
		q.Extra().Retired, q.Extra().RetiredWhy = true, "wrong"
	}
	w.countRanks(reader)
	if r := w.rankIn(reader, "geography"); r.Level != 2 || r.Ink != 10 {
		t.Fatalf("a rank after its ink fell: %+v", r)
	}
}

// The day's issue finishing counts the ranks; a game of a chapter doesn't (it writes grey). A grade risen is told
// once, as one with any other, the first too (on a low ladder, so that a day makes one).
func TestRanksToldOnce(t *testing.T) {
	lowLadder(t)
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	s := w.dayGame(ana, nil)
	w.g.AfterWait(ctx, ana)
	n, err := w.g.NewsOf(ctx, ana, s)
	if err != nil {
		t.Fatal(err)
	}
	ranks, _ := w.g.RanksOf(ctx, ana)
	some := 0
	for _, r := range ranks {
		some += min(r.Level, 1)
	}
	if some == 0 || n.Rose == nil || len(n.Rose.Ranks) != some || !n.Rose.Best {
		t.Fatalf("the first grades, told: %+v, of ranks %+v", n.Rose, ranks)
	}
	for _, r := range n.Rose.Ranks {
		if r.From != 0 || r.To != 1 || r.Name != "Среден\u00a03" {
			t.Fatalf("a first grade told: %+v", r)
		}
	}
	step, err := w.g.StepOf(ctx, ana)
	if err != nil || step == nil || step.Left < 1 || step.Next != "Добър\u00a04" || step.Level != 1 {
		t.Fatalf("after a day: ranks %+v, step %+v %v", ranks, step, err)
	}
	// The step's rank and the way to the next are its chapter's, as kept.
	for _, r := range ranks {
		if r.Chapter == step.Chapter && (r.Level != step.Level || max(1, r.NextAt-r.Ink) != step.Left) {
			t.Fatalf("the step %+v, its chapter %+v", step, r)
		}
	}
	// Seven facts of geography in ink, and seven of history: two chapters at Добър 4, told as one.
	var all []answered
	for _, chapter := range []string{"geography", "history"} {
		k := 0
		for _, q := range w.b.Live(chapter, "") {
			if q.Extra().Fact != "" && k < 7 {
				all, k = append(all, answered{q.Base().ID, true}), k+1
			}
		}
	}
	w.dayHistory(ana, all)
	w.countRanks(ana)
	n, _ = w.g.NewsOf(ctx, ana, 0)
	if n.Rose == nil || len(n.Rose.Ranks) != 2 || !n.Rose.Best || n.Rose.Ranks[0].Name != "Добър\u00a04" {
		t.Fatalf("two chapters risen: %+v", n.Rose)
	}
	for _, r := range n.Rose.Ranks {
		if r.Ink < RankFrom(r.To) || r.Ink >= RankFrom(r.To+1) {
			t.Fatalf("risen with the ink it was counted from: %+v", r)
		}
	}
	if n, _ = w.g.NewsOf(ctx, ana, 0); n.Rose != nil {
		t.Fatalf("told twice: %+v", n.Rose)
	}
	// A chapter's game writes pencil: no rank moves.
	before, _ := w.g.RanksOf(ctx, ana)
	chapter := w.game(ana, nil)
	w.g.AfterWait(ctx, ana)
	after, _ := w.g.RanksOf(ctx, ana)
	for i := range before {
		if before[i] != after[i] {
			t.Fatalf("a chapter's game (%d) moved a rank: %+v to %+v", chapter, before[i], after[i])
		}
	}
}

// A guest's game brought to an account writes the book again from both, and counts its ranks again from it there and
// then: fifteen facts of geography the account had and five the guest had are Добър 4 at once, told once, never
// „20 с мастило · Среден 3“ until the next day's issue.
func TestMergeCountsRanksAgain(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	owner, guest := w.user(), w.user()
	var facts []answered
	for _, q := range w.b.Live("geography", "") {
		if q.Extra().Fact != "" && len(facts) < 20 {
			facts = append(facts, answered{q.Base().ID, true})
		}
	}
	if len(facts) != 20 {
		t.Fatalf("the sample has %d geography facts", len(facts))
	}
	w.dayHistory(owner, facts[:15])
	w.dayHistory(guest, facts[15:])
	// The guest's day is another than the account's: a day the account played stays the account's.
	if _, err := w.db.Write.Exec(`UPDATE runs SET day = '2024-06-01' WHERE user_id = ?`, guest); err != nil {
		t.Fatal(err)
	}
	for _, u := range []int64{owner, guest} {
		w.countRanks(u)
		if _, err := w.g.NewsOf(ctx, u, 0); err != nil {
			t.Fatal(err)
		}
	}
	if r := w.rankIn(owner, "geography"); r.Level != 1 {
		t.Fatalf("the account's geography before: %+v", r)
	}
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return w.g.Merge(tx, guest, owner) }); err != nil {
		t.Fatal(err)
	}
	if r := w.rankIn(owner, "geography"); r.Level != 2 || r.Name != "Добър\u00a04" || r.Ink != 20 || r.Next != "Много добър\u00a05" {
		t.Fatalf("the account's geography after the guest's game came: %+v", r)
	}
	n, err := w.g.NewsOf(ctx, owner, 0)
	if err != nil {
		t.Fatal(err)
	}
	if n.Rose == nil || len(n.Rose.Ranks) != 1 || n.Rose.Ranks[0].Chapter != "geography" || n.Rose.Ranks[0].From != 1 ||
		n.Rose.Ranks[0].To != 2 {
		t.Fatalf("the rank risen by the merge, told: %+v", n.Rose)
	}
	if n, _ = w.g.NewsOf(ctx, owner, 0); n.Rose != nil {
		t.Fatalf("told twice: %+v", n.Rose)
	}
}

// A guest's issue still being played, brought to an account, is in the book at once, and counts for the ranks as it
// finishes, as any issue: ranks change only when an issue finishes (the privacy page says so).
func TestMergeLeavesAnIssueUnfinishedToItsEnd(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	owner, guest := w.user(), w.user()
	var facts []answered
	for _, q := range w.b.Live("geography", "") {
		if q.Extra().Fact != "" && len(facts) < 20 {
			facts = append(facts, answered{q.Base().ID, true})
		}
	}
	if len(facts) != 20 {
		t.Fatalf("the sample has %d geography facts", len(facts))
	}
	w.dayHistory(owner, facts[:15])
	w.dayHistory(guest, facts[15:])
	// The guest's issue is today's, still being played.
	if _, err := w.db.Write.Exec(`UPDATE runs SET day = ?, finished_at = NULL WHERE user_id = ?`,
		w.g.Today(), guest); err != nil {
		t.Fatal(err)
	}
	w.countRanks(owner)
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return w.g.Merge(tx, guest, owner) }); err != nil {
		t.Fatal(err)
	}
	if r := w.rankIn(owner, "geography"); r.Level != 1 || r.Ink != 15 {
		t.Fatalf("the rank with the guest's issue still being played: %+v", r)
	}
	if ink, _ := w.g.InkOf(ctx, owner); ink["geography"] != 20 {
		t.Fatalf("the book's ink: %v", ink)
	}
	if _, err := w.db.Write.Exec(`UPDATE runs SET finished_at = 2000 WHERE user_id = ? AND day = ?`,
		owner, w.g.Today()); err != nil {
		t.Fatal(err)
	}
	w.countRanks(owner)
	if r := w.rankIn(owner, "geography"); r.Level != 2 || r.Ink != 20 {
		t.Fatalf("the rank once the issue finished: %+v", r)
	}
}

// An issue left unfinished counts once its day is over: its ink stays in the book, and the ranks (and the step to the
// next, as the reminders say it) count it at the next count after it can't be played on, never while it can. On a low
// ladder, so that half a day's ink makes a grade, and the ranks hold all of it.
func TestIssueLeftUnfinishedCountsOnceItsDayIsOver(t *testing.T) {
	lowLadder(t)
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	w.dayAs(ana, Length/2, func(int) func(int64, int) json.RawMessage { return w.right })
	inRanks := func() int {
		n := 0
		for _, r := range w.mustRanks(ana) {
			n += r.Ink
		}
		return n
	}
	ink, err := w.g.InkOf(ctx, ana)
	if err != nil || inkTotal(ink) == 0 {
		t.Fatalf("the half issue's ink: %v %v", ink, err)
	}
	w.countRanks(ana)
	if n := inRanks(); n != 0 {
		t.Fatalf("an issue that can still be played counted %d ink", n)
	}
	if s, err := w.g.StepOf(ctx, ana); s != nil || err != nil {
		t.Fatalf("a step from an issue still being played: %+v %v", s, err)
	}
	// Within the grace after midnight it can still be finished; past it, it can't.
	w.at(13, 0, 5, 0)
	w.countRanks(ana)
	if n := inRanks(); n != 0 {
		t.Fatalf("an issue in its grace counted %d ink", n)
	}
	w.at(13, 12, 0, 0)
	w.dayAs(ana, -1, func(int) func(int64, int) json.RawMessage { return w.wrong })
	w.g.Settled(ctx)
	if n := inRanks(); n != inkTotal(ink) {
		t.Fatalf("the ranks hold %d ink, the left issue wrote %d", n, inkTotal(ink))
	}
	s, err := w.g.StepOf(ctx, ana)
	if err != nil || s == nil {
		t.Fatalf("no step: %v", err)
	}
	if r := w.rankIn(ana, s.Chapter); s.Left != max(1, r.NextAt-r.Ink) || s.Level != r.Level {
		t.Fatalf("the step %+v against its rank %+v", s, r)
	}
	// Профил says each chapter's ink as its Алманах card does: the book's.
	st, err := w.g.StatsOf(ctx, ana)
	if err != nil || !maps.Equal(st.Ink, ink) {
		t.Fatalf("Профил's ink %v, the book's %v (%v)", st.Ink, ink, err)
	}
}

// A chapter's game writes its facts in grey, and its news counts none of them: grey is never counted (DECISIONS.md,
// „The direction“), and only the issue writes ink.
func TestChapterGameNewsCountsNoGrey(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	run := w.game(ana, nil)
	n, err := w.g.NewsOf(ctx, ana, run)
	if err != nil {
		t.Fatal(err)
	}
	if facts := w.count(`SELECT count(*) FROM facts WHERE user_id = ? AND run_id = ? AND NOT ink`, ana, run); facts == 0 {
		t.Fatal("the chapter's game wrote nothing in grey")
	}
	data, _ := json.Marshal(n)
	if n.Ink != 0 || strings.Contains(string(data), "grey") {
		t.Fatalf("a chapter's game: %s", data)
	}
}
