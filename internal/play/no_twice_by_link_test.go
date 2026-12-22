package play

import (
	"errors"
	"testing"
)

// A no given twice to a request by a shared link (two taps, two devices, a reply lost) leaves it in its sender's list.
func TestNoTwiceToARequestByLink(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	if _, err := w.db.Write.Exec(`INSERT INTO friend_requests (from_id, to_id, at, via_issue) VALUES (?, ?, 1, 13)`, bo, ana); err != nil {
		t.Fatal(err)
	}
	in, _, _ := w.g.Requests(ctx, ana)
	if err := w.g.Withdraw(ctx, ana, in[0].ID); err != nil {
		t.Fatal(err)
	}
	if err := w.g.Withdraw(ctx, ana, in[0].ID); err != nil && !errors.Is(err, ErrNoRequest) {
		t.Fatal(err)
	}
	if _, out, _ := w.g.Requests(ctx, bo); len(out) != 1 {
		t.Fatalf("its sender sees it gone: %d", len(out))
	}
}
