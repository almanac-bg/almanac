package server

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"

	"github.com/almanac-bg/almanac/internal/play"
)

// runwayShort is the problem told when a place of the day runs short of questions: in time to write a batch, before
// the days ahead stop short (daysShort). Its place, its days and the day it runs out make each one a kind of its own.
const runwayShort = "bank: %s holds %d days of questions (the day runs out of them on %s): time for a batch, /new-questions"

// runwayWarned is the kv row that keeps, for each place told it is running short, the stage it was told at
// (runwayStage), so that a place is told once as it passes each stage, never daily while it stays short.
const runwayWarned = "runway_warned"

// runwayStage says how short a place's Cover is: 0 enough; 1 under play.RunwayWarn days, the time to write a batch; 2
// under a month more than the days drawn ahead, when the days ahead stop within a month.
func runwayStage(cover int) int {
	switch {
	case cover < play.Ahead+30:
		return 2
	case cover < play.RunwayWarn:
		return 1
	}
	return 0
}

// checkRunway tells whoever runs the game (Problem) when a place of the day holds fewer days of questions than
// play.RunwayWarn, counted as `almanac bank check -used` counts them (play.DayRunway, play.BulgariaRunway), and again
// if it reaches the next stage: so the batch is written before the days ahead stop short, without anyone having to
// look. A place that has enough again (a batch) is forgotten, and told again if it runs short again.
func (s *Server) checkRunway(ctx context.Context) {
	b := s.bank.Load()
	if b == nil {
		return
	}
	used, err := s.game.DaysUsed(ctx)
	if err != nil {
		return // the next look
	}
	warned := map[string]int{}
	var kept string
	if err := s.db.Read.QueryRowContext(ctx, `SELECT value FROM kv WHERE key = ?`, runwayWarned).Scan(&kept); err == nil {
		_ = json.Unmarshal([]byte(kept), &warned) // unreadable: told again, the safe side
	}
	today := s.game.Today()
	short := map[string]int{}
	for _, r := range append(play.DayRunway(b, used, today), play.BulgariaRunway(b, used, today)) {
		stage := runwayStage(r.Cover)
		if stage == 0 {
			continue
		}
		short[r.Place] = stage
		if stage > warned[r.Place] {
			s.Problem(fmt.Sprintf(runwayShort, r.Place, r.Cover, r.Out))
		}
	}
	if maps.Equal(short, warned) {
		return
	}
	v, _ := json.Marshal(short)
	_, _ = s.db.Write.ExecContext(ctx, `INSERT INTO kv (key, value) VALUES (?, ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`, runwayWarned, string(v)) // unkept: told again tomorrow
}
