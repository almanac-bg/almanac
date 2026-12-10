package store

import (
	"slices"
	"testing"
)

// Emptied names the tables a migration takes rows from: its DELETE FROM and its "-- empties:" lines.
func TestEmptied(t *testing.T) {
	if got := Emptied([]string{"0098_facts_met_in_grey.sql", "0089_no_knowledge_count.sql", "0126_arena.sql", "none.sql"}); !slices.Equal(got, []string{"counts", "facts"}) {
		t.Fatalf("%v", got)
	}
}
