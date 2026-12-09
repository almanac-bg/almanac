package play

import (
	"context"
	"database/sql"
	"slices"
	"strconv"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// The seal (DECISIONS.md, „The Алманах“): a player's seal in a chapter is a teacher's grade, by how much of it their
// book holds in ink (ink.go): Среден 3 at 5 facts, Добър 4 at 20, Много добър 5 at 50, Отличен 6 at 150, the
// highest; none under 5. The grades are the only levels, titles and unlocks the game has. In code a chapter's grade is
// its rank, and its level counts from 1 (Среден) to 4 (Отличен); the grade a player reads is the level and 2.
//
// A rank is kept, never worked out on view (ranks): it's counted as a day's issue is finished (afterRun: only the
// issue writes ink), and it never falls, whatever the bank does to the facts under it later. With it is kept the
// chapter's ink as counted; a player is shown the way from one grade's ink to the next's (ChapterRank: From, NextAt).
// There's no check of guessing: a tapper climbs as slowly as their ink does.
//
// A grade risen is told once, with the game's news (NewsOf: Rose), several at once as one, the first too.
// A grade's reward is the grade itself: it unlocks nothing (a face is anyone's: progress.go, SetFace), and it is
// never on the face: a player's grades are shown on their profile and in their Алманах.

// Rank is a step of the ladder: its name, and the ink it starts at.
type Rank struct {
	Name string `json:"name"`
	From int    `json:"from"`
}

// Ranks are the ladder's steps, level 1 to 4: the grades Среден 3 to Отличен 6.
var Ranks = []Rank{{"Среден", 5}, {"Добър", 20}, {"Много добър", 50}, {"Отличен", 150}}

// RankAt is the level a chapter's ink makes: 0 none, 1 Среден … 4 Отличен.
func RankAt(ink int) int {
	level := 0
	for i, r := range Ranks {
		if ink >= r.From {
			level = i + 1
		}
	}
	return level
}

// RankFrom is the ink a level starts at; 0 for none, and past the highest.
func RankFrom(level int) int {
	if level <= 0 || level > len(Ranks) {
		return 0
	}
	return Ranks[level-1].From
}

// RankName is a level's grade as it's read: „Много добър 5“; "" for none, and past the highest.
func RankName(level int) string {
	if level <= 0 || level > len(Ranks) {
		return ""
	}
	return Ranks[level-1].Name + "\u00a0" + strconv.Itoa(level+2)
}

// ChapterRank is a player's grade in a chapter, as kept: its level and name, the ink it starts at (From), the
// chapter's ink as counted then, and the next grade and the ink it starts at (none past Отличен): the way from From
// to NextAt is the bar beside a seal (web/src/ui.ts, standing).
type ChapterRank struct {
	Chapter string `json:"chapter"`
	Level   int    `json:"level"`
	Name    string `json:"name"`
	From    int    `json:"from"`
	Ink     int    `json:"ink"`
	Next    string `json:"next"`
	NextAt  int    `json:"nextAt"`
}

func chapterRank(chapter string, k keptRank) ChapterRank {
	return ChapterRank{Chapter: chapter, Level: k.level, Name: RankName(k.level), From: RankFrom(k.level),
		Ink: k.ink, Next: RankName(k.level + 1), NextAt: RankFrom(k.level + 1)}
}

// rightChance is the chance a guess at a question of each kind is right: one of four options; one of two; an order of
// four, one of 24; four pairs, one of 24; a split of four or five, about one of 16; a number typed blind, next to
// none. How hard a question is (countHardness, Calibrate) and how well a player knows a chapter (ability.learn) count
// the guesses so.
var rightChance = map[string]float64{"choice": 0.25, "clues": 0.25, "truefalse": 0.5, "order": 1.0 / 24,
	"match": 1.0 / 24, "split": 1.0 / 16, "number": 0.02}

// keptRank is a chapter's rank as the ranks table keeps it.
type keptRank struct {
	level, ink, told int
}

// ranksOf reads a player's kept ranks, by chapter.
func ranksOf(ctx context.Context, db querier, userID int64) (map[string]keptRank, error) {
	rows, err := db.QueryContext(ctx, `SELECT chapter, level, ink, told FROM ranks WHERE user_id = ?`,
		userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]keptRank{}
	for rows.Next() {
		var c string
		var k keptRank
		if err := rows.Scan(&c, &k.level, &k.ink, &k.told); err != nil {
			return nil, err
		}
		out[c] = k
	}
	return out, rows.Err()
}

// countRanks counts a player's ranks again from their book's ink, as a day's issue finishes (afterRun): each chapter
// of the bank's at the rank its ink makes (the ink of games that can't be played on now: an issue still being played,
// yesterday's finished after midnight or one brought by a merge, counts when it finishes, or once its day is over if
// it's left: writtenIn), never lower than it was. A rank risen waits to be told (told below level).
func (g *Game) countRanks(ctx context.Context, userID int64) error {
	return countRanksIn(ctx, g.DB.Read, g.DB.Write, g.Bank(), userID, g.Now())
}

// execer is what writes: the database, or a transaction.
type execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

// countRanksIn is countRanks, read by r and written by w (a transaction, both, where the book was just written again
// in it: rewriteBook), by bank b, at the time now (what counts: writtenIn).
func countRanksIn(ctx context.Context, r querier, w execer, b *bank.Bank, userID int64, now time.Time) error {
	ink, err := inkIn(ctx, r, b, userID, now)
	if err != nil {
		return err
	}
	kept, err := ranksOf(ctx, r, userID)
	if err != nil {
		return err
	}
	for _, c := range b.Categories {
		n := ink[c.ID]
		level := RankAt(n)
		was, ok := kept[c.ID]
		level = max(level, was.level)
		if level == 0 {
			continue
		}
		told := 0 // a chapter's first rank waits to be told; a rank kept already keeps what was told of it
		if ok && level == was.level && n == was.ink {
			continue
		}
		if _, err := w.ExecContext(ctx, `INSERT INTO ranks (user_id, chapter, level, ink, told)
			VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (user_id, chapter) DO UPDATE SET
				level = max(ranks.level, excluded.level), ink = excluded.ink`,
			userID, c.ID, level, n, told); err != nil {
			return err
		}
	}
	return nil
}

// RanksOf are a player's ranks, as kept, by the bank's chapters (those with none at level 0).
func (g *Game) RanksOf(ctx context.Context, userID int64) ([]ChapterRank, error) {
	kept, err := ranksOf(ctx, g.DB.Read, userID)
	if err != nil {
		return nil, err
	}
	ranks := []ChapterRank{}
	for _, c := range g.Bank().Categories {
		ranks = append(ranks, chapterRank(c.ID, kept[c.ID]))
	}
	return ranks, nil
}

// Rose is the ranks risen since the player was last told, told once as one (News.Rose): each chapter's from and to,
// and whether the player's best rank rose with them (Best: the one big moment).
type Rose struct {
	Ranks []RankUp `json:"ranks"`
	Best  bool     `json:"best,omitempty"`
}

// RankUp is a chapter's rank risen: from the level last told (0: none) to the level now, and the ink it was counted
// from (the best rank's line says it: „40 факта от История са с мастило“).
type RankUp struct {
	Chapter string `json:"chapter"`
	From    int    `json:"from"`
	To      int    `json:"to"`
	Name    string `json:"name"`
	Ink     int    `json:"ink"`
}

// roseOf tells the grades risen since last told, and marks them told: nil if none.
func roseOf(tx *sql.Tx, userID int64) (*Rose, error) {
	rows, err := tx.Query(`SELECT chapter, level, told, ink FROM ranks WHERE user_id = ?`, userID)
	if err != nil {
		return nil, err
	}
	var r Rose
	before, after := 0, 0
	for rows.Next() {
		var chapter string
		var level, told, ink int
		if err := rows.Scan(&chapter, &level, &told, &ink); err != nil {
			rows.Close()
			return nil, err
		}
		before, after = max(before, min(told, level)), max(after, level)
		if level > told {
			r.Ranks = append(r.Ranks, RankUp{Chapter: chapter, From: told, To: level, Name: RankName(level), Ink: ink})
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`UPDATE ranks SET told = level WHERE user_id = ? AND told < level`, userID); err != nil {
		return nil, err
	}
	if len(r.Ranks) == 0 {
		return nil, nil
	}
	slices.SortFunc(r.Ranks, func(a, b RankUp) int { return b.To - a.To })
	r.Best = after > before
	return &r, nil
}

// Step is the chapter nearest its next grade, as the reminder says it („История: още 2 до „Добър 4““): the chapter,
// the ink it still needs (Left), the rank's name (Next), and the rank it has (Level, 0 before any).
type Step struct {
	Chapter string
	Left    int
	Next    string
	Level   int
}

// StepOf is a player's chapter nearest its next rank, by the ink their ranks are counted from (inkIn, now: an issue
// still being played isn't in it yet, as it isn't in the ranks) and their ranks as kept (the fewest ink still needed;
// the bank's order on a tie); nil before any ink. The reminders' last word names it.
func (g *Game) StepOf(ctx context.Context, userID int64) (*Step, error) {
	ink, err := inkIn(ctx, g.DB.Read, g.Bank(), userID, g.Now())
	if err != nil {
		return nil, err
	}
	kept, err := ranksOf(ctx, g.DB.Read, userID)
	if err != nil {
		return nil, err
	}
	var best *Step
	for _, c := range g.Bank().Categories {
		n := ink[c.ID]
		if n == 0 {
			continue
		}
		level := max(RankAt(n), kept[c.ID].level)
		if level >= len(Ranks) {
			continue // Отличен: nothing higher
		}
		left := RankFrom(level+1) - n
		if left <= 0 {
			left = 1 // the next rank, held for a day's count
		}
		if best == nil || left < best.Left {
			best = &Step{Chapter: c.ID, Left: left, Next: RankName(level + 1), Level: level}
		}
	}
	return best, nil
}
