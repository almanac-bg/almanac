package main

import (
	"bufio"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"maps"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/play"
	"github.com/almanac-bg/almanac/internal/store"
)

func bankCommand(args []string) error {
	if len(args) == 0 {
		return usage()
	}
	rest := args[1:]
	dir := func() string {
		if len(rest) > 0 {
			return rest[0]
		}
		return defaultBankDir()
	}
	switch args[0] {
	case "check":
		return bankCheck(rest)
	case "used":
		return bankUsed()
	case "fmt":
		return bankFmt(dir())
	case "lint":
		fs := flag.NewFlagSet("bank lint", flag.ContinueOnError)
		rules := fs.String("rule", "", "only these rules (comma-separated: giveaway,stale)")
		short := fs.Bool("summary", false, "only the count of each rule")
		if err := fs.Parse(rest); err != nil {
			return usage()
		}
		into := defaultBankDir()
		if fs.NArg() > 0 {
			into = fs.Arg(0)
		}
		return bankLint(into, *rules, *short)
	case "related":
		fs := flag.NewFlagSet("bank related", flag.ContinueOnError)
		n := fs.Int("n", 10, "how many related questions for each")
		from := fs.String("from", "", "batches (bank add's), comma-separated: their questions, read as if added")
		asJSON := fs.Bool("json", false, "JSON lines: {id, related: [{id, score, shared}]}")
		if err := fs.Parse(rest); err != nil {
			return usage()
		}
		into, ids := defaultBankDir(), fs.Args()
		if len(ids) > 0 && isDir(ids[len(ids)-1]) {
			into, ids = ids[len(ids)-1], ids[:len(ids)-1]
		}
		return bankRelated(into, *from, ids, *n, *asJSON)
	case "subjects":
		return bankSubjects(dir())
	case "calibrate":
		return bankCalibrate(dir())
	case "suspects":
		return bankSuspects(dir())
	case "reports":
		return bankReports(rest)
	case "plan":
		return bankPlan(rest)
	case "add":
		fs := flag.NewFlagSet("bank add", flag.ContinueOnError)
		dry := fs.Bool("check", false, "only check the batch: write nothing")
		checkedBy := fs.String("checked-by", "", `mark the new and changed questions checked today by this ("new-questions fable-5.2")`)
		waivers := fs.Bool("waivers", false, "take the batch's waivers.json too; without it a batch that has one is refused")
		if err := fs.Parse(rest); err != nil || fs.NArg() == 0 {
			return usage()
		}
		into := defaultBankDir()
		if fs.NArg() > 1 {
			into = fs.Arg(1)
		}
		return bankAdd(fs.Arg(0), into, *checkedBy, *dry, *waivers)
	}
	return usage()
}

// bankAdd puts a checked batch (bank.Add) into a bank, its new questions, changes, retirements and waivers: all of it,
// or nothing. dry (-check) only checks it and says what it would do: a writer checks one category's part this way,
// before the batch is whole. Its waivers only when told to (waivers: -waivers): a waiver lets a question past a rule,
// so a batch that brings one unasked is refused whole, and no agent of a batch of new questions gets a question in by
// leaving a waivers.json beside it (the new-questions skill never passes the flag; a fix pass and a batch by hand do).
func bankAdd(from, dir, checkedBy string, dry, waivers bool) error {
	if _, err := os.Stat(filepath.Join(from, bank.WaiversFile)); err == nil && !waivers {
		return fmt.Errorf("%s: it brings waivers (%s), which bank add takes only when told to (-waivers): a fix pass and a "+
			"batch written by hand may waive a rule, a batch of new questions never does (leave the question out, and say "+
			"which rule and why the exception is true)", from, bank.WaiversFile)
	}
	if err := batchPublic(from, dir); err != nil {
		return err
	}
	res, err := bank.Add(dir, from, checkedBy, dry)
	if err != nil {
		return err
	}
	for _, p := range res.Warnings {
		fmt.Println(p)
	}
	var sizes []string
	for _, c := range res.Sizes {
		sizes = append(sizes, c.String())
	}
	did := fmt.Sprintf("%d questions added, %d changed, %d retired", res.Added, res.Changed, res.Retired)
	if res.Waived > 0 {
		did += fmt.Sprintf(", %d waived", res.Waived)
	}
	if dry {
		did = fmt.Sprintf("would add %d questions, change %d, retire %d", res.Added, res.Changed, res.Retired)
		if res.Waived > 0 {
			did += fmt.Sprintf(", waive %d", res.Waived)
		}
		did += " (nothing written)"
	}
	fmt.Printf("%s: %s; live after: %s\n", dir, did, strings.Join(sizes, ", "))
	return nil
}

