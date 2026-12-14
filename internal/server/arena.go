package server

import (
	"bytes"
	"encoding/json"
	"html/template"
	"log/slog"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/assets"
	"github.com/almanac-bg/almanac/internal/play"
)

// The Арена (play/arena.go) is a page of its own, /arena, with its own client (the build's arena.js and arena.css: a
// document apart from the app's, which its router doesn't claim), and its API under /api/arena: the front page and
// the profile in one, the boards, the face, a room as it gathers, and a match call by call against the server's
// clock. The player is the
// session's, and one with a profile only: a guest (who may play the day's issue) is sent to sign in (arenaUser).
//
// Limits: a match deals its questions as it starts, so starts are counted, by player (arenaStartsPlayer) and by
// network and site (arenaStartsNet, arenaStartsSite): enough for a person playing match after match, and for a
// school or an office behind one address, while one /48 can't make the server deal all day. The calls of a match
// (some 25 to 45: a question's next, answer and reveal, and the final's; a few more where next says to wait for the
// others) are writes like any other, within the session's, the network's and the site's floor (mayCall), and what's
// polled (the room as it fills, who has answered) reads; a face asked for again and again, by player
// (arenaFacesPlayer) and by network.
const (
	arenaStartsPlayer = 60
	arenaStartsNet    = 300
	arenaStartsSite   = 1000
	arenaFacesPlayer  = 300
	arenaFacesNet     = 1500
	arenaFacesSite    = 5000
)

// arenaUser is the player of an Арена call: one with a profile (signed in by email). A guest, who may play the day's
// issue, isn't one of the Арена's: the page sends them to sign in.
func (s *Server) arenaUser(r *http.Request) (*account.User, error) {
	u, err := s.mustUser(r)
	if err == nil && u.Guest() {
		err = errArenaProfile
	}
	return u, err
}

// arenaFront is the front page and the player's profile (play.ArenaFrontOf): it makes them one of the Арена's, and
// closes a match they left open. ?look=1: the page is being looked at (shown, or shown again), not refreshed behind,
// so a room opening now waits for them.
func (s *Server) arenaFront(w http.ResponseWriter, r *http.Request) error {
	u, err := s.arenaUser(r)
	if err != nil {
		return err
	}
	f, err := s.game.ArenaFrontOf(r.Context(), u.ID, r.URL.Query().Get("look") == "1")
	if err != nil {
		return err
	}
	return ok(w, f)
}

