package play

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
)

// ranked is whether any of a player's ranks is reached.
func ranked(ranks []ChapterRank) bool {
	return slices.ContainsFunc(ranks, func(r ChapterRank) bool { return r.Level > 0 })
}

// A profile, anyone's to see, shows the ranks by chapter (DECISIONS.md, „The direction“): no count of days played,
// no lifetime totals and nothing of mastery. The ranks are kept as a
// day's issue finishes, so a game under way never shows; nor does the day they started.
func TestProfileShowsRanks(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana := w.user()
	p, err := w.g.ProfileOf(ctx, "player1", 0)
	if err != nil || ranked(p.Ranks) || len(p.Ranks) != len(w.b.Categories) {
		t.Fatalf("a newcomer's profile: %+v %v", p, err)
	}
	w.dayGame(ana, nil)
	w.g.AfterWait(ctx, ana)
	if p, err = w.g.ProfileOf(ctx, "player1", 0); err != nil || !ranked(p.Ranks) {
		t.Fatalf("after a day: %+v %v", p, err)
	}
	// A chapter's game, under way: nothing of it shows.
	s, err := w.g.startChapter(ctx, ana, MixChapter)
	if err != nil {
		t.Fatal(err)
	}
	w.play(ana, s.ID, w.right)
	if again, _ := w.g.ProfileOf(ctx, "player1", 0); !slices.Equal(again.Ranks, p.Ranks) {
		t.Fatalf("a game under way moved the profile: %+v, was %+v", again.Ranks, p.Ranks)
	}
	out, _ := json.Marshal(p)
	for _, total := range []string{`"days"`, `"games"`, `"answers"`, `"right"`, `"duels"`, `"won"`, `"mastery"`, `"best"`, `"streak"`, `"ended"`, `"forgiven"`, `"spare"`, `"left"`, `"since"`} {
		if strings.Contains(string(out), total) {
			t.Errorf("the profile says %s: %s", total, out)
		}
	}
}

// A no to a friend request by email leaves it waiting in its sender's list, as one to an address without a player
// does, so that the no tells nobody the address has one (review 2026-11-18, S29). The one asked sees it no more.
func TestDeclinedEmailRequestStaysWaiting(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	if _, err := w.db.Write.Exec(`UPDATE users SET email = 'ana@example.com' WHERE id = ?`, ana); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.Request(ctx, bo, "ana@example.com", true); err != nil {
		t.Fatal(err)
	}
	in, _, err := w.g.Requests(ctx, ana)
	if err != nil || len(in) != 1 {
		t.Fatalf("Ana's requests: %+v %v", in, err)
	}
	if err := w.g.Withdraw(ctx, ana, in[0].ID); err != nil {
		t.Fatal(err)
	}
	if in, _, _ := w.g.Requests(ctx, ana); len(in) != 0 {
		t.Fatalf("Ana still sees the request she said no to: %+v", in)
	}
	if n := w.requestsIn(ana); n != 0 {
		t.Fatalf("waiting for Ana: %d", n)
	}
	if _, err := w.g.Accept(ctx, ana, in[0].ID); !errors.Is(err, ErrNoRequest) {
		t.Fatalf("accepting it after the no: %v", err)
	}
	if err := w.g.Withdraw(ctx, ana, in[0].ID); !errors.Is(err, ErrNoRequest) {
		t.Fatalf("saying no twice: %v", err)
	}
	if p, _ := w.g.ProfileOf(ctx, "player2", ana); p.Friend != "" {
		t.Fatalf("Bo, as Ana sees him: %q", p.Friend)
	}
	// Asked again, it stays declined: no new request for Ana.
	if _, err := w.g.Request(ctx, bo, "ana@example.com", true); err != nil {
		t.Fatal(err)
	}
	if n := w.requestsIn(ana); n != 0 {
		t.Fatalf("waiting for Ana after Bo asked again: %d", n)
	}
	_, out, err := w.g.Requests(ctx, bo)
	if err != nil || len(out) != 1 || out[0].Email != "ana@example.com" {
		t.Fatalf("Bo's requests: %+v %v", out, err)
	}
	// Bo can still call it off.
	if err := w.g.Withdraw(ctx, bo, out[0].ID); err != nil {
		t.Fatal(err)
	}
	if _, out, _ := w.g.Requests(ctx, bo); len(out) != 0 {
		t.Fatalf("Bo's requests after calling it off: %+v", out)
	}
}
