package mail

import (
	"context"
	"database/sql"
	"testing"

	"github.com/almanac-bg/almanac/internal/store/storetest"
)

// A mail the server took goes once, also when the database can't take its row out just then (another writer holds it
// past busy_timeout; a full disk): it isn't sent again at every tick until the database writes again.
func TestOutboxSendsOnceWhileTheDatabaseTakesNoWrites(t *testing.T) {
	logs(t)
	db := storetest.Open(t)
	k := &kept{}
	o := NewOutbox(db, k, "a@almanac.bg")
	_ = db.Tx(t.Context(), func(tx *sql.Tx) error { return o.Enqueue(tx, Message{To: "x@y.bg", Subject: "s", Text: "t"}) })
	if _, err := db.Write.Exec(`PRAGMA busy_timeout = 50`); err != nil { // 5 s in the game: the test's patience
		t.Fatal(err)
	}
	var seq int
	var name, file string
	if err := db.Read.QueryRow(`PRAGMA database_list`).Scan(&seq, &name, &file); err != nil {
		t.Fatal(err)
	}
	other, err := sql.Open("sqlite", "file:"+file)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	lock, err := other.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Close()
	if _, err := lock.ExecContext(t.Context(), `BEGIN IMMEDIATE`); err != nil {
		t.Fatal(err)
	}
	for range 5 { // five ticks of the worker (30 s each)
		o.Flush(t.Context())
	}
	if _, err := lock.ExecContext(t.Context(), `ROLLBACK`); err != nil {
		t.Fatal(err)
	}
	o.Flush(t.Context())
	if len(k.sent) != 1 {
		t.Errorf("the one mail was sent %d times", len(k.sent))
	}
	var n int
	_ = db.Read.QueryRow(`SELECT count(*) FROM outbox`).Scan(&n)
	if n != 0 {
		t.Errorf("%d left in the outbox", n)
	}
}
