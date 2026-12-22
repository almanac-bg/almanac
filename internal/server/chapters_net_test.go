package server

import (
	"testing"
	"time"
)

// One network's guests start only so many chapter games an hour: each is a row kept for as long as its guest is (400
// days), and a guest is anyone's to make, so a budget by player alone is none.
func TestChaptersCappedByNetwork(t *testing.T) {
	g := start(t)
	now := time.Now()
	g.srv.limits.now = func() time.Time { return now }
	size := func() int64 {
		var pages, page int64
		_ = g.db.Read.QueryRow(`PRAGMA page_count`).Scan(&pages)
		_ = g.db.Read.QueryRow(`PRAGMA page_size`).Scan(&page)
		return pages * page
	}
	before, made, refused := size(), 0, 0
	for range 40 { // of the 120 guests a network may make in an hour
		p := g.player()
		if status, out := p.call("POST", "/api/guest", map[string]string{}); status != 200 {
			t.Fatal(status, out)
		}
		for i := range 120 { // the hour's games of each, in 45 minutes in all, under the writes a network may send
			if i%60 == 0 {
				now = now.Add(33 * time.Second)
			}
			if status, _ := p.call("POST", "/api/chapter", map[string]string{"chapter": "history"}); status == 200 {
				made++
			} else {
				refused++
			}
		}
	}
	t.Logf("%d games made, %d refused, %d bytes each", made, refused, (size()-before)/int64(max(made, 1)))
	if refused == 0 {
		t.Fatalf("one network made %d games in %v, none refused", made, 40*66*time.Second)
	}
}
