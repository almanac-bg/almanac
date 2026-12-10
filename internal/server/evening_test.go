package server

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/play"
)

// An evening over HTTP: a visitor sees when it is; a seat is for one who has played the day; two seated at 21:00 go
// straight to the final; an answer is taken, the outcome shows once the clock and its grace are past, the places are
// kept, a visitor sees no names, and the next day's Днес says the player's place.
func TestEveningOverHTTP(t *testing.T) {
	g := start(t)
	noon := time.Date(2026, 12, 10, 12, 0, 0, 0, play.Bulgaria)
	clock := &testClock{t: noon}
	g.srv.game.Now = clock.now
	at := func(h, m, s int) { clock.set(time.Date(2026, 12, 10, h, m, s, 0, play.Bulgaria)) }

	visitor := g.player()
	status, out := visitor.call("GET", "/api/evening", nil)
	starts := time.Date(2026, 12, 10, 21, 0, 0, 0, play.Bulgaria).UnixMilli()
	if status != 200 || int64(out["starts"].(float64)) != starts || out["played"] != false {
		t.Fatalf("a visitor's look: %d %v", status, out)
	}
	ana, bo := playedDay(g), playedDay(g)
	idle, _ := g.guest()
	if status, out := ana.call("POST", "/api/evening/seat", nil); status != 409 || out["error"] != "evening_closed" {
		t.Fatalf("a seat at noon: %d %v", status, out)
	}
	at(20, 51, 0)
	if status, out := idle.call("POST", "/api/evening/seat", nil); status != 409 || out["error"] != "day_first" {
		t.Fatalf("a seat without the day: %d %v", status, out)
	}
	for _, p := range []*player{ana, bo} {
		if status, out := p.call("POST", "/api/evening/seat", nil); status != 200 || out["me"].(map[string]any)["seat"] != true {
			t.Fatalf("a seat: %d %v", status, out)
		}
	}
	if _, day := ana.call("GET", "/api/day", nil); int64(day["evening"].(map[string]any)["starts"].(float64)) != starts {
		t.Fatalf("Днес's evening: %v", day["evening"])
	}

	at(21, 0, 2)
	_, out = ana.call("GET", "/api/evening", nil)
	q, _ := out["q"].(map[string]any)
	if q == nil || q["round"].(float64) != 0 || q["right"] != nil || out["dealt"] != true {
		t.Fatalf("the final's first question: %v", out)
	}
	var raw string
	if err := g.db.Read.QueryRow(`SELECT deck FROM evenings`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var deck []struct{ Right int }
	if err := json.Unmarshal([]byte(raw), &deck); err != nil {
		t.Fatal(err)
	}
	if status, out := ana.call("POST", "/api/evening/answer", map[string]any{"n": 0, "pick": deck[0].Right, "at": 1500}); status != 200 {
		t.Fatalf("an answer: %d %v", status, out)
	}
	if status, out := idle.call("POST", "/api/evening/answer", map[string]any{"n": 0, "pick": 0, "at": 1500}); status != 409 ||
		out["error"] != "evening_out" {
		t.Fatalf("an answer from outside the hall: %d %v", status, out)
	}

	at(21, 0, 18)
	_, out = ana.call("GET", "/api/evening", nil)
	me := out["me"].(map[string]any)
	if out["ended"].(float64) != 1 || me["place"].(float64) != 1 || me["right"] != true || len(out["winners"].([]any)) != 1 {
		t.Fatalf("the end, for the winner: %v", out)
	}
	if _, out := bo.call("GET", "/api/evening", nil); out["me"].(map[string]any)["place"].(float64) != 2 {
		t.Fatalf("the end, for the other: %v", out["me"])
	}
	_, out = visitor.call("GET", "/api/evening", nil)
	for _, w := range out["two"].([]any) {
		if name := w.(map[string]any)["name"]; name != "" && name != nil {
			t.Errorf("a visitor sees a name: %v", name)
		}
	}

	clock.set(noon.AddDate(0, 0, 1))
	_, day := bo.call("GET", "/api/day", nil)
	last, _ := day["evening"].(map[string]any)["last"].(map[string]any)
	if last == nil || last["place"].(float64) != 2 || last["of"].(float64) != 2 {
		t.Fatalf("the next day's line: %v", day["evening"])
	}
}

// set puts the clock at t.
func (c *testClock) set(t time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = t
}
