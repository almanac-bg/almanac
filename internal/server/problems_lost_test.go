package server

import (
	"context"
	"testing"
)

// Problems whose mail couldn't be kept are told the next time.
func TestProblemsNotLostWithTheirMail(t *testing.T) {
	g := start(t)
	g.srv.Problem("backup: upload failed")
	down, cancel := context.WithCancel(t.Context())
	cancel()
	to := Alerts{Email: "alerts@almanac.bg"}
	g.srv.tellProblems(down, to) // the write fails
	g.srv.Problem("backup: upload failed")
	g.srv.tellProblems(t.Context(), to)
	g.outbox.Flush(t.Context())
	if len(g.inbox.got) != 1 {
		t.Fatalf("%d mails about it, want 1", len(g.inbox.got))
	}
}
