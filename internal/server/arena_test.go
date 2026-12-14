package server

import (
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

// testClock is a clock a test moves (the game's: Game.Now).
type testClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *testClock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *testClock) wait(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = c.t.Add(d)
}

// profiled is a new player with a profile (an email), as the Арена takes only those; with their id.
func (g *game) profiled() (*player, int64) {
	p, id := g.guest()
	if _, err := g.db.Write.Exec(`UPDATE users SET email = ? WHERE id = ?`, fmt.Sprintf("arena-%d@example.com", id), id); err != nil {
		g.t.Fatal(err)
	}
	return p, id
}

// The Арена is for players with a profile: one signed out, or a guest of the day's issue, is sent from its page to
// sign in (and back after), and its API refuses them.
func TestArenaNeedsAProfile(t *testing.T) {
	g := start(t)
	g.srv.client = fstest.MapFS{"manifest.json": {Data: []byte(`{"arena.js": "assets/arena-J.js", "arena.css": "assets/arena-C.css"}`)}}
	visit := func(p *player) *http.Response {
		req, _ := http.NewRequest("GET", g.url+"/arena", nil)
		c := *p.client
		c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
		res, err := c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	guest, _ := g.guest()
	for name, p := range map[string]*player{"signed out": g.player(), "a guest": guest} {
		if res := visit(p); res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/signin?to=arena" ||
			res.Header.Get("Cache-Control") != private {
			t.Errorf("%s, the page: %d %v", name, res.StatusCode, res.Header)
		}
	}
	if status, out := guest.call("GET", "/api/arena", nil); status != 403 || out["error"] != "profile_needed" {
		t.Errorf("a guest, the front page: %d %v", status, out)
	}
	if status, out := guest.call("POST", "/api/arena/matches", map[string]any{}); status != 403 || out["error"] != "profile_needed" {
		t.Errorf("a guest, a match: %d %v", status, out)
	}
	p, _ := g.profiled()
	if res := visit(p); res.StatusCode != http.StatusOK {
		t.Errorf("with a profile, the page: %d", res.StatusCode)
	}
}

// The Арена's page is its own document: its style and script from the build (arena.css, arena.js), the first fonts
// asked for at once, in Bulgarian, private to the browser and kept from search engines; the app's router doesn't
// claim it. Until the build has its entry, the page says so.
func TestArenaPage(t *testing.T) {
	g := start(t)
	// as a player with a profile, whom it is for (TestArenaNeedsAProfile)
	get := func(path string) (*http.Response, string) {
		p, _ := g.profiled()
		res, err := p.client.Get(g.url + path)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		return res, string(body)
	}
	if isAppPath("/arena") {
		t.Fatal("the app's router claims /arena")
	}
	g.srv.client = fstest.MapFS{"manifest.json": {Data: []byte(`{"app.js": "assets/app-J.js", "app.css": "assets/app-C.css"}`)}}
	if _, body := get("/arena"); !strings.Contains(body, "Арената още не е готова.") || strings.Contains(body, "app-J.js") {
		t.Fatalf("without the Арена's entry:\n%s", body)
	}
	g = start(t)
	g.srv.client = fstest.MapFS{"manifest.json": {Data: []byte(`{"app.js": "assets/app-J.js", "app.css": "assets/app-C.css",
		"arena.js": "assets/arena-J.js", "arena.css": "assets/arena-C.css", "sofia-sans.woff2": "assets/sofia-sans-F.woff2"}`)}}
	for _, path := range []string{"/arena", "/arena/"} {
		res, body := get(path)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("%s: %d", path, res.StatusCode)
		}
		for _, want := range []string{
			`<html lang="bg">`, `<meta name="theme-color" content="#2340e6">`, `<title>Арена · Алманах</title>`,
			`width=device-width, initial-scale=1, viewport-fit=cover`,
			`<link rel="preload" href="/assets/sofia-sans-F.woff2" as="font" type="font/woff2" crossorigin>`,
			`<link rel="stylesheet" href="/assets/arena-C.css">`, `<script type="module" src="/assets/arena-J.js"></script>`,
			`<div id="app"></div>`,
		} {
			if !strings.Contains(body, want) {
				t.Errorf("%s has no %s", path, want)
			}
		}
		if strings.Contains(body, "app-J.js") || strings.Contains(body, "app-C.css") {
			t.Errorf("%s asks for the app's files", path)
		}
		h := res.Header
		if h.Get("Cache-Control") != private || h.Get("X-Robots-Tag") != "noindex" || h.Get("Content-Security-Policy") != csp ||
			!strings.Contains(h.Get("Link"), "</assets/arena-J.js>; rel=modulepreload") {
			t.Errorf("%s's headers: %v", path, h)
		}
	}
}

