package main

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/play"
)

func TestFillWritesForTheShortestRunwayFirst(t *testing.T) {
	places := []play.Runway{
		{Place: "easy choice", Questions: 1000, PerDay: 1},
		{Place: "hard choice", Questions: 400, PerDay: 2}, // 200 days
		{Place: "hard number", Questions: 150, PerDay: 1},
	}
	// Ten categories: a unit is ten questions. The number runs up to the hard choices' 200 days, then they take turns
	// (the day's order first on a tie).
	got := fill(places, 10, 9, 100)
	if !slices.Equal(got, []int{0, 3, 6}) {
		t.Errorf("got %v, want [0 3 6]", got)
	}
	// No place takes more than its share, however short.
	if got := fill(places, 10, 9, 3); !slices.Equal(got, []int{3, 3, 3}) {
		t.Errorf("capped: got %v, want [3 3 3]", got)
	}
}

func TestPlanBatch(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	p := planBatch(b, 30, time.Date(2026, 11, 16, 12, 0, 0, 0, time.UTC), play.Used{})
	if p.Each != 30 || len(p.Categories) != len(b.Categories) {
		t.Fatalf("a plan of %d for %d categories", p.Each, len(p.Categories))
	}
	count, write, dated := 0, 0, 0
	for _, c := range p.Categories[0].Cells {
		count += c.Count
		write += c.Count + c.Spares
		if c.Dated {
			dated = c.Count
		}
		if c.Count > 10 {
			t.Errorf("%s %s: %d, over a third of the batch", c.Difficulty, c.Kinds, c.Count)
		}
	}
	if count != 30 || write != p.Write || dated != 6 {
		t.Errorf("cells add up to %d (write %d of %d), %d dated", count, write, p.Write, dated)
	}
	seen := map[string]bool{}
	for _, c := range p.Categories {
		prefix, next := b.NextID(c.ID)
		if c.FirstID != prefix+"-"+strconv.Itoa(next) {
			t.Errorf("%s starts at %s, the bank's next is %d", c.ID, c.FirstID, next)
		}
		for _, d := range c.Dates {
			if seen[d] {
				t.Errorf("%s twice", d)
			}
			seen[d] = true
		}
	}
	// The sample has no dates: the soonest come first, today and tomorrow (drawn already) last.
	if d := p.Categories[0].Dates[0]; d != "11-18" {
		t.Errorf("the first date is %s, want 11-18", d)
	}
}

// A plan marks BGShare of each category's questions as about Bulgaria, spread over its cells by their size, and
// says how long the questions about Bulgaria last now and after the batch.
func TestPlanAboutBulgaria(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	p := planBatch(b, 30, time.Date(2026, 11, 16, 12, 0, 0, 0, time.UTC), play.Used{})
	bg := 0
	for _, c := range p.Categories[0].Cells {
		if c.BG > c.Count {
			t.Errorf("%s: %d about Bulgaria of %d", c.name(), c.BG, c.Count)
		}
		bg += c.BG
	}
	if bg != 9 || p.Categories[3].BG != 9 || p.Bulgaria.Each != 9 {
		t.Errorf("%d about Bulgaria in the cells, %d in a category, want 9 of 30", bg, p.Categories[3].BG)
	}
	if p.Bulgaria.Place != "about Bulgaria" || p.Bulgaria.After <= p.Bulgaria.Days {
		t.Errorf("Bulgaria's runway %+v doesn't grow", p.Bulgaria)
	}
	cells := []planCell{{Count: 10}, {Count: 7}, {Count: 7}, {Count: 6, Dated: true}}
	if n := aboutBulgaria(cells, 9); n != 9 || cells[0].BG != 3 || cells[1].BG+cells[2].BG+cells[3].BG != 6 {
		t.Errorf("spread: %+v", cells)
	}
}

