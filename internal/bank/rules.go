package bank

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// The bank's rules that code checks: every rule of the questions skill that a program can judge is one of Rules, so
// that a question breaking it is found by `almanac bank check` (and listed by `almanac bank lint`), not by whoever
// remembers the rule. A rule judges one question (its form, its wording, its numbers) or the bank as a whole (one
// question giving another away, the same answer asked twice). They are the bank's keepers', run by Lint (`bank check`,
// `bank lint`, `bank add`), never by a server's Load: no game depends on one (what a game does depend on, the format,
// the pictures, the ids, is Load's), so a stricter rule never holds a release, only the next bank update until the
// bank or the rule is fixed.
//
// How strict: a question added since StrictFrom must pass every rule (a finding is an error, and `bank check` refuses
// the bank); an older one is warned of, so that the bank keeps passing while a content pass fixes it. A finding about
// two questions is an error if either is new: the new one should have been written around the old. A rule marked
// hint only ever warns: it points at what a person should look at, and is right often enough to be worth a look, not
// always. A true exception is waived by the bank's WaiversFile, with its reason.

// StrictFrom is when the rules below became errors for new questions: a question added since then passes all of them.
// A rule added later is strict from its own day (Rule.From), so that the questions added between are warned of, not
// refused with a bank that loaded the day before.
const StrictFrom = "2026-11-17"

// AuditFrom is when the rules the days' audit asked for (countable, offset-scale, own-number, present, twin) became
// errors for new questions.
const AuditFrom = "2026-11-21"

// UnitFrom is when the unit rule became an error for new questions.
const UnitFrom = "2026-11-23"

// WaiversFile lists, in a bank's directory, the questions a rule doesn't hold for, and why: [{"id", "rule", "why"}],
// with the other question too where the rule is about two ("with"). It belongs to the bank (its ids are that bank's
// questions), so the private bank keeps its own.
const WaiversFile = "waivers.json"

// Waiver is a true exception to a rule: the question keeps what the rule would flag, for the reason given.
//
// A rule about two questions (Rule.Pairs: a give-away, a twin, a fact told twice) finds a pair, and the exception is
// that pair's: With names the other question (or several), and the waiver lifts only what the rule finds between its
// question and one of those. Without With it lifts all the rule finds on its question, which is right for a rule about
// one question and hides the next pair of a rule about two: of the 86 give-aways a wider rule found on 15 Dec 2026,
// eight were on questions waived for another pair, three of them real. So a bank's waiver of such a rule without With
// is warned of (lint), and a batch's is refused (Add); one with With of a rule about one question lifts nothing, and
// is an error (lint, Add).
//
// A rule that counts questions together (number-rank, split-sizes: a share of the bank's or a category's) names many
// questions in one finding. Its waiver takes its question out of the count (lintBank.spared), never the finding off
// the others it names.
//
// A program from before With refuses a bank whose waivers have it, as every program refuses a bank's field it doesn't
// know: the files are read strictly, so that a bank is played only by a program that reads all of it, and a server
// gone back to an older program starts on the newest bank it kept that it can still read (cmd/almanac/banks.go). So a
// field added here is live in the program first, and only then in a bank: the release, then almanac-bank.
type Waiver struct {
	ID   string   `json:"id"`
	Rule string   `json:"rule"`
	With []string `json:"with,omitempty"`
	Why  string   `json:"why"`
}

// whole is whether the waiver lifts all its rule finds on its question (no With).
func (w Waiver) whole() bool { return len(w.With) == 0 }

// Rule is a rule of the bank that code checks.
type Rule struct {
	Name string
	// Says is the rule in a line, as `bank lint` lists it.
	Says string
	// Hint: never an error, even for a new question (the check is a heuristic: it finds what to look at).
	Hint bool
	// From is when the rule became an error for new questions (StrictFrom if empty).
	From string
	// Pairs: the rule judges two questions together (one gives the other away, tells it again, asks the same), so
	// its waiver is a pair's and names the other question (Waiver.With).
	Pairs bool
	// one judges a question by itself (nil for a rule over the bank).
	one func(q Question) []string
	// all judges the bank's live questions together.
	all func(l *lintBank) []finding
}

