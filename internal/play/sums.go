package play

import (
	"context"
	"database/sql"
	"encoding/json"
	"math"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// A day's sum is what its issue came to for everyone who played it, counted once, when nobody can play it any more:
// how many had each score, and how each of its ten went. A player's statistics (statistics.go) are set beside it: the
// same questions, on the same day, so „ти 71%, всички 58%“ compares like with like. It's counts alone, never whose
// they were: what a day came to stays as it was when a player deletes their account, and a year can be looked back on
// without going over everyone's answers.
//
// Only what others see counts (othersSee): not a script's game, nor an issue played twice in one browser.

// sumAfter is how long after a day its sum is counted: past the last answer it can take (dayLate), and the sweep that
// closes the games left on a question (SettleLeft).
const sumAfter = time.Hour

// daySum is a day's sum.
type daySum struct {
	players int
	points  [][2]int // a score, and how many finished with it: the fewest points first
	asked   []questionSum
}

// questionSum is how one of a day's ten went: how many were asked it, how many of them knew it, how many gave an
// answer in time, and how long those took together.
type questionSum struct {
	ID         string          `json:"id"`
	Chapter    string          `json:"chapter,omitempty"`
	Type       string          `json:"type,omitempty"`
	Difficulty bank.Difficulty `json:"difficulty,omitempty"`
	Asked      int             `json:"asked"`
	Right      int             `json:"right"`
	Answered   int             `json:"answered"`
	Ms         int64           `json:"ms"`
	Void       bool            `json:"void,omitempty"`
}

// share is the share of those asked who knew it.
func (q questionSum) share() float64 { return float64(q.Right) / float64(max(q.Asked, 1)) }

// average is the points of a day on average.
func (d *daySum) average() float64 {
	sum := 0
	for _, p := range d.points {
		sum += p[0] * p[1]
	}
	return float64(sum) / float64(max(d.players, 1))
}

// ahead is the share of a day's other players that a score is ahead of, those equal to it counted half: 0 behind them
// all, 1 ahead of them all. The score is one of the day's own, unless its game isn't in the sum (others don't see it).
func (d *daySum) ahead(points int, own bool) float64 {
	below, same := 0, 0
	for _, p := range d.points {
		switch {
		case p[0] < points:
			below += p[1]
		case p[0] == points:
			same += p[1]
		}
	}
	others := d.players
	if own && same > 0 {
		same--
		others--
	}
	if others <= 0 {
		return 0.5
	}
	return math.Min(1, (float64(below)+float64(same)/2)/float64(others))
}

// SumDays counts the sums of the days that are over and have none yet: the last one, a minute's sweep after its time;
// all of them, the first time. Each in a read and a write of its own, so that the writer is held a moment at a time.
func (g *Game) SumDays(ctx context.Context) error {
	// A day back by the calendar, not by 24 hours: in October one day has 25.
	last := DayShift(dayOf(g.Now().Add(-sumAfter)), -1)
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT day, questions FROM days
		WHERE day >= ? AND day <= ? AND day NOT IN (SELECT day FROM day_sums) ORDER BY day`, FirstIssue, last)
	if err != nil {
		return err
	}
	type due struct{ day, questions string }
	var days []due
	for rows.Next() {
		var d due
		if err := rows.Scan(&d.day, &d.questions); err != nil {
			rows.Close()
			return err
		}
		days = append(days, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, d := range days {
		if err := g.sumDay(ctx, d.day, d.questions); err != nil {
			return err
		}
	}
	return nil
}

// sumDay counts a day's sum and keeps it.
func (g *Game) sumDay(ctx context.Context, day, questions string) error {
	var picks []Pick
	if err := json.Unmarshal([]byte(questions), &picks); err != nil {
		return err
	}
	points, asked := [][2]int{}, make([]questionSum, len(picks))
	players := 0
	err := g.read(ctx, func(tx *sql.Tx) error {
		for i, p := range picks {
			asked[i] = questionSum{ID: p.ID, Void: p.Void}
			if q, ok := g.question(tx, p); ok {
				h := q.Base()
				asked[i].Chapter, asked[i].Type, asked[i].Difficulty = h.Category, h.Type, h.Difficulty
			}
		}
		rows, err := tx.QueryContext(ctx, `SELECT points, count(*) FROM runs WHERE kind = 'day' AND day = ?
			AND finished_at IS NOT NULL AND `+othersSee("runs")+` GROUP BY points ORDER BY points`, day)
		if err != nil {
			return err
		}
		for rows.Next() {
			var p [2]int
			if err := rows.Scan(&p[0], &p[1]); err != nil {
				rows.Close()
				return err
			}
			points, players = append(points, p), players+p[1]
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		rows, err = tx.QueryContext(ctx, `SELECT a.n, count(*), sum(a.is_right), count(a.given),
				coalesce(sum(a.ms) FILTER (WHERE a.given IS NOT NULL), 0)
			FROM runs r CROSS JOIN answers a ON a.run_id = r.id
			WHERE r.kind = 'day' AND r.day = ? AND `+othersSee("r")+` GROUP BY a.n`, day)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var n int
			var q questionSum
			if err := rows.Scan(&n, &q.Asked, &q.Right, &q.Answered, &q.Ms); err != nil {
				return err
			}
			if n >= 0 && n < len(asked) {
				asked[n].Asked, asked[n].Right, asked[n].Answered, asked[n].Ms = q.Asked, q.Right, q.Answered, q.Ms
			}
		}
		return rows.Err()
	})
	if err != nil {
		return err
	}
	p, _ := json.Marshal(points)
	q, _ := json.Marshal(asked)
	return g.DB.Tx(ctx, func(tx *sql.Tx) error {
		_, err := tx.Exec(`INSERT OR IGNORE INTO day_sums (day, players, points, questions) VALUES (?, ?, ?, ?)`,
			day, players, string(p), string(q))
		return err
	})
}

// sumsOf reads only the issues the player can compare. A new player shouldn't have to read years of everyone's
// scores. Start at the player's runs (runs_one_a_day), then look up each day by its key.
func (g *Game) sumsOf(ctx context.Context, db querier, userID int64, from, to string) (map[string]*daySum, error) {
	rows, err := db.QueryContext(ctx, `SELECT d.day, d.players, d.points, d.questions
		FROM runs r CROSS JOIN day_sums d ON d.day = r.day
		WHERE r.user_id = ? AND r.kind = 'day' AND NOT r.pencil AND r.day >= ? AND r.day <= ? AND d.players >= ?`,
		userID, from, to, g.crowdFrom(DayCrowdFrom))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]*daySum{}
	for rows.Next() {
		var day, points, asked string
		d := &daySum{}
		if err := rows.Scan(&day, &d.players, &points, &asked); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(points), &d.points); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(asked), &d.asked); err != nil {
			return nil, err
		}
		out[day] = d
	}
	return out, rows.Err()
}
