package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"testing"
)

// lockedBuffer is a log written from several goroutines.
type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// The request log names routes, never paths, so no token, code or tag gets into it; a player's address goes only with
// a request that failed; and what pages ask every so often isn't logged while it goes well (review 2026-11-18, S23,
// I6).
func TestRequestLog(t *testing.T) {
	g := start(t)
	var log lockedBuffer
	slog.SetDefault(slog.New(slog.NewJSONHandler(&log, nil)))
	t.Cleanup(func() { slog.SetDefault(slog.New(slog.DiscardHandler)) })

	token := "secretchapter" // a chapter of the book, as its page's path names it
	for _, c := range []struct{ path string }{
		{"/almanac/" + token}, {"/players/secret_tag"},
		{"/api/players/secret_tag"}, {"/api/health"},
	} {
		if status, _ := g.from("203.0.113.7", "GET", c.path, ""); status == 0 {
			t.Fatal(c.path)
		}
	}
	var lines []map[string]any
	for line := range strings.SplitSeq(strings.TrimSpace(log.String()), "\n") {
		var l map[string]any
		if json.Unmarshal([]byte(line), &l) == nil && l["msg"] == "request" {
			lines = append(lines, l)
		}
	}
	routes := map[string]map[string]any{}
	for _, l := range lines {
		routes[fmt.Sprint(l["route"])] = l
	}
	for _, secret := range []string{token, "secret_tag"} {
		if strings.Contains(log.String(), secret) {
			t.Errorf("the log has %q in it:\n%s", secret, log.String())
		}
	}
	for route, ip := range map[string]bool{
		"/almanac/…": true, "/players/…": true, // 404s: no such chapter, nobody has that tag
		"/api/players/{tag}": true, // 404s: someone may be walking them
	} {
		l, ok := routes[route]
		if !ok {
			t.Errorf("no line for %s: %v", route, lines)
			continue
		}
		if _, has := l["ip"]; has != ip {
			t.Errorf("%s (%v): an address %v, want %v", route, l["status"], has, ip)
		}
	}
	for _, route := range []string{"/api/health"} {
		if l, ok := routes[route]; ok {
			t.Errorf("a poll logged: %v", l)
		}
	}
}

// A page with the player in it (the boot JSON: their email, whether they're an admin) is never kept by a cache between
// (review 2026-11-18, S25).
func TestPagesPrivate(t *testing.T) {
	g := start(t)
	for _, path := range []string{"/", "/almanac", "/privacy", "/nothing-here"} {
		res, err := http.Get(g.url + path)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.Copy(io.Discard, res.Body)
		res.Body.Close()
		if cc := res.Header.Get("Cache-Control"); cc != "private, no-cache" || res.Header.Get("Vary") != "Cookie" {
			t.Errorf("%s: Cache-Control %q, Vary %q", path, cc, res.Header.Get("Vary"))
		}
	}
}

// A page of the server's own is in the game's frame: the places at a phone's foot, and on the privacy notice the way
// back to where it's opened from (Настройки, or the sign-in page), and its description for a search. A game put on a
// phone's screen has no browser's back to leave it by.
func TestPlainPagesFramed(t *testing.T) {
	g := start(t)
	for path, want := range map[string][]string{
		"/privacy": {`class="places-foot"`, `href="/friends"`, `<a class="back" href="/settings">`,
			`<meta name="description" content="Какво пази АЛМАНАХ`, `<link rel="canonical" href="` + g.url + `/privacy">`},
		"/privacy?from=signin": {`<a class="back" href="/signin">`, `<link rel="canonical" href="` + g.url + `/privacy">`},
		"/mail/off?t=":         {`class="places-foot"`, `href="/friends"`, `<html lang="bg" data-heat="book">`},
	} {
		res, err := http.Get(g.url + path)
		if err != nil {
			t.Fatal(err)
		}
		page, _ := io.ReadAll(res.Body)
		res.Body.Close()
		for _, w := range want {
			if !strings.Contains(string(page), w) {
				t.Errorf("%s: no %s", path, w)
			}
		}
	}
}

// Profiles are anyone's to see, but not to walk: past a network's misses (tags nobody has) in an hour, no tag is
// looked up for it, the real ones neither; other networks go on (review 2026-11-18, S12).
func TestProfileMisses(t *testing.T) {
	g := start(t)
	_, out := g.player().call("POST", "/api/guest", nil)
	tag := out["user"].(map[string]any)["tag"].(string)
	if status, _ := g.from("203.0.113.9", "GET", "/api/players/"+tag, ""); status != 200 {
		t.Fatalf("a profile: %d", status)
	}
	for n := range profileMissesNet {
		if status, _ := g.from("203.0.113.9", "GET", fmt.Sprintf("/api/players/nobody%d", n), ""); status != 404 {
			t.Fatalf("miss %d: %d", n+1, status)
		}
	}
	if status, _ := g.from("203.0.113.9", "GET", "/api/players/"+tag, ""); status != 429 {
		t.Fatalf("a real tag past the misses: %d", status)
	}
	if status, _ := g.from("198.51.100.9", "GET", "/api/players/"+tag, ""); status != 200 {
		t.Fatalf("another network: %d", status)
	}
}

// An email address on the page breaks after its @ or before a dot, never inside a word.
func TestEmailParts(t *testing.T) {
	for email, want := range map[string]string{
		"privacy@almanac.bg": "privacy@|almanac|.bg",
		"a.b@c.d.e":          "a|.b@|c|.d|.e",
		"nobody":             "nobody",
	} {
		if got := strings.Join(emailParts(email), "|"); got != want {
			t.Errorf("%s: %s, want %s", email, got, want)
		}
	}
}