// finding is a rule broken: by the questions in ids (the one to fix first), with what's wrong.
type finding struct {
	ids []string
	msg string
}

// Rules are every rule code checks, in the order `bank lint` lists them. Rules of a question's format (lengths,
// counts, dates, fields: check.go and each type's check) are always errors and aren't listed here.
var Rules = []Rule{
	{Name: "ending", Says: "a question ends in „?“ or „:“, a true-or-not statement and a clue in a period", one: ruleEnding},
	{Name: "address", Says: "a question says „ти“ to one player (Подреди, not Подредете)", one: ruleAddress},
	{Name: "fact", Says: "a fact is one or two sentences, ending in a period; never „Интересно е, че…“", one: ruleFact},
	{Name: "typography", Says: "„…“ quotes in pairs, the ellipsis „…“, a spaced dash —, „г.“ held to its year (bank fmt sets the last three)", one: ruleTypography},
	{Name: "language", Says: "Bulgarian words, not the Russian words and loanwords in language.json", one: ruleLanguage},
	{Name: "spelling", Says: "a name spelled one way, as names.json says", one: ruleSpelling},
	{Name: "stale", Says: "wording that can stop being true („към 2026 г.“, „все още“, a record held) has reviewBy", one: ruleStale},
	{Name: "present", Says: "a career, a show or an office told as now (играе за, води предаването, е президент на), with no year, has reviewBy", From: AuditFrom, one: ruleStalePresent},
	{Name: "estimate", Says: "a number question is an estimate: a year, or a quantity over 20 of its steps (a small count is a choice)", one: ruleEstimate},
	{Name: "unit", Says: "a number has its unit, or with none asks a year (коя година) or names its count (колко…): never a quantity left bare", From: UnitFrom, one: ruleUnit},
	{Name: "anchor", Says: "an estimate counts what a well-read player can place, not an archive's count (episodes, seats, words, prize money)", Hint: true, one: ruleAnchor},
	{Name: "countable", Says: "a number doesn't count a list's items (works, awards, articles, seats, goals, times) unless a waiver names its anchor", From: AuditFrom, one: ruleCountable},
	{Name: "closing", Says: "a hard number can close the day: it is an estimate (Bank.Estimate: a quantity with a unit, over 20, not a count of a list)", Hint: true, all: ruleClosing},
	{Name: "easy-year", Says: "an easy number doesn't ask a year, unless a waiver names it a date everyone knows (1878): the year of a film or a death is a fan's", From: EasyYearSince, one: ruleEasyYear},
	{Name: "rounding", Says: "a number's text doesn't say how to round („закръглено до сто метра“): closeness scores any number typed", From: RoundingSince, one: ruleRounding},
	{Name: "tolerance", Says: "a number's tolerance follows the formula (Tolerance): a well-read guess is about half the tolerance off", one: ruleTolerance},
	{Name: "offset-scale", Says: "on an offset scale (°C, degrees, points, a rating) the tolerance is judged, never the formula's 3/10", From: AuditFrom, one: ruleOffsetScale},
	{Name: "own-number", Says: "a number question's text or a name in it shows no number within the tolerance of its answer („Стоте дни“)", From: AuditFrom, one: ruleOwnNumber},
	{Name: "order-gap", Says: "an order's measured values are 10% apart from their neighbours; exact ones (years, counts) only differ", one: ruleOrderGap},
	{Name: "chronology", Says: "an order of when things happened (years) goes from the earliest, as a timeline reads", From: ChronologySince, one: ruleChronology},
	{Name: "own-item", Says: "an order's text names none of its items („…като започнеш от новолунието:“ with Новолуние an item): it would give that item its place", From: OwnItemSince, one: ruleOwnItem},
	{Name: "options", Says: "no option stands out by its form: only the answer with a regnal numeral, in another script, or in quotes", one: ruleOptions},
	{Name: "number-rank", Says: "across the bank and a category, a choice of numbers has its answer about as often at each of the four ranks, not mostly in the middle", Hint: true, all: ruleNumberRank},
	{Name: "split-sizes", Says: "across the bank and a category, the splits aren't mostly three and three (two and four, either way, as often), so that counting the cards tells nothing", Hint: true, all: ruleSplitSizes},
	{Name: "long-answer", Says: "the answer isn't much longer than every wrong option", Hint: true, one: ruleLongAnswer},
	{Name: "answer-word", Says: "no clue, and no question text, shares a word with the answer that the wrong options don't", one: ruleAnswerWord},
	{Name: "clue-option", Says: "no clue names a wrong option: it would rule that option out for nothing („между Сливен и Елхово“ with Сливен an option)", Hint: true, one: ruleClueOption},
	{Name: "own-pair", Says: "a match's pair, or a split's item and its group, share no word the others lack (Германий — Германия): it would join by its words, for nothing", Hint: true, one: ruleOwnPair},
	{Name: "dated", Says: "a question for a day (on) has its day's line (day), ending in a period and naming the date, unless its text names it", one: ruleDated},
	{Name: "own-date", Says: "a true-or-not for a day names no date and isn't about the day itself, nor has a choice for a day its date for the answer: dealt on it, it would answer itself", one: ruleOwnDate},
	{Name: "decoy", Says: "a match has a decoy", one: ruleDecoy},
	{Name: "giveaway", Says: "no question shows a value another asks (a year, a number, an order's value) next to the same subject", Pairs: true, all: ruleGiveaway},
	{Name: "item-giveaway", Says: "no question shows an order's item right beside the value the order asks of it („…в Сеул (1988)“), nor asks that value of it", Hint: true, Pairs: true, all: ruleItemGiveaway},
	{Name: "answer-giveaway", Says: "no question shows a choice's answer as true next to that question's subject", Hint: true, Pairs: true, all: ruleAnswerGiveaway},
	{Name: "pair-giveaway", Says: "no question shows both sides of a medium or hard match's pair close together", Hint: true, Pairs: true, all: rulePairGiveaway},
	{Name: "shared-items", Says: "two orders share no items in one order or with one value, two matches no pair: one's reveal answers the other", Pairs: true, all: ruleSharedItems},
	{Name: "twin", Says: "two choices over one set of options don't ask the same answer, or each other's answers mirrored", From: AuditFrom, Pairs: true, all: ruleTwin},
	{Name: "near", Says: "two questions don't ask one fact in other words (a choice reworded, a true-or-not of a choice's fact, two numbers of one quantity)", Hint: true, Pairs: true, all: ruleNear},
	{Name: "retold", Says: "a fact doesn't tell what another fact tells, nor what another question asks: one thing told twice", From: RetoldSince, Pairs: true, all: ruleRetold},
	{Name: "length", Says: "a question reads no longer than its kind's usual allows (bank.Reading past the third quartile by twice the middle half's spread): the clock would run long for it", Hint: true, all: ruleLength},
	{Name: "theme", Says: "a question names the one of its chapter's themes (themes.json) it is mainly about: a batch is planned by them", From: ThemesFrom, all: ruleTheme},
	{Name: "same-identity", Says: "a \"who or what is this\" answer (a picture choice, clues) is asked once", Pairs: true, all: ruleSameIdentity},
}