// batchPublic refuses a batch whose own questions the public sample asks too (bank.Public): their answers are public.
func batchPublic(from, dir string) error {
	b, _ := bank.Load(dir)
	if b == nil {
		return nil // bank.Add says why
	}
	with, ids, err := b.WithBatch(from)
	if err != nil {
		return nil // bank.Add says why
	}
	var bad []string
	for _, p := range publicProblems(dir, with) {
		if slices.Contains(ids, p.ID) {
			bad = append(bad, p.String())
		}
	}
	if len(bad) > 0 {
		return fmt.Errorf("%s: the public sample asks %d of its questions too, so their answers are public: write others\n%s",
			from, len(bad), strings.Join(bad, "\n"))
	}
	return nil
}

// publicProblems holds a bank against the public sample (bank.Public, from the repository's root): nothing when the
// sample isn't here (the server has none beside its bank) or the bank is the sample itself.
func publicProblems(dir string, b *bank.Bank) []bank.Problem {
	here, err1 := filepath.Abs(dir)
	public, err2 := filepath.Abs(bank.PublicDir)
	if _, err := os.Stat(filepath.Join(bank.PublicDir, bank.CategoriesFile)); err != nil || err1 != nil || err2 != nil || here == public {
		return nil
	}
	sample, _ := bank.Load(bank.PublicDir)
	if sample == nil {
		return nil
	}
	return b.Public(sample)
}

// defaultBankDir is the private bank when there is one (a clone in private/), else the public sample.
func defaultBankDir() string {
	if dir := os.Getenv("BANK_DIR"); dir != "" {
		return dir
	}
	if _, err := os.Stat("private/" + bank.CategoriesFile); err == nil {
		return "private"
	}
	return "bank/sample"
}

// bankCheck checks everything the server checks before it plays a bank (bank.Load: a bank it fails, it says „the
// server would not play“ of, and deploy.sh holds a release for), the bank's rules (bank.Lint: the server never runs
// them, so this is their one gate, and almanac-bank's), the rule that the categories are about the same size
// (bank.SizeSlack), and that every national day (bank.NationalDays) has a question about Bulgaria a day can still deal
// for „На този ден“; -sample lets the small public sample pass the last two. With -live (the bank this one replaces:
// almanac-bank passes the checkout the game plays), a national day with none fails only if the live bank has one for
// it, so an urgent fix isn't held up by a day already empty; that one is warned of; and it fails on a question the
// live bank has that this one dropped, or has as another kind (bank.Dropped, bank.Rekinded). It prints every error,
// and counts the warnings by rule (bank lint lists them); it reports the mix and the sources; the day's runway: how
// long each place of a day has questions for, where the next batch writes first (with -used, the questions the days
// have had are taken off: `almanac bank used`), and the dates' („На този ден“); with -used, it warns of a question
// dated for a day drawn already without it (drawnWithout), and of each question of the day being played that this
// bank would void, or that the list couldn't say (heldToday); each chapter's themes against their targets; and the
// subjects that come back. Its last line counts the problems.
func bankCheck(args []string) error {
	fs := flag.NewFlagSet("bank check", flag.ContinueOnError)
	sample := fs.Bool("sample", false, "the public sample: pass it though its categories aren't the same size and it lacks the national days")
	from := fs.String("used", "", "a file of the question ids the days have had (almanac bank used)")
	liveDir := fs.String("live", "", "the bank this one replaces: a national day left with none fails only if it has one there")
	if err := fs.Parse(args); err != nil {
		return err
	}
	dir := defaultBankDir()
	if fs.NArg() > 0 {
		dir = fs.Arg(0)
	}
	used, err := readUsed(*from)
	if err != nil {
		return err
	}
	// What the server loads (bank.Load), then the rules only this holds a bank to (bank.Lint): a bank the server would
	// refuse is told apart from one only the rules refuse, which deploy.sh doesn't hold a release for.
	b, problems := bank.Load(dir)
	if b != nil {
		problems = append(problems, b.Lint()...)
	}
	count := bank.CountOf(problems)
	tally := fmt.Sprintf("%s: %s", dir, count)
	if count.Warnings > 0 {
		tally += ": almanac bank lint lists them"
	}
	for _, p := range problems {
		if !p.Warning {
			fmt.Println(p)
		}
	}
	if b == nil {
		fmt.Println(tally)
		return fmt.Errorf("%s: %d errors: the server would not play this bank", dir, count.Errors)
	}
	if count.Errors > 0 {
		fmt.Println(tally)
		return fmt.Errorf("%s: %d errors against the bank's rules (bank lint): fix the bank or the rule", dir, count.Errors)
	}
	// Against the bank the game plays: no question gone from it, none of another kind (the server refuses the first,
	// and a day drawn already holds each in a place of its kind): told here, before the bank in play moves.
	if *liveDir != "" {
		if against := append(bank.Dropped(*liveDir, b), bank.Rekinded(*liveDir, b)...); len(against) > 0 {
			for _, p := range against {
				fmt.Println(p)
			}
			return fmt.Errorf("%s: %d questions gone, or of another kind, against the bank in play (%s): not taken",
				dir, len(against), *liveDir)
		}
	}
	// Against the public sample: a question it asks too has its answer on GitHub (not for the sample itself).
	var public []bank.Problem
	if !*sample {
		public = publicProblems(dir, b)
	}
	for _, p := range public {
		fmt.Println(p)
	}
	fmt.Println(summary(b))
	fmt.Println(runway(b, used, today()))
	var live *bank.Bank
	if *liveDir != "" {
		if live, _ = bank.Load(*liveDir); live == nil {
			fmt.Printf("warning: the live bank in %s doesn't load: no national day is held against it\n", *liveDir)
		}
	}
	national, missing, empty := nationalDays(b, live, *liveDir != "", used, today())
	fmt.Println(national)
	if len(empty) > 0 {
		fmt.Printf("warning: national days with no question about Bulgaria left, as in the live bank: %s (write for them)\n",
			strings.Join(empty, ", "))
	}
	if late := drawnWithout(b, used, today()); len(late) > 0 {
		fmt.Printf("warning: dated for a day drawn already without them, so no day deals them on their date this year: %s\n",
			strings.Join(late, ", "))
	}
	if held := heldToday(b, used, *from != "", today()); held != "" {
		fmt.Println(held)
	}
	if t := themes(b); t != "" {
		fmt.Println(t)
	}
	fmt.Println(subjects(b, SubjectsShown))
	fmt.Println(tally)
	if *sample {
		return nil
	}
	if len(public) > 0 {
		return fmt.Errorf("%s: %d live questions the public sample (%s) asks too: retire them (retiredWhy %s)",
			dir, len(public), bank.PublicDir, bank.RulePublic)
	}
	if off, mean := b.Uneven(); len(off) > 0 {
		return fmt.Errorf("%s: categories more than %.0f%% off the mean of %.0f: %s (a batch adds to every category alike)",
			dir, 100*bank.SizeSlack, mean, countList(off))
	}
	if len(missing) > 0 {
		return fmt.Errorf("%s: no question about Bulgaria left for the national days %s: date one („on“, with „bg“), or write one",
			dir, strings.Join(missing, ", "))
	}
	return nil
}

