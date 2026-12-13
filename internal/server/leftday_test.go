package server

import (
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/play"
)

// daysPlayed makes a player one who finished the day's questions on each of these days (counted back from the game's
// today, on its clock).
func (g *game) daysPlayed(userID int64, back ...int) {
	g.t.Helper()
	for _, d := range back {
		at := g.srv.game.Now().AddDate(0, 0, -d)
		if _, err := g.db.Write.Exec(`INSERT INTO runs (user_id, kind, day, questions, started_at, finished_at)
			VALUES (?, 'day', ?, '[{"id":""}]', ?, ?)`, userID, at.In(play.Bulgaria).Format(time.DateOnly), at.UnixMilli(),
			at.UnixMilli()); err != nil {
			g.t.Fatal(err)
		}
	}
}

// A day's run whose tenth ran out before the day closed counts for its day by its own clock, whenever and however it's
// next looked at (the review of #783): Sunday and Monday played, Tuesday's tenth shown at 23:58 and left to run out
// with the phone locked. Днес on Wednesday at 09:05 says so on its first look (Tuesday's result untold, nothing of
// Tuesday left to finish), and on Thursday's first look; the tab woken on the tenth gets Tuesday's result, not a day
// over.
func TestDayLeftOnItsTenthCountsAtTheFirstLook(t *testing.T) {
	g := start(t)
	var clock atomic.Int64
	at := func(day, hour, minute int) {
		clock.Store(time.Date(2026, 11, day, hour, minute, 0, 0, play.Bulgaria).UnixMilli())
	}
	g.srv.game.Now = func() time.Time { return time.UnixMilli(clock.Load()) }
	left := func() (*player, float64) {
		t.Helper()
		at(24, 23, 30)
		p, id := g.guest()
		g.daysPlayed(id, 2, 1)
		_, run := p.call("POST", "/api/day", map[string]any{})
		playAnswers(p, run, 0, play.Length-1, "", 3*time.Second)
		at(24, 23, 58)
		runID := run["id"].(float64)
		if status, st := p.call("POST", "/api/runs/"+strconv.Itoa(int(runID))+"/show", map[string]any{}); status != 200 ||
			st["question"] == nil {
			t.Fatalf("the tenth shown: %d %v", status, st)
		}
		return p, runID
	}
	ana, aRun := left()
	bo, bRun := left()
	cy, cRun := left()
	g.srv.game.Settled(t.Context())

	at(25, 9, 5)
	for i := range 2 {
		_, day := ana.call("GET", "/api/day", nil)
		if day["yesterday"] != nil {
			t.Fatalf("Днес on Wednesday, look %d: yesterday %v", i+1, day["yesterday"])
		}
		for _, key := range []string{"streak", "spare", "forgiven", "ended", "back"} { // no streak (owner, 2026-12-13)
			if _, has := day[key]; has {
				t.Fatalf("Днес on Wednesday says %s: %v", key, day)
			}
		}
		if i == 0 && day["untold"] != aRun {
			t.Fatalf("Днес on Wednesday's first look: untold %v, Tuesday's is %v", day["untold"], aRun)
		}
	}
	status, res := cy.call("POST", "/api/runs/"+strconv.Itoa(int(cRun))+"/answer", map[string]any{"n": play.Length - 1,
		"answer": nil})
	if st, _ := res["state"].(map[string]any); status != 200 || res["timedOut"] != true || st["done"] != true {
		t.Fatalf("the tab woken on Tuesday's tenth, Wednesday 09:05: %d %v", status, res)
	}

	at(26, 9, 5)
	_, day := bo.call("GET", "/api/day", nil)
	if day["untold"] != bRun || day["yesterday"] != nil {
		t.Fatalf("Днес on Thursday, the first look: untold %v (Tuesday's %v), yesterday %v", day["untold"], bRun,
			day["yesterday"])
	}
	var tuesday int
	if err := g.db.Read.QueryRow(`SELECT count(*) FROM runs WHERE kind = 'day' AND day = '2026-11-24'
		AND finished_at IS NOT NULL`).Scan(&tuesday); err != nil || tuesday != 3 {
		t.Fatalf("Tuesday's runs finished: %d %v", tuesday, err)
	}
}