// The dates count only the dated questions a day can still take: none a day has had, none of a year gone by.
func TestThinDatesCountWhatIsLeft(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	now := time.Date(2026, 11, 16, 12, 0, 0, 0, time.UTC)
	live := b.Live("", "")
	for _, q := range live {
		q.Extra().On = nil
	}
	live[0].Extra().On = []string{"11-18"}      // used by a day
	live[1].Extra().On = []string{"2025-11-19"} // a year gone by
	live[2].Extra().On = []string{"11-20"}      // left
	used := play.Used{IDs: map[string]bool{live[0].Base().ID: true}}
	dates := thinDates(b, now, used)
	if dates[0] != "11-18" || dates[1] != "11-19" || slices.Index(dates, "11-20") != len(dates)-1 {
		t.Errorf("dates start %v, end %v: 11-18 and 11-19 have none left, 11-20 one", dates[:3], dates[len(dates)-1])
	}
	if dates := thinDates(b, now, play.Used{}); slices.Index(dates, "11-18") < 360 {
		t.Errorf("unused, 11-18 has a question: %v", dates[:3])
	}
	// 29 February is handed out only when the year ahead has one: a question written for it in November 2026 would
	// wait for 2028, kept from every game until then.
	if len(dates) != 365 || slices.Contains(dates, "02-29") {
		t.Errorf("from November 2026: %d dates, 29 February among them: %v", len(dates), slices.Contains(dates, "02-29"))
	}
	for now, want := range map[time.Time]bool{
		time.Date(2027, 2, 26, 12, 0, 0, 0, time.UTC):  false, // from 28 February 2027, 29 February 2028 is a year and a day on
		time.Date(2027, 2, 27, 12, 0, 0, 0, time.UTC):  true,  // from 1 March it is within the year
		time.Date(2028, 2, 26, 12, 0, 0, 0, time.UTC):  true,  // and still to come
		time.Date(2028, 2, 28, 12, 0, 0, 0, time.UTC):  false, // drawn already: the next is 2032's
		time.Date(2029, 12, 31, 12, 0, 0, 0, time.UTC): false,
	} {
		if dates := thinDates(b, now, play.Used{}); slices.Contains(dates, "02-29") != want || len(dates) != 365+b2i(want) {
			t.Errorf("from %s: %d dates, 29 February among them: %v, want %v", now.Format(time.DateOnly), len(dates), !want, want)
		}
	}
}

// bank check and bank plan read the questions the days have had from the file `bank used` prints.
func TestReadUsed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "used.txt")
	_ = os.WriteFile(path, []byte("# the questions the days have had (almanac bank used), 2\n# through 2027-02-14\ngen-001\nhis-302\n\n"), 0o600)
	used, err := readUsed(path)
	if err != nil || used.Through != "2027-02-14" || len(used.IDs) != 2 || !used.IDs["his-302"] {
		t.Fatalf("%+v, %v", used, err)
	}
	if used, err := readUsed(""); err != nil || used.IDs != nil {
		t.Fatalf("no file: %+v, %v", used, err)
	}
	// The day being played and its questions: a line of their own, which an older file hasn't.
	if used.Day != "" || used.Today != nil {
		t.Fatalf("no today's line: %+v", used)
	}
	// Each of today's with the version the day keeps of it, or with none yet.
	_ = os.WriteFile(path, []byte("# through 2027-02-14\n# today 2026-11-16 gen-001@0123456789abcdef his-302\ngen-001\nhis-302\ngeo-005\n"), 0o600)
	used, err = readUsed(path)
	if want := []play.Held{{ID: "gen-001", V: "0123456789abcdef"}, {ID: "his-302"}}; err != nil || used.Day != "2026-11-16" ||
		!slices.Equal(used.Today, want) || len(used.IDs) != 3 {
		t.Fatalf("today's line: %+v, %v", used, err)
	}
	// What `bank used` prints reads back as it was.
	printed := play.Used{IDs: map[string]bool{"gen-001": true, "his-302": true, "geo-005": true}, Through: "2027-02-14",
		Day: "2026-11-16", Today: []play.Held{{ID: "gen-001", V: "0123456789abcdef"}, {ID: "his-302"}}}
	_ = os.WriteFile(path, []byte(usedList(printed)), 0o600)
	if used, err = readUsed(path); err != nil || !reflect.DeepEqual(used, printed) {
		t.Fatalf("printed and read back: %+v, %v, want %+v", used, err, printed)
	}
	// A day with no questions that count is still the day the list was read on.
	_ = os.WriteFile(path, []byte("# through 2027-02-14\n# today 2026-11-16\ngen-001\n"), 0o600)
	if used, err = readUsed(path); err != nil || used.Day != "2026-11-16" || len(used.Today) != 0 {
		t.Fatalf("today's line with the day alone: %+v, %v", used, err)
	}
	_ = os.WriteFile(path, []byte("# today soon gen-001\n"), 0o600)
	if _, err := readUsed(path); err == nil {
		t.Fatal("a today's line without a day was read")
	}
}

