package server

import (
	"net/http"
	"testing"

	"github.com/almanac-bg/almanac/internal/bank"
)

// Повторение over HTTP: none before the day's ten are played; then Днес says how many facts in pencil come back, and
// POST /api/recall deals them, once a day (begun, Днес says none, and asked again it goes on with the same).
func TestRecallOverHTTP(t *testing.T) {
	g := start(t)
	ana := g.player()
	_, a := ana.call("POST", "/api/guest", map[string]any{})
	id := a["user"].(map[string]any)["id"]
	// A fact in pencil met long ago, of a question the game deals.
	var q string
	for _, x := range g.srv.game.Bank().Live("", "choice") {
		if bank.Playable(x) && x.Extra().Fact != "" {
			q = x.Base().ID
			break
		}
	}
	if _, err := g.db.Write.Exec(`INSERT INTO facts (user_id, question_id, ink, at, run_id) VALUES (?, ?, 0, 0, NULL)`,
		id, q); err != nil {
		t.Fatal(err)
	}
	if status, e := ana.call("POST", "/api/recall", map[string]any{}); status != http.StatusConflict || e["error"] != "no_recall" {
		t.Fatalf("a recall before the day's ten: %d %v", status, e)
	}
	if _, d := ana.call("GET", "/api/day", nil); d["recall"] != nil {
		t.Fatalf("Днес before the ten says %v back", d["recall"])
	}
	// The day's ten played.
	if _, err := g.db.Write.Exec(`INSERT INTO runs (user_id, kind, day, questions, started_at, finished_at)
		VALUES (?, 'day', ?, '[]', 1, 1)`, id, g.srv.game.Today()); err != nil {
		t.Fatal(err)
	}
	if _, d := ana.call("GET", "/api/day", nil); d["recall"] != float64(1) {
		t.Fatalf("Днес after the ten says %v back", d["recall"])
	}
	status, s := ana.call("POST", "/api/recall", map[string]any{})
	if status != http.StatusOK || s["kind"] != "recall" || s["total"] != float64(1) {
		t.Fatalf("the recall: %d %v", status, s)
	}
	if _, d := ana.call("GET", "/api/day", nil); d["recall"] != float64(0) {
		t.Fatalf("Днес with the recall begun says %v back", d["recall"])
	}
	if _, again := ana.call("POST", "/api/recall", map[string]any{}); again["id"] != s["id"] {
		t.Fatalf("asked again: %v, not %v", again["id"], s["id"])
	}
}
