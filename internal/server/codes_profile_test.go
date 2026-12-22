package server

import (
	"fmt"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
)

// Whoever asks for codes learns nothing of whether an address has a profile (as a friend request by email tells
// nothing of it): a site past its share of the minute hears the same of either.
func TestCodesTellNoProfile(t *testing.T) {
	g := start(t)
	if _, err := g.db.Write.Exec(`INSERT INTO users (name, tag, email, created_at, seen_at)
		VALUES ('Мария', 'maria', 'maria@example.com', 1, 1)`); err != nil {
		t.Fatal(err)
	}
	for {
		if s := time.Now().Second(); s > 45 {
			time.Sleep(time.Duration(61-s) * time.Second) // the minute mustn't turn under the test
		}
		p := g.player()
		for i := range account.SiteShare {
			if status, out := p.call("POST", "/api/auth/code", map[string]string{"email": fmt.Sprintf("a+%d@example.com", i)}); status != 200 {
				t.Fatalf("code %d: %d %v", i, status, out)
			}
		}
		known, one := p.call("POST", "/api/auth/code", map[string]string{"email": "maria@example.com"})
		nobody, two := p.call("POST", "/api/auth/code", map[string]string{"email": "nobody@example.com"})
		if known != nobody {
			t.Fatalf("an address with a profile: %d %v; one without: %d %v", known, one, nobody, two)
		}
		return
	}
}
