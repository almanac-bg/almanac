package server

import (
	"fmt"
	"testing"
	"time"
)

// At 08:00 Bo isn't called to a duel he played at night. Ana hears the result only if she hasn't
// looked at Приятели since he played it back.
func TestNightDuelPlayedBeforeMorning(t *testing.T) {
	t.Run("result seen", func(t *testing.T) { nightDuel(t, true) })
	t.Run("result still news", func(t *testing.T) { nightDuel(t, false) })
}

func nightDuel(t *testing.T, seen bool) {
	s, g, fake, subscribe := pushWorld(t)
	ana, anaID := g.guest()
	bo, boID := g.guest()
	subscribe(ana, "/ana")
	subscribe(bo, "/bo")
	if _, err := g.db.Write.Exec(`INSERT INTO friends (user_id, friend_id, since, asked) VALUES (?1, ?2, 0, 1), (?2, ?1, 0, 0)`,
		anaID, boID); err != nil {
		t.Fatal(err)
	}
	clock := time.Date(2030, 1, 7, 23, 0, 0, 0, bulgaria())
	s.game.Now = func() time.Time { return clock }
	_, out := ana.call("POST", "/api/duels", map[string]any{"friend": boID})
	duel := out["duel"].(map[string]any)
	playRun(ana, map[string]any{"id": duel["runId"]})
	look := func() {
		t.Helper()
		if status, out := ana.call("POST", "/api/friends/seen", map[string]any{}); status != 200 {
			t.Fatalf("opening Приятели: %d %v", status, out)
		}
	}
	look() // Ana sees the duel waiting for Bo.
	clock = clock.Add(time.Minute)
	_, out = bo.call("POST", fmt.Sprintf("/api/duels/%v/play", duel["id"]), map[string]any{})
	playRun(bo, map[string]any{"id": out["duel"].(map[string]any)["runId"]})
	want := 1
	if seen {
		clock = clock.Add(time.Minute)
		look()
		want = 0
	}
	clock = time.Date(2030, 1, 8, 8, 0, 0, 0, bulgaria())
	s.sendQueued(t.Context())
	if n := fake.count("/ana"); n != want {
		t.Errorf("result pushes at 08:00: %d, want %d", n, want)
	}
	if n := fake.count("/bo"); n != 0 {
		t.Fatalf("called at 08:00 to a duel played at night: %d pushes", n)
	}
}

// A friend request made at night and called off before the morning isn't told of.
func TestNightRequestCalledOff(t *testing.T) {
	s, g, fake, subscribe := pushWorld(t)
	ana, _ := g.guest()
	bo, _ := g.guest()
	subscribe(bo, "/bo")
	played(ana)
	clock := time.Date(2030, 1, 7, 23, 0, 0, 0, bulgaria())
	s.game.Now = func() time.Time { return clock }
	if st, out := ana.call("POST", "/api/friends/requests", map[string]any{"to": "@" + tagOf(bo)}); st != 200 {
		t.Fatal(st, out)
	}
	_, out := ana.call("GET", "/api/friends", nil)
	id := out["requests"].(map[string]any)["out"].([]any)[0].(map[string]any)["id"]
	if st, out := ana.call("DELETE", fmt.Sprintf("/api/friends/requests/%v", id), nil); st != 200 {
		t.Fatal(st, out)
	}
	clock = time.Date(2030, 1, 8, 8, 0, 0, 0, bulgaria())
	s.sendQueued(t.Context())
	if n := fake.count("/bo"); n != 0 {
		t.Fatalf("told at 08:00 of a request called off: %d pushes", n)
	}
}

// Neither another player's pending request nor one by a link makes a withdrawn one current again.
func TestNightRequestCalledOffWhileAnotherWaits(t *testing.T) {
	s, g, fake, subscribe := pushWorld(t)
	a, aID := g.guest()
	b, bID := g.guest()
	c, _ := g.guest()
	subscribe(b, "/device")
	played(a)
	played(c)
	clock := time.Date(2030, 1, 7, 23, 0, 0, 0, bulgaria())
	s.game.Now = func() time.Time { return clock }
	for _, p := range []*player{a, c} {
		if st, out := p.call("POST", "/api/friends/requests", map[string]any{"to": "@" + tagOf(b)}); st != 200 {
			t.Fatal(st, out)
		}
	}
	_, out := a.call("GET", "/api/friends", nil)
	id := out["requests"].(map[string]any)["out"].([]any)[0].(map[string]any)["id"]
	if st, out := a.call("DELETE", fmt.Sprintf("/api/friends/requests/%v", id), nil); st != 200 {
		t.Fatal(st, out)
	}
	// A request by a link from the same sender, kept apart. Its push is capped (one a day from this sender).
	if _, err := g.db.Write.Exec(`INSERT INTO friend_requests (from_id, to_id, at, via_issue) VALUES (?, ?, ?, 1)`,
		aID, bID, clock.UnixMilli()); err != nil {
		t.Fatal(err)
	}
	clock = time.Date(2030, 1, 8, 8, 0, 0, 0, bulgaria())
	s.sendQueued(t.Context())
	if n := fake.count("/device"); n != 1 {
		t.Fatalf("%d pushes, want only the other player's", n)
	}
}
