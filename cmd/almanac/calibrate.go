package main

import (
	"context"
	"fmt"
	"strings"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/play"
)

// bankCalibrate prints how each label of each kind goes over all its questions' answers together (play.Pooled: what
// the answers say while no question has enough of its own), then each question whose difficulty disagrees with what
// players have done with it (with enough answers), and how well the labels separate on the whole. Run it where the
// game's database is (DB_PATH), on the bank the game plays.
func bankCalibrate(dir string) error {
	b, problems := bank.Load(dir)
	if b == nil {
		return fmt.Errorf("%s: %d problems: fix the bank first", dir, len(problems))
	}
	db, err := openDB()
	if err != nil {
		return err
	}
	defer db.Close()
	g := play.New(db, func() *bank.Bank { return b })
	pooled, err := g.CalibratePooled(context.Background())
	if err != nil {
		return err
	}
	list, err := g.Calibrate(context.Background())
	if err != nil {
		return err
	}
	fmt.Print(pooledReport(pooled))
	type tally struct{ n, agree int }
	by := map[bank.Difficulty]*tally{bank.Easy: {}, bank.Medium: {}, bank.Hard: {}}
	for _, c := range list {
		t := by[c.Labelled]
		if t == nil {
			continue
		}
		t.n++
		if c.Observed == c.Labelled {
			t.agree++
		}
	}
	fmt.Printf("%d questions with at least %d answers; labels the answers agree with:\n", len(list), play.CalibrateFrom)
	for _, d := range bank.Difficulties {
		fmt.Printf("  %-6s %d of %d\n", d, by[d].agree, by[d].n)
	}
	fmt.Printf("known above chance: easy from %.0f%%, medium from %.0f%%, hard below\n\n", 100*play.EasyFrom, 100*play.MediumFrom)
	for _, c := range list {
		if c.Observed == c.Labelled {
			continue
		}
		q, _ := b.Get(c.ID)
		fmt.Printf("%-8s %-9s %-6s → %-6s %3.0f%% known (%d answers)  %s\n", c.ID, c.Type, c.Labelled, c.Observed,
			100*c.Known, c.Answers, q.Base().Text)
	}
	return nil
}

// pooledReport says how each label goes over all its questions' answers together (play.CalibratePooled): a line for
// the label, then one for each of its kinds, with what the answers point to where it isn't the label and there are
// answers enough to say (play.PooledFrom). Nothing for a game with no answers yet.
func pooledReport(pooled []play.Pooled) string {
	if len(pooled) == 0 {
		return ""
	}
	var s strings.Builder
	fmt.Fprintf(&s, "the labels, by all their questions' answers together (a verdict from %d answers):\n", play.PooledFrom)
	fmt.Fprintf(&s, "  %-6s %-9s %9s %8s %6s %6s\n", "label", "kind", "questions", "answers", "right", "known")
	for _, p := range pooled {
		kind, verdict := p.Type, ""
		if kind == "" {
			kind = "all"
		}
		if p.Answers >= play.PooledFrom && p.Observed != p.Labelled {
			verdict = "   the answers say " + string(p.Observed)
		}
		fmt.Fprintf(&s, "  %-6s %-9s %9d %8d %5.0f%% %5.0f%%%s\n", p.Labelled, kind, p.Questions, p.Answers,
			100*p.Right, 100*p.Known, verdict)
	}
	s.WriteString("\n")
	return s.String()
}
