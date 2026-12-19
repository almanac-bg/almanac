package play

import (
	"context"
	"database/sql"
	"slices"
	"strings"

	"github.com/almanac-bg/almanac/internal/bank"
)

// Calibration checks each question's difficulty against what players have done with it. A label is a writer's
// judgement; answers are the truth. The game leans on difficulty — a run goes from easy to hard, a chapter run follows
// how well a player knows it — so a label that disagrees with the answers is
// worth judging again. The answers are people's: a game played at a script's speed says nothing of how hard a
// question is (fair.go).
//
// The share of right answers is compared after taking away what guessing alone would get right (rightChance: a
// quarter on a choice, half on a true-or-not, one in 24 on an order): what's left is how much players knew. Right,
// not a score: a close number counts as not right, as everywhere else.
//
// A question's own answers say this only once it has CalibrateFrom of them (Calibrate). Until a day has that many
// players none does, so the labels are read together too: every answer to the questions of one label and kind
// (CalibratePooled).

// CalibrateFrom is how many answers a question needs before its answers say how hard it is.
const CalibrateFrom = 30

// Knowledge bands: what players knew, above chance, for each difficulty (the rubric in .agents/skills/questions).
const (
	EasyFrom   = 0.65 // most players know it
	MediumFrom = 0.35 // about half do
)

// KnownToDifficulty is the difficulty a share of knowledge (above chance) points to.
func KnownToDifficulty(known float64) bank.Difficulty {
	switch {
	case known >= EasyFrom:
		return bank.Easy
	case known >= MediumFrom:
		return bank.Medium
	}
	return bank.Hard
}

// Calibrated is a question as its answers show it.
type Calibrated struct {
	ID       string          `json:"id"`
	Category string          `json:"category"`
	Type     string          `json:"type"`
	Labelled bank.Difficulty `json:"labelled"`
	Answers  int             `json:"answers"`
	Right    float64         `json:"right"` // the share right, 0–1
	Known    float64         `json:"known"` // above chance, 0–1
	Observed bank.Difficulty `json:"observed"`
}

// questionTally is how many of people's answers a live question has, to it as it is now, and how many were right.
type questionTally struct{ answers, right int }