// A bank that changes what one of today's questions asks, or takes it out as untrue, is told so while it is still that
// day: against the version the day keeps of each, as the server voids them (play: voidDay), whatever the dates say.
func TestVoidsToday(t *testing.T) {
	load := func(dir string) *bank.Bank {
		b, problems := bank.Load(dir)
		if b == nil {
			t.Fatal(problems)
		}
		return b
	}
	live := load("../../bank/sample")
	// The same bank after a pass: one question's fact changed, one asks something else, one is retired as wrong and
	// one as weak (it plays the day out), written and read back with no date touched: a pass added on an earlier day
	// changes today's question all the same.
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS("../../bank/sample")); err != nil {
		t.Fatal(err)
	}
	c := load(dir)
	cs := c.Live("general", "choice")
	same, fact, asked, untrue, weak := cs[0], cs[1], cs[2], cs[3], cs[4]
	fact.Extra().Fact = "Друг факт."
	asked.Base().Text = "Кое е другото?"
	untrue.Extra().Retired, untrue.Extra().RetiredWhy = true, "wrong"
	weak.Extra().Retired, weak.Extra().RetiredWhy = true, "weak"
	if err := bank.WriteCategory(dir, "general", c.InCategory("general")); err != nil {
		t.Fatal(err)
	}
	b := load(dir)
	const today = "2026-12-15"
	// The day as `bank used` reads it: its ten, each with the version the bank in play had as the day began, one of
	// them a question that has left the bank since.
	used := play.Used{IDs: map[string]bool{}, Day: today}
	for _, q := range append([]bank.Question{same, fact, asked, untrue, weak}, live.Live("science", "")[:4]...) {
		was, _ := live.Get(q.Base().ID)
		used.Today = append(used.Today, play.Held{ID: was.Base().ID, V: bank.Version(was)})
	}
	used.Today = append(used.Today, play.Held{ID: "gen-99999", V: "0123456789abcdef"})
	if len(used.Today) != play.Length {
		t.Fatalf("a day of %d", len(used.Today))
	}
	want := []string{asked.Base().ID, untrue.Base().ID, "gen-99999"}
	if got := voidsToday(b, used); !slices.Equal(got, want) {
		t.Errorf("after the pass: %v, want %v", got, want)
	}
	if got := voidsToday(live, used); !slices.Equal(got, []string{"gen-99999"}) {
		t.Errorf("the bank in play against its own day: %v", got)
	}
	// A question the day keeps no version of yet can't be told by one: only its leaving play is sure.
	unkept := play.Used{IDs: map[string]bool{}, Day: today, Today: []play.Held{{ID: asked.Base().ID}, {ID: untrue.Base().ID}}}
	if got := voidsToday(b, unkept); !slices.Equal(got, []string{untrue.Base().ID}) {
		t.Errorf("no version kept yet: %v", got)
	}

	// What `bank check -used` says: the questions by name; nothing where none is voided, nor without a list.
	if got := heldToday(b, used, true, today); !strings.Contains(got, asked.Base().ID+", "+untrue.Base().ID+", gen-99999") ||
		!strings.HasPrefix(got, "warning: of today's questions") || !strings.Contains(got, "each counts for nobody") {
		t.Errorf("after the pass: %q", got)
	}
	if got := heldToday(live, play.Used{IDs: map[string]bool{}, Day: today, Today: used.Today[:9]}, true, today); got != "" {
		t.Errorf("the bank in play against its own day: %q", got)
	}
	// More than the server takes for a fix it voids none of: with two of the day void already the three are the
	// most it takes, with three they are past it, and the warning says the day would go on with them changed.
	rest := func(void int) play.Used {
		return play.Used{IDs: map[string]bool{}, Day: today, Today: used.Today[void:]}
	}
	if got := heldToday(b, rest(1), true, today); !strings.Contains(got, "each counts for nobody") {
		t.Errorf("three more with one void already: %q", got)
	}
	if got := heldToday(b, rest(2), true, today); !strings.Contains(got, "each counts for nobody") {
		t.Errorf("three more with two void already: %q", got)
	}
	// (the first two of the ten are the unchanged one and the one with another fact: neither is of the three)
	over := play.Used{IDs: map[string]bool{}, Day: today, Today: append(slices.Clone(used.Today[2:5]), used.Today[6:]...)}
	if got := heldToday(b, over, true, today); !strings.Contains(got, "it would void none") ||
		!strings.Contains(got, asked.Base().ID+", "+untrue.Base().ID+", gen-99999") {
		t.Errorf("three more with three void already: %q", got)
	}
	// Read in the day's first minute, before the server kept it: a question with no version is held by none, and the
	// check says so instead of passing.
	early := play.Used{IDs: map[string]bool{}, Day: today, Today: slices.Clone(used.Today)}
	early.Today[2].V = ""
	if got := heldToday(b, early, true, today); !strings.Contains(got, "before the server kept today's") {
		t.Errorf("a day not kept yet: %q", got)
	}
	if got := heldToday(b, play.Used{}, false, today); got != "" {
		t.Errorf("no list: %q", got)
	}
	// A check it couldn't make is said, never passed over: a list read on another day (fetched before midnight, read
	// after), and one that doesn't say which questions are today's (an older almanac's).
	if got := heldToday(b, used, true, "2026-12-16"); !strings.Contains(got, "was read on 2026-12-15 and it is 2026-12-16") {
		t.Errorf("yesterday's list: %q", got)
	}
	if got := heldToday(b, play.Used{IDs: map[string]bool{"gen-001": true}}, true, today); !strings.Contains(got, "doesn't say which are today's") {
		t.Errorf("a list with no today's line: %q", got)
	}
}