// A match over HTTP, as the page plays it: the front page, a match with the names the front page seated, a question,
// a joker, an answer, the reveal waited for, and leaving as a page that goes does (a beacon: no body, no type).
func TestArenaOverHTTP(t *testing.T) {
	g := start(t)
	clock := &testClock{t: time.Now()}
	g.srv.game.Now = clock.now
	p, _ := g.profiled()
	status, front := p.call("GET", "/api/arena?look=1", nil)
	me, _ := front["me"].(map[string]any)
	if status != 200 || me["place"] != nil || me["face"] != float64(0) || front["stats"] == nil || front["online"] != float64(0) {
		t.Fatalf("the front page: %d %v", status, front)
	}
	if status, out := g.player().call("GET", "/api/arena", nil); status != 401 {
		t.Fatalf("nobody's: %d %v", status, out)
	}
	status, m := p.call("POST", "/api/arena/matches", map[string]any{"seated": []string{"Енигма", "Никой", "Енигма"},
		"faces": []int{4242, 1, 2}})
	seats, _ := m["seats"].([]any)
	id, _ := m["id"].(string)
	if status != 200 || len(seats) != 2 || id == "" || m["seat"] != float64(1) || m["startsIn"] != float64(6000) ||
		m["alone"] != true || m["started"] != nil {
		t.Fatalf("a room: %d %v", status, m)
	}
	if first := seats[0].(map[string]any); first["name"] != "Енигма" || first["you"] != nil || first["seat"] != float64(0) ||
		first["face"] != float64(4242) || first["person"] != nil || first["at"] != float64(0) ||
		seats[1].(map[string]any)["you"] != true || seats[1].(map[string]any)["person"] != true ||
		seats[1].(map[string]any)["face"] != float64(0) {
		t.Fatalf("the seats: %v", seats)
	}
	base := "/api/arena/matches/" + id
	clock.wait(time.Second)
	if status, again := p.call("GET", base+"/room", nil); status != 200 || again["id"] != id || again["startsIn"] != float64(5000) {
		t.Fatalf("the room again: %d %v", status, again)
	}
	status, m = p.call("POST", base+"/start", map[string]any{})
	seats, _ = m["seats"].([]any)
	if status != 200 || m["started"] != true || len(seats) != 20 || m["startsIn"] != float64(0) {
		t.Fatalf("„Почни веднага“: %d %v", status, m)
	}
	for _, s := range seats {
		if _, ok := s.(map[string]any)["bot"]; ok {
			t.Fatalf("a seat says what it is: %v", s)
		}
	}
	status, next := p.call("POST", base+"/next", nil)
	q, _ := next["q"].(map[string]any)
	plans, _ := next["plans"].([]any)
	if status != 200 || q == nil || len(plans) != 19 || next["round"] != float64(0) || next["final"] != false ||
		next["startsIn"] != float64(0) || next["wait"] != nil || next["n"] != float64(1) {
		t.Fatalf("the first question: %d %v", status, next)
	}
	if _, has := plans[0].(map[string]any)["ok"]; has {
		t.Fatalf("a plan gives its answer away: %v", plans[0])
	}
	pick := 0
	if q["tf"] == false {
		status, out := p.call("POST", base+"/half", map[string]any{"n": 1})
		gone, _ := out["gone"].([]any)
		if status != 200 || len(gone) != 2 {
			t.Fatalf("50 на 50: %d %v", status, out)
		}
		for pick == int(gone[0].(float64)) || pick == int(gone[1].(float64)) {
			pick++
		}
		if status, again := p.call("POST", base+"/half", map[string]any{"n": 1}); status != 200 || fmt.Sprint(again["gone"]) != fmt.Sprint(gone) {
			t.Fatalf("50 на 50 asked again: %d %v", status, again)
		}
	}
	if status, out := p.call("POST", base+"/reveal", map[string]any{"n": 1}); status != 409 || out["error"] != "too_early" {
		t.Fatalf("a reveal at once: %d %v", status, out)
	}
	clock.wait(3 * time.Second)
	if status, out := p.call("GET", base+"/answered", nil); status != 200 || fmt.Sprint(out["gone"]) != "[]" ||
		out["seats"] == nil {
		t.Fatalf("answered: %d %v", status, out)
	}
	if status, out := p.call("POST", base+"/answer", map[string]any{"n": 1, "pick": pick, "at": 2.5}); status != 200 || len(out) != 0 {
		t.Fatalf("an answer: %d %v", status, out)
	}
	if _, out := p.call("GET", base+"/answered", nil); !slices.Contains(out["seats"].([]any), any(float64(1))) {
		t.Fatalf("answered, the player: %v", out)
	}
	if status, out := p.call("POST", base+"/answer", map[string]any{"n": 1, "pick": pick, "at": 2.6}); status != 200 {
		t.Fatalf("the same answer again (a retry): %d %v", status, out)
	}
	if status, out := p.call("POST", base+"/answer", map[string]any{"n": 1, "pick": 1 - pick%2, "at": 2.6}); status != 409 ||
		out["error"] != "answered" {
		t.Fatalf("another answer: %d %v", status, out)
	}
	clock.wait(12 * time.Second) // past the clock: one of the server's players guessing may answer as late as 14.6 s
	status, r := p.call("POST", base+"/reveal", map[string]any{"n": 1})
	picks, _ := r["picks"].([]any)
	if status != 200 || len(picks) != 20 || r["done"] != nil || r["cut"] != nil || r["point"] != nil {
		t.Fatalf("the reveal: %d %v", status, r)
	}
	if status, again := p.call("POST", base+"/reveal", map[string]any{"n": 1}); status != 200 || fmt.Sprint(again) != fmt.Sprint(r) {
		t.Fatalf("the reveal asked again: %d %v", status, again)
	}
	if status, out := p.call("POST", base+"/reveal", nil); status != 400 {
		t.Fatalf("a reveal naming no question: %d %v", status, out)
	}
	if status, out := p.call("POST", base+"/answer", map[string]any{"n": 2, "pick": 0}); status != 409 ||
		out["error"] != "not_now" {
		t.Fatalf("an answer to another question: %d %v", status, out)
	}
	if status, out := p.call("POST", base+"/finish", nil); status != 409 || out["error"] != "still_in" {
		t.Fatalf("finish while in: %d %v", status, out)
	}
	// Leaving as a beacon: a POST with no body and no type.
	req, _ := http.NewRequest("POST", g.url+base+"/leave", nil)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	res, err := p.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != 200 || !strings.Contains(string(body), `"place":20`) {
		t.Fatalf("left: %d %s", res.StatusCode, body)
	}
	if status, out := p.call("POST", base+"/next", nil); status != 410 || out["error"] != "match_over" {
		t.Fatalf("next after leaving: %d %v", status, out)
	}
	_, front = p.call("GET", "/api/arena", nil)
	me, _ = front["me"].(map[string]any)
	// the last place, new, against the simulated seats: about −100
	if note, _ := me["note"].(string); !strings.HasPrefix(note, "Напусна мача: 20‑о място, −") || me["games"] != float64(1) ||
		me["place"] != float64(1) || me["exp"].(float64) > 1450 || me["new"] != true {
		t.Fatalf("the front page after leaving: %v", me)
	}
	stats, _ := front["stats"].(map[string]any)
	if log, _ := stats["log"].([]any); len(log) != 1 || log[0].(map[string]any)["rank"] != float64(1) {
		t.Fatalf("the line: %v", stats["log"])
	}
	if status, b := p.call("GET", "/api/arena/board", nil); status != 200 || b["players"] != float64(1) ||
		len(b["top"].([]any)) != 1 || len(b["friends"].([]any)) != 1 {
		t.Fatalf("the board: %d %v", status, b)
	}
	if status, out := p.call("POST", "/api/arena/face", map[string]int{"face": 77}); status != 200 || out["face"] != float64(77) {
		t.Fatalf("another face: %d %v", status, out)
	}
	other, _ := g.profiled()
	if status, out := other.call("POST", "/api/arena/face", map[string]int{"face": 77}); status != 409 || out["error"] != "face_taken" {
		t.Fatalf("a face taken: %d %v", status, out)
	}
	if status, out := other.call("POST", base+"/next", nil); status != 404 || out["error"] != "no_match" {
		t.Fatalf("someone else's match: %d %v", status, out)
	}
}

