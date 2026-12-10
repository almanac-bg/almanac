package play

import (
	"errors"

	"github.com/almanac-bg/almanac/internal/account"
	"strings"
	"testing"
	"time"
)

// A group by a link: whoever joins is a friend of everyone in it at once; its page ranks the month's right answers and
// says who leads; the month against each friend is the days won and lost; a member leaves and keeps their friends, and
// the last one out takes the group with them.
func TestGroups(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bob, cid, dan := w.user(), w.user(), w.user(), w.user()
	for bad, want := range map[string]error{"": account.ErrGroupEmpty, "   ": account.ErrGroupEmpty,
		strings.Repeat("я", 25): account.ErrGroupLong, "<b>Семейство</b>": account.ErrGroupChars, "123": account.ErrGroupLetter,
		"evil.com": account.ErrNameLink, "АЛМАНАХ": account.ErrNameReserved, "Мама ❤️ и 🎉": account.ErrGroupEmoji} {
		if _, err := w.g.MakeGroup(ctx, ana, bad); !errors.Is(err, want) {
			t.Errorf("a group named %q: %v, want %v", bad, err, want)
		}
	}
	// What chats are called: punctuation, quotes and an emoji.
	for _, good := range []string{"Приятели!", `Отбор "Левски"`, "Хор „Св. Никола“", "Ф-ка Ел.Мрежа", "Мама и татко ❤️",
		"Клас 12Б", "Колеги (офис)"} {
		if _, err := w.g.MakeGroup(ctx, ana, good); err != nil {
			t.Errorf("a group named %q: %v", good, err)
		}
	}
	code, err := w.g.MakeGroup(ctx, ana, "  Семейство   Петрови ")
	if err != nil {
		t.Fatal(err)
	}
	friends := func(a, b int64) bool {
		t.Helper()
		var yes bool
		if err := w.db.Read.QueryRow(`SELECT EXISTS (SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?)
			AND EXISTS (SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?)`, a, b, b, a).Scan(&yes); err != nil {
			t.Fatal(err)
		}
		return yes
	}
	for _, who := range []int64{bob, cid} {
		name, err := w.g.JoinGroup(ctx, who, code)
		if err != nil || name != "Семейство Петрови" {
			t.Fatalf("joining: %q, %v", name, err)
		}
	}
	if !friends(ana, bob) || !friends(ana, cid) || !friends(bob, cid) {
		t.Fatal("not everyone in the group is friends with everyone")
	}
	// No one asked: no one is told of a yes.
	for _, who := range []int64{ana, bob, cid} {
		if a, err := w.g.AcceptedOf(ctx, who); err != nil || a != nil {
			t.Fatalf("%d told of a yes nobody asked for: %+v, %v", who, a, err)
		}
	}
	if _, err := w.g.JoinGroup(ctx, bob, code); !errors.Is(err, ErrInGroupOnce) {
		t.Errorf("joining twice: %v", err)
	}
	if _, err := w.g.JoinGroup(ctx, dan, "nosuchgr"); !errors.Is(err, ErrNoGroup) {
		t.Errorf("joining no group: %v", err)
	}

	// The day: ana all right, bob all wrong, cid not yet.
	w.dayGame(ana, nil, repeat(w.right, Length)...)
	w.dayGame(bob, nil, repeat(w.wrong, Length)...)
	gr, err := w.g.GroupByCode(ctx, cid, code)
	if err != nil {
		t.Fatal(err)
	}
	if !gr.In || gr.Count != 3 || gr.Members[0].Place != 1 || gr.Members[2].Place != 0 || len(gr.Members) != 3 || gr.Members[0].ID != ana || gr.Members[0].Rights != Length ||
		gr.Members[0].Days != 1 || gr.Members[2].Days != 0 || len(gr.Leaders) != 1 || gr.Leaders[0].ID != ana {
		t.Fatalf("the group as cid sees it: %+v", gr)
	}
	// Who isn't in it sees its name, how many and who leads, never its members.
	if gr, err := w.g.GroupByCode(ctx, dan, code); err != nil || gr.In || gr.Members != nil || gr.Count != 3 ||
		gr.Name != "Семейство Петрови" {
		t.Fatalf("the group as dan sees it: %+v, %v", gr, err)
	}
	list, err := w.g.GroupsOf(ctx, bob)
	if err != nil || len(list) != 1 || list[0].Code != code || list[0].Count != 3 || len(list[0].Leaders) != 1 ||
		list[0].Leaders[0].ID != ana || list[0].Members != nil {
		t.Fatalf("bob's groups: %+v, %v", list, err)
	}
	tally, err := w.g.TalliesOf(ctx, ana)
	if err != nil || tally[bob] != (Tally{Won: 1}) || tally[cid] != (Tally{}) {
		t.Fatalf("ana's month: %+v, %v", tally, err)
	}
	if tally, err := w.g.TalliesOf(ctx, bob); err != nil || tally[ana] != (Tally{Lost: 1}) {
		t.Fatalf("bob's month: %+v, %v", tally, err)
	}

	// A new month starts from nothing.
	w.wait(32 * 24 * time.Hour)
	if tally, err := w.g.TalliesOf(ctx, ana); err != nil || len(tally) != 0 {
		t.Fatalf("a new month: %+v, %v", tally, err)
	}
	if gr, err := w.g.GroupByCode(ctx, ana, code); err != nil || gr.Leaders != nil || gr.Members[0].Rights != 0 {
		t.Fatalf("the group in a new month: %+v, %v", gr, err)
	}

	// Leaving keeps the friends; joining again befriends nobody anew (a friend removed stays removed); the last one
	// out, the group goes.
	if err := w.g.LeaveGroup(ctx, bob, code); err != nil || !friends(ana, bob) {
		t.Fatalf("bob leaving: %v", err)
	}
	if err := w.g.LeaveGroup(ctx, bob, code); !errors.Is(err, ErrNotInGroup) {
		t.Errorf("leaving twice: %v", err)
	}
	if gr, err := w.g.GroupByCode(ctx, ana, code); err != nil || gr.Count != 2 {
		t.Fatalf("the group with bob gone: %+v, %v", gr, err)
	}
	if err := w.g.Unfriend(ctx, ana, bob); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.JoinGroup(ctx, bob, code); err != nil {
		t.Fatal(err)
	}
	if friends(ana, bob) {
		t.Fatal("a friend removed came back by joining the group again")
	}
	if err := w.g.LeaveGroup(ctx, bob, code); err != nil {
		t.Fatal(err)
	}
	for _, who := range []int64{ana, cid} {
		if err := w.g.LeaveGroup(ctx, who, code); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := w.g.GroupByCode(ctx, ana, code); !errors.Is(err, ErrNoGroup) {
		t.Errorf("a group with no one in it: %v", err)
	}
}

// A group holds MaxMembers.
func TestGroupFull(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	code, err := w.g.MakeGroup(ctx, w.user(), "Класът")
	if err != nil {
		t.Fatal(err)
	}
	for range MaxMembers - 1 {
		if _, err := w.g.JoinGroup(ctx, w.user(), code); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := w.g.JoinGroup(ctx, w.user(), code); !errors.Is(err, ErrGroupFull) {
		t.Fatalf("one more than a group holds: %v", err)
	}
}

// A group whose last member is gone (deleted, a guest expired) goes with them; one with a member left stays.
func TestGroupGoesWithItsLastMember(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bob := w.user(), w.user()
	code, err := w.g.MakeGroup(ctx, ana, "Двама")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.JoinGroup(ctx, bob, code); err != nil {
		t.Fatal(err)
	}
	for i, who := range []int64{ana, bob} {
		if _, err := w.db.Write.Exec(`DELETE FROM users WHERE id = ?`, who); err != nil {
			t.Fatal(err)
		}
		_, err := w.g.GroupByCode(ctx, 0, code)
		if gone := errors.Is(err, ErrNoGroup); gone != (i == 1) {
			t.Fatalf("after %d gone: %v", i+1, err)
		}
	}
}