// A question for a moving day next year does not cover that month and day this year.
func TestDatedSupplyByOccurrence(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	live := b.Live("", "")
	for _, q := range live {
		q.Extra().On = nil
	}
	live[0].Extra().On = []string{"2027-05-04", "2028-05-03"}
	live[1].Extra().On = []string{"05-05", "2027-05-05"} // still one choice
	live[2].Extra().On = []string{"05-03"}
	live[3].Extra().On = []string{"05-03"}
	live[3].Extra().ReviewBy = "2027-05-03"
	live[4].Extra().On = []string{"2028-05-04"} // outside the window
	used := play.Used{Through: "2027-05-02", IDs: map[string]bool{live[2].Base().ID: true}}
	first := used.FirstUndrawn("2027-04-15")
	n, days := datedLeft(b, used, first)
	want := []datedDay{{"2027-05-03", 0}, {"2027-05-04", 1}, {"2027-05-05", 1}}
	if n != 2 || len(days) != 366 || !slices.Equal(days[:3], want) || days[len(days)-1].date != "2028-05-02" {
		t.Fatalf("got %d questions in %d days, starting with %v", n, len(days), days[:min(3, len(days))])
	}
	if s := runway(b, used, "2027-04-15"); !strings.Contains(s, "2 of 366 days from 2027-05-03") ||
		!strings.Contains(s, "364 dates have none, first: 2027-05-03") {
		t.Errorf("runway starts after the last day drawn:\n%s", s)
	}
	now := time.Date(2027, 5, 1, 23, 0, 0, 0, play.Bulgaria)
	used.Through = "2027-06-01" // the planner can still write for days that will be redrawn
	dates := thinDates(b, now, used)
	if dates[0] != "05-03" || !slices.Equal(dates[len(dates)-2:], []string{"05-04", "05-05"}) {
		t.Errorf("dates start %v, end %v", dates[:3], dates[len(dates)-3:])
	}
}

// bank check's runway names each place's last day and warns under play.RunwayWarn days, the questions about Bulgaria
// and the dated ones too.
func TestRunwayReport(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	s := runway(b, play.Used{}, "2026-11-16")
	for _, want := range []string{"hard number (estimate)", "about Bulgaria (3 a day)", "out on 2026-", "warning: under 150 days",
		"dated („На този ден“", "dates of the year ahead have fewer than 2"} {
		if !strings.Contains(s, want) {
			t.Errorf("no %q in\n%s", want, s)
		}
	}
}

