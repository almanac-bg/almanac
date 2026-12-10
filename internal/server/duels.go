package server

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/almanac-bg/almanac/internal/play"
	"github.com/almanac-bg/almanac/internal/push"
)

// Duels are played on one's own time (play/duels.go): with a friend, who plays the same ten when they can. Each side
// is a run like any other (/api/runs/{id}), played on its own clock.

// duelsPerHour is how many duels a player may start in an hour, on top of the
// game's own limits (play.DuelsToOne, play.DuelsADay): each draws ten questions and writes a game.
const duelsPerHour = 60

// duels lists the player's duels: theirs to play, those waiting for a friend, and those played.
func (s *Server) duels(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	list, err := s.game.DuelsOf(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return ok(w, list)
}

// duelsPlayed is a page of the player's duels played (play.DuelsPlayed: ?page=, from 1), for Приятели's dialog of
// them all.
func (s *Server) duelsPlayed(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	out, err := s.game.DuelsPlayed(r.Context(), u.ID, page)
	if err != nil {
		return err
	}
	return ok(w, out)
}

// newDuel starts a duel with a friend ({"friend": id}); one with them left unfinished is gone on with instead. It
// answers with the duel, and the player's run in it to play.
func (s *Server) newDuel(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	var in struct {
		Friend int64 `json:"friend"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !s.limits.allow("duel:"+strconv.FormatInt(u.ID, 10), duelsPerHour, time.Hour) {
		return errTooMany
	}
	if in.Friend <= 0 {
		return errBadRequest
	}
	id, err := s.game.DuelFriend(r.Context(), u.ID, in.Friend)
	if err != nil {
		return err
	}
	d, err := s.game.DuelOf(r.Context(), u.ID, id)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"duel": d})
}

// playDuel is the player's run in a duel that's theirs to play (play.PlayDuel): made as a friend's duel sent to them
// is first played.
func (s *Server) playDuel(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return play.ErrDuelGone
	}
	if _, err := s.game.PlayDuel(r.Context(), u.ID, id); err != nil {
		return err
	}
	d, err := s.game.DuelOf(r.Context(), u.ID, id)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"duel": d})
}

// duelOne is one of the player's duels (play.DuelOf): for the page it's played on, and for its card.
func (s *Server) duelOne(w http.ResponseWriter, r *http.Request) error {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return play.ErrDuelGone
	}
	u, err := s.mustUser(r)
	if errors.Is(err, errSignedOut) {
		// Signed out: asked to sign in only for a duel there is (one that isn't is said so, to anyone).
		if there, e := s.game.DuelExists(r.Context(), id); e != nil {
			return e
		} else if !there {
			return play.ErrDuelGone
		}
	}
	if err != nil {
		return err
	}
	d, err := s.game.DuelOf(r.Context(), u.ID, id)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"duel": d})
}

// duelNews tells a player of a friend's duel (play.Game.DuelNews): sent to them, or played back, its result in. It
// goes through notifyFrom, as anything one player sends another: once a day from one player at most, a few a day in
// all; Приятели and Днес say it whatever the push does.
func (s *Server) duelNews(ctx context.Context, n play.DuelNews) {
	if s.push == nil {
		return
	}
	var name string
	if err := s.db.Read.QueryRowContext(ctx, `SELECT name FROM users WHERE id = ?`, n.From).Scan(&name); err != nil {
		return
	}
	m := push.Message{Title: name + " те покани на дуел", Body: "Десет въпроса, същите като на " + name + ". Имаш седем дни.",
		URL: "/duel/" + strconv.FormatInt(n.DuelID, 10)}
	if n.Played {
		v, err := s.game.DuelOf(ctx, n.To, n.DuelID)
		if err != nil {
			v = play.DuelView{} // the result unread: the push says only that it's in
		}
		m.Title, m.Body = duelPlayedWords(name, v)
	}
	s.notifyFrom(context.WithoutCancel(ctx), n.From, m, n.To)
}

// duelPlayedWords are the push's words to the player whose duel a friend (name) has played back: the result and the
// score in its title, the player's own first, as the duel's card has them („Загуба в дуела с Мария: 5:7“), so that
// the player knows how it went without opening the game (the owner, 2026-12-10); in the body, what broke a tie on
// even right answers, as the card says it. A duel with no result to tell (unread) says only that it was played.
func duelPlayedWords(name string, v play.DuelView) (title, body string) {
	var word string
	switch v.State {
	case play.DuelWon:
		word = "Победа"
	case play.DuelLost:
		word = "Загуба"
	case play.DuelDraw:
		word = "Равенство"
	}
	if word == "" || v.You == nil || v.Opponent == nil {
		return name + " изигра дуела ви", "Виж как завърши."
	}
	title = fmt.Sprintf("%s в дуела %s: %d:%d", word, withWord(name), v.You.Rights, v.Opponent.Rights)
	body = name + " изигра дуела ви. Въпросите са в Приятели."
	if v.TieBy == play.TieNumber {
		body = "Равен брой верни · реши по-близкото число."
	}
	return title, body
}

// almanac is a page of the player's book: of a chapter (?chapter=, or all), from where the page before ended (?from=,
// its next) or by its number (?page=, from 0), its facts found by words (?q=).
func (s *Server) almanac(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	a, err := s.game.AlmanacOf(r.Context(), u.ID, play.AlmanacQuery{Chapter: q.Get("chapter"), From: q.Get("from"),
		Search: q.Get("q"), Fact: q.Get("fact"), Page: min(max(page, 0), 10_000), Limit: play.AlmanacPage})
	if err != nil {
		return err
	}
	return ok(w, a)
}
