package bank

import (
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"
)

// Clues is „Подсказки“: three clues to one answer, from the hardest to the easiest, and four options from the start.
// The clues come one at a time as the question's time runs (ClueEvery apart). A wrong answer ends the question, as any
// answer does. A right answer is worth less with each clue it waited for (ClueWorth: DECISIONS.md, „Points“).
type Clues struct {
	Head
	// Clues go from the hardest to the easiest; the last one alone should give it away to most.
	Clues  []string `json:"clues"`
	Answer string   `json:"answer"`
	Wrong  []string `json:"wrong"`
	Tail
}

const (
	// ClueCount is how many clues a question has.
	ClueCount = 3
	// ClueEvery is the time between clues: the first shows with the question, the next ClueEvery later, and so on.
	//
	// The moment a clue is out is one for both what's shown and what's paid (Steps): a right answer that comes after
	// a clue was sent is worth that clue's, however soon after. A second's slack for the answer's trip, once allowed,
	// let a script read the next clue the moment it came and still be paid the clue before it (review 2026-11-18,
	// S27). A person loses at most the round trip (a tenth or two of a second) on an answer given as the clue was on
	// its way: the server can't tell it from an answer given with the clue on the screen.
	ClueEvery = 10 * time.Second
	clueMax   = 110 // a clue: three of them, one under another, on a phone
)

// ClueWorth is what a right answer is worth after each number of clues: all of it (100 points) from the first, 60 from
// the second, 30 from the third. Each is above what a guess before it is worth on average: a blind one of the four
// options 25, one of two left 50; so the clue waited for always pays more than a gamble before it, and knowing sooner
// more still. With 50 and 25 a blind guess at the first clue paid what the last one did.
var ClueWorth = [ClueCount]float64{1, 0.6, 0.3}

func init() { register("clues", func() Question { return &Clues{} }) }

func (q *Clues) Base() *Head  { return &q.Head }
func (q *Clues) Extra() *Tail { return &q.Tail }

// options lists the bank's options: the answer first, then the wrong ones.
func (q *Clues) options() []string { return append([]string{q.Answer}, q.Wrong...) }

func (q *Clues) check() []string {
	var p []string
	if len(q.Clues) != ClueCount {
		p = append(p, "a clues question needs exactly 3 clues")
	}
	seen := map[string]bool{}
	for _, c := range q.Clues {
		p = append(p, checkLine("clue", c, clueMax)...)
		if seen[fold(c)] {
			p = append(p, "two clues are the same: "+c)
		}
		seen[fold(c)] = true
	}
	if len(q.Wrong) != ChoiceOptions-1 {
		p = append(p, "a clues question needs exactly 3 wrong options")
	}
	opts := map[string]bool{}
	for _, o := range q.options() {
		p = append(p, checkLine("option", o, optionMax)...)
		if opts[fold(o)] {
			p = append(p, "two options are the same: "+o)
		}
		opts[fold(o)] = true
	}
	return p
}

// key: clues questions often share a text („Кой съм аз?“), so their clues and answer tell them apart.
func (q *Clues) key() string {
	k := fold(q.Text) + "|" + q.Image.file() + "|" + fold(q.Answer)
	for _, c := range q.Clues {
		k += "|" + fold(c)
	}
	return k
}

func (q *Clues) asked() map[string]any {
	return map[string]any{"clues": q.Clues, "answer": q.Answer, "wrong": q.Wrong}
}

func (q *Clues) words() []string {
	return append(append([]string{q.Text}, q.Clues...), q.options()...)
}

func (q *Clues) Deal(seed uint64) Dealt {
	return &dealtClues{q: q, order: shuffle(seed, ChoiceOptions)}
}

// dealtClues shows the bank's option order[i] as option i.
type dealtClues struct {
	q     *Clues
	order []int
}

func (d *dealtClues) Question() Question { return d.q }

// View is the question as it first shows: the first clue only.
func (d *dealtClues) View() any { return d.ViewAt(0) }

// Steps are when each clue shows, from when the question does.
func (d *dealtClues) Steps() []time.Duration {
	steps := make([]time.Duration, len(d.q.Clues))
	for i := range steps {
		steps[i] = time.Duration(i) * ClueEvery
	}
	return steps
}