// RuleNamed finds a rule by its name.
func RuleNamed(name string) (Rule, bool) {
	i := slices.IndexFunc(Rules, func(r Rule) bool { return r.Name == name })
	if i < 0 {
		return Rule{}, false
	}
	return Rules[i], true
}

// Other names a Problem's Rule may have: warnings about the bank's upkeep rather than a question's quality.
const (
	RuleReview  = "review"  // a question due for review (reviewBy)
	RuleRetired = "retired" // retired without a reason
	RulePicture = "picture" // a picture no question uses
	RuleWaiver  = "waiver"  // a waiver that waives nothing
)

// readWaivers reads a bank's waivers, if it has any.
func readWaivers(dir string) ([]Waiver, error) {
	data, err := os.ReadFile(filepath.Join(dir, WaiversFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	} else if err != nil {
		return nil, err
	}
	var ws []Waiver
	if err := strictJSON(data, &ws); err != nil {
		return nil, err
	}
	return ws, nil
}

// writeWaivers writes a bank's waivers, as its file keeps them: one JSON array, a space a level, its Cyrillic and its
// signs as written (never \u…), the order kept.
func writeWaivers(dir string, ws []Waiver) error {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", " ")
	if err := enc.Encode(ws); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, WaiversFile), buf.Bytes(), 0o644)
}