// nationalDays says how many questions about Bulgaria a day can still deal each national day has (bank.National),
// listing those with fewer than bank.NationalWant, and which have none: those fail `bank check` (missing), but with
// against (-live: the bank this one replaces), only those that have some there; the rest are only warned of (empty).
// A live bank that didn't load (nil, with against) holds none against it.
func nationalDays(b, live *bank.Bank, against bool, used play.Used, today string) (report string, missing, empty []string) {
	var few []string
	days := b.National(used.IDs, today)
	var before []bank.NationalCount
	if live != nil {
		before = live.National(used.IDs, today)
	}
	for i, d := range days {
		switch {
		case d.N == 0:
			if !against || (before != nil && before[i].N > 0) {
				missing = append(missing, d.On)
			} else {
				empty = append(empty, d.On)
			}
			few = append(few, fmt.Sprintf("%s %s: none", d.On, d.Name))
		case d.N < bank.NationalWant:
			few = append(few, fmt.Sprintf("%s %s: %d", d.On, d.Name, d.N))
		}
	}
	var s strings.Builder
	fmt.Fprintf(&s, "national days („На този ден“ about Bulgaria, that a day can still deal): %d of %d with %d or more questions",
		len(days)-len(few), len(days), bank.NationalWant)
	for _, f := range few {
		fmt.Fprintf(&s, "\n  %s", f)
	}
	return s.String(), missing, empty
}

// drawnWithout names the live questions dated (bank.Tail.On) for today or tomorrow, a day drawn already (used.Through)
// without them (no day has had them: used.IDs), that changed since the day before that date: dated after their day
// was drawn, so it never deals them. A bank's change has the days after tomorrow drawn again, never today or
// tomorrow (play.KeepDays), so such a question waits for its date next year, or for good if it's a year's own. One
// that changed earlier and still isn't in its day lost to the others dated for it, and isn't named. Without used
// (-used), nothing: the days drawn aren't known.
func drawnWithout(b *bank.Bank, used play.Used, today string) []string {
	day, err := time.Parse(time.DateOnly, today)
	if err != nil || used.Through == "" {
		return nil
	}
	var out []string
	for _, q := range b.Live("", "") {
		t, id := q.Extra(), q.Base().ID
		if len(t.On) == 0 || used.IDs[id] {
			continue
		}
		for i := range 2 {
			d := day.AddDate(0, 0, i).Format(time.DateOnly)
			if d <= used.Through && t.OnDay(d) && cmp.Or(t.Updated, t.Added) >= day.AddDate(0, 0, i-1).Format(time.DateOnly) {
				out = append(out, fmt.Sprintf("%s (%s)", id, d))
			}
		}
	}
	return out
}