// tallies counts every live question's answers: people's (FairAnswers), to the question as it is now.
func (g *Game) tallies(ctx context.Context) (map[string]*questionTally, error) {
	// By version, and by the hour, so that only the answers to a question as it is now count (versions.go: those from
	// before versions were kept, by the day it last changed).
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT question_id, version, at / 3600000, count(*), sum(is_right) FROM answers
		WHERE `+FairAnswers+` GROUP BY question_id, version, at / 3600000`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	b := g.Bank()
	sums := map[string]*questionTally{}
	for rows.Next() {
		var id string
		var version sql.NullInt64
		var hour int64
		var n int
		var sum int
		if err := rows.Scan(&id, &version, &hour, &n, &sum); err != nil {
			return nil, err
		}
		q, ok := b.Get(id)
		if !ok || q.Extra().Retired {
			continue
		}
		if c := g.CountedOf(q); version.Valid && version.Int64 != c.Version || !version.Valid && (hour+1)*3600000 <= c.From {
			continue
		}
		t := sums[id]
		if t == nil {
			t = &questionTally{}
			sums[id] = t
		}
		t.answers += n
		t.right += sum
	}
	return sums, rows.Err()
}

// knownAbove is the share of players who knew a question of a kind, from the share who got it right: what's left of
// it above what guessing alone gets right (rightChance), never under 0.
func knownAbove(right float64, kind string) float64 {
	guess := rightChance[kind]
	return max(0, (right-guess)/(1-guess))
}

// Calibrate reads every live question with enough answers, the ones whose label disagrees with them first (the
// furthest off first).
func (g *Game) Calibrate(ctx context.Context) ([]Calibrated, error) {
	sums, err := g.tallies(ctx)
	if err != nil {
		return nil, err
	}
	b := g.Bank()
	var out []Calibrated
	for id, s := range sums {
		if s.answers < CalibrateFrom {
			continue
		}
		q, _ := b.Get(id)
		h := q.Base()
		c := Calibrated{ID: id, Category: h.Category, Type: h.Type, Labelled: h.Difficulty, Answers: s.answers,
			Right: float64(s.right) / float64(s.answers)}
		c.Known = knownAbove(c.Right, h.Type)
		c.Observed = KnownToDifficulty(c.Known)
		out = append(out, c)
	}
	rank := map[bank.Difficulty]int{bank.Easy: 0, bank.Medium: 1, bank.Hard: 2}
	off := func(c Calibrated) int {
		return max(rank[c.Observed]-rank[c.Labelled], rank[c.Labelled]-rank[c.Observed])
	}
	slices.SortStableFunc(out, func(a, b Calibrated) int {
		if d := off(b) - off(a); d != 0 {
			return d
		}
		if d := b.Answers - a.Answers; d != 0 {
			return d
		}
		return strings.Compare(a.ID, b.ID)
	})
	return out, nil
}

// Pooled is a label of a kind of question as the answers to all its questions show it together. A question's own
// answers say how hard it is only from CalibrateFrom of them, and a day's question is answered by that day's players
// alone: while a day has fewer players than that, no question gets there, and Calibrate has nothing to list. Pooled,
// the same answers already say whether a label means what the rubric says it does: whether the easy choices, taken
// together, are known to three players in four.
type Pooled struct {
	Labelled bank.Difficulty `json:"labelled"`
	// Type is the kind; "" for the label's every kind together.
	Type string `json:"type"`
	// Questions is how many of them have an answer, and Answers how many answers those are.
	Questions int `json:"questions"`
	Answers   int `json:"answers"`
	// Right is the share of the answers that were right, and Known what's left of it above chance (each kind's own: for
	// every kind together, the kinds' by their answers).
	Right float64 `json:"right"`
	Known float64 `json:"known"`
	// Observed is the difficulty Known points to (KnownToDifficulty).
	Observed bank.Difficulty `json:"observed"`
}

// PooledFrom is how many answers a label of a kind needs, pooled, before they say whether the label holds: under it
// a few questions' luck is all there is.
const PooledFrom = 100

// CalibratePooled reads how each label of each kind goes over all its questions' answers together (Pooled): by label,
// easy first, the label's every kind together and then each kind that has an answer, in the bank's order of kinds.
func (g *Game) CalibratePooled(ctx context.Context) ([]Pooled, error) {
	sums, err := g.tallies(ctx)
	if err != nil {
		return nil, err
	}
	b := g.Bank()
	type cell struct {
		label bank.Difficulty
		kind  string
	}
	cells := map[cell]*Pooled{}
	for id, s := range sums {
		q, _ := b.Get(id)
		h := q.Base()
		p := cells[cell{h.Difficulty, h.Type}]
		if p == nil {
			p = &Pooled{Labelled: h.Difficulty, Type: h.Type}
			cells[cell{h.Difficulty, h.Type}] = p
		}
		p.Questions++
		p.Answers += s.answers
		p.Right += float64(s.right)
	}
	var out []Pooled
	for _, d := range bank.Difficulties {
		all := Pooled{Labelled: d}
		var kinds []Pooled
		for _, k := range bank.TypeOrder {
			p := cells[cell{d, k}]
			if p == nil {
				continue
			}
			p.Right /= float64(p.Answers)
			p.Known = knownAbove(p.Right, k)
			p.Observed = KnownToDifficulty(p.Known)
			all.Questions += p.Questions
			all.Answers += p.Answers
			all.Right += p.Right * float64(p.Answers)
			all.Known += p.Known * float64(p.Answers)
			kinds = append(kinds, *p)
		}
		if all.Answers == 0 {
			continue
		}
		all.Right /= float64(all.Answers)
		all.Known /= float64(all.Answers)
		all.Observed = KnownToDifficulty(all.Known)
		out = append(append(out, all), kinds...)
	}
	return out, nil
}
