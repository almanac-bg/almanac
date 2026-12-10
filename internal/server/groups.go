package server

import (
	"net/http"
	"strconv"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/play"
)

// Groups (play/groups.go): made, joined by their link, left, and seen by it: in one, its members and the month's
// right answers; come by its link, its name, how many are in it and who leads.

// group is a group as its link shows it to whoever opens it (signed in or not).
func (s *Server) group(w http.ResponseWriter, r *http.Request) error {
	// A code is 40 bits: guessing them is no way to find a group, and a stream of guesses isn't looking at one.
	if !s.allowFrom(r, "group", 120, 600, time.Hour) {
		return errTooMany
	}
	u, err := s.user(r)
	if err != nil {
		return err
	}
	var viewer int64
	if u != nil {
		viewer = u.ID
	}
	gr, err := s.game.GroupByCode(r.Context(), viewer, r.PathValue("code"))
	if err != nil {
		return err
	}
	// One who couldn't join yet (grouper: nobody, or a guest who hasn't finished a game) is offered the day first from
	// the start, not only after a tap on a way in that refuses them (review 2026-12-10).
	first := u == nil
	if u != nil && u.Email == "" && !gr.In {
		played, err := s.game.Played(r.Context(), u.ID)
		if err != nil {
			return err
		}
		first = !played
	}
	return ok(w, struct {
		play.Group
		PlayFirst bool `json:"playFirst,omitempty"`
	}{gr, first})
}

// grouper is the player who makes or joins a group: signed in, or a guest who has finished a game (errPlayFirst), as
// for a friend request: one made for the joining would let a stranger fill a group with throwaway names.
func (s *Server) grouper(r *http.Request) (*account.User, error) {
	u, err := s.mustUser(r)
	if err != nil {
		return nil, err
	}
	if !s.limits.allow("groups:"+strconv.FormatInt(u.ID, 10), 30, time.Hour) {
		return nil, errTooMany
	}
	if u.Email == "" {
		played, err := s.game.Played(r.Context(), u.ID)
		if err != nil {
			return nil, err
		}
		if !played {
			return nil, errPlayFirst
		}
	}
	return u, nil
}

// makeGroup makes a group of a name, the player in it, and gives its code (its link: /groups/<code>).
func (s *Server) makeGroup(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name string `json:"name"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !s.allowFrom(r, "group-make", 20, 100, time.Hour) {
		return errTooMany
	}
	u, err := s.grouper(r)
	if err != nil {
		return err
	}
	code, err := s.game.MakeGroup(r.Context(), u.ID, in.Name)
	if err != nil {
		return err
	}
	return ok(w, map[string]string{"code": code})
}

// joinGroup puts the player in the group of its link, a friend of everyone in it.
func (s *Server) joinGroup(w http.ResponseWriter, r *http.Request) error {
	if !s.allowFrom(r, "group-join", 30, 300, time.Hour) {
		return errTooMany
	}
	u, err := s.grouper(r)
	if err != nil {
		return err
	}
	name, err := s.game.JoinGroup(r.Context(), u.ID, r.PathValue("code"))
	if err != nil {
		return err
	}
	return ok(w, map[string]string{"name": name})
}

// leaveGroup takes the player out of a group; their friends stay.
func (s *Server) leaveGroup(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	if err := s.game.LeaveGroup(r.Context(), u.ID, r.PathValue("code")); err != nil {
		return err
	}
	return ok(w, map[string]bool{"ok": true})
}
