package play

import (
	"errors"
	"testing"
)

// A player's face is theirs alone: another one nobody has is theirs for the asking; one someone has, or none at all,
// isn't. Before they have one (past FaceCount players), they show their id's.
func TestFaces(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	if look, _ := w.g.LookOf(ctx, ana); look.Face != int(ana%FaceCount) {
		t.Fatalf("without one: %+v", look)
	}
	if err := w.g.SetFace(ctx, bo, 5); err != nil {
		t.Fatal(err)
	}
	if look, _ := w.g.LookOf(ctx, bo); look.Face != 5 {
		t.Fatalf("Bo's: %+v", look)
	}
	if err := w.g.SetFace(ctx, ana, 5); !errors.Is(err, ErrFaceTaken) {
		t.Fatalf("a face someone has: %v", err)
	}
	for _, bad := range []int{-1, FaceCount} {
		if err := w.g.SetFace(ctx, ana, bad); !errors.Is(err, ErrNoFace) {
			t.Fatalf("no such face %d: %v", bad, err)
		}
	}
	if err := w.g.SetFace(ctx, bo, 5); err != nil {
		t.Fatalf("one's own face again: %v", err)
	}
	if err := w.g.SetFace(ctx, bo, 6); err != nil || w.g.SetFace(ctx, ana, 5) != nil {
		t.Fatalf("a face let go is anyone's: %v", err)
	}
}
