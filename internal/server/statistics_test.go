package server

import (
	"image/png"
	"strings"
	"testing"

	"github.com/almanac-bg/almanac/internal/card"
	"github.com/almanac-bg/almanac/internal/play"
)

// Use the original counts for the picture. A share rounded once already can tip the result up a point.
func TestRareCardPercent(t *testing.T) {
	g := start(t)
	for _, v := range []struct{ right, players, want int }{{1, 200, 0}, {1, 100, 1}, {7, 120, 6}, {9, 86, 10}} {
		f := play.Rare{Right: v.right, Players: v.players}
		c, ok := g.srv.statCard("rare", play.Statistics{Issues: 1, Rare: []play.Rare{f}})
		if !ok || c.Knew != v.want {
			t.Errorf("%d of %d: %d, want %d", v.right, v.players, c.Knew, v.want)
		}
	}
}

// A player's statistics are their own: nobody signed out has any, a period there isn't is refused, and what they share
// is a picture, drawn for them alone and kept nowhere, with nothing on it before there's an issue to show.
func TestStatisticsAndTheirCards(t *testing.T) {
	g := start(t)
	if status, out := g.player().call("GET", "/api/me/statistics", nil); status != 401 || out["error"] != "signed_out" {
		t.Fatalf("signed out: %d %v", status, out)
	}
	p, _ := g.guest()
	if status, out := p.call("GET", "/api/me/statistics", nil); status != 200 || out["issues"] != 0.0 {
		t.Fatalf("before the first issue: %d %v", status, out)
	}
	for _, bad := range []string{"1999-13", "all", "2027-1"} {
		if status, out := p.call("GET", "/api/me/statistics?period="+bad, nil); status != 400 || out["error"] != "no_period" {
			t.Errorf("period %q: %d %v", bad, status, out)
		}
	}
	if status, _, _ := p.get("/api/me/statistics/card?kind=rose", browserUA); status != 404 {
		t.Errorf("a card of nothing: %d", status)
	}

	_, run := p.call("POST", "/api/day", map[string]any{})
	playRun(p, run)
	if _, out := p.call("GET", "/api/me/statistics", nil); out["issues"] != 1.0 || out["asked"] != float64(play.Length) {
		t.Fatalf("after an issue: %v", out)
	}
	month := g.srv.game.Today()[:7]
	for _, query := range []string{"kind=days", "kind=days&story=1", "kind=days&name=1", "kind=days&period=" + month} {
		status, head, body := p.get("/api/me/statistics/card?"+query, browserUA)
		if status != 200 || head.Get("Content-Type") != "image/png" || head.Get("Cache-Control") != "private, no-store" {
			t.Fatalf("%s: %d %v", query, status, head)
		}
		if head.Get("X-Almanac-Name") != "" {
			t.Errorf("unexpected missing name for %s", query)
		}
		img, err := png.Decode(strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		want := card.SquareSide
		if strings.Contains(query, "story") {
			want = card.StoryHeight
		}
		if img.Bounds().Dy() != want {
			t.Errorf("%s is %v", query, img.Bounds())
		}
	}
	// A letter allowed in a player name, but missing from the typeface. Still show the picture and explain why it is anonymous.
	if status, _ := p.call("PATCH", "/api/me", map[string]any{"name": "Ĝarden"}); status != 200 {
		t.Fatalf("name change: %d", status)
	}
	if status, head, _ := p.get("/api/me/statistics/card?kind=days&name=1", browserUA); status != 200 || head.Get("X-Almanac-Name") != "omitted" {
		t.Errorf("card with a missing letter: %d %v", status, head)
	}
	for _, kind := range []string{"", "salary", "rose", "animal", "points", "rare"} {
		if status, _, _ := p.get("/api/me/statistics/card?kind="+kind, browserUA); status != 404 {
			t.Errorf("kind %q after one issue: %d", kind, status)
		}
	}
	if status, _, _ := p.get("/stats", browserUA); status != 200 {
		t.Errorf("the page: %d", status)
	}
}