// arenaBoard is the boards (play.ArenaBoardOf).
func (s *Server) arenaBoard(w http.ResponseWriter, r *http.Request) error {
	u, err := s.arenaUser(r)
	if err != nil {
		return err
	}
	b, err := s.game.ArenaBoardOf(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return ok(w, b)
}

// arenaFace gives the player another face ({"face": n}), if nobody has it (409: the client tries another).
func (s *Server) arenaFace(w http.ResponseWriter, r *http.Request) error {
	u, err := s.arenaUser(r)
	if err != nil {
		return err
	}
	var in struct {
		Face *int `json:"face"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if in.Face == nil {
		return errBadRequest
	}
	if !s.limits.allow("arena-face:"+strconv.FormatInt(u.ID, 10), arenaFacesPlayer, time.Hour) ||
		!s.allowFrom(r, "arena-face", arenaFacesNet, arenaFacesSite, time.Hour) {
		return errTooMany
	}
	if err := s.game.ArenaSetFace(r.Context(), u.ID, *in.Face); err != nil {
		return err
	}
	return ok(w, map[string]int{"face": *in.Face})
}

// arenaStart starts a match ({"seated": [names], "faces": [their faces]}, or no body: the names the front page showed
// by the player, and the faces it showed them by).
func (s *Server) arenaStart(w http.ResponseWriter, r *http.Request) error {
	u, err := s.arenaUser(r)
	if err != nil {
		return err
	}
	var in struct {
		Seated []string `json:"seated"`
		Faces  []int    `json:"faces"`
	}
	if r.ContentLength != 0 || r.Header.Get("Content-Type") != "" {
		if err := readJSON(r, &in); err != nil {
			return err
		}
	}
	if !s.limits.allow("arena:"+strconv.FormatInt(u.ID, 10), arenaStartsPlayer, time.Hour) ||
		!s.allowFrom(r, "arena", arenaStartsNet, arenaStartsSite, time.Hour) {
		return errTooMany
	}
	room, err := s.game.ArenaStart(r.Context(), u.ID, in.Seated, in.Faces)
	if err != nil {
		return err
	}
	return okRoom(w, room)
}

// okRoom sends a room as the page has it: play.ArenaRoom, with its id (the player's match, as a string).
func okRoom(w http.ResponseWriter, room play.ArenaRoom) error {
	return ok(w, struct {
		ID string `json:"id"`
		play.ArenaRoom
	}{strconv.FormatInt(room.ID, 10), room})
}

// arenaRoom is the room as it fills (polled), started once its moment has come.
func (s *Server) arenaRoom(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	room, err := s.game.ArenaRoomOf(r.Context(), user, id)
	if err != nil {
		return err
	}
	return okRoom(w, room)
}

// arenaStartNow starts the room at once („Почни веднага“), the player its only person (409 not_alone else).
func (s *Server) arenaStartNow(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	room, err := s.game.ArenaStartNow(r.Context(), user, id)
	if err != nil {
		return err
	}
	return okRoom(w, room)
}

// arenaAnswered is who has answered the question showing so far, and the people gone from the match (polled).
func (s *Server) arenaAnswered(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	out, err := s.game.ArenaAnsweredOf(r.Context(), user, id)
	if err != nil {
		return err
	}
	return ok(w, out)
}

// matchOf is the player and the match a match's route names.
func (s *Server) matchOf(r *http.Request) (int64, int64, error) {
	u, err := s.arenaUser(r)
	if err != nil {
		return 0, 0, err
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0, 0, play.ErrNoMatch
	}
	return u.ID, id, nil
}

// arenaNext is the match's next question and when its clock starts (the same while it shows), {"wait": ms} while
// the others aren't ready for it (ask again then), or {"over": true}.
func (s *Server) arenaNext(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	n, err := s.game.ArenaNextQuestion(r.Context(), user, id)
	if err != nil {
		return err
	}
	switch {
	case n.Over:
		return ok(w, map[string]bool{"over": true})
	case n.Wait > 0:
		return ok(w, map[string]int64{"wait": n.Wait})
	}
	return ok(w, n)
}

// arenaHalf takes two wrong options off the question showing ({"n": its number}): {"gone": [i, j]}.
func (s *Server) arenaHalf(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	var in struct {
		N *int `json:"n"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if in.N == nil {
		return errBadRequest
	}
	gone, err := s.game.ArenaHalf(r.Context(), user, id, *in.N)
	if err != nil {
		return err
	}
	return ok(w, map[string][]int{"gone": gone})
}

// arenaAnswer takes the player's answer ({"n": the question's number, "pick": i, "at": seconds, "double": bool}): it
// says nothing of it ({}).
func (s *Server) arenaAnswer(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	var in struct {
		N      *int     `json:"n"`
		Pick   *int     `json:"pick"`
		At     *float64 `json:"at"`
		Double bool     `json:"double"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if in.Pick == nil || in.N == nil {
		return errBadRequest
	}
	at := math.NaN() // none: the server's clock
	if in.At != nil {
		at = *in.At
	}
	if err := s.game.ArenaAnswer(r.Context(), user, id, *in.N, *in.Pick, at, in.Double); err != nil {
		return err
	}
	return ok(w, struct{}{})
}

// arenaReveal is the outcome of a question ({"n": its number}), once nobody can still answer it (409 too_early
// before); of the one before the question now, as it was; of one older, 409 behind (the match went on without the
// player).
func (s *Server) arenaReveal(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	var in struct {
		N *int `json:"n"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if in.N == nil {
		return errBadRequest
	}
	out, err := s.game.ArenaRevealed(r.Context(), user, id, *in.N)
	if err != nil {
		return err
	}
	return ok(w, out)
}

// arenaFinish plays the rest at once for a player out and done watching: their count and every seat's place.
func (s *Server) arenaFinish(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	out, err := s.game.ArenaFinish(r.Context(), user, id)
	if err != nil {
		return err
	}
	return ok(w, out)
}

// arenaLeave ends the match for the player ({"done": …}; null before the first question). It reads no body: the page
// sends it as it goes (navigator.sendBeacon), with any or none.
func (s *Server) arenaLeave(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.matchOf(r)
	if err != nil {
		return err
	}
	done, err := s.game.ArenaLeave(r.Context(), user, id)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"done": done})
}

// arenaShell is the Арена's own page: its style and script (the build's arena.css and arena.js), the fonts its first
// paint is in, and the client's version and clock (as the app's boot has them). Nothing of the player: the client asks.
var arenaShell = template.Must(template.New("arena").Parse(`<!doctype html>
<html lang="bg">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2340e6">
<title>Арена · Алманах</title>
<meta name="description" content="{{.Description}}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
{{with .Files}}{{range .Fonts}}<link rel="preload" href="/{{.}}" as="font" type="font/woff2" crossorigin>
{{end}}{{if .CSS}}<link rel="stylesheet" href="/{{.CSS}}">{{end}}
{{if .JS}}<script type="module" src="/{{.JS}}"></script>{{end}}{{end}}
<script type="application/json" id="boot">{{.Boot}}</script>
</head>
<body>
<div id="app">{{if not .Files.JS}}<p style="padding:2rem;font-family:system-ui">Арената още не е готова. Изпълни <code>go run ./cmd/build</code>.</p>{{end}}</div>
</body>
</html>
`))

// arenaFiles are what the Арена's page asks for at once: its own style and script, and the first fonts.
func arenaFiles(m map[string]string) files {
	f := files{CSS: m["arena.css"], JS: m["arena.js"]}
	for _, font := range assets.FirstFonts {
		if m[font] != "" {
			f.Fonts = append(f.Fonts, m[font])
		}
	}
	return f
}

// arenaPage sends the Арена's page: private to the browser as the app's pages are, and kept from search engines (only
// the front page and the privacy notice are theirs).
func (s *Server) arenaPage(w http.ResponseWriter, r *http.Request) {
	if !s.mayCall(r) {
		http.Error(w, errTooMany.message, http.StatusTooManyRequests)
		return
	}
	// only for a player with a profile: anyone else signs in first, and comes back here
	u, err := s.user(r)
	if err != nil {
		if r.Context().Err() == nil {
			slog.Error("arena page", "err", err)
			http.Error(w, "Нещо се обърка при нас. Опитай пак след малко.", http.StatusInternalServerError)
		}
		return
	}
	if u == nil || u.Guest() {
		w.Header().Set("Cache-Control", private)
		w.Header().Set("Vary", "Cookie")
		http.Redirect(w, r, "/signin?to=arena", http.StatusSeeOther)
		return
	}
	f := arenaFiles(s.files())
	boot, _ := json.Marshal(map[string]any{"version": s.cfg.Version, "now": time.Now().UnixMilli()})
	var out bytes.Buffer
	if err := arenaShell.Execute(&out, map[string]any{
		"Files": f, "Boot": template.JS(boot),
		"Description": "Двадесет играчи, три рунда и финал за двама. Отговаряй бързо и вярно, за да трупаш опит и да се изкачваш в класацията на България.",
	}); err != nil {
		http.Error(w, "Нещо се обърка при нас. Опитай пак след малко.", http.StatusInternalServerError)
		return
	}
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", private)
	h.Set("Vary", "Cookie")
	h.Set("X-Robots-Tag", "noindex")
	if link := f.link(); link != "" {
		h.Set("Link", link)
	}
	_, _ = w.Write(out.Bytes())
}
