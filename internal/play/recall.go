package play

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// Повторение (the owner's v7 book, 2026-12-09): what a player has in pencil comes back a week after they last met it,
// after the day's ten, a few at a time. Answered right, it's written in ink, as a right answer in the issue is
// (ink.go); missed, it stays in pencil and comes back a week later, that answer being its last meeting. One a day,
// once the day's issue is played: the habit first. Its run is of the kind 'recall', of its day, and closes with it as
// the issue does (dayOver); it is nothing else: no score, no streak, no board, no question's statistics
// (FairAnswers); it counts toward the grades as the issue does (afterRun).

const (
	// RecallAfter is how many days after a player last met a fact in pencil it comes back.
	RecallAfter = 7
	// RecallMost is how many facts come back in a day at most.
	RecallMost = 3
)

// ErrNoRecall is a recall asked for when there's none: the day's ten not played yet, today's played already, or
// nothing in pencil due.
var ErrNoRecall = errors.New("nothing to recall today")

// recallDueSQL is, for a player (?1), their facts in pencil and when they last met each (an answer of theirs to it, in
// any game, or when the fact was written), those met before ?2 only, the longest ago first. It goes from the player's
// runs to their answers by its key (CROSS JOIN), never from everyone's answers to a question
// (TestHistoryQueriesGoByThePlayer).
const recallDueSQL = `WITH met AS (
		SELECT a.question_id, max(a.at) AS at FROM runs r CROSS JOIN answers a ON a.run_id = r.id
		WHERE r.user_id = ?1 GROUP BY a.question_id)
	SELECT f.question_id, max(f.at, coalesce(m.at, 0)) AS last
	FROM facts f LEFT JOIN met m ON m.question_id = f.question_id
	WHERE f.user_id = ?1 AND NOT f.ink AND max(f.at, coalesce(m.at, 0)) < ?2
	ORDER BY last, f.question_id`

// pencilledSQL is when a player (?1) last met a fact (?2) before a run (?3): an answer of theirs to its question in
// another game, or when the fact was written. It goes by the player's runs, as recallDueSQL does.
const pencilledSQL = `SELECT max(f.at, coalesce((SELECT max(a.at) FROM runs r CROSS JOIN answers a ON a.run_id = r.id
		WHERE r.user_id = ?1 AND r.id <> ?3 AND +a.question_id = ?2), 0))
	FROM facts f WHERE f.user_id = ?1 AND f.question_id = ?2`

// pencilledSince is the day (in Bulgaria) a recall's question (id) was last met before the recall: its fact in pencil
// since then, as the question says. "" if the book doesn't have it (nothing to say).
func pencilledSince(tx *sql.Tx, r *run, id string) (string, error) {
	var at int64
	err := tx.QueryRow(pencilledSQL, r.userID, id, r.id).Scan(&at)
	if errors.Is(err, sql.ErrNoRows) || at == 0 {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return dayOf(time.UnixMilli(at)), nil
}

// recallDue is what would come back for a player today: up to RecallMost of their facts in pencil last met
// RecallAfter days ago or more, the longest ago first, of questions the game still deals and with a fact to write.
func (g *Game) recallDue(ctx context.Context, q querier, userID int64, today string) ([]string, error) {
	before, _ := dayBounds(DayShift(today, 1-RecallAfter))
	rows, err := q.QueryContext(ctx, recallDueSQL, userID, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	b := g.Bank()
	var due []string
	for rows.Next() && len(due) < RecallMost {
		var id string
		var last int64
		if err := rows.Scan(&id, &last); err != nil {
			return nil, err
		}
		if q, ok := b.Get(id); ok && bank.Playable(q) && q.Extra().Fact != "" {
			due = append(due, id)
		}
	}
	return due, rows.Err()
}

// recallOpen is whether a player may have today's recall: their day's ten played, and no recall begun today.
func recallOpen(ctx context.Context, q querier, userID int64, today string) (bool, error) {
	var open bool
	err := q.QueryRowContext(ctx, `SELECT
		EXISTS (SELECT 1 FROM runs WHERE user_id = ?1 AND kind = 'day' AND day = ?2 AND finished_at IS NOT NULL)
		AND NOT EXISTS (SELECT 1 FROM runs WHERE user_id = ?1 AND kind = 'recall' AND day = ?2)`, userID, today).Scan(&open)
	return open, err
}

// RecallDue is how many facts today's recall would bring a player back: none before their day's ten are played, nor
// once today's recall is begun.
func (g *Game) RecallDue(ctx context.Context, userID int64) (int, error) {
	today := g.Today()
	open, err := recallOpen(ctx, g.DB.Read, userID, today)
	if err != nil || !open {
		return 0, err
	}
	due, err := g.recallDue(ctx, g.DB.Read, userID, today)
	return len(due), err
}

// RecallAhead is how many facts in pencil today's recall will bring back once the day's ten are played (Днес's cover
// says so: „3 факта в молив се връщат след десетте.“): none once today's recall is begun.
func (g *Game) RecallAhead(ctx context.Context, userID int64) (int, error) {
	today := g.Today()
	var begun bool
	if err := g.DB.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM runs WHERE user_id = ? AND kind = 'recall'
		AND day = ?)`, userID, today).Scan(&begun); err != nil || begun {
		return 0, err
	}
	due, err := g.recallDue(ctx, g.DB.Read, userID, today)
	return len(due), err
}

// Recalled is a day's recall as it went, once finished: how many of the facts back in it went into ink (Right) of
// how many came back (Of). The day's result says it under its dial („От повторението: 2 от 3 вече с мастило.“).
type Recalled struct {
	Right int `json:"right"`
	Of    int `json:"of"`
}

// RecalledOn is the player's recall of `day` as it went: nil while none is finished that day.
func (g *Game) RecalledOn(ctx context.Context, userID int64, day string) (*Recalled, error) {
	var id int64
	err := g.DB.Read.QueryRowContext(ctx, `SELECT id FROM runs WHERE user_id = ? AND kind = 'recall' AND day = ?
		AND finished_at IS NOT NULL`, userID, day).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	s, err := g.State(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	return &Recalled{Right: s.Rights, Of: s.Total - s.Void}, nil
}

// StartRecall is the player's recall today: the one begun and not finished (left half-way, it goes on), or a new one
// of what's due (recallDue). ErrNoRecall if there's none to play.
func (g *Game) StartRecall(ctx context.Context, userID int64) (State, error) {
	var s State
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		today := g.Today()
		r, err := scanRun(tx.QueryRow(`SELECT `+runColumns+` FROM runs WHERE user_id = ? AND kind = 'recall' AND day = ?`,
			userID, today))
		switch {
		case err == nil && r.finished:
			return ErrNoRecall
		case errors.Is(err, ErrNoRun):
			open, err := recallOpen(ctx, tx, userID, today)
			if err != nil {
				return err
			}
			if !open {
				return ErrNoRecall
			}
			due, err := g.recallDue(ctx, tx, userID, today)
			if err != nil {
				return err
			}
			if len(due) == 0 {
				return ErrNoRecall
			}
			picks := make([]Pick, len(due))
			for i, id := range due {
				picks[i] = Pick{ID: id, Seed: newSeed()}
			}
			if r, err = g.insertRun(ctx, tx, userID, "recall", today, nil, picks, -1); err != nil {
				return err
			}
		case err != nil:
			return err
		}
		s, err = g.state(tx, r)
		return err
	})
	return s, err
}