// Against the bank the game plays (-live), bank check fails on a question changed into another kind by hand, and on
// one taken out, before almanac-bank moves the bank in play: bank add refuses both, a hand in the files doesn't ask it.
func TestCheckAgainstTheLiveBank(t *testing.T) {
	live, next := t.TempDir(), t.TempDir()
	for _, dir := range []string{live, next} {
		if err := os.CopyFS(dir, os.DirFS("../../bank/sample")); err != nil {
			t.Fatal(err)
		}
	}
	if err := bankCheck([]string{"-sample", "-live", live, next}); err != nil {
		t.Fatalf("the same bank against itself: %v", err)
	}
	file := filepath.Join(next, bank.QuestionsDir, "general.json")
	data, _ := os.ReadFile(file)
	var qs []map[string]any
	if err := json.Unmarshal(data, &qs); err != nil {
		t.Fatal(err)
	}
	write := func(qs []map[string]any) {
		out, _ := json.Marshal(qs)
		if err := os.WriteFile(file, out, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// The first choice, made a true-or-not under its id.
	i := slices.IndexFunc(qs, func(q map[string]any) bool { return q["type"] == "choice" && q["image"] == nil && q["pictures"] == nil })
	was := maps.Clone(qs[i])
	qs[i] = map[string]any{"id": was["id"], "type": "truefalse", "difficulty": was["difficulty"], "text": "Баба Марта е на 1 март.",
		"answer": true, "fact": was["fact"], "added": was["added"], "updated": was["updated"], "theme": was["theme"]}
	write(qs)
	if err := bankCheck([]string{"-sample", "-live", live, next}); err == nil || !strings.Contains(err.Error(), "1 questions gone, or of another kind") {
		t.Fatalf("a question of another kind: %v", err)
	}
	if err := bankCheck([]string{"-sample", next}); err != nil {
		t.Fatalf("by itself the bank loads: %v", err)
	}
	qs[i] = was
	write(qs[1:])
	if err := bankCheck([]string{"-sample", "-live", live, next}); err == nil || !strings.Contains(err.Error(), "1 questions gone, or of another kind") {
		t.Fatalf("a question taken out: %v", err)
	}
}

// A batch's waivers are taken only when bank add is told to (-waivers): a waiver lets a question past a rule, so one
// left in a batch that wasn't to bring any (new questions: no agent of such a batch waives a rule) stops the batch,
// checked or added, and writes nothing.
func TestAddTakesWaiversOnlyWhenTold(t *testing.T) {
	dir, batch := t.TempDir(), t.TempDir()
	if err := os.CopyFS(dir, os.DirFS("../../bank/sample")); err != nil {
		t.Fatal(err)
	}
	b, problems := bank.Load(dir)
	if b == nil {
		t.Fatal(problems)
	}
	// A true exception to waive: what a rule about one question finds in the sample.
	lint := b.Lint()
	i := slices.IndexFunc(lint, func(p bank.Problem) bool { return p.Rule == "easy-year" && p.Warning })
	if i < 0 {
		t.Fatal("the sample has no easy year to waive")
	}
	data, _ := json.Marshal([]bank.Waiver{{ID: lint[i].ID, Rule: "easy-year", Why: "дата, която всеки знае"}})
	if err := os.WriteFile(filepath.Join(batch, bank.WaiversFile), data, 0o644); err != nil {
		t.Fatal(err)
	}
	for _, args := range [][]string{{"add", "-check", batch, dir}, {"add", batch, dir}, {"add", "-checked-by", "new-questions", batch, dir}} {
		if err := bankCommand(args); err == nil || !strings.Contains(err.Error(), "only when told to (-waivers)") {
			t.Errorf("%v: %v", args, err)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, bank.WaiversFile)); err == nil {
		t.Fatal("a waiver was written unasked")
	}
	if err := bankCommand([]string{"add", "-check", "-waivers", batch, dir}); err != nil {
		t.Errorf("checked with -waivers: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, bank.WaiversFile)); err == nil {
		t.Fatal("a check wrote a waiver")
	}
	if err := bankCommand([]string{"add", "-waivers", batch, dir}); err != nil {
		t.Fatalf("added with -waivers: %v", err)
	}
	after, problems := bank.Load(dir)
	if after == nil {
		t.Fatal(problems)
	}
	if slices.ContainsFunc(after.Lint(), func(p bank.Problem) bool { return p.Rule == "easy-year" && p.ID == lint[i].ID }) {
		t.Error("the waiver added lifts nothing")
	}
	// With the flag and no waivers in the batch, a batch is what it was: here one that brings nothing, refused as such.
	if err := bankCommand([]string{"add", "-waivers", t.TempDir(), dir}); err == nil || strings.Contains(err.Error(), "-waivers") {
		t.Errorf("an empty batch with -waivers: %v", err)
	}
}

// bank check fails on a question that breaks one of the bank's rules (bank.Lint) as on one the server would refuse
// (bank.Load), but says „the server would not play this bank“ only of the second: deploy.sh holds a release for that
// alone.
func TestCheckTellsTheRulesFromTheServer(t *testing.T) {
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS("../../bank/sample")); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, bank.QuestionsDir, "technology.json")
	data, _ := os.ReadFile(file)
	for _, c := range []struct{ name, from, to, says string }{
		{"a rule", "с въгленов микрофон.", "с въгленов микрофон", "errors against the bank's rules (bank lint)"},
		{"the format", `"checkedBy": "twins fable-5.2",`, `"checkedBy": "twins fable-5.2", "typo": 1,`, "the server would not play this bank"},
	} {
		broken := strings.Replace(string(data), c.from, c.to, 1)
		if broken == string(data) {
			t.Fatalf("%s: no %q in the sample", c.name, c.from)
		}
		if err := os.WriteFile(file, []byte(broken), 0o644); err != nil {
			t.Fatal(err)
		}
		err := bankCheck([]string{"-sample", dir})
		if err == nil || !strings.Contains(err.Error(), c.says) {
			t.Errorf("%s: %v, want %q", c.name, err, c.says)
		}
		if c.name == "a rule" && strings.Contains(err.Error(), "the server would not play") {
			t.Errorf("a rule's error says the server would refuse the bank: %v", err)
		}
	}
}

// bank check warns of a question dated for today or tomorrow, drawn already without it, that changed since the day
// before its date (a batch dated it late): neither day is drawn again, so its date passes without it. Not of one a
// day has had, one that changed before (it lost to the others for its date), or without the days drawn (-used).
func TestDrawnWithout(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	q := b.Live("history", "choice")[0]
	id, tail := q.Base().ID, q.Extra()
	drawn := play.Used{IDs: map[string]bool{}, Through: "2027-02-22"}
	for _, c := range []struct {
		name, on, updated string
		used              play.Used
		want              []string
	}{
		{"dated for tomorrow today", "11-26", "2026-11-25", drawn, []string{id + " (2026-11-26)"}},
		{"dated for today yesterday", "11-25", "2026-11-24", drawn, []string{id + " (2026-11-25)"}},
		{"a year's own date", "2026-11-26", "2026-11-25", drawn, []string{id + " (2026-11-26)"}},
		{"dated before tomorrow was drawn", "11-26", "2026-11-24", drawn, nil},
		{"a day after tomorrow: drawn again", "11-27", "2026-11-25", drawn, nil},
		{"a day has had it", "11-26", "2026-11-25", play.Used{IDs: map[string]bool{id: true}, Through: "2027-02-22"}, nil},
		{"tomorrow not drawn yet", "11-26", "2026-11-25", play.Used{IDs: map[string]bool{}, Through: "2026-11-25"}, nil},
		{"no days known", "11-26", "2026-11-25", play.Used{}, nil},
	} {
		tail.On, tail.Updated = []string{c.on}, c.updated
		if got := drawnWithout(b, c.used, "2026-11-25"); !slices.Equal(got, c.want) {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

// bank check names the national days with too few questions about Bulgaria, and those with none: they fail it, but
// against the live bank (-live) only those it has some for.
func TestNationalDaysReport(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	s, missing, empty := nationalDays(b, nil, false, play.Used{}, "2026-11-18")
	if !slices.Contains(missing, "09-06") || len(empty) > 0 || !strings.Contains(s, "09-06 Съединението: none") {
		t.Errorf("missing %v, empty %v in\n%s", missing, empty, s)
	}
	// One question about Bulgaria for the Liberation; once a day has had it, 3 March is empty.
	before, _ := bank.Load("../../bank/sample")
	liberation := b.Live("history", "")[0].Base().ID
	for _, b := range []*bank.Bank{b, before} {
		q, _ := b.Get(liberation)
		q.Extra().On, q.Extra().BG = []string{"03-03"}, true
	}
	if _, missing, _ := nationalDays(b, nil, false, play.Used{}, "2026-11-18"); slices.Contains(missing, "03-03") {
		t.Errorf("3 March has %s, but is missing", liberation)
	}
	used := play.Used{IDs: map[string]bool{liberation: true}}
	if _, missing, _ := nationalDays(b, nil, false, used, "2026-11-18"); !slices.Contains(missing, "03-03") {
		t.Errorf("3 March's only question is used, but it isn't missing: %v", missing)
	}
	// Against the live bank: a day that is empty there too only warns; one the new bank emptied fails.
	_, missing, empty = nationalDays(b, b, true, used, "2026-11-18")
	if len(missing) > 0 || !slices.Contains(empty, "03-03") || !slices.Contains(empty, "09-06") {
		t.Errorf("against itself: missing %v, empty %v", missing, empty)
	}
	_, missing, empty = nationalDays(b, before, true, used, "2026-11-18")
	if len(missing) > 0 || !slices.Contains(empty, "03-03") {
		t.Errorf("against the same bank: missing %v, empty %v", missing, empty)
	}
	_, missing, empty = nationalDays(b, before, true, play.Used{}, "2026-11-18")
	if len(missing) > 0 || slices.Contains(empty, "03-03") {
		t.Errorf("nothing used: missing %v, empty %v", missing, empty)
	}
	q, _ := b.Get(liberation)
	q.Extra().Retired = true
	_, missing, empty = nationalDays(b, before, true, play.Used{}, "2026-11-18")
	if !slices.Contains(missing, "03-03") || !slices.Contains(empty, "09-06") {
		t.Errorf("3 March's last question retired: missing %v, empty %v", missing, empty)
	}
	// A live bank that doesn't load holds nothing against the new one.
	if _, missing, _ := nationalDays(b, nil, true, play.Used{}, "2026-11-18"); len(missing) > 0 {
		t.Errorf("no live bank: missing %v", missing)
	}
}

// A plan gives each category's questions to its themes furthest short of their targets, those about Bulgaria named
// first, never to a catch-all; and bank check shows every chapter's themes against their targets.
func TestPlanThemesAndReport(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if b == nil {
		t.Fatal(problems)
	}
	p := planBatch(b, 30, time.Date(2026, 11, 16, 12, 0, 0, 0, time.UTC), play.Used{})
	for _, c := range p.Categories {
		if len(c.Themes) != len(b.Themes[c.ID]) {
			t.Fatalf("%s: %d themes of %d", c.ID, len(c.Themes), len(b.Themes[c.ID]))
		}
		written, writing := 0, true
		for i, th := range c.Themes {
			written += th.Write
			if th.Write > 0 && (th.ID == bank.OtherTheme || th.ID == bank.MixedTheme) {
				t.Errorf("%s: %d for the catch-all %s", c.ID, th.Write, th.ID)
			}
			if th.Write > 0 && !writing {
				t.Errorf("%s: %s takes %d after a theme that takes none", c.ID, th.ID, th.Write)
			}
			writing = th.Write > 0
			if i > 0 && th.Write > 0 && th.BG && !c.Themes[i-1].BG {
				t.Errorf("%s: %s, about Bulgaria, after %s", c.ID, th.ID, c.Themes[i-1].ID)
			}
		}
		if written != p.Each {
			t.Errorf("%s: the themes take %d of %d", c.ID, written, p.Each)
		}
	}
	s := themes(b)
	for _, want := range []string{"the chapters' themes", "Спорт (sports):", "points off the targets", "the biggest gaps:", "Смесени"} {
		if !strings.Contains(s, want) {
			t.Errorf("no %q in\n%s", want, s)
		}
	}
	if !strings.Contains(p.String(), "themes to write, those about Bulgaria first:") {
		t.Errorf("the plan names no themes:\n%s", p.String())
	}
}

// From the repository's root, bank check holds a bank against the public sample (bank.Public): a bank that has the
// sample's questions live fails, the sample itself (-sample, as CI checks it) doesn't.
func TestCheckAgainstThePublicSample(t *testing.T) {
	copied := t.TempDir()
	if err := os.CopyFS(copied, os.DirFS("../../bank/sample")); err != nil {
		t.Fatal(err)
	}
	t.Chdir("../..")
	if err := bankCheck([]string{copied}); err == nil || !strings.Contains(err.Error(), "the public sample") {
		t.Fatalf("the sample's questions live in another bank: %v", err)
	}
	if err := bankCheck([]string{"-sample", bank.PublicDir}); err != nil {
		t.Fatalf("the sample by itself: %v", err)
	}
}
