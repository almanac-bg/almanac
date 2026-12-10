package play

import (
	"context"
	"database/sql"
	"math"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// Hardness is how hard each question is, on one scale: the game's own, never shown. The Арена deals and plays its
// bots by it (arena.go). A player knows a question of hardness h with the chance σ(θ − h) for an ability θ (0 for one
// who knows as much as most), and gets it right with that chance and, of what's left, the luck of a guess
// (rightChance, by kind of question). Each question's is what its label says, and, the more answers it has, what they
// say. Questions retired as untrue count for nothing.

const (
	// hardnessPrior is how many answers a question's label counts as, against what its own answers say.
	hardnessPrior = 20
	// hardnessFresh is how long the questions' hardness is kept before it's worked out from the answers again.
	hardnessFresh = 10 * time.Minute
)

// labelKnown is the share of players who know a question of each difficulty, as its label says: the middle of the
// difficulty's band (calibrate.go).
var labelKnown = map[bank.Difficulty]float64{bank.Easy: 0.8, bank.Medium: 0.5, bank.Hard: 0.2}

func sigmoid(x float64) float64 { return 1 / (1 + math.Exp(-x)) }

// hardnessOf is the hardness of a question that a share of players know.
func hardnessOf(known float64) float64 { return math.Log((1 - known) / known) }

// hardnesses are every question's hardness, as the bank and the answers had them when they were counted.
type hardnesses struct {
	byID map[string]float64
}

// of is a question's hardness: as counted, or, for one the count didn't have (the bank changed since), what its label
// says.
func (h *hardnesses) of(q bank.Question) float64 {
	if v, ok := h.byID[q.Base().ID]; ok {
		return v
	}
	return hardnessOf(labelKnown[q.Base().Difficulty])
}

// hardness is how hard each question is: what its label says, and, the more answers it has, what they say (people's:
// FairAnswers; to it as it is now: versions.go). Answers change it slowly, and working it out goes over every answer
// anyone has given, so it's kept (snapshot.go) and counted again every hardnessFresh in the background: a game waits
// only for the first count of a server that has none kept.
func (g *Game) hardness(ctx context.Context) (*hardnesses, error) {
	return g.hard.get(ctx, g.Now(), g.Bank(), g.hardCounter())
}

// hardCounter counts the hardness, and keeps of it each question's.
func (g *Game) hardCounter() counter[*hardnesses] {
	return counter[*hardnesses]{db: g.DB, name: "hardness", fresh: hardnessFresh, count: g.countHardness,
		keep: func(h *hardnesses) ([]byte, error) { return gobbed(h.byID) },
		take: func(raw []byte, b *bank.Bank) (*hardnesses, error) {
			byID, err := ungobbed[map[string]float64](raw)
			if err != nil {
				return nil, err
			}
			return &hardnesses{byID: byID}, nil
		}}
}

// countHardness works the hardnesses out from the answers, as of now, for a bank. A question retired as untrue
// (bank.Tail.Untrue) has none: its answers say nothing of anyone's knowledge.
func (g *Game) countHardness(ctx context.Context, now time.Time, b *bank.Bank) (*hardnesses, error) {
	type tally struct {
		counted Counted
		n       int
		right   int
	}
	answered := make(map[string]*tally, len(b.Questions))
	for _, q := range b.Questions {
		if !q.Extra().Untrue() {
			answered[q.Base().ID] = &tally{counted: g.CountedOf(q)}
		}
	}
	// Summed here, not by GROUP BY: SQLite would sort every answer by its question for it, or go through them in the
	// question's index and look each one's answer up, both many times slower than reading them as they lie.
	rows, err := g.DB.Scan.QueryContext(ctx, `SELECT question_id, version, is_right, at FROM answers WHERE `+FairAnswers)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var id []byte
	var version sql.NullInt64
	var right bool
	var at int64
	for rows.Next() {
		if err := rows.Scan(&id, &version, &right, &at); err != nil {
			return nil, err
		}
		if t := answered[string(id)]; t != nil && t.counted.Counts(version, at) { // no copy of the id for a lookup
			t.n++
			if right {
				t.right++
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	byID := make(map[string]float64, len(b.Questions))
	for _, q := range b.Questions {
		head := q.Base()
		t := answered[head.ID]
		if t == nil {
			continue // untrue
		}
		known := labelKnown[head.Difficulty]
		if t.n > 0 {
			luck := rightChance[head.Type]
			seen := min(max((float64(t.right)/float64(t.n)-luck)/(1-luck), 0.02), 0.98) // above chance, as calibrate.go
			known = (float64(t.n)*seen + hardnessPrior*known) / float64(t.n+hardnessPrior)
		}
		byID[head.ID] = hardnessOf(known)
	}
	return &hardnesses{byID: byID}, nil
}

// querier is what reads: the read pool, or a transaction.
type querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}
