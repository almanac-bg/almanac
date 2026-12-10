package server

import (
	"net/http"
	"strconv"
	"time"
)

// Вечерта (play/evening.go), the day's live hall at 21:00, is a page of the app's (/evening) with its API under
// /api/evening: the evening as the player sees it (polled: at each of its moments and every few seconds while it's
// live, less while the hall waits; a visitor sees when it is), a seat in the hall (or, after 21:00, a place to watch),
// and an answer to the question now. A seat and an answer are a player's who has finished the day's issue (guests too).
//
// Limits: what's polled reads, within the reads' floor (mayCall), and is answered from what every look shares (kept a
// second: play.eveningShared). A seat is asked for once an evening, again on a reload: eveningSitsPlayer an hour by
// player, and by network and site enough for a school's or a pub's hall. An evening asks a player some ten questions
// at most, an answer each, sent again a few times while the line is down: eveningAnswersPlayer an hour by player, and
// a hall's worth by network and site, so that one /48 can't keep the writer busy with them.
const (
	eveningSitsPlayer    = 30
	eveningSitsNet       = 600
	eveningSitsSite      = 2000
	eveningAnswersPlayer = 120
	eveningAnswersNet    = 4000
	eveningAnswersSite   = 12000
)

// evening is the evening as the player (or a visitor) sees it now.
func (s *Server) evening(w http.ResponseWriter, r *http.Request) error {
	u, err := s.user(r)
	if err != nil {
		return err
	}
	var id int64
	if u != nil {
		id = u.ID
	}
	e, err := s.game.EveningOf(r.Context(), id)
	if err != nil {
		return err
	}
	return ok(w, e)
}

// eveningSit puts the player in the hall: a seat before 21:00, after it a place to watch.
func (s *Server) eveningSit(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	if !s.limits.allow("evening-sit:"+strconv.FormatInt(u.ID, 10), eveningSitsPlayer, time.Hour) ||
		!s.allowFrom(r, "evening-sit", eveningSitsNet, eveningSitsSite, time.Hour) {
		return errTooMany
	}
	e, err := s.game.EveningSit(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return ok(w, e)
}

// eveningAnswer takes the player's answer to the question now ({"n": its step, "pick": the option as shown, "at": ms
// since it showed on their screen}).
func (s *Server) eveningAnswer(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	var in struct {
		N    int     `json:"n"`
		Pick int     `json:"pick"`
		At   float64 `json:"at"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !s.limits.allow("evening-answer:"+strconv.FormatInt(u.ID, 10), eveningAnswersPlayer, time.Hour) ||
		!s.allowFrom(r, "evening-answer", eveningAnswersNet, eveningAnswersSite, time.Hour) {
		return errTooMany
	}
	if err := s.game.EveningAnswer(r.Context(), u.ID, in.N, in.Pick, in.At); err != nil {
		return err
	}
	return ok(w, map[string]bool{"ok": true})
}