// heldToday is what `bank check -used` says of the day being played: a warning that names the questions of it this
// bank would void (voidsToday), or one that says it couldn't hold them, so that a check not made is never read as a
// clean one: the list is of another day (fetched before midnight and read after it, which a bank held for midnight
// invites), doesn't say which questions are today's (an almanac older than this one printed it), or was read before
// the server kept the day (its first minute: a question has no version yet, and gets the one of the bank in play
// then, which this bank may change right after). More than the server takes for a fix (play.MaxVoid, with those void
// already: the ten less the ones listed) it voids none of, and the day goes on with the questions changed under it:
// said too. Nothing without a list (listed: -used).
func heldToday(b *bank.Bank, used play.Used, listed bool, today string) string {
	switch {
	case !listed:
		return ""
	case used.Day == "":
		return "warning: the list of the days' questions (-used) doesn't say which are today's, so they aren't held " +
			"against this bank: an almanac older than this one printed it"
	case used.Day != today:
		return fmt.Sprintf("warning: the list of the days' questions (-used) was read on %s and it is %s, so today's "+
			"questions aren't held against this bank: fetch it again (almanac bank used)", used.Day, today)
	case slices.ContainsFunc(used.Today, func(h play.Held) bool { return h.V == "" }):
		return "warning: the list of the days' questions (-used) was read before the server kept today's (a day's " +
			"first minute: they have no version yet), so they aren't held against this bank: fetch it again (almanac " +
			"bank used) in a minute"
	}
	void := voidsToday(b, used)
	if len(void) == 0 {
		return ""
	}
	if already := max(0, play.Length-len(used.Today)); already+len(void) > play.MaxVoid {
		return fmt.Sprintf("warning: of today's questions this bank changes what %s asks, or takes it out as untrue: "+
			"more at once than the server takes for a fix (%d of a day, those void already among them), so it would void "+
			"none, and the day would go on with them changed, the answers before and after counted together: this bank "+
			"waits for midnight", strings.Join(void, ", "), play.MaxVoid)
	}
	return fmt.Sprintf("warning: of today's questions this bank changes what %s asks, or takes it out as untrue: taken "+
		"today, each counts for nobody (the day is then of the rest); what can wait waits for midnight", strings.Join(void, ", "))
}

// voidsToday names the questions of the day being played (used.Today, as `bank used` read the day) that b would void
// for everyone who plays it, as the server decides it (play: voidDay): gone from b, retired there as untrue, or of
// another version than the one the day keeps: what it asks changed since the day began, whenever the change was
// written (a pass added one day and taken the next changes today's question all the same, which the question's own
// dates wouldn't show). One the day keeps no version of yet can't be told by its version: the server gives it the
// one of the bank in play when it next keeps the day, before this bank is taken or after (heldToday says so of such
// a list, and judges none); only its leaving play is sure. A wrong question of the day is fixed all the same (the
// questions skill); a polish can wait for midnight.
func voidsToday(b *bank.Bank, used play.Used) []string {
	var out []string
	for _, h := range used.Today {
		if q, ok := b.Get(h.ID); !ok || q.Extra().Untrue() || h.V != "" && bank.Version(q) != h.V {
			out = append(out, h.ID)
		}
	}
	return out
}

func countList(cs []bank.CategoryCount) string {
	var parts []string
	for _, c := range cs {
		parts = append(parts, c.String())
	}
	return strings.Join(parts, ", ")
}

// bankLint lists every problem of a bank by rule (bank.Rules, the format's first), each with its question's id: what
// a content pass works through. rules ("giveaway,stale") keeps only those; short prints only each rule's count.
func bankLint(dir, rules string, short bool) error {
	_, problems := bank.Check(dir)
	want := map[string]bool{}
	for _, r := range strings.Split(rules, ",") {
		if r = strings.TrimSpace(r); r != "" {
			if _, ok := bank.RuleNamed(r); !ok && !slices.Contains(bank.RuleOrder(), r) {
				return fmt.Errorf("no rule %q: the rules are %s", r, strings.Join(bank.RuleOrder(), ", "))
			}
			want[r] = true
		}
	}
	byRule := map[string][]bank.Problem{}
	for _, p := range problems {
		r := p.Rule
		if r == "" {
			r = "format"
		}
		if len(want) == 0 || want[r] {
			byRule[r] = append(byRule[r], p)
		}
	}
	all := bank.CountOf(nil)
	for _, r := range bank.RuleOrder() {
		ps := byRule[r]
		if len(ps) == 0 {
			continue
		}
		c := bank.CountOf(ps)
		all.Errors, all.Warnings = all.Errors+c.Errors, all.Warnings+c.Warnings
		says := "the format: lengths, fields, dates"
		if rule, ok := bank.RuleNamed(r); ok {
			says = rule.Says
		}
		fmt.Printf("%-14s %5d errors %5d warnings   %s\n", r, c.Errors, c.Warnings, says)
		if short {
			continue
		}
		slices.SortStableFunc(ps, func(x, y bank.Problem) int { return strings.Compare(x.ID, y.ID) })
		for _, p := range ps {
			mark := "warning"
			if !p.Warning {
				mark = "ERROR"
			}
			where := p.ID
			if where == "" {
				where = p.File
			}
			fmt.Printf("  %-9s %-7s %s\n", where, mark, p.Msg)
		}
	}
	fmt.Printf("%s: %d errors, %d warnings\n", dir, all.Errors, all.Warnings)
	return nil
}