// Two people in one room over HTTP: each sees the other, „Почни веднага“ is refused, and the first to ask for a
// question is told to wait for the other.
func TestArenaRoomOverHTTP(t *testing.T) {
	g := start(t)
	clock := &testClock{t: time.Now()}
	g.srv.game.Now = clock.now
	ana, _ := g.profiled()
	bo, _ := g.profiled()
	_, a := ana.call("POST", "/api/arena/matches", nil)
	_, b := bo.call("POST", "/api/arena/matches", map[string]any{"seated": []string{}})
	if a["alone"] != true || b["alone"] != false || b["seat"] == a["seat"] || b["startsIn"] != float64(30000) {
		t.Fatalf("two people: %v, %v", a, b)
	}
	baseA, baseB := "/api/arena/matches/"+a["id"].(string), "/api/arena/matches/"+b["id"].(string)
	if status, out := ana.call("POST", baseA+"/start", map[string]any{}); status != 409 || out["error"] != "not_alone" {
		t.Fatalf("„Почни веднага“ with another in: %d %v", status, out)
	}
	_, a = ana.call("GET", baseA+"/room", nil)
	if a["alone"] != false || len(a["seats"].([]any)) < 2 {
		t.Fatalf("Ана's room: %v", a)
	}
	clock.wait(30 * time.Second)
	if status, n := ana.call("POST", baseA+"/next", nil); status != 200 || n["wait"] != float64(250) || len(n) != 1 {
		t.Fatalf("Ана first: %d %v", status, n)
	}
	if status, n := bo.call("POST", baseB+"/next", nil); status != 200 || n["q"] == nil || n["startsIn"] != float64(700) {
		t.Fatalf("Бо then: %d %v", status, n)
	}
	// Ана goes on; Бо, two questions behind, is told so.
	for q := 1; q <= 2; q++ {
		clock.wait(17 * time.Second)
		if status, out := ana.call("POST", baseA+"/reveal", map[string]any{"n": q}); status != 200 {
			t.Fatalf("Ана's reveal %d: %d %v", q, status, out)
		}
		ana.call("POST", baseA+"/next", nil)
		clock.wait(6 * time.Second)
		if _, n := ana.call("POST", baseA+"/next", nil); n["n"] != float64(q+1) {
			t.Fatalf("Ана's next: %v", n)
		}
	}
	if status, out := bo.call("POST", baseB+"/reveal", map[string]any{"n": 1}); status != 409 || out["error"] != "behind" {
		t.Fatalf("Бо, behind: %d %v", status, out)
	}
	if status, out := bo.call("POST", baseB+"/leave", nil); status != 200 || out["done"] == nil {
		t.Fatalf("Бо leaves: %d %v", status, out)
	}
	if _, out := ana.call("GET", baseA+"/answered", nil); fmt.Sprint(out["gone"]) != fmt.Sprint([]any{b["seat"]}) {
		t.Fatalf("answered, Бо gone: %v", out)
	}
}

// Starting matches is limited by player, and by network and site: a person playing match after match is never
// stopped, a flood is.
func TestArenaStartsLimited(t *testing.T) {
	if testing.Short() {
		t.Skip("starts hundreds of matches")
	}
	g := start(t)
	var players []*player
	for range arenaStartsNet/arenaStartsPlayer + 1 {
		p, _ := g.profiled()
		players = append(players, p)
	}
	for i, p := range players[:len(players)-1] {
		for n := range arenaStartsPlayer {
			if status, out := p.call("POST", "/api/arena/matches", nil); status != 200 {
				t.Fatalf("player %d's match %d: %d %v", i, n+1, status, out)
			}
		}
	}
	if status, _ := players[0].call("POST", "/api/arena/matches", nil); status != 429 {
		t.Fatalf("past the player's: %d", status)
	}
	if status, _ := players[len(players)-1].call("POST", "/api/arena/matches", nil); status != 429 {
		t.Fatalf("past the network's: %d", status)
	}
}
