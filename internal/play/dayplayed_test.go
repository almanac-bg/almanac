package play

import (
	"time"
)

// dayPlayed puts a finished game of a day's ten straight in the database, with its right answers, ended at 10:00 in
// Bulgaria on its day.
func (w *world) dayPlayed(user int64, day string, rights int) int64 {
	w.t.Helper()
	at, _ := time.ParseInLocation(time.DateOnly, day, Bulgaria)
	at = at.Add(10 * time.Hour)
	res, err := w.db.Write.Exec(`INSERT INTO runs (user_id, kind, day, questions, rights, started_at, finished_at)
		VALUES (?, 'day', ?, '[{"id":""},{"id":""},{"id":""},{"id":""},{"id":""},{"id":""},{"id":""},{"id":""},{"id":""},{"id":""}]',
		?, ?, ?)`, user, day, rights, at.Add(-3*time.Minute).UnixMilli(), at.UnixMilli())
	if err != nil {
		w.t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	return id
}

// daysFinished is how many days a player has finished the day's ten on.
func (w *world) daysFinished(user int64) int {
	w.t.Helper()
	return w.count(`SELECT count(DISTINCT day) FROM runs WHERE user_id = ? AND kind = 'day' AND finished_at IS NOT NULL`, user)
}

// daysPlayed makes a player one who finished the day's questions on each of these days (counted back from today: 1
// is yesterday): games of nothing, worth nothing.
func (w *world) daysPlayed(user int64, back ...int) {
	w.t.Helper()
	for _, d := range back {
		at := w.clock.now().AddDate(0, 0, -d)
		if _, err := w.db.Write.Exec(`INSERT INTO runs (user_id, kind, day, questions, started_at, finished_at)
			VALUES (?, 'day', ?, '[{"id":""}]', ?, ?)`, user, at.In(Bulgaria).Format(time.DateOnly), at.UnixMilli(),
			at.UnixMilli()); err != nil {
			w.t.Fatal(err)
		}
	}
}

// playDay plays today's ten, and chapter plays a game of a chapter: each a game played through, as a player plays it.
func (w *world) playDay(user int64) {
	w.t.Helper()
	s, err := w.g.StartDay(w.t.Context(), user)
	if err != nil {
		w.t.Fatal(err)
	}
	w.play(user, s.ID, repeat(w.right, Length)...)
}
