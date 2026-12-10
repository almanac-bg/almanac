package store

import (
	"slices"
	"testing"
)

// Emptied names the tables a migration takes rows from: its DELETE FROM and its "-- empties:" lines.
func TestEmptied(t *testing.T) {
	if got := Emptied([]string{"0137_book_from_the_issue.sql", "0131_grades.sql", "0138_link_kept.sql", "none.sql"}); !slices.Equal(got, []string{"facts", "ranks"}) {
		t.Fatalf("%v", got)
	}
}