// ViewAt is the question as it shows after since: the clues out by then, never the ones still to come.
func (d *dealtClues) ViewAt(since time.Duration) any {
	options := d.q.options()
	shown := make([]string, len(d.order))
	for i, b := range d.order {
		shown[i] = options[b]
	}
	out := d.outBy(since)
	steps := make([]int64, len(d.q.Clues))
	for i, s := range d.Steps() {
		steps[i] = s.Milliseconds()
	}
	worth := make([]int, len(d.q.Clues))
	lengths := make([][]int, len(d.q.Clues))
	for i, c := range d.q.Clues {
		worth[i] = Points(ClueWorth[min(i, ClueCount-1)])
		lengths[i] = wordLengths(c)
	}
	return struct {
		view
		Clues   []string `json:"clues"`
		Total   int      `json:"total"`
		StepsMs []int64  `json:"stepsMs"`
		// SinceMs is how long the question had shown when this view was made: the screen counts to the next clue.
		SinceMs int64 `json:"sinceMs"`
		// Worth is what a right answer is worth by each clue (ClueWorth, in points): the screen shows it by the clue.
		Worth []int `json:"worth"`
		// Lengths are the letters of each clue's words, those to come too (never the words): the screen keeps each
		// one's room from the start, broken into lines where the clue will be, so that a clue coming out moves nothing.
		Lengths [][]int  `json:"lengths"`
		Choices []string `json:"choices"`
	}{viewOf(&d.q.Head, &d.q.Tail), d.q.Clues[:min(out, len(d.q.Clues))], len(d.q.Clues), steps, since.Milliseconds(),
		worth, lengths, shown}
}

// Grade is the answer as if it came with the first clue: GradeAt knows when it came.
func (d *dealtClues) Grade(answer json.RawMessage) (Graded, error) { return d.GradeAt(answer, 0) }

// GradeAt scores a pick that came after took: a right one is worth ClueWorth of the clues out by then.
func (d *dealtClues) GradeAt(answer json.RawMessage, took time.Duration) (Graded, error) {
	var a struct {
		Pick *int `json:"pick"`
	}
	if err := strictJSON(answer, &a); err != nil {
		return Graded{}, err
	}
	if a.Pick == nil || *a.Pick < 0 || *a.Pick >= len(d.order) {
		return Graded{}, errors.New("no such option")
	}
	bank := d.order[*a.Pick]
	g := Graded{Right: bank == 0, Given: mustJSON(ChoiceAnswer{Pick: bank}), Shown: mustJSON(ChoiceAnswer{Pick: *a.Pick})}
	if g.Right {
		g.Score = ClueWorth[min(d.outBy(took), ClueCount)-1]
	}
	return g, nil
}

// outBy is how many clues are out after since (the first always): those whose step has come. What's shown (ViewAt)
// and what an answer is worth (GradeAt) both count by it, so they never disagree (ClueEvery).
func (d *dealtClues) outBy(since time.Duration) int {
	out := 0
	for _, s := range d.Steps() {
		if since >= s {
			out++
		}
	}
	return max(1, out)
}

func (d *dealtClues) Reveal(c *Crowd) any {
	right := 0
	for i, b := range d.order {
		if b == 0 {
			right = i
		}
	}
	return &struct {
		Pick  int      `json:"pick"`
		Clues []string `json:"clues"`
		reveal
	}{right, d.q.Clues, revealOf(&d.q.Head, &d.q.Tail, c.view(d.order))}
}

// Paced is a deal whose view grows as its time runs: more of it shows at each of Steps, counted from when it shows.
// The game sends ViewAt as the time comes, so that nothing shows before its time, not even to a player who reads
// what the server sends.
type Paced interface {
	Steps() []time.Duration
	ViewAt(since time.Duration) any
}

// Timed is a deal whose answer is worth more or less by when it came (a clue's worth).
type Timed interface {
	GradeAt(answer json.RawMessage, took time.Duration) (Graded, error)
}

// GradeAt grades an answer that came after took: by its time where that counts (Timed), else as any answer.
func GradeAt(d Dealt, answer json.RawMessage, took time.Duration) (Graded, error) {
	if t, ok := d.(Timed); ok {
		return t.GradeAt(answer, took)
	}
	return d.Grade(answer)
}

// ViewAt is a deal's view after since: a paced one's grown by then, any other as it is.
func ViewAt(d Dealt, since time.Duration) any {
	if p, ok := d.(Paced); ok {
		return p.ViewAt(since)
	}
	return d.View()
}

// NextStep is how long after since a paced deal shows more (0 for none: nothing more to show, or not paced).
func NextStep(d Dealt, since time.Duration) time.Duration {
	if p, ok := d.(Paced); ok {
		for _, s := range p.Steps() {
			if s > since {
				return s - since
			}
		}
	}
	return 0
}

// wordLengths is how many letters each word of a clue has, words parted only where a line may break (a space; a
// no-break space joins two into one).
func wordLengths(clue string) []int {
	words := strings.Split(clue, " ")
	out := make([]int, len(words))
	for i, w := range words {
		out[i] = utf8.RuneCountInString(w)
	}
	return out
}
