package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"sync"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/card"
	"github.com/almanac-bg/almanac/internal/play"
)

// Sharing the day's result (play/share.go): the link a player shares, made as they first share their day (POST
// /api/runs/{id}/share: the text to share, ending with it); the page it opens (/d/<issue>-<code>: the app, with the
// shared day in its boot, which shows the day's issue to play while it lasts, and the card in its preview: pages.go);
// and the card (GET /card/<issue>-<shape>.png: internal/card, drawn with the issue's chapters; a link that carries a
// question, /card/<issue>-<code>-<known>-<name>.png: that question's card, internal/card.DrawQuestion).
//
// What it costs, if one network does it all day: a link is made once for each finished day, and asked for within
// sharesPlayer a player and sharesNet a network an hour (with their site's); a card is the same for every result of
// one shape on one day, so one is drawn once and kept (cardsKept, the newest), drawn at most cardsDrawing at once,
// and a network may have the server draw cardsNet an hour (its site cardsSite): past those it gets the game's picture
// instead, marked a stand-in (standIn). Previews (Viber's, Messenger's) ask from their own networks, for every chat a link is sent to: the card is
// cached by them and by Cloudflare too, for a week (its address says all it shows). A question's card is one link's:
// its address names the link, how many in a hundred know the question as it's drawn (or x, too few to say) and a
// hash of the sharer's first name, so that a card cached never says an old number or name; drawn only as the link
// says it now, never as an address asks (one that asks otherwise, from before the number moved, gets it as it is now,
// cached nowhere).

const (
	sharesPlayer = 30
	sharesNet    = 120
	sharesSite   = 600
	cardsNet     = 200
	cardsSite    = 1000
	cardsKept    = 200
	cardsDrawing = 2
)

// sharePath is a shared day's link (play.Share.Path), and cardName a card's file: only as cardOf spells it (the issue
// without a leading zero, then its ten marks), so that no card is drawn, kept or cached under a second name.
var (
	sharePath    = regexp.MustCompile(`^/d/([0-9]{1,5})-([a-z2-9]{8})$`)
	cardName     = regexp.MustCompile(`^([1-9][0-9]{0,4})-([0-3]{10})\.png$`)
	questionCard = regexp.MustCompile(`^([1-9][0-9]{0,4})-([a-z2-9]{8})-(100|[1-9]?[0-9]|x)-([0-9a-f]{6})\.png$`)
)

// standIn is the header that marks the site's picture sent in a card's place, past its budget: whatever fetches it
// can tell it isn't the day's; a link's preview shows the picture as it is.
const standIn = "X-Stand-In"

// siteImage is the site's own picture (card.Site), drawn once.
var siteImage = sync.OnceValues(card.Site)

// sitePicture serves the site's own picture (GET /og.png): what a link to any page but a shared day shows, and a
// card's stand-in past its budget.
func (s *Server) sitePicture(w http.ResponseWriter, r *http.Request) {
	b, err := siteImage()
	if err != nil {
		slog.Error("site picture", "err", err)
		http.Error(w, "Нещо се обърка при нас. Опитай пак след малко.", http.StatusInternalServerError)
		return
	}
	// Its address names no version, but it changes only with a release that redraws it, and a day late is harmless:
	// previewers ask for it with every link to the site.
	if w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "public, max-age=86400")
	}
	w.Header().Set("Content-Type", "image/png")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(b))
}

// share makes the link to a player's finished day, or gives the one it has, with the text to share.
func (s *Server) share(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	// The result shows the day's link as its card (the question it carries) on every visit: only a link made anew
	// counts against the limits, one given again costs a read.
	var made bool
	if err := s.db.Read.QueryRowContext(r.Context(), `SELECT EXISTS (SELECT 1 FROM shares WHERE run_id = ?)`, id).
		Scan(&made); err != nil {
		return err
	}
	if !made && (!s.limits.allow("share:"+strconv.FormatInt(user, 10), sharesPlayer, time.Hour) ||
		!s.allowFrom(r, "share", sharesNet, sharesSite, time.Hour)) {
		return errTooMany
	}
	sh, err := s.game.Share(r.Context(), user, id)
	if err != nil {
		return err
	}
	// The text it's shared with is the client's (game/share.ts): one wording, made where it's shared. With it the card
	// (the link's own), what the link says of its sharer (their first name), and the question it carries, for the
	// result to show the card as it goes: its chapter, its words, how many in a hundred know it (−1: too few to say).
	out := map[string]any{"url": s.cfg.PublicURL + sh.Path(), "card": cardOf(sh, s.cfg.Version),
		"name": sh.Name, "asked": sh.Asked != nil}
	if a := sh.Asked; a != nil {
		out["question"] = map[string]any{"chapter": a.Chapter, "text": a.Text, "known": a.Known}
	}
	return ok(w, out)
}

// sent marks the player's shared day as sent („Изпрати“ used: play.Sent), what /admin counts as a day shared.
func (s *Server) sent(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	if err := s.game.Sent(r.Context(), user, id); err != nil {
		return err
	}
	return ok(w, map[string]any{})
}

