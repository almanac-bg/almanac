package play

import (
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

// issue plays today's issue, the first `rights` of its ten right and the rest wrong.
func (w *world) issue(user int64, rights int) int64 {
	w.t.Helper()
	s, err := w.g.StartDay(w.t.Context(), user)
	if err != nil {
		w.t.Fatal(err)
	}
	var answers []func(int64, int) json.RawMessage
	for n := range Length {
		if n < rights {
			answers = append(answers, w.right)
		} else {
			answers = append(answers, w.wrong)
		}
	}
	w.play(user, s.ID, answers...)
	return s.ID
}

// facts gives every question of the bank a fact (the sample's older ones have none, and write nothing in the book).
func (w *world) facts() {
	for _, q := range w.b.Questions {
		if q.Extra().Fact == "" {
			q.Extra().Fact = "Нещо, което си струва да се знае."
		}
	}
}

// tomorrow is the next day, at an hour, the days before it summed.
func (w *world) tomorrow(hour int) {
	w.t.Helper()
	now := w.clock.now().In(Bulgaria)
	w.clock.set(time.Date(now.Year(), now.Month(), now.Day()+1, hour, 0, 0, 0, Bulgaria))
	if err := w.g.SumDays(w.t.Context()); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) statistics(user int64, period string) Statistics {
	w.t.Helper()
	s, err := w.g.StatisticsOf(w.t.Context(), user, period)
	if err != nil {
		w.t.Fatal(err)
	}
	return s
}

// A player's numbers are of the issue, and stand beside everyone's only once a day is over, over the same questions.
func TestStatistics(t *testing.T) {
	w := setup(t)
	w.facts()
	w.g.CrowdMin = 3
	ana, bo, vi := w.user(), w.user(), w.user()
	w.issue(ana, 10)
	w.issue(bo, 5)
	w.issue(vi, 0)

	// On the day itself: the player's own, nobody else's.
	s := w.statistics(ana, "")
	if s.Issues != 1 || s.Possible != 1 || s.Asked != 10 || s.Right != 10 || s.Points != 1000 || s.Versus != nil ||
		len(s.Rare) != 0 || s.Records.Perfect != 1 || s.Records.Row != 10 || s.Ink != 10 {
		t.Fatalf("the first day: %+v", s)
	}
	if len(s.Chapters) != 10 || s.Hours[10] != 1 {
		t.Fatalf("chapters %+v, hours %v", s.Chapters, s.Hours)
	}

	w.tomorrow(23)
	s = w.statistics(ana, "")
	// Today's isn't played yet: it isn't one missed.
	if s.Possible != 1 || s.Versus == nil || s.From != s.To || s.To != s.Days[0].Day {
		t.Fatalf("the day after: %+v", s)
	}
	mean := 0
	for _, u := range []int64{ana, bo, vi} {
		mean += w.count(`SELECT points FROM runs WHERE user_id = ?`, u)
	}
	if v := s.Versus; v.Issues != 1 || v.Mine != 1000 || v.Ahead != 100 || v.All != int(float64(mean)/3+0.5) {
		t.Fatalf("beside everyone: %+v", v)
	}
	if v := w.statistics(vi, "").Versus; v.Ahead != 0 {
		t.Fatalf("the last: %+v", v)
	}
	if v := w.statistics(bo, "").Versus; v.Ahead != 50 {
		t.Fatalf("the middle one: %+v", v)
	}
	// Each topic: Ana knew it; the first five questions, two of three did, the rest, she alone.
	alone := 0
	for _, c := range s.Chapters {
		if c.Asked != 1 || c.Right != 1 || c.Compared != 1 || c.Mine != 1 {
			t.Fatalf("a topic: %+v", c)
		}
		switch c.All {
		case 0.333:
			alone++
		case 0.667:
		default:
			t.Fatalf("everyone in a topic: %+v", c)
		}
	}
	if alone != 5 {
		t.Fatalf("known to Ana alone: %d", alone)
	}
	// What few knew is hers to be proud of; a statement's fact is told as the Алманах tells it.
	if len(s.Rare) == 0 || s.Rare[0].Share != 0.333 || s.Rare[0].Players != 3 || s.Rare[0].Fact == "" || s.Rare[0].Issue != 1 {
		t.Fatalf("rare: %+v", s.Rare)
	}
	if n := len(w.statistics(vi, "").Rare); n != 0 {
		t.Fatalf("Vi knew nothing, and has %d rare facts", n)
	}

	// A day skipped, then one played: three came out, two played. The wrong answers end a row.
	w.tomorrow(10)
	w.issue(ana, 3)
	s = w.statistics(ana, "")
	if s.Issues != 2 || s.Possible != 3 || s.Records.Row != 13 || s.Asked != 20 || s.Right != 13 || s.Versus.Issues != 1 {
		t.Fatalf("the third day: %+v", s)
	}
	if b := s.Records.Best; b == nil || b.Points != 1000 || b.Issue != 1 {
		t.Fatalf("the best: %+v", b)
	}
	if s.Until != animalFrom-2 || s.Animal != nil {
		t.Fatalf("an animal after two issues: %+v, %d more", s.Animal, s.Until)
	}
}

// An issue under way counts for nothing; one left, for its answers once it's over, never as an issue played.
func TestStatisticsLeaveAGameUnderWay(t *testing.T) {
	w := setup(t)
	ana := w.user()
	s, _ := w.g.StartDay(t.Context(), ana)
	w.show(ana, s.ID)
	if _, err := w.answer(ana, s.ID, 0, w.right(s.ID, 0)); err != nil {
		t.Fatal(err)
	}
	if got := w.statistics(ana, ""); got.Asked != 0 || got.Issues != 0 {
		t.Fatalf("under way: %+v", got)
	}
	w.tomorrow(10)
	if got := w.statistics(ana, ""); got.Asked != 1 || got.Right != 1 || got.Known != 0 || got.Issues != 0 || len(got.Periods) != 0 {
		t.Fatalf("left: %+v", got)
	}
}

// A year and a month are looked at apart; anything else isn't a period.
func TestStatisticsPeriods(t *testing.T) {
	w := setup(t)
	w.facts()
	ana := w.user()
	w.issue(ana, 10)
	w.clock.set(time.Date(2026, 12, 31, 10, 0, 0, 0, Bulgaria))
	w.issue(ana, 4)
	w.tomorrow(10)
	w.issue(ana, 0)
	if got := w.statistics(ana, "").Periods; !reflect.DeepEqual(got, []string{"2027-01", "2027", "2026-12", "2026-11", "2026"}) {
		t.Fatalf("periods: %v", got)
	}
	for _, c := range []struct {
		period                  string
		issues, possible, right int
		from, to                string
	}{
		{"", 3, 51, 14, "2026-11-12", "2027-01-01"},
		{"2026", 2, 50, 14, "2026-11-12", "2026-12-31"},
		{"2026-11", 1, 19, 10, "2026-11-12", "2026-11-30"},
		{"2026-12", 1, 31, 4, "2026-12-01", "2026-12-31"},
		{"2027", 1, 1, 0, "2027-01-01", "2027-01-01"},
	} {
		s := w.statistics(ana, c.period)
		if s.Issues != c.issues || s.Possible != c.possible || s.Right != c.right || s.From != c.from || s.To != c.to || s.Ink != c.right {
			t.Errorf("%q: %d of %d issues, %d right, %d in ink, %s to %s", c.period, s.Issues, s.Possible, s.Right, s.Ink, s.From, s.To)
		}
	}
	for _, bad := range []string{"2027-13", "27", "2027-1", "2027-01-01", "all", "1999"} {
		if _, err := w.g.StatisticsOf(t.Context(), ana, bad); !errors.Is(err, ErrNoPeriod) {
			t.Errorf("%q: %v", bad, err)
		}
	}
}

// A day's sum is counts alone, made once: a script's game isn't in it, and a player who goes changes nothing of it.
func TestDaySums(t *testing.T) {
	w := setup(t)
	w.g.CrowdMin = 1
	ana, bo := w.user(), w.user()
	w.issue(ana, 10)
	w.issue(bo, 5)
	script := w.dayGame(w.user(), func(int) time.Duration { return 50 * time.Millisecond }, repeat(w.right, Length)...)
	if !w.scripted(script) {
		t.Fatal("not a script's game")
	}
	day := w.g.Today()
	// Not before nobody can play it any more.
	w.at(13, 0, 30, 0)
	if err := w.g.SumDays(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := w.count(`SELECT count(*) FROM day_sums`); n != 0 {
		t.Fatalf("summed at half past midnight: %d", n)
	}
	w.at(13, 1, 1, 0)
	read := func() *daySum {
		t.Helper()
		if err := w.g.SumDays(t.Context()); err != nil {
			t.Fatal(err)
		}
		sums, err := w.g.sumsOf(t.Context(), w.db.Read, ana, day, day)
		if err != nil || sums[day] == nil {
			t.Fatalf("%v %v", sums, err)
		}
		return sums[day]
	}
	sum := read()
	if sum.players != 2 || len(sum.asked) != Length || sum.asked[0].Asked != 2 || sum.asked[0].Right != 2 ||
		sum.asked[9].Right != 1 || sum.asked[0].Chapter == "" || sum.asked[0].Type == "" || sum.asked[0].Ms <= 0 {
		t.Fatalf("the sum: %+v", sum)
	}
	if err := w.db.Tx(t.Context(), func(tx *sql.Tx) error { return Forget(tx, bo) }); err != nil {
		t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`DELETE FROM users WHERE id = ?`, bo); err != nil {
		t.Fatal(err)
	}
	if again := read(); !reflect.DeepEqual(again, sum) {
		t.Fatalf("after Bo went: %+v, was %+v", again, sum)
	}
}

// The day the clocks go back has 25 hours: it's over an hour after its own midnight, by a server in any zone.
func TestDaySumsWhenTheClocksChange(t *testing.T) {
	w := setup(t)
	w.g.CrowdMin = 1
	w.clock.set(time.Date(2027, 10, 31, 20, 0, 0, 0, Bulgaria))
	w.issue(w.user(), 3)
	for _, c := range []struct {
		at   time.Time
		sums int
	}{{time.Date(2027, 11, 1, 0, 5, 0, 0, Bulgaria), 0}, {time.Date(2027, 11, 1, 1, 5, 0, 0, Bulgaria), 1}} {
		w.clock.set(c.at.UTC())
		if err := w.g.SumDays(t.Context()); err != nil {
			t.Fatal(err)
		}
		if n := w.count(`SELECT count(*) FROM day_sums WHERE day = '2027-10-31'`); n != c.sums {
			t.Fatalf("at %v: %d sums", c.at, n)
		}
	}
}

// An issue in pencil is the player's own number, never a record or one beside everyone's.
func TestStatisticsInPencil(t *testing.T) {
	w := setup(t)
	w.g.CrowdMin = 1
	ana := w.user()
	w.issue(w.user(), 4)
	run := w.issue(ana, 10)
	if _, err := w.db.Write.Exec(`UPDATE runs SET pencil = 1 WHERE id = ?`, run); err != nil {
		t.Fatal(err)
	}
	w.tomorrow(10)
	s := w.statistics(ana, "")
	if s.Issues != 1 || s.Right != 10 || s.Known != 10 || s.Versus != nil || s.Records != (Records{}) || len(s.Rare) != 0 ||
		len(s.Days) != 1 || s.Days[0].All != nil || s.Days[0].Right != 10 || s.Days[0].Asked != 10 {
		t.Fatalf("in pencil: %+v", s)
	}
}

// The issue still counts after a question changes, but a different answer must never be shown as the player's.
func TestStatisticsChangedQuestion(t *testing.T) {
	w := setup(t)
	w.facts()
	w.g.CrowdMin = 3
	ana := w.user()
	run := w.issue(ana, 1)
	w.issue(w.user(), 0)
	w.issue(w.user(), 0)
	w.tomorrow(10)
	before := w.statistics(ana, "")
	if len(before.Rare) != 1 || before.Records.Quickest == nil {
		t.Fatalf("the one answer: %+v, %+v", before.Rare, before.Records)
	}
	// Simulate an older deal without changing the question bank.
	if _, err := w.db.Write.Exec(`UPDATE runs SET questions = json_set(questions, '$[0].v', 'older') WHERE id = ?`, run); err != nil {
		t.Fatal(err)
	}
	after := w.statistics(ana, "")
	if len(after.Rare) != 0 || after.Records.Quickest != nil || after.Right != 1 || after.Asked != Length ||
		after.Points != before.Points || !reflect.DeepEqual(after.Versus, before.Versus) {
		t.Fatalf("after the question changed: %+v", after)
	}
}

// An easy question revised after its issue and made harder is still an easy one in that issue's statistics.
func TestStatisticsKeepsTheVersionPlayed(t *testing.T) {
	w := setup(t)
	w.reload(w.b)
	u := w.user()
	run := w.issue(u, 1)
	w.tomorrow(10)
	before := w.statistics(u, "")
	first := w.picks(run)[0]
	w.reload(editedSample(t, func(id string, q map[string]any) {
		if id == first.ID {
			today := time.Now().In(Bulgaria).Format(time.DateOnly)
			slices.Reverse(q["wrong"].([]any))
			q["difficulty"], q["updated"], q["changed"] = "hard", today, today
			q["sources"], q["checked"], q["checkedBy"] = []string{"https://example.org/"}, today, "test"
		}
	}))
	if got := w.statistics(u, "").Levels; !reflect.DeepEqual(got, before.Levels) {
		t.Fatalf("the difficulty of a past answer changed: %+v, was %+v", got, before.Levels)
	}
}

// A real zero is still a comparison. The middle of an even number of times lies between the two middle ones.
func TestStatisticsZeroAndTypical(t *testing.T) {
	w := setup(t)
	w.g.CrowdMin = 1
	ana, bo := w.user(), w.user()
	day := w.g.Today()
	run := w.dayGame(ana, func(i int) time.Duration { return time.Duration(i+3) * time.Second }, repeat(w.wrong, Length)...)
	// A partly right match can earn points even with no right answers.
	if _, err := w.db.Write.Exec("UPDATE runs SET points = 0 WHERE id = ?", run); err != nil {
		t.Fatal(err)
	}
	w.tomorrow(10)
	s := w.statistics(ana, "")
	if s.Speed.Typical != 7500 {
		t.Errorf("typical time over ten answers: got %d ms", s.Speed.Typical)
	}
	if len(s.Days) != 1 || s.Days[0].All == nil || *s.Days[0].All != 0 {
		t.Fatalf("zero average: %+v", s.Days)
	}
	b, err := json.Marshal(s.Days[0])
	if err != nil || !strings.Contains(string(b), `"all":0`) {
		t.Errorf("zero average not sent: %s (%v)", b, err)
	}
	sums, err := w.g.sumsOf(t.Context(), w.db.Read, bo, day, day)
	if err != nil || len(sums) != 0 {
		t.Errorf("days Bo did not play: %v, %v", sums, err)
	}
}

func TestHundredths(t *testing.T) {
	for share, want := range map[float64]int{0: 0, 0.001: 1, 0.5: 50, 0.996: 99, 1: 100} {
		if got := hundredths(share); got != want {
			t.Errorf("%v: %d, want %d", share, got, want)
		}
	}
}

// A question voided on its day is in nobody's numbers.
func TestStatisticsWithoutTheVoid(t *testing.T) {
	w := setup(t)
	w.g.CrowdMin = 1
	ana := w.user()
	run := w.issue(ana, 10)
	if err := w.db.Tx(t.Context(), func(tx *sql.Tx) error { return w.g.voidQuestion(tx, w.g.Today(), 2) }); err != nil {
		t.Fatal(err)
	}
	w.tomorrow(10)
	s := w.statistics(ana, "")
	if s.Asked != 9 || s.Right != 9 || s.Records.Row != 9 || s.Records.Perfect != 1 || s.Days[0].Asked != 9 || s.Days[0].Right != 9 {
		t.Fatalf("with one void: %+v", s)
	}
	void := w.question(run, 2).Base().Category
	for _, c := range s.Chapters {
		if c.ID == void && c.Asked != 0 {
			t.Fatalf("the void question's topic: %+v", c)
		}
	}
}

// The share of the day's other players a score is ahead of: equals half.
func TestAhead(t *testing.T) {
	d := &daySum{players: 5, points: [][2]int{{100, 1}, {500, 3}, {900, 1}}}
	for _, c := range []struct {
		points int
		own    bool
		want   float64
	}{{100, true, 0}, {900, true, 1}, {500, true, 0.5}, {500, false, 0.5}, {1000, false, 1}, {0, false, 0}} {
		if got := d.ahead(c.points, c.own); got != c.want {
			t.Errorf("%d (own %v): %v, want %v", c.points, c.own, got, c.want)
		}
	}
	if got := (&daySum{players: 1, points: [][2]int{{100, 1}}}).ahead(100, true); got != 0.5 {
		t.Errorf("alone: %v", got)
	}
	if a := d.average(); a != 500 {
		t.Errorf("average %v", a)
	}
}

// Each animal comes of its own habit, and says its number.
func TestAnimals(t *testing.T) {
	days := func(from string, n int) []DayStat {
		var out []DayStat
		for i := range n {
			out = append(out, DayStat{Day: DayShift(from, i)})
		}
		return out
	}
	base := func() *counting {
		s := &Statistics{Issues: 20, Possible: 40, Asked: 200, Right: 90, Days: days("2027-01-01", 20)}
		s.Hours[14] = 20
		return &counting{out: s}
	}
	for _, c := range []struct {
		name string
		with func(*counting)
		want Animal
	}{
		{"nothing past its mark", func(*counting) {}, Animal{ID: "hedgehog", N: 90}},
		{"at night", func(c *counting) { c.out.Hours[14], c.out.Hours[23], c.out.Hours[1] = 5, 10, 5 }, Animal{ID: "owl", N: 75}},
		{"at dawn", func(c *counting) { c.out.Hours[14], c.out.Hours[7] = 8, 12 }, Animal{ID: "rooster", N: 60}},
		{"nearly every dawn", func(c *counting) {
			c.out.Issues, c.out.Possible, c.out.Hours[14], c.out.Hours[7] = 365, 365, 1, 364
		}, Animal{ID: "rooster", N: 99}},
		{"quick", func(c *counting) { c.out.Versus = &Versus{Issues: 20, Ahead: 50, Tempo: 0.6} }, Animal{ID: "hare", N: 40}},
		{"slow", func(c *counting) { c.out.Versus = &Versus{Issues: 20, Ahead: 50, Tempo: 1.5} }, Animal{ID: "turtle", N: 50}},
		{"strong", func(c *counting) { c.out.Versus = &Versus{Issues: 20, Ahead: 90} }, Animal{ID: "lynx", N: 90}},
		{"what few know", func(c *counting) { c.hard = Tally{Compared: 10, Mine: 6, All: 0.3} }, Animal{ID: "fox", N: 6, Of: 10}},
		{"duels", func(c *counting) { c.out.Duels = &DuelStats{Record: Record{Won: 9, Lost: 6}} }, Animal{ID: "wolf", N: 15}},
		{"away and back", func(c *counting) {
			c.out.Days = append(days("2027-01-01", 10), days("2027-02-01", 10)...)
		}, Animal{ID: "stork", N: 21}},
		{"nearly every issue", func(c *counting) { c.out.Possible = 21 }, Animal{ID: "squirrel", N: 20, Of: 21}},
		{"every topic", func(c *counting) {
			for range 9 {
				c.out.Chapters = append(c.out.Chapters, ChapterStat{Tally: Tally{Asked: 20, Right: 14}})
			}
		}, Animal{ID: "dolphin", N: 9, Of: 9}},
	} {
		n := base()
		c.with(n)
		got, until := n.animal()
		if got == nil || *got != c.want || until != 0 {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
	for a, want := range map[Animal]string{
		{ID: "owl", N: 100}:             "Започваш всеки брой между 22 и\u00a04\u00a0часа.",
		{ID: "owl", N: 57}:              "Започваш 57% от броевете между 22 и\u00a04\u00a0часа.",
		{ID: "squirrel", N: 28, Of: 28}: "Събираш всеки брой: 28 от 28.",
		{ID: "hare", N: 17}:             "Отговаряш със 17% по-бързо от средното за същите въпроси.",
	} {
		if got := a.Says(false); got != want {
			t.Errorf("%+v says %q, want %q", a, got, want)
		}
	}
	few := base()
	few.out.Issues = 4
	if got, until := few.animal(); got != nil || until != 3 {
		t.Errorf("after four issues: %+v, %d more", got, until)
	}
}

// Every animal told is one the game draws.
func TestAnimalsAreShapes(t *testing.T) {
	for _, id := range Animals {
		if !slices.Contains(Shapes, id) {
			t.Errorf("%s isn't an avatar's shape", id)
		}
		a := Animal{ID: id, N: 41, Of: 53}
		for _, mine := range []bool{false, true} {
			if says := a.Says(mine); a.Name() == "" || !strings.Contains(says, "41") || strings.Contains(says, "%!") {
				t.Errorf("%s says %q", id, says)
			}
		}
	}
}
