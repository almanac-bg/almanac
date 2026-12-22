package store

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// A copy cut short (KeepCopy killed under VACUUM INTO, a restore under its download) is a copy of the players' data
// too: gone with the others once older than CopiesKept, not kept for good because its name doesn't end in .db.
func TestPruneCopiesCutShort(t *testing.T) {
	dir := t.TempDir()
	live := filepath.Join(dir, "almanac.db")
	old := time.Now().Add(-CopiesKept - time.Hour)
	names := []string{"before-v2.1.0.db.part", "almanac.db.restoring", "almanac.db.restoring.partial"}
	for _, n := range append([]string{"almanac.db"}, names...) {
		if err := os.WriteFile(filepath.Join(dir, n), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(filepath.Join(dir, n), old, old); err != nil {
			t.Fatal(err)
		}
	}
	young := filepath.Join(dir, "before-v2.2.0.db.part") // one under way
	if err := os.WriteFile(young, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := PruneCopies(live); err != nil {
		t.Fatal(err)
	}
	for _, n := range names {
		if _, err := os.Stat(filepath.Join(dir, n)); err == nil {
			t.Errorf("%s: older than CopiesKept, still there", n)
		}
	}
	for _, p := range []string{live, young} {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("%s: gone", p)
		}
	}
}
