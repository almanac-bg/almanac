package server

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/card"
	"github.com/almanac-bg/almanac/internal/play"
)

// Статистики (play/statistics.go): GET /api/me/statistics?period=2027-06 is a player's own numbers, and GET
// /api/me/statistics/card?kind=rose&period=…&story=1&name=1 one thing of them as a picture to share (card/stat.go).
// Both are the signed-in player's alone: there's no page or link where anyone else sees them, so what's shared is only
// the picture the player sends, with their name only if they ask for it. A card is drawn for each asking and kept
// nowhere, not here and not in a cache between, and takes its turn with the shared days' (cards.turns), its network's
// allowance its own: these never use up a link's picture.

const (
	statsPlayer     = 600 // numbers asked for, a player an hour
	statCardsPlayer = 120
	// roseFrom is how many questions a topic needs for its petal to be a share (statwords.ts, enough).
	roseFrom = 3
)

// statistics is the player's numbers over a period.
func (s *Server) statistics(w http.ResponseWriter, r *http.Request) error {
	_, st, err := s.statisticsOf(r)
	if err != nil {
		return err
	}
	return ok(w, st)
}

func (s *Server) statisticsOf(r *http.Request) (*account.User, play.Statistics, error) {
	u, err := s.mustUser(r)
	if err != nil {
		return nil, play.Statistics{}, err
	}
	if !s.limits.allow("statistics:"+strconv.FormatInt(u.ID, 10), statsPlayer, time.Hour) {
		return nil, play.Statistics{}, errTooMany
	}
	st, err := s.game.StatisticsOf(r.Context(), u.ID, r.URL.Query().Get("period"))
	return u, st, err
}

// statisticsCard is one thing of the player's numbers as a picture.
func (s *Server) statisticsCard(w http.ResponseWriter, r *http.Request) error {
	u, st, err := s.statisticsOf(r)
	if err != nil {
		return err
	}
	if !s.limits.allow("statcard:"+strconv.FormatInt(u.ID, 10), statCardsPlayer, time.Hour) ||
		!s.allowFrom(r, "stat-card", cardsNet, cardsSite, time.Hour) {
		return errTooMany
	}
	q := r.URL.Query()
	c, has := s.statCard(q.Get("kind"), st)
	if !has {
		return errNotFound
	}
	c.Story = q.Get("story") == "1"
	if q.Get("name") == "1" {
		if card.CanSign(u.Name) {
			look, err := s.game.LookOf(r.Context(), u.ID)
			if err != nil {
				return err
			}
			c.Name, c.Avatar = u.Name, look.Avatar
		} else {
			w.Header().Set("X-Almanac-Name", "omitted")
		}
	}
	b, err := s.cards.drawStat(r.Context(), c)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "private, no-store")
	_, err = w.Write(b)
	return err
}

// statCard is a card of a kind (card.StatKinds) of some numbers; false where they have nothing for it yet.
func (s *Server) statCard(kind string, st play.Statistics) (card.Stat, bool) {
	c := card.Stat{Kind: kind, Period: play.PeriodWords(st.Period), Right: st.Right, Asked: st.Asked, Possible: st.Possible,
		From: st.From, To: st.To}
	if st.Issues == 0 {
		return c, false
	}
	switch kind {
	case "rose":
		for _, ch := range st.Chapters {
			if ch.Asked < roseFrom {
				return c, false
			}
			c.Petals = append(c.Petals, card.Petal{Chapter: ch.ID, Right: ch.Right, Asked: ch.Asked})
		}
	case "days":
		c.Right, c.Asked = st.Known, 0
		for _, d := range st.Days {
			c.Asked += d.Asked
			c.Days = append(c.Days, card.StatDay{Day: d.Day, Issue: d.Issue, Points: d.Points})
		}
	case "animal":
		if st.Animal == nil {
			return c, false
		}
		c.Animal, c.Like, c.Says = st.Animal.ID, st.Animal.Name(), st.Animal.Says(true)
	case "points":
		if st.Versus == nil {
			return c, false
		}
		c.Ahead, c.Mine, c.All = st.Versus.Ahead, st.Versus.Mine, st.Versus.All
		// The picture compares the two series over the same issues, even when today's score is in already.
		for _, d := range st.Days {
			if d.All != nil {
				c.Days = append(c.Days, card.StatDay{Day: d.Day, Issue: d.Issue, Points: d.Points, All: d.All})
			}
		}
	case "rare":
		if len(st.Rare) == 0 {
			return c, false
		}
		f := st.Rare[0]
		c.Chapter, c.Issue = f.Chapter, f.Issue
		if f.Players > 0 && 100*f.Right >= f.Players {
			c.Knew = int(math.Round(float64(100*f.Right) / float64(f.Players)))
		}
		for _, cat := range s.bank.Load().Categories {
			if cat.ID == f.Chapter {
				c.Topic = cat.Name
			}
		}
	default:
		return c, false
	}
	return c, true
}

// drawStat draws a statistics card when its turn comes.
func (c *cards) drawStat(ctx context.Context, of card.Stat) ([]byte, error) {
	select {
	case c.turns <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-c.turns }()
	return card.DrawStat(of)
}
