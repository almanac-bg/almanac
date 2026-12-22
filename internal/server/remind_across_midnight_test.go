package server

import (
	"testing"
	"time"
)

// A player who finishes around midnight is reminded in the evening.
func TestRemindMinuteAcrossMidnight(t *testing.T) {
	s, g, _, _ := pushWorld(t)
	_, id := g.guest()
	day := time.Date(2030, 3, 10, 0, 0, 0, 0, bulgaria())
	for i := range 7 {
		at := 23*time.Hour + 55*time.Minute
		if i%2 == 0 {
			at = 24*time.Hour + 5*time.Minute // begun before midnight, finished in the grace (play.DayGrace)
		}
		g.finishedDay(id, day.AddDate(0, 0, -i-1), at)
	}
	if m := s.remindMinute(t.Context(), day.Format(time.DateOnly), id); m != RemindLatest {
		t.Fatalf("reminded at %02d:%02d, want 21:30", m/60, m%60)
	}
}
