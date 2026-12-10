package server

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/almanac-bg/almanac/internal/play"
)

// The words of the push when a friend has played a duel back: won, lost or a draw, with the score, the player's own
// first; what broke a tie; and, the result unread, only that it was played.
func TestDuelPlayedWords(t *testing.T) {
	side := func(n int) *play.DuelSide { return &play.DuelSide{Rights: n, Done: true} }
	for _, c := range []struct {
		name        string
		v           play.DuelView
		title, body string
	}{
		{"Мария", play.DuelView{State: play.DuelWon, You: side(7), Opponent: side(5)},
			"Победа в дуела с Мария: 7:5", "Мария изигра дуела ви. Въпросите са в Приятели."},
		{"Мария", play.DuelView{State: play.DuelLost, You: side(5), Opponent: side(7)},
			"Загуба в дуела с Мария: 5:7", "Мария изигра дуела ви. Въпросите са в Приятели."},
		{"Мария", play.DuelView{State: play.DuelDraw, You: side(6), Opponent: side(6)},
			"Равенство в дуела с Мария: 6:6", "Мария изигра дуела ви. Въпросите са в Приятели."},
		{"Мария", play.DuelView{State: play.DuelLost, You: side(6), Opponent: side(6), TieBy: play.TieNumber},
			"Загуба в дуела с Мария: 6:6", "Равен брой верни · реши по-близкото число."},
		{"Стефан", play.DuelView{State: play.DuelWon, You: side(8), Opponent: side(3)},
			"Победа в дуела със Стефан: 8:3", "Стефан изигра дуела ви. Въпросите са в Приятели."},
		{"Мария", play.DuelView{}, "Мария изигра дуела ви", "Виж как завърши."},
	} {
		if title, body := duelPlayedWords(c.name, c.v); title != c.title || body != c.body {
			t.Errorf("%s %+v: %q / %q, want %q / %q", c.name, c.v, title, body, c.title, c.body)
		}
	}
}

