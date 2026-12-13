package play

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/almanac-bg/almanac/internal/store"
)

// Told once: what Днес tells a player a single time is kept on the server, so that it's told once wherever they look
// (another phone, a private window), not once on each device.
//
//   - A game's news belongs to that game (NewsOf): its result tells it as it ends. A game that ended without its result
//     on screen (the day's last question let run out with the tab in the background, or a game left at its last
//     question) has its news told on Днес instead, once (Untold), and not after some later game.

// UntoldWithin is how long a game's untold news waits for Днес: older, it's let go (what it brought is the player's
// all the same).
const UntoldWithin = 3 * 24 * time.Hour

// Untold is the latest game the player finished whose news hasn't been told (0 for none): Днес tells it (NewsOf
// with it marks it, and every game before it, as told).
func (g *Game) Untold(ctx context.Context, userID int64) (int64, error) {
	var id int64
	err := g.DB.Read.QueryRowContext(ctx, `SELECT id FROM runs WHERE user_id = ? AND NOT told AND finished_at >= ?
		ORDER BY finished_at DESC LIMIT 1`, userID, store.Ms(g.Now().Add(-UntoldWithin))).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return id, err
}