// sharedOf is the shared day a page's path is the link to, if it's one that is.
func (s *Server) sharedOf(r *http.Request) (play.Share, bool) {
	m := sharePath.FindStringSubmatch(r.URL.Path)
	if m == nil {
		return play.Share{}, false
	}
	issue, _ := strconv.Atoi(m[1])
	sh, err := s.game.Shared(r.Context(), issue, m[2])
	return sh, err == nil
}

// cardOf is where a shared day's card is, as the release that draws it names it: a card is kept a week wherever it's
// cached (the browser, Cloudflare, the apps' previews), so a release that draws cards anew asks for them under a new
// address (?v=, which the card's handler ignores: game/share.ts, cardPath, the same) and no old drawing is shared.
func cardOf(sh play.Share, version string) string {
	p := "/card/" + cardFile(sh)
	if version != "" {
		p += "?v=" + url.QueryEscape(version)
	}
	return p
}

// cardFile is a shared day's card's file: its question's, if the link carries one, else its shape's.
func cardFile(sh play.Share) string {
	if sh.Asked == nil {
		return fmt.Sprintf("%d-%s.png", sh.Issue, sh.Shape)
	}
	known := "x"
	if sh.Asked.Known >= 0 {
		known = strconv.Itoa(sh.Asked.Known)
	}
	name := sha256.Sum256([]byte(sh.Name))
	return fmt.Sprintf("%d-%s-%s-%x.png", sh.Issue, sh.Code, known, name[:3])
}

// cards are the cards drawn, kept by their file's name, and the turns to draw one.
type cards struct {
	mu    sync.Mutex
	drawn map[string][]byte
	turns chan struct{}
}

func newCards() *cards {
	return &cards{drawn: map[string][]byte{}, turns: make(chan struct{}, cardsDrawing)}
}

func (c *cards) get(name string) []byte {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.drawn[name]
}

// draw draws a card (drawing), when its turn comes, and keeps it, unless it's to be kept nowhere (name ""): in place of
// one of the others (any), once there are cardsKept.
func (c *cards) draw(ctx context.Context, name string, drawing func() ([]byte, error)) ([]byte, error) {
	select {
	case c.turns <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	b, err := func() ([]byte, error) {
		defer func() { <-c.turns }() // the turn given back however the drawing ends, a panic in it included
		return drawing()
	}()
	if err != nil || name == "" {
		return b, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.drawn) >= cardsKept {
		for k := range c.drawn {
			delete(c.drawn, k)
			break
		}
	}
	c.drawn[name] = b
	return b, nil
}

// card is a shared day's card: the issue's (one that has come out) and the shape's in its name, nothing else; or a
// shared question's, its link's as it stands (cardFile).
func (s *Server) card(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("file")
	m, q := cardName.FindStringSubmatch(name), questionCard.FindStringSubmatch(name)
	issue := 0
	if m != nil {
		issue, _ = strconv.Atoi(m[1])
	} else if q != nil {
		issue, _ = strconv.Atoi(q[1])
	}
	if issue < 1 || issue > play.Issue(s.game.Today()) {
		http.NotFound(w, r)
		return
	}
	cache := "public, max-age=604800"
	b := s.cards.get(name)
	if b == nil {
		if !s.allowFrom(r, "card", cardsNet, cardsSite, time.Hour) {
			// Past its budget: the game's own picture, for now.
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set(standIn, "1")
			s.sitePicture(w, r)
			return
		}
		day := play.IssueDay(issue)
		var drawing func() ([]byte, error)
		keep := name
		if q != nil {
			sh, err := s.game.Shared(r.Context(), issue, q[2])
			if errors.Is(err, play.ErrNoRun) || err == nil && sh.Asked == nil {
				http.NotFound(w, r)
				return
			}
			if err != nil {
				s.cardFailed(w, r, err)
				return
			}
			if cardFile(sh) != name {
				// Asked by an address from before the number or the name moved: as it is now, cached nowhere.
				keep, cache = "", "no-store"
			}
			drawing = func() ([]byte, error) {
				return card.DrawQuestion(card.Question{Date: play.DateWords(day), National: bank.DayName(day),
					Chapter: sh.Asked.Chapter, Text: sh.Asked.Text, Known: sh.Asked.Known, Name: sh.Name, Shape: sh.Shape})
			}
		} else {
			chapters, err := s.game.IssueChapters(r.Context(), day)
			if err != nil {
				s.cardFailed(w, r, err)
				return
			}
			drawing = func() ([]byte, error) {
				return card.Draw(card.Card{Issue: issue, Date: play.DateWords(day), National: bank.DayName(day),
					Chapters: chapters, Shape: m[2]})
			}
		}
		var err error
		if b, err = s.cards.draw(r.Context(), keep, drawing); err != nil {
			s.cardFailed(w, r, err)
			return
		}
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", cache)
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(b))
}

// cardFailed answers a card that couldn't be drawn.
func (s *Server) cardFailed(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() == nil {
		slog.Error("card", "err", err)
	}
	http.Error(w, "Нещо се обърка при нас. Опитай пак след малко.", http.StatusInternalServerError)
}
