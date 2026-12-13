package play

import (
	"context"
)

// Stats is how a player stands, as Профил shows them their own: their avatar, each chapter's ink (rank.go: Профил's seals). No
// lifetime totals, and no list of past games: a
// game isn't gone over after its day (DECISIONS.md, „The direction“ and „Removed to keep the game simple“).
type Stats struct {
	Avatar string `json:"avatar"` // a shape (Look)
	// Ink is each chapter's ink as the book has it now, the number its Алманах card shows (InkOf: an issue still being
	// played in it too, which the ranks count as it finishes): Профил's seals say it beside each rank.
	Ink map[string]int `json:"ink,omitempty"`
}

// StatsOf reads a player's stats.
func (g *Game) StatsOf(ctx context.Context, userID int64) (Stats, error) {
	var s Stats
	look, err := g.LookOf(ctx, userID)
	if err != nil {
		return s, err
	}
	s.Avatar = look.Avatar
	s.Ink, err = g.InkOf(ctx, userID)
	return s, err
}