// waivedBy is what waivers lift whole: [id, rule], each as listed, whether it holds or not (lint says). A waiver with
// another question (With) lifts a pair, not its question's rule, and isn't among them.
func waivedBy(waivers []Waiver) map[[2]string]bool {
	waived := map[[2]string]bool{}
	for _, w := range waivers {
		if w.whole() {
			waived[[2]string{w.ID, w.Rule}] = true
		}
	}
	return waived
}

// Lint holds a loaded bank to its rules (Rules) and its waivers to theirs: what `almanac bank check` fails on beside
// what Load does, and `bank lint` lists. A server never runs it (Load).
func (b *Bank) Lint() []Problem { return b.lint(b.waivers, b.where) }

// lint runs every rule over a loaded bank's questions not retired (newLintBank) and says what it found: errors for what a question added
// since StrictFrom breaks, warnings for the rest, nothing for what a waiver covers. where says each question's file
// and line. The bank keeps what the waivers lift (Bank.Estimate reads it).
func (b *Bank) lint(waivers []Waiver, where map[string]Problem) []Problem {
	var out []Problem
	b.waived = waivedBy(waivers)
	// The waivers of each question's rule: one whole, or one or more with other questions.
	of := map[[2]string][]int{}
	for i, w := range waivers {
		of[[2]string{w.ID, w.Rule}] = append(of[[2]string{w.ID, w.Rule}], i)
		at := Problem{File: WaiversFile, ID: w.ID}
		q, ok := b.Get(w.ID)
		switch {
		case !ok:
			at.Msg = "no such question"
		case w.Rule == "":
			at.Msg = "a waiver names the rule it waives"
		case w.Why == "":
			at.Msg = "a waiver says why the rule doesn't hold"
		default:
			if r, known := RuleNamed(w.Rule); !known {
				at.Msg = "no such rule: " + w.Rule
			} else if q.Extra().Retired {
				at.Msg, at.Warning, at.Rule = "the question is retired: the waiver can go", true, RuleWaiver
			} else if !r.Pairs && !w.whole() {
				at.Msg = w.Rule + " is a rule about one question: its waiver names no other (with)"
			}
		}
		if at.Msg != "" {
			out = append(out, at)
		}
		for _, other := range w.With {
			if _, there := b.Get(other); other == w.ID {
				out = append(out, Problem{File: WaiversFile, ID: w.ID, Msg: "a waiver's with names the other question, not its own"})
			} else if !there {
				out = append(out, Problem{File: WaiversFile, ID: w.ID, Msg: "with: no such question: " + other})
			}
		}
	}
	// used: the waivers that lifted a finding, and of one with other questions, which of them it lifted one with.
	used, usedWith := map[int]bool{}, map[int]map[string]bool{}
	l := newLintBank(b)
	report := func(r Rule, f finding) {
		// Every waiver that lifts it is used, not the first alone: two that waive one pair, each from its side, both
		// hold.
		lifted := false
		for _, id := range f.ids {
			for _, i := range of[[2]string{id, r.Name}] {
				if waivers[i].whole() {
					used[i], lifted = true, true
					continue
				}
				if !r.Pairs {
					continue // a waiver with another question lifts nothing of a rule about one (said above)
				}
				for _, other := range f.ids {
					if other != id && slices.Contains(waivers[i].With, other) {
						if usedWith[i] == nil {
							usedWith[i] = map[string]bool{}
						}
						usedWith[i][other], lifted = true, true
					}
				}
			}
		}
		if lifted {
			return
		}
		strict, from := false, cmp.Or(r.From, StrictFrom)
		for _, id := range f.ids {
			q, _ := b.Get(id)
			strict = strict || q.Extra().Added >= from
		}
		at := where[f.ids[0]]
		out = append(out, Problem{File: at.File, Line: at.Line, ID: f.ids[0], Msg: f.msg, Rule: r.Name, Warning: r.Hint || !strict})
	}
	for _, r := range Rules {
		if r.one != nil {
			for _, q := range l.live {
				for _, msg := range r.one(q) {
					report(r, finding{ids: []string{q.Base().ID}, msg: msg})
				}
			}
		}
		if r.all != nil {
			for _, f := range r.all(l) {
				report(r, f)
			}
		}
	}
	for i, w := range waivers {
		q, ok := b.Get(w.ID)
		r, known := RuleNamed(w.Rule)
		if !ok || q.Extra().Retired || !known || w.Why == "" || !r.Pairs && !w.whole() {
			continue // said above
		}
		// A rule that counts questions together left its waived ones out of the count: those waivers hold.
		if w.whole() && l.spare[[2]string{w.ID, w.Rule}] {
			used[i] = true
		}
		idle := func(msg string, args ...any) {
			out = append(out, Problem{File: WaiversFile, ID: w.ID, Rule: RuleWaiver, Warning: true, Msg: fmt.Sprintf(msg, args...)})
		}
		if w.whole() {
			if !used[i] {
				idle("the %s rule finds nothing to waive: the waiver can go", w.Rule)
			} else if r.Pairs {
				// It holds, but for whatever the rule finds on the question: the pair nobody has judged yet too.
				idle("the %s rule is over two questions: the waiver names the other one (with), or it lifts whatever the rule finds on %s next",
					w.Rule, w.ID)
			}
			continue
		}
		// A pair the rule no longer finds (one of the two fixed or retired, the rule changed): its waiver can go, or
		// that question from a waiver with others.
		var none []string
		for _, other := range w.With {
			if !usedWith[i][other] {
				none = append(none, other)
			}
		}
		switch {
		case len(none) == len(w.With):
			idle("the %s rule finds nothing with %s to waive: the waiver can go", w.Rule, strings.Join(none, ", "))
		case len(none) > 0:
			idle("the %s rule finds nothing with %s to waive: it can go from the waiver's with", w.Rule, strings.Join(none, ", "))
		}
	}
	return out
}

