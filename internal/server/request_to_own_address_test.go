package server

import (
	"fmt"
	"testing"
)

// A guest who asked their own address to be friends, then signs in with it, has no request from themselves.
func TestOwnAddressAskedThenSignedIn(t *testing.T) {
	g := start(t)
	p, _ := g.guest()
	played(p)
	if st, out := p.call("POST", "/api/friends/requests", map[string]any{"to": "me@example.org"}); st != 200 {
		t.Fatal(st, out)
	}
	p.signIn("me@example.org")
	_, out := p.call("GET", "/api/friends", nil)
	_, news := p.call("GET", "/api/friends/news", nil)
	if in := out["requests"].(map[string]any)["in"].([]any); len(in) != 0 || news["waiting"] != 0.0 {
		id := in[0].(map[string]any)["id"]
		st, a := p.call("POST", fmt.Sprintf("/api/friends/requests/%v/accept", id), map[string]any{})
		t.Fatalf("a request from oneself: %v, waiting %v; accepting it: %d %v", in, news["waiting"], st, a)
	}
}
