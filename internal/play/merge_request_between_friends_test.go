package play

import (
	"testing"
)

// A guest's requests with the account's friends are settled as the guest signs in: no friend asks to be a friend.
func TestMergeLeavesNoRequestBetweenFriends(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	owner, guest, bo := w.user(), w.user(), w.user()
	w.befriend(owner, bo)
	if _, err := w.g.Request(ctx, bo, "player2", false); err != nil {
		t.Fatal(err)
	}
	w.fold(guest, owner)
	in, _, _ := w.g.Requests(ctx, owner)
	n, _ := w.g.FriendsWaiting(ctx, owner)
	if len(in) != 0 || n != 0 {
		t.Fatalf("a friend asks to be a friend: %d requests, %d waiting", len(in), n)
	}
}
