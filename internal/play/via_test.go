package play

import (
	"fmt"
	"testing"
	"time"
)

// The day a player's ten came by someone's link is kept with the run (ViaOf), so the result names its sharer after a
// reload, or on another device (review 2026-12-10: the page alone kept it): its link, and whether they have asked to
// be friends by it, which a no leaves so. None for a day dealt in order, the sharer's own, or another day.
func TestViaKeepsTheSharer(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, eva, fil := w.user(), w.user(), w.user()
	s, _ := w.g.StartDay(ctx, ana)
	w.playLink(ana, s.ID, w.rightAt(2))
	sh, err := w.g.Share(ctx, ana, s.ID)
	if err != nil || sh.Asked == nil {
		t.Fatalf("the link: %v %+v", err, sh)
	}
	day := w.g.Today()
	if v, err := w.g.ViaOf(ctx, ana, day); err != nil || v != nil {
		t.Fatalf("the sharer's own day: %v %+v", err, v)
	}
	if v, err := w.g.ViaOf(ctx, eva, day); err != nil || v != nil {
		t.Fatalf("no day yet: %v %+v", err, v)
	}
	byLink := ByLink(ctx, sh.Issue, sh.Code)
	e, _ := w.g.StartDay(byLink, eva)
	v, err := w.g.ViaOf(ctx, eva, day)
	if err != nil || v == nil || v.Owner != ana || v.Link != fmt.Sprintf("%d-%s", sh.Issue, sh.Code) || v.Sent ||
		v.Shape != sh.Shape {
		t.Fatalf("Eva's day by the link: %v %+v", err, v)
	}
	w.playLink(eva, e.ID, w.rightAt(2))
	if _, err := w.g.AskSharer(ctx, eva, sh.Issue, sh.Code); err != nil {
		t.Fatal(err)
	}
	if v, err := w.g.ViaOf(ctx, eva, day); err != nil || v == nil || !v.Sent {
		t.Fatalf("asked: %v %+v", err, v)
	}
	// Ana says no: as Eva sees it, still asked.
	var req int64
	if err := w.db.Read.QueryRow(`SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ?`, eva, ana).
		Scan(&req); err != nil {
		t.Fatal(err)
	}
	if err := w.g.Withdraw(ctx, ana, req); err != nil {
		t.Fatal(err)
	}
	if v, err := w.g.ViaOf(ctx, eva, day); err != nil || v == nil || !v.Sent {
		t.Fatalf("declined: %v %+v", err, v)
	}
	// Fil's day, begun before he opened the link, was dealt in order: none.
	if _, err := w.g.StartDay(ctx, fil); err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.StartDay(byLink, fil); err != nil {
		t.Fatal(err)
	}
	if v, err := w.g.ViaOf(ctx, fil, day); err != nil || v != nil {
		t.Fatalf("a day dealt in order: %v %+v", err, v)
	}
	// The next day, nothing of it.
	w.wait(24 * time.Hour)
	if v, err := w.g.ViaOf(ctx, eva, w.g.Today()); err != nil || v != nil {
		t.Fatalf("the next day: %v %+v", err, v)
	}
}