// A duel with a friend over HTTP: started, played as any run, sent (the friend told by a push and a dot in
// Приятели), played back (the first told the result); only theirs to see and play.
func TestADuelOverHTTP(t *testing.T) {
	s, g, fake, subscribe := pushWorld(t)
	ana, anaID := g.guest()
	bo, boID := g.guest()
	cy, _ := g.guest()
	subscribe(ana, "/ana")
	subscribe(bo, "/bo")
	pushes := func(path string, want int) {
		t.Helper()
		s.sendQueued(t.Context())
		if got := fake.count(path); got != want {
			t.Fatalf("%s: %d pushes, want %d", path, got, want)
		}
	}

	if status, out := ana.call("POST", "/api/duels", map[string]any{"friend": boID}); status != 404 ||
		out["error"] != "not_friends" {
		t.Fatalf("a duel with someone not a friend: %d %v", status, out)
	}
	if status, _ := ana.call("POST", "/api/duels", map[string]any{}); status != 400 {
		t.Fatalf("a duel with nobody: %d", status)
	}
	if _, err := g.db.Write.Exec(`INSERT INTO friends (user_id, friend_id, since, asked) VALUES (?1, ?2, 0, 1), (?2, ?1, 0, 0)`,
		anaID, boID); err != nil {
		t.Fatal(err)
	}
	status, out := ana.call("POST", "/api/duels", map[string]any{"friend": boID})
	duel, _ := out["duel"].(map[string]any)
	if status != 200 || duel["state"] != "yours" || duel["runId"] == nil {
		t.Fatalf("Ana's duel: %d %v", status, out)
	}
	id := int64(duel["id"].(float64))
	pushes("/bo", 0) // not sent before Ana has played it
	playRun(ana, map[string]any{"id": duel["runId"]})
	pushes("/bo", 1)

	// Bo hears of it: a dot in Приятели, the duel his to play.
	if _, w := bo.call("GET", "/api/friends/news", nil); w["news"] != true {
		t.Fatalf("news for Bo: %v", w)
	}
	// He opens Приятели: the dot goes, and the duel stays his to play.
	if status, out := bo.call("POST", "/api/friends/seen", map[string]any{}); status != 200 {
		t.Fatalf("Bo opens Приятели: %d %v", status, out)
	}
	if _, w := bo.call("GET", "/api/friends/news", nil); w["news"] != false {
		t.Fatalf("news for Bo once he's looked: %v", w)
	}
	if _, list := bo.call("GET", "/api/duels", nil); len(list["yours"].([]any)) != 1 {
		t.Fatalf("Bo's duels: %v", list)
	}
	if _, list := ana.call("GET", "/api/duels", nil); len(list["theirs"].([]any)) != 1 {
		t.Fatalf("Ana's duels: %v", list)
	}

	// Signed out, its link asks to sign in; one that isn't there is said so, and its page is a 404.
	outside := g.player()
	if status, out := outside.call("GET", fmt.Sprintf("/api/duels/%d", id), nil); status != 401 || out["error"] != "signed_out" {
		t.Errorf("a duel there, signed out: %d %v", status, out)
	}
	if status, out := outside.call("GET", fmt.Sprintf("/api/duels/%d", id+1000), nil); status != 404 || out["error"] != "duel_gone" {
		t.Errorf("a duel not there, signed out: %d %v", status, out)
	}
	// Signed in (a guest too): a duel there but not theirs may be theirs in another profile; one not there is gone.
	guest := g.player()
	guest.call("POST", "/api/guest", map[string]any{})
	if status, out := guest.call("GET", fmt.Sprintf("/api/duels/%d", id), nil); status != 404 || out["error"] != "no_duel" {
		t.Errorf("another's duel: %d %v", status, out)
	}
	if status, out := guest.call("GET", fmt.Sprintf("/api/duels/%d", id+1000), nil); status != 404 || out["error"] != "duel_gone" {
		t.Errorf("a duel not there, signed in: %d %v", status, out)
	}
	for at, want := range map[string]int{fmt.Sprint(id): 200, fmt.Sprint(id + 1000): 404, "new": 404} {
		res, err := http.Get(g.url + "/duel/" + at)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != want {
			t.Errorf("/duel/%s: %d, want %d", at, res.StatusCode, want)
		}
	}
	// Nobody else plays it.
	if status, out := cy.call("POST", fmt.Sprintf("/api/duels/%d/play", id), map[string]any{}); status != 404 {
		t.Fatalf("Cy plays Ana's duel: %d %v", status, out)
	}

	status, out = bo.call("POST", fmt.Sprintf("/api/duels/%d/play", id), map[string]any{})
	duel, _ = out["duel"].(map[string]any)
	if status != 200 || duel["runId"] == nil {
		t.Fatalf("Bo's side: %d %v", status, out)
	}
	playRun(bo, map[string]any{"id": duel["runId"]})
	pushes("/ana", 1)
	_, out = ana.call("GET", fmt.Sprintf("/api/duels/%d", id), nil)
	duel, _ = out["duel"].(map[string]any)
	if st := duel["state"]; (st != "won" && st != "lost" && st != "draw") || duel["record"] == nil {
		t.Fatalf("the result: %v", out)
	}
	// The push tells Ana the result and the score, hers first, as her card has them.
	v, err := s.game.DuelOf(t.Context(), anaID, id)
	if err != nil {
		t.Fatal(err)
	}
	you, them := duel["you"].(map[string]any), duel["opponent"].(map[string]any)
	word := map[any]string{"won": "Победа", "lost": "Загуба", "draw": "Равенство"}[duel["state"]]
	if title, _ := duelPlayedWords("Бо", v); title != fmt.Sprintf("%s в дуела с Бо: %v:%v", word, you["rights"], them["rights"]) {
		t.Fatalf("the push's title: %q (the duel: %v)", title, duel)
	}
	if status, out := bo.call("POST", fmt.Sprintf("/api/duels/%d/play", id), map[string]any{}); status != 410 {
		t.Fatalf("played again: %d %v", status, out)
	}
}