// newer orders two questions' ids so that the one to fix comes first: the one added later (the one that should have
// been written around the other), then the higher id.
func (l *lintBank) newer(a, b Question) []string {
	ta, tb := a.Extra().Added, b.Extra().Added
	if ta > tb || (ta == tb && a.Base().ID > b.Base().ID) {
		return []string{a.Base().ID, b.Base().ID}
	}
	return []string{b.Base().ID, a.Base().ID}
}

// Count counts problems by rule, the errors and the warnings apart: what `bank check` ends with.
type Count struct {
	Errors, Warnings int
	// ByRule counts each rule's problems ("" for a problem of the format), errors and warnings together.
	ByRule map[string]int
}

// CountOf counts problems.
func CountOf(problems []Problem) Count {
	t := Count{ByRule: map[string]int{}}
	for _, p := range problems {
		if p.Warning {
			t.Warnings++
		} else {
			t.Errors++
		}
		t.ByRule[p.Rule]++
	}
	return t
}

func (t Count) String() string {
	var parts []string
	for i, r := range ruleOrder() {
		if n := t.ByRule[r]; n > 0 {
			parts = append(parts, fmt.Sprintf("%s %d", RuleOrder()[i], n))
		}
	}
	s := fmt.Sprintf("%d errors, %d warnings", t.Errors, t.Warnings)
	if len(parts) > 0 {
		s += " (" + strings.Join(parts, ", ") + ")"
	}
	return s
}

// ruleOrder is every rule name a Problem may have, in the order reports list them: the format ("format" for ""),
// then Rules, then the upkeep warnings.
func ruleOrder() []string {
	out := []string{""}
	for _, r := range Rules {
		out = append(out, r.Name)
	}
	return append(out, RuleReview, RuleRetired, RulePicture, RuleWaiver)
}

// RuleOrder is ruleOrder with "format" for the problems of the format.
func RuleOrder() []string {
	out := ruleOrder()
	out[0] = "format"
	return out
}