// today is the game's day now, in Bulgaria.
func today() string { return time.Now().In(play.Bulgaria).Format(time.DateOnly) }

// runway says how long the bank holds the day's questions for each place of a day (play.DayRunway), shortest first,
// and for the questions about Bulgaria a day needs (play.BulgariaRunway): the days from today it holds at play.Supply
// times the day's need (Cover), the date the day itself would run out of it, and a warning under play.RunwayWarn days
// of Cover. With used (the days' questions: `almanac bank used`), the days
// played and drawn ahead are taken off; without, the whole bank counts, which overstates it. The dated questions are
// counted apart: each goes on its own date only. It warns rather than fails: a bank fix must still pass while a short
// place waits for its batch.
func runway(b *bank.Bank, used play.Used, today string) string {
	var s strings.Builder
	if used.IDs == nil {
		fmt.Fprintf(&s, "the day's runway on %s (the whole bank: no day's questions taken off; -used <file> from `almanac bank used` for the truth), shortest first:\n", today)
	} else {
		fmt.Fprintf(&s, "the day's runway on %s (%d questions the days have had taken off, drawn through %s), shortest first:\n",
			today, len(used.IDs), used.Through)
	}
	places := append(play.DayRunway(b, used, today), play.BulgariaRunway(b, used, today))
	slices.SortStableFunc(places, func(x, y play.Runway) int { return x.Cover - y.Cover })
	fmt.Fprintf(&s, "  (days held at %g× the day's need, the bank's measure; the day itself runs out on the date)\n", play.Supply)
	for _, r := range places {
		warn := ""
		if r.Cover < play.RunwayWarn {
			warn = fmt.Sprintf("   warning: under %d days: write for it first", play.RunwayWarn)
		}
		place := r.Place
		if r.Kinds == nil {
			place = fmt.Sprintf("%s (%d a day)", r.Place, r.PerDay)
		}
		fmt.Fprintf(&s, "  %-34s %5d days, %5d questions, out on %s%s\n", place, r.Cover, r.Questions, r.Out, warn)
	}
	first := used.FirstUndrawn(today)
	n, days := datedLeft(b, used, first)
	var thin, empty []string
	for _, d := range days {
		if d.count == 0 {
			empty = append(empty, d.date)
		}
		if d.count < DatedWant {
			thin = append(thin, d.date)
		}
	}
	fmt.Fprintf(&s, "  dated („На този ден“, not in the places): %d questions no day has had, for %d of %d days from %s",
		n, len(days)-len(empty), len(days), days[0].date)
	if len(empty) > 0 {
		fmt.Fprintf(&s, "\n  %d dates have none, first: %s", len(empty), empty[0])
	}
	if len(thin) > 0 {
		shown := thin[:min(len(thin), DatedShown)]
		more := ""
		if len(thin) > len(shown) {
			more = fmt.Sprintf(" … and %d more", len(thin)-len(shown))
		}
		fmt.Fprintf(&s, "\n  warning: %d dates of the year ahead have fewer than %d: %s%s",
			len(thin), DatedWant, strings.Join(shown, ", "), more)
	}
	return s.String()
}

// DatedWant is how many questions no day has had a date should keep, at least: this year's and the next's. DatedShown
// is how many of those under it `bank check` names.
const (
	DatedWant  = 2
	DatedShown = 12
)

type datedDay struct {
	date  string // YYYY-MM-DD
	count int
}

