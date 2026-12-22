package play

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// Статистики is a player's own look at how they play, over all their games, a year or a month: theirs alone (nobody
// else can ask for it), and shared only as pictures they make themselves (server/statistics.go).
//
// It's of the day's issue, unless it says otherwise: every player gets the same ten questions there, one on each topic,
// so a number says something of the player and can stand beside everyone's. A game by topic is dealt to its player's
// level, and a duel is of two: each has its own few numbers apart (Topics, Duels).
//
// Whatever is set beside everyone's (ChapterStat.Mine and All, Versus…) is counted over the very same questions, those
// of the issues whose sums are in (sums.go), for the player and for everyone; so the two always compare, and the
// player's own total beside them may be of more. An issue still being played counts for nothing until it's over.
// One in pencil (played before in the same browser, by another account) counts in the player's own numbers alone: never
// beside everyone's, and never as a record.
//
// Counting is a pass over the player's answers: some milliseconds for a year of them.

// Statistics is how a player has played over a period.
type Statistics struct {
	// Period is what it's of: "" for all of it, a year („2027“) or a month („2027-06“); Periods are those there's
	// something to say of, the latest first, years and months.
	Period  string   `json:"period"`
	Periods []string `json:"periods"`
	// From and To bound the calendar, from the first issue or the start of the period. Today only joins once played.
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`
	// Issues are the issues finished, Possible how many came out from From to To (today's only once it's played).
	Issues   int `json:"issues"`
	Possible int `json:"possible"`
	// Asked is how many of the issue's questions the player was asked, Right how many they knew.
	Asked int `json:"asked"`
	Right int `json:"right"`
	// Known is how many of the right ones were in the issues finished (Issues).
	Known int `json:"-"`
	// Ink is how many facts they wrote in ink.
	Ink int `json:"ink"`
	// Points is the points of their issues on average.
	Points int `json:"points"`
	// Versus sets their issues beside everyone's: nil while there are none to compare.
	Versus *Versus `json:"versus,omitempty"`
	// Chapters are the topics, in the bank's order.
	Chapters []ChapterStat `json:"chapters"`
	// Days are the issues finished, the first first.
	Days []DayStat `json:"days"`
	// Hours is how many of their issues they began in each hour of the day, in Bulgaria.
	Hours [24]int `json:"hours"`
	Speed Speed   `json:"speed"`
	// Levels are the questions by difficulty, easy to hard; Kinds by how they're answered.
	Levels []Tally `json:"levels"`
	Kinds  []Tally `json:"kinds"`
	// Rare are the facts they knew that the fewest of the day's players did, the rarest first.
	Rare    []Rare     `json:"rare"`
	Records Records    `json:"records"`
	Duels   *DuelStats `json:"duels,omitempty"`
	// Animal is how they play, as an animal (animal.go); nil until there's enough to tell: Until more issues.
	Animal *Animal `json:"animal,omitempty"`
	Until  int     `json:"until,omitempty"`
}

// Versus is a player's issues beside everyone's, over those that compare.
type Versus struct {
	Issues int `json:"issues"`
	// Mine and All are the points of those issues on average: the player's, and everyone's.
	Mine int `json:"mine"`
	All  int `json:"all"`
	// Ahead is how many of every hundred players they were ahead of, on average over the issues.
	Ahead int `json:"ahead"`
	// Tempo is how long they take to answer beside everyone, over the same questions: 0.8 is a fifth quicker.
	Tempo float64 `json:"tempo,omitempty"`
}

// Tally is some of the issue's questions: how many asked, how many known; and over those that compare, how many of
// how many the player knew, and the share everyone did.
type Tally struct {
	ID       string  `json:"id"`
	Asked    int     `json:"asked"`
	Right    int     `json:"right"`
	Compared int     `json:"compared,omitempty"`
	Mine     int     `json:"mine,omitempty"`
	All      float64 `json:"all,omitempty"`

	all float64 // the shares of everyone's, summed over Compared
}

// add counts a question in, with everyone's share of it if it compares (-1 if not).
func (t *Tally) add(right bool, all float64) {
	t.Asked++
	if right {
		t.Right++
	}
	if all < 0 {
		return
	}
	t.Compared++
	if right {
		t.Mine++
	}
	t.all += all
	t.All = math.Round(1000*t.all/float64(t.Compared)) / 1000
}

// ChapterStat is a topic: its questions in the issue, by month and by theme, its rarest fact, and its games.
type ChapterStat struct {
	Tally
	Months []Tally `json:"months,omitempty"`
	Themes []Tally `json:"themes,omitempty"`
	Rare   *Rare   `json:"rare,omitempty"`
	// Games are the player's games by this topic, outside the issue: how many, and their questions.
	Games *Games `json:"games,omitempty"`
}

// Games are games outside the issue: how many, how many questions they asked, and how many the player knew.
type Games struct {
	Games int `json:"games"`
	Asked int `json:"asked"`
	Right int `json:"right"`
}

// DayStat is an issue finished: its points, and, where it compares, everyone's on average.
type DayStat struct {
	Day    string `json:"day"`
	Issue  int    `json:"issue"`
	Points int    `json:"points"`
	Right  int    `json:"right"`
	Asked  int    `json:"asked"`
	All    *int   `json:"all,omitempty"` // a zero average is still a comparison
}

// Speed is how long the player takes over a question, those they answered.
type Speed struct {
	// Typical is their median answer, in ms.
	Typical int64 `json:"typical,omitempty"`
	// Steps are their answers by how long they took: under 5 seconds, to 10, to 20, and more.
	Steps []Tally `json:"steps"`
}

// speedSteps are where Speed's steps end, in seconds (the last has no end).
var speedSteps = []int64{5, 10, 20}

// Rare is a fact the player knew and few others did: the share of the day's players who did, and how many they were.
type Rare struct {
	Learned
	Share   float64 `json:"share"`
	Right   int     `json:"right"`
	Players int     `json:"players"`
}

// Records are a player's bests in the issue.
type Records struct {
	// Best is their issue with the most points (the latest of equals), and Perfect how many had them all.
	Best    *DayStat `json:"best,omitempty"`
	Perfect int      `json:"perfect,omitempty"`
	// Row is their most right answers one after another, over the issues.
	Row int `json:"row,omitempty"`
	// Quickest is their quickest right answer (never one quicker than a person reads: Floor).
	Quickest *Quickest `json:"quickest,omitempty"`
}

// Quickest is a right answer and how long it took, in ms.
type Quickest struct {
	Ms int64 `json:"ms"`
	Learned
}

// DuelStats are a player's duels played to a result, and those with each friend, the most first.
type DuelStats struct {
	Record
	Rivals []Rival `json:"rivals,omitempty"`
}

// Rival is a player's duels with one other.
type Rival struct {
	Name string `json:"name"`
	Tag  string `json:"tag"`
	Look
	Record
}

const (
	// rivalsShown and raresShown are how many friends and rare facts are listed.
	rivalsShown = 5
	raresShown  = 5
	// rareUnder is the share of a day's players under which a fact they knew is rare.
	rareUnder = 0.35
)

var periodName = regexp.MustCompile(`^(20[0-9]{2})(-(0[1-9]|1[0-2]))?$`)

// periodDays are a period's first and last days: its year's, its month's; "" is everything there is.
func periodDays(period string) (from, to string, ok bool) {
	if period == "" {
		return FirstIssue, "9999-12-31", true
	}
	m := periodName.FindStringSubmatch(period)
	if m == nil {
		return "", "", false
	}
	if m[2] == "" {
		return m[1] + "-01-01", m[1] + "-12-31", true
	}
	first, _ := time.Parse(time.DateOnly, period+"-01")
	return period + "-01", first.AddDate(0, 1, -1).Format(time.DateOnly), true
}

// IsPeriod is whether a period is one StatisticsOf knows: "", a year or a month.
func IsPeriod(period string) bool {
	_, _, ok := periodDays(period)
	return ok
}

// PeriodWords is a period as a line says it: „от началото“, „2027 г.“, „юни 2027 г.“.
func PeriodWords(period string) string {
	m := periodName.FindStringSubmatch(period)
	if m == nil {
		return "от началото"
	}
	if m[2] == "" {
		return m[1] + " г."
	}
	n, _ := strconv.Atoi(m[3])
	return months[n-1] + " " + m[1] + " г."
}

// statRun is an issue of the player's, as the statistics count it.
type statRun struct {
	day      string
	picks    []Pick
	points   int
	right    int
	finished bool
	seen     bool // others see it: it's in the day's sum
	pencil   bool
	started  int64
}

// StatisticsOf counts a player's statistics over a period (IsPeriod).
func (g *Game) StatisticsOf(ctx context.Context, userID int64, period string) (Statistics, error) {
	from, to, ok := periodDays(period)
	out := Statistics{Period: period, Periods: []string{}, Chapters: []ChapterStat{}, Days: []DayStat{}, Rare: []Rare{},
		Speed: Speed{Steps: []Tally{}}, Levels: []Tally{}, Kinds: []Tally{}}
	if !ok {
		return out, ErrNoPeriod
	}
	today := g.Today()
	if to > today {
		to = today
	}
	err := g.read(ctx, func(tx *sql.Tx) error {
		c := &counting{g: g, b: g.Bank(), out: &out, runs: map[int64]*statRun{}}
		if err := c.issues(ctx, tx, userID, from, to); err != nil {
			return err
		}
		if err := c.answers(ctx, tx, userID, from, to); err != nil {
			return err
		}
		if err := c.outside(ctx, tx, userID, from, to); err != nil {
			return err
		}
		c.finish()
		return nil
	})
	return out, err
}

// counting is a player's statistics being counted.
type counting struct {
	g     *Game
	b     *bank.Bank
	out   *Statistics
	runs  map[int64]*statRun
	order []*statRun // the issues counted, the first first
	sums  map[string]*daySum

	chapters map[string]*chapterCount
	levels   map[string]*Tally
	kinds    map[string]*Tally
	steps    []Tally
	took     []int64
	rare     []Rare
	mine     int64   // the time of the answers that compare
	all      float64 // everyone's average time on the same
	timed    int
	hard     Tally // the questions few of everyone knew (foxUnder)
}

type chapterCount struct {
	stat   ChapterStat
	months map[string]*Tally
	themes map[string]*Tally
}

// issues reads the player's issues, and what's said of them whole.
func (c *counting) issues(ctx context.Context, tx *sql.Tx, userID int64, from, to string) error {
	rows, err := tx.QueryContext(ctx, `SELECT id, day, questions, points, rights, finished_at IS NOT NULL, `+othersSee("runs")+`,
			pencil, started_at, shown_at
		FROM runs WHERE user_id = ? AND kind = 'day' AND day >= ? ORDER BY day`, userID, FirstIssue)
	if err != nil {
		return err
	}
	defer rows.Close()
	out, now := c.out, c.g.Now()
	first := ""
	periods := map[string]bool{}
	for rows.Next() {
		var id int64
		var picks string
		r := &run{kind: "day"}
		s := &statRun{}
		if err := rows.Scan(&id, &s.day, &picks, &s.points, &s.right, &s.finished, &s.seen, &s.pencil, &s.started, &r.shownAt); err != nil {
			return err
		}
		r.day, r.finished = s.day, s.finished
		if !s.finished && !r.dayOver(now) {
			continue // still being played
		}
		if s.finished {
			periods[s.day[:4]], periods[s.day[:7]] = true, true
			if first == "" {
				first = s.day
			}
		}
		if s.day < from || s.day > to {
			continue
		}
		if err := json.Unmarshal([]byte(picks), &s.picks); err != nil {
			return err
		}
		c.runs[id] = s
		c.order = append(c.order, s)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for p := range periods {
		out.Periods = append(out.Periods, p)
	}
	slices.SortFunc(out.Periods, func(a, b string) int { return cmp.Compare(b, a) })
	if len(c.order) == 0 {
		return nil
	}
	if c.sums, err = c.g.sumsOf(ctx, tx, userID, from, to); err != nil || first == "" {
		return err
	}
	out.From, out.To = max(from, first), to
	points, compared, mine, all, ahead := 0, 0, 0, 0.0, 0.0
	playedToday := false
	for _, s := range c.order {
		at := time.UnixMilli(s.started).In(Bulgaria)
		if !s.finished {
			continue
		}
		out.Hours[at.Hour()]++
		out.Issues++
		points += s.points
		playedToday = playedToday || s.day == c.g.Today()
		d := DayStat{Day: s.day, Issue: Issue(s.day), Points: s.points, Right: s.right, Asked: counted(s.picks)}
		sum := c.sums[s.day]
		if sum != nil && !s.pencil {
			d.All = new(int(math.Round(sum.average())))
		}
		out.Days = append(out.Days, d)
		if s.pencil {
			continue
		}
		if sum != nil {
			compared, mine, all = compared+1, mine+s.points, all+sum.average()
			ahead += sum.ahead(s.points, s.seen)
		}
		if best := out.Records.Best; best == nil || d.Points >= best.Points {
			out.Records.Best = &d
		}
		if d.Asked > 0 && s.points == d.Asked*bank.MaxPoints {
			out.Records.Perfect++
		}
	}
	if to == c.g.Today() && !playedToday {
		out.To = DayShift(to, -1)
	}
	if out.From <= out.To {
		out.Possible = daysBetween(out.From, out.To) + 1
	}
	if out.Issues > 0 {
		out.Points = int(math.Round(float64(points) / float64(out.Issues)))
	}
	if compared > 0 {
		n := float64(compared)
		out.Versus = &Versus{Issues: compared, Mine: int(math.Round(float64(mine) / n)), All: int(math.Round(all / n)),
			Ahead: hundredths(ahead / n)}
	}
	return nil
}

// hundredths is a share as so many of a hundred: all of them, or none, only when it is.
func hundredths(share float64) int {
	n := int(math.Round(100 * share))
	if share < 1 {
		n = min(n, 99)
	}
	if share > 0 {
		n = max(n, 1)
	}
	return n
}

// counted is how many of an issue's questions count (day.go).
func counted(picks []Pick) int {
	n := 0
	for _, p := range picks {
		if !p.Void {
			n++
		}
	}
	return n
}

// answers goes over the answers in the player's issues, the first first.
func (c *counting) answers(ctx context.Context, tx *sql.Tx, userID int64, from, to string) error {
	out := c.out
	c.chapters, c.levels, c.kinds = map[string]*chapterCount{}, map[string]*Tally{}, map[string]*Tally{}
	c.steps = make([]Tally, len(speedSteps)+1)
	for i := range c.steps {
		c.steps[i].ID = strconv.Itoa(i)
	}
	rows, err := tx.QueryContext(ctx, `SELECT a.run_id, a.n, a.given IS NOT NULL, a.is_right, a.ms, a.at
		FROM runs r CROSS JOIN answers a ON a.run_id = r.id
		WHERE r.user_id = ? AND r.kind = 'day' AND r.day >= ? AND r.day <= ? ORDER BY r.day, a.n`, userID, from, to)
	if err != nil {
		return err
	}
	type answered struct {
		run          int64
		n            int
		given, right bool
		ms, at       int64
	}
	// Read whole first: a question of a version gone from the bank is read by this transaction too (question).
	var list []answered
	for rows.Next() {
		var a answered
		if err := rows.Scan(&a.run, &a.n, &a.given, &a.right, &a.ms, &a.at); err != nil {
			rows.Close()
			return err
		}
		list = append(list, a)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	row := 0
	for _, a := range list {
		s := c.runs[a.run]
		if s == nil || a.n < 0 || a.n >= len(s.picks) || s.picks[a.n].Void {
			continue
		}
		p := s.picks[a.n]
		q, ok := c.b.Get(p.ID)
		// The score belongs to the issue. A claim about what the player knew must also
		// belong to a question the book still shows, in the version they answered.
		same := ok && (p.V == "" || bank.Version(q) == p.V)
		if !same {
			// Count the kind and topic the player actually answered, even when the id still exists.
			if played, found := c.g.question(tx, p); found {
				q = played
			} else if !ok {
				continue
			}
		}
		out.Asked++
		if a.right {
			out.Right++
			if s.finished {
				out.Known++
			}
		}
		if !s.pencil {
			if row++; !a.right {
				row = 0
			}
			out.Records.Row = max(out.Records.Row, row)
		}
		everyone := -1.0
		var sum questionSum
		if d := c.sums[s.day]; !s.pencil && d != nil && a.n < len(d.asked) && d.asked[a.n].ID == p.ID && !d.asked[a.n].Void &&
			d.asked[a.n].Asked > 0 {
			sum = d.asked[a.n]
			everyone = sum.share()
		}
		c.question(q, s.day, a.right, everyone)
		if a.given {
			c.took = append(c.took, a.ms)
			step := 0
			for step < len(speedSteps) && a.ms >= speedSteps[step]*1000 {
				step++
			}
			c.steps[step].add(a.right, -1)
			if everyone >= 0 && sum.Answered > 0 {
				c.mine += a.ms
				c.all += float64(sum.Ms) / float64(sum.Answered)
				c.timed++
			}
		}
		if !a.right || !same || !writtenShows(q) {
			continue
		}
		at := learnedAt{at: a.at, kind: "day", day: s.day}
		if best := out.Records.Quickest; a.given && !s.pencil && time.Duration(a.ms)*time.Millisecond >= Floor(q) &&
			(best == nil || a.ms < best.Ms) {
			out.Records.Quickest = &Quickest{Ms: a.ms, Learned: learnedAs(q, at, false)}
		}
		if everyone >= 0 && everyone < rareUnder {
			c.rare = append(c.rare, Rare{Learned: learnedAs(q, at, false), Share: math.Round(1000*everyone) / 1000,
				Right: sum.Right, Players: sum.Asked})
		}
	}
	return nil
}

// question counts one of the issue's questions where it belongs.
func (c *counting) question(q bank.Question, day string, right bool, everyone float64) {
	h := q.Base()
	ch := c.chapters[h.Category]
	if ch == nil {
		ch = &chapterCount{stat: ChapterStat{Tally: Tally{ID: h.Category}}, months: map[string]*Tally{}, themes: map[string]*Tally{}}
		c.chapters[h.Category] = ch
	}
	ch.stat.add(right, everyone)
	tallyIn(ch.months, day[:7]).add(right, everyone)
	if theme := q.Extra().Theme; theme != "" && theme != bank.OtherTheme && theme != bank.MixedTheme {
		tallyIn(ch.themes, theme).add(right, everyone)
	}
	tallyIn(c.levels, string(h.Difficulty)).add(right, everyone)
	tallyIn(c.kinds, h.Type).add(right, everyone)
	if everyone >= 0 && everyone <= foxUnder {
		c.hard.add(right, everyone)
	}
}

func tallyIn(by map[string]*Tally, id string) *Tally {
	t := by[id]
	if t == nil {
		t = &Tally{ID: id}
		by[id] = t
	}
	return t
}

// outside counts what isn't the issue's: the ink, the games by topic and the duels.
func (c *counting) outside(ctx context.Context, tx *sql.Tx, userID int64, from, to string) error {
	start, _ := dayBounds(from)
	_, end := dayBounds(to)
	if err := writtenIn(ctx, tx, c.b, userID, c.g.Now(), true, func(_ bank.Question, w written) {
		if w.at.day >= from && w.at.day <= to {
			c.out.Ink++
		}
	}); err != nil {
		return err
	}
	rows, err := tx.QueryContext(ctx, `SELECT r.chapter, count(DISTINCT r.id), count(*), sum(a.is_right)
		FROM runs r CROSS JOIN answers a ON a.run_id = r.id
		WHERE r.user_id = ? AND r.kind = 'chapter' AND r.finished_at IS NOT NULL AND r.started_at >= ? AND r.started_at < ?
		GROUP BY r.chapter`, userID, start, end)
	if err != nil {
		return err
	}
	for rows.Next() {
		var chapter sql.NullString
		var g Games
		if err := rows.Scan(&chapter, &g.Games, &g.Asked, &g.Right); err != nil {
			rows.Close()
			return err
		}
		ch := c.chapters[chapter.String]
		if ch == nil {
			ch = &chapterCount{stat: ChapterStat{Tally: Tally{ID: chapter.String}}}
			c.chapters[chapter.String] = ch
		}
		ch.stat.Games = &g
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	rows, err = tx.QueryContext(ctx, `SELECT coalesce(u.id, 0), coalesce(u.name, ''), coalesce(u.tag, ''),
			CASE WHEN u.id IS NULL THEN '' ELSE `+lookColumns+` END,
			count(*) FILTER (WHERE o.outcome = 'won'), count(*) FILTER (WHERE o.outcome = 'lost'),
			count(*) FILTER (WHERE o.outcome = 'draw')
		FROM `+duelResults+` o LEFT JOIN users u ON u.id = o.other WHERE o.ended_at >= ?2 AND o.ended_at < ?3
		GROUP BY u.id ORDER BY count(*) DESC, max(o.ended_at) DESC`, userID, start, end)
	if err != nil {
		return err
	}
	defer rows.Close()
	d := DuelStats{}
	for rows.Next() {
		var id int64
		var avatar string
		var r Rival
		if err := rows.Scan(&id, &r.Name, &r.Tag, &avatar, &r.Won, &r.Lost, &r.Drawn); err != nil {
			return err
		}
		d.Won, d.Lost, d.Drawn = d.Won+r.Won, d.Lost+r.Lost, d.Drawn+r.Drawn
		if id != 0 && len(d.Rivals) < rivalsShown {
			r.Look = c.g.lookOf(id, avatar)
			d.Rivals = append(d.Rivals, r)
		}
	}
	if d.Won+d.Lost+d.Drawn > 0 {
		c.out.Duels = &d
	}
	return rows.Err()
}

// finish puts what was counted in its order.
func (c *counting) finish() {
	out := c.out
	// Compare the counts before rounding: two different fractions can look the same on screen.
	slices.SortStableFunc(c.rare, func(a, b Rare) int { return cmp.Compare(a.Right*b.Players, b.Right*a.Players) })
	for _, cat := range c.b.Categories {
		ch := c.chapters[cat.ID]
		if ch == nil {
			ch = &chapterCount{stat: ChapterStat{Tally: Tally{ID: cat.ID}}}
		}
		ch.stat.Months = inOrder(ch.months, func(a, b *Tally) int { return cmp.Compare(a.ID, b.ID) })
		ch.stat.Themes = inOrder(ch.themes, func(a, b *Tally) int {
			return cmp.Or(cmp.Compare(b.Asked, a.Asked), cmp.Compare(a.ID, b.ID))
		})
		for i := range ch.stat.Themes {
			t := &ch.stat.Themes[i]
			t.ID = themeName(c.b, cat.ID, t.ID)
		}
		ch.stat.Themes = slices.DeleteFunc(ch.stat.Themes, func(t Tally) bool { return t.ID == "" })
		if i := slices.IndexFunc(c.rare, func(r Rare) bool { return r.Chapter == cat.ID }); i >= 0 {
			ch.stat.Rare = &c.rare[i]
		}
		out.Chapters = append(out.Chapters, ch.stat)
	}
	// A question asked in two issues is one fact: its rarer.
	said := map[string]bool{}
	for _, r := range c.rare {
		if len(out.Rare) < raresShown && !said[r.ID] {
			said[r.ID] = true
			out.Rare = append(out.Rare, r)
		}
	}
	for _, d := range []bank.Difficulty{bank.Easy, bank.Medium, bank.Hard} {
		if t := c.levels[string(d)]; t != nil {
			out.Levels = append(out.Levels, *t)
		}
	}
	out.Kinds = inOrder(c.kinds, func(a, b *Tally) int {
		return cmp.Or(cmp.Compare(b.Right*a.Asked, a.Right*b.Asked), cmp.Compare(b.Asked, a.Asked), cmp.Compare(a.ID, b.ID))
	})
	if len(c.took) > 0 {
		slices.Sort(c.took)
		n := len(c.took)
		out.Speed.Typical = (c.took[(n-1)/2] + c.took[n/2]) / 2
		out.Speed.Steps = c.steps
	}
	if out.Versus != nil && c.timed >= tempoFrom && c.all > 0 {
		out.Versus.Tempo = math.Round(100*float64(c.mine)/c.all) / 100
	}
	out.Animal, out.Until = c.animal()
}

func inOrder(by map[string]*Tally, less func(a, b *Tally) int) []Tally {
	list := make([]*Tally, 0, len(by))
	for _, t := range by {
		list = append(list, t)
	}
	slices.SortFunc(list, less)
	out := make([]Tally, len(list))
	for i, t := range list {
		out[i] = *t
	}
	return out
}

// themeName is a theme's name as the bank has it; "" for one it doesn't know any more.
func themeName(b *bank.Bank, chapter, id string) string {
	for _, t := range b.Themes[chapter] {
		if t.ID == id {
			return strings.TrimSpace(t.Name)
		}
	}
	return ""
}