// datedLeft counts unused questions for the year from first and the choices on each day in order.
// Use the draw's full date match: a moving feast in another year cannot fill this year's slot.
// A question with several dates counts once in the total and at most once on each eligible day.
func datedLeft(b *bank.Bank, used play.Used, first time.Time) (int, []datedDay) {
	days := make([]datedDay, 0, 366)
	end := first.AddDate(1, 0, 0)
	for d := first; d.Before(end); d = d.AddDate(0, 0, 1) {
		days = append(days, datedDay{date: d.Format(time.DateOnly)})
	}
	total := 0
	for _, q := range b.Live("", "") {
		t := q.Extra()
		if used.IDs[q.Base().ID] || len(t.On) == 0 {
			continue
		}
		counted := false
		for i, d := range days {
			if t.ReviewBy != "" && d.date >= t.ReviewBy {
				break
			}
			if t.OnDay(d.date) {
				days[i].count++
				counted = true
			}
		}
		total += b2i(counted)
	}
	return total, days
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// bankUsed prints the questions the days have had (play.Game.DaysUsed), played and drawn ahead, for `bank check` and
// `bank plan` -used: run it where the game's database is (DB_PATH), which it only reads. Question ids, the last day
// drawn and the day being played with its questions' versions, nothing of a player's, so the file may leave the
// server.
func bankUsed() error {
	db, err := store.OpenReadOnly(dbPath())
	if err != nil {
		return err
	}
	defer db.Close()
	g := play.New(db, func() *bank.Bank { return nil })
	used, err := g.DaysUsed(context.Background())
	if err != nil {
		return err
	}
	fmt.Print(usedList(used))
	return nil
}

// usedList is what `bank used` prints, and readUsed reads back.
func usedList(used play.Used) string {
	ids := slices.Sorted(maps.Keys(used.IDs))
	var s strings.Builder
	fmt.Fprintf(&s, "# the questions the days have had (almanac bank used), %d\n%s%s\n", len(ids), usedThrough, used.Through)
	held := []string{used.Day}
	for _, h := range used.Today {
		if h.V != "" {
			h.ID += usedAs + h.V
		}
		held = append(held, h.ID)
	}
	s.WriteString(usedToday + strings.Join(held, " ") + "\n")
	for _, id := range ids {
		s.WriteString(id + "\n")
	}
	return s.String()
}

// usedThrough starts the line of `bank used` that names the last day drawn, and usedToday the one that names the day
// being played and its questions that still count, each with the version the day keeps of it after usedAs („# today
// 2026-12-15 gen-006@1f0c… his-302@9ab2… …“): what a bank taken that day must not change (voidsToday). The line is
// always there, with the day alone when it has no questions, so a list without it is an older almanac's.
const (
	usedThrough = "# through "
	usedToday   = "# today "
	usedAs      = "@"
)

// readUsed reads a file `bank used` printed: the question ids, one a line, the last day drawn, and the day it was
// read on with that day's questions. No file ("") is the zero Used: the whole bank counts.
func readUsed(path string) (play.Used, error) {
	if path == "" {
		return play.Used{}, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return play.Used{}, err
	}
	used := play.Used{IDs: map[string]bool{}}
	for line := range strings.Lines(string(data)) {
		line = strings.TrimSpace(line)
		switch {
		case strings.HasPrefix(line, usedThrough):
			used.Through = strings.TrimPrefix(line, usedThrough)
			if _, err := time.Parse(time.DateOnly, used.Through); err != nil && used.Through != "" {
				return play.Used{}, fmt.Errorf("%s: %q isn't a day", path, used.Through)
			}
		case strings.HasPrefix(line, usedToday):
			if day, ids, _ := strings.Cut(strings.TrimPrefix(line, usedToday), " "); day != "" {
				if _, err := time.Parse(time.DateOnly, day); err != nil {
					return play.Used{}, fmt.Errorf("%s: %q isn't a day", path, day)
				}
				used.Day, used.Today = day, nil
				for _, f := range strings.Fields(ids) {
					id, v, _ := strings.Cut(f, usedAs)
					used.Today = append(used.Today, play.Held{ID: id, V: v})
				}
			}
		case line == "" || strings.HasPrefix(line, "#"):
		default:
			used.IDs[line] = true
		}
	}
	return used, nil
}

// SubjectMost is how many live questions may name one subject before it's listed; SubjectShare is the share of a
// category one subject should stay under (the questions skill's soft cap); SubjectsShown is how many of each list
// `bank check` shows (`bank subjects` shows them all).
const (
	SubjectMost   = 15
	SubjectShare  = 0.01
	SubjectsShown = 20
)

// bankSubjects lists every subject that comes back (subjects), for a batch that writes away from them or a pass that
// retires the weaker of two identities.
func bankSubjects(dir string) error {
	b, problems := bank.Load(dir)
	if b == nil {
		for _, p := range problems {
			fmt.Println(p)
		}
		return errors.New("fix the errors first")
	}
	fmt.Println(subjects(b, 0))
	return nil
}

// subjects lists, without failing, the subjects that come back (bank.Repeats): the answers and names more than
// SubjectMost live questions name, with the categories they fall in (marked where over SubjectShare of one); and the
// "who or what is this" questions that share an answer (bank.SameIdentity), of which one is enough. Each list stops
// at shown lines (0: all of them).
func subjects(b *bank.Bank, shown int) string {
	var s strings.Builder
	size := map[string]int{}
	for _, c := range b.Categories {
		size[c.ID] = len(b.Live(c.ID, ""))
	}
	// cut says, at line i of n, whether the list stops there, and how many it leaves out.
	cut := func(i, n int) bool {
		if shown > 0 && i == shown {
			fmt.Fprintf(&s, "  … and %d more: almanac bank subjects\n", n-shown)
			return true
		}
		return false
	}
	repeats := b.Repeats(SubjectMost)
	fmt.Fprintf(&s, "subjects that come back: %d named in more than %d live questions (text, options, clues, items; * over %.0f%% of a category)\n",
		len(repeats), SubjectMost, 100*SubjectShare)
	for i, r := range repeats {
		if cut(i, len(repeats)) {
			break
		}
		var where []string
		for _, c := range b.Spread(r) {
			mark := ""
			if float64(c.N) > SubjectShare*float64(size[c.Category]) {
				mark = "*"
			}
			where = append(where, c.String()+mark)
		}
		fmt.Fprintf(&s, "  %5d  %-28s %s\n", len(r.IDs), r.Name, strings.Join(where, ", "))
	}
	same := b.SameIdentity()
	fmt.Fprintf(&s, "the same answer twice: %d \"who or what is this\" answers asked by more than one picture choice or clues (one is enough)\n", len(same))
	for i, g := range same {
		if cut(i, len(same)) {
			break
		}
		fmt.Fprintf(&s, "  %-30s %s\n", g.Name, strings.Join(g.IDs, ", "))
	}
	return strings.TrimRight(s.String(), "\n")
}

// summary counts what a bank holds, by category, type and difficulty.
func summary(b *bank.Bank) string {
	var s strings.Builder
	types := bank.TypeOrder // the kinds dealt: those Off are neither played nor counted
	fmt.Fprintf(&s, "%s: %d questions (%d live)\n", b.Dir, len(b.Questions), len(b.Live("", "")))
	fmt.Fprintf(&s, "%-12s", "")
	for _, t := range types {
		fmt.Fprintf(&s, "%22s", t+" (e/m/h)")
	}
	s.WriteString("   pictures\n")
	for _, c := range b.Categories {
		fmt.Fprintf(&s, "%-12s", c.ID)
		for _, t := range types {
			n := map[bank.Difficulty]int{}
			for _, q := range b.Live(c.ID, t) {
				n[q.Base().Difficulty]++
			}
			fmt.Fprintf(&s, "%22s", fmt.Sprintf("%d/%d/%d", n[bank.Easy], n[bank.Medium], n[bank.Hard]))
		}
		pictures := 0
		for _, q := range b.Live(c.ID, "") {
			if bank.HasPictures(q) {
				pictures++
			}
		}
		fmt.Fprintf(&s, "%11d\n", pictures)
	}
	s.WriteString(balance(b))
	return strings.TrimRight(s.String(), "\n")
}

// balance says how the bank stands against its aims: a fact and dates on every question, every kind at its share of
// every category.
func balance(b *bank.Bank) string {
	var s strings.Builder
	bal := b.BalanceOf()
	pct := func(n, of int) int {
		if of == 0 {
			return 0
		}
		return int(math.Round(100 * float64(n) / float64(of)))
	}
	all := map[bank.Difficulty]int{}
	for _, n := range bal.Live {
		for d, k := range n {
			all[d] += k
		}
	}
	fmt.Fprintf(&s, "\ndifficulty   %d/%d/%d%% easy/medium/hard (no aim: batches follow the day's runway)\n",
		pct(all[bank.Easy], bal.Total), pct(all[bank.Medium], bal.Total), pct(all[bank.Hard], bal.Total))
	fmt.Fprintf(&s, "facts        %d of %d (%d without)\n", bal.Facts, bal.Total, bal.Total-bal.Facts)
	fmt.Fprintf(&s, "dates        added on %d, updated on %d (of %d)\n", bal.Added, bal.Updated, bal.Total)
	// The sources: what the next check of a question starts from. Every question added or changed since
	// bank.SourcesFrom has them; the rest get theirs in a sourcing pass, the numbers and orders first (their reveal
	// shows every value as fact).
	without, sourced := map[string]int{}, 0
	for _, q := range b.Live("", "") {
		if len(q.Extra().Sources) > 0 {
			sourced++
		} else {
			without[q.Base().Type]++
		}
	}
	fmt.Fprintf(&s, "sources      %d of %d (%d%%); without, by kind:", sourced, bal.Total, pct(sourced, bal.Total))
	for _, t := range bank.TypeOrder {
		fmt.Fprintf(&s, " %s %d", t, without[t])
	}
	s.WriteString("\n")
	kinds := map[string]int{}
	for _, n := range bal.Types {
		for t, k := range n {
			kinds[t] += k
		}
	}
	s.WriteString("kinds       ")
	for _, t := range bank.TypeOrder {
		share := 0.0
		if bal.Total > 0 {
			share = 100 * float64(kinds[t]) / float64(bal.Total)
		}
		fmt.Fprintf(&s, " %s %.1f%% (aim %.1f)", t, share, 100*bank.TypeMix[t])
	}
	s.WriteString("\n")
	// Each category's kinds against its TypeMix share: what the chapter games draw from.
	if bal.Off == 0 {
		s.WriteString("kinds mix    every category at its share of every kind\n")
		return s.String()
	}
	fmt.Fprintf(&s, "kinds mix    %d questions to write for every category to have its share of each kind (+ to write, − over):\n", bal.Off)
	fmt.Fprintf(&s, "  %-10s", "")
	for _, t := range bank.TypeOrder {
		fmt.Fprintf(&s, "%10s", t)
	}
	s.WriteString("\n")
	for _, c := range b.Categories {
		fmt.Fprintf(&s, "  %-10s", c.ID)
		for _, t := range bank.TypeOrder {
			fmt.Fprintf(&s, "%10s", fmt.Sprintf("%+d", bal.Gaps[c.ID][t]))
		}
		s.WriteString("\n")
	}
	return s.String()
}

// bankFmt rewrites the bank's files in their one format. It refuses a bank with errors: fix those first.
func bankFmt(dir string) error {
	b, problems := bank.Load(dir)
	if b == nil {
		for _, p := range problems {
			fmt.Println(p)
		}
		return errors.New("fix the errors first")
	}
	for _, c := range b.Categories {
		if err := bank.WriteCategory(dir, c.ID, b.InCategory(c.ID)); err != nil {
			return err
		}
	}
	return bank.WriteCategories(dir, b.Categories)
}

// themes says how each chapter stands against its themes' targets (bank.ThemesOf; "" for a bank without themes): the
// chapter's distance from them all and its biggest gaps, then every theme with its share and its target, the furthest
// short first, and how many questions it has over (+) or lacks (-). A /new-questions batch writes into the short ones
// (bank plan).
func themes(b *bank.Bank) string {
	chapters := b.ThemesOf()
	if chapters == nil {
		return ""
	}
	var s strings.Builder
	s.WriteString("the chapters' themes (themes.json): each one's share of the chapter's live questions against its target, the furthest short first\n")
	for _, ch := range chapters {
		fmt.Fprintf(&s, "  %s (%s): %d live, %.1f points off the targets", ch.Name, ch.Category, ch.Live, ch.Off)
		if ch.Untagged > 0 {
			fmt.Fprintf(&s, ", %d without a theme", ch.Untagged)
		}
		var short []string
		for _, t := range ch.Themes {
			if t.Short > 0 && t.Planned() && len(short) < 3 {
				short = append(short, fmt.Sprintf("%s %d", t.Name, -t.Short))
			}
		}
		if len(short) > 0 {
			fmt.Fprintf(&s, "; the biggest gaps: %s", strings.Join(short, ", "))
		}
		s.WriteString("\n")
		for _, t := range ch.Themes {
			fmt.Fprintf(&s, "    %-44s %5d %5.1f%% of %4.1f%% %+5d\n", t.Name, t.N, t.Share, t.Target, -t.Short)
		}
	}
	return strings.TrimSuffix(s.String(), "\n")
}

// isDir is whether path is a directory.
func isDir(path string) bool {
	st, err := os.Stat(path)
	return err == nil && st.IsDir()
}

// bankRelated prints, for each question (ids; the batches' with -from; every live one with neither), the questions most
// related to it (bank.Related), each with its kind, text, answer and fact: what a checker reads to see that it gives
// none of them away, and tells nothing one of them tells.
func bankRelated(dir, from string, ids []string, n int, asJSON bool) error {
	b, problems := bank.Load(dir)
	if b == nil {
		for _, p := range problems {
			fmt.Fprintln(os.Stderr, p)
		}
		return errors.New(dir + ": the bank has errors")
	}
	var batches []string
	for _, f := range strings.Split(from, ",") {
		if f = strings.TrimSpace(f); f == "" {
			continue
		}
		withBatch, batch, err := b.WithBatch(f)
		if err != nil {
			return err
		}
		b, batches = withBatch, append(batches, batch...)
	}
	ids = append(batches, ids...)
	related, err := b.Related(ids, n)
	if err != nil {
		return err
	}
	if len(ids) == 0 {
		for id := range related {
			ids = append(ids, id)
		}
		slices.Sort(ids)
	}
	out := bufio.NewWriter(os.Stdout)
	defer out.Flush()
	for _, id := range ids {
		if asJSON {
			line, err := json.Marshal(struct {
				ID      string           `json:"id"`
				Related []bank.Neighbour `json:"related"`
			}{id, related[id]})
			if err != nil {
				return err
			}
			fmt.Fprintf(out, "%s\n", line)
			continue
		}
		q, _ := b.Get(id)
		fmt.Fprintf(out, "%s\n", describe(q))
		for _, nb := range related[id] {
			o, _ := b.Get(nb.ID)
			fmt.Fprintf(out, "    %5.1f %s\n", nb.Score, describe(o))
		}
		fmt.Fprintln(out)
	}
	return nil
}

// describe is a question on one line, as a reader checks it against another: its id and kind, its text, its options,
// items or pairs, its answer and its fact (and day's line).
func describe(q bank.Question) string {
	h, t := q.Base(), q.Extra()
	line := fmt.Sprintf("%s %s: %s → %s", h.ID, h.Type, h.Text, bank.AnswerText(q))
	if c, ok := q.(*bank.Choice); ok && len(c.Wrong) > 0 {
		line += " (не: " + strings.Join(c.Wrong, ", ") + ")"
	}
	line += " | " + t.Fact
	if t.Day != "" {
		line += " | " + t.Day
	}
	return line
}
