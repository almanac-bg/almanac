package seed

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/play"
)

// as is the context a player's requests come in.
func (w *world) as(*player) context.Context { return w.ctx }

// picks are a run's questions, as it holds them.
func (w *world) picks(runID int64) ([]play.Pick, error) {
	var s string
	if err := w.one(&s, `SELECT questions FROM runs WHERE id = ?`, runID); err != nil {
		return nil, err
	}
	var p []play.Pick
	return p, json.Unmarshal([]byte(s), &p)
}

// right says whether a player gets a question right: by their strength, and how hard it is.
func (w *world) right(p *player, d bank.Dealt) bool {
	chance := p.skill
	switch d.Question().Base().Difficulty {
	case bank.Easy:
		chance += 0.15
	case bank.Hard:
		chance -= 0.2
	}
	return w.chance(chance)
}

// took is how long a player takes over a question: about their pace, never quicker than a person reads, and within
// its time.
func (w *world) took(p *player, d bank.Dealt) time.Duration {
	limit := play.Limit(d.Question())
	t := time.Duration(float64(p.pace) * (0.6 + 0.8*w.r.Float64()))
	if limit > 20*time.Second {
		t += 6 * time.Second // an order, a match: more to do
	}
	return min(max(t, 2500*time.Millisecond), limit-time.Second)
}

// answerTo is an answer to a deal as a player's screen sends it: the right one, or a wrong one (another option, a
// number far off, the other of true or not, every pair one along, every item the other way, an order backwards).
func answerTo(d bank.Dealt, right bool) json.RawMessage {
	reveal, _ := json.Marshal(d.Reveal(nil))
	var r map[string]any
	_ = json.Unmarshal(reveal, &r)
	for _, k := range []string{"pick", "value", "truth", "sides", "pairs", "order"} {
		v, ok := r[k]
		if !ok {
			continue
		}
		if !right {
			switch k {
			case "pick":
				v = (int(v.(float64)) + 1) % bank.ChoiceOptions
			case "value":
				x := v.(float64)
				if n, ok := d.Question().(*bank.Number); ok {
					v = x + 10*max(n.Tolerance, 0.1)*max(x, 1) + 7
				} else {
					v = x*3 + 7
				}
			case "truth":
				v = !v.(bool)
			case "sides":
				s := v.([]any)
				for i, x := range s {
					s[i] = 1 - int(x.(float64))
				}
			case "pairs":
				s := v.([]any)
				v = append(s[1:], s[0])
			case "order":
				s := v.([]any)
				for i, j := 0, len(s)-1; i < j; i, j = i+1, j-1 {
					s[i], s[j] = s[j], s[i]
				}
			}
		}
		out, _ := json.Marshal(map[string]any{k: v})
		return out
	}
	return json.RawMessage(`null`)
}

// playRun plays a run of the player's own to its end (or, with stop >= 0, leaves it after that many answers), as
// their screen does: each question shown (started once its pictures are in), answered at their pace, its answer read.
// Now and then the time runs out on one.
func (w *world) playRun(p *player, s play.State, stop int) (play.State, error) {
	ctx := w.as(p)
	picks, err := w.picks(s.ID)
	if err != nil {
		return s, err
	}
	for !s.Done && !w.over() {
		if stop >= 0 && s.At >= stop {
			return s, nil
		}
		if s, err = w.g.Show(ctx, p.id, s.ID); err != nil {
			return s, fmt.Errorf("show: %w", err)
		}
		if s.Done || s.Question == nil {
			break
		}
		if s.Question.StartsMs > 0 {
			w.wait(w.between(300*time.Millisecond, 2*time.Second))
			if s, err = w.g.Start(ctx, p.id, s.ID, s.Question.N); err != nil {
				return s, fmt.Errorf("start: %w", err)
			}
		}
		n := s.Question.N
		d, ok := w.g.Deal(picks[n])
		if !ok {
			return s, fmt.Errorf("can't deal %s", picks[n].ID)
		}
		if w.chance(0.02) { // gone to make tea
			w.wait(play.Limit(d.Question()) + 5*time.Second)
			continue
		}
		w.wait(w.took(p, d))
		res, err := w.g.Answer(ctx, p.id, s.ID, n, answerTo(d, w.right(p, d)))
		if errors.Is(err, play.ErrOutOfStep) {
			continue // its time ran out meanwhile: the next look moves on
		}
		if err != nil {
			return s, fmt.Errorf("answer: %w", err)
		}
		s = res.State
		w.wait(w.between(2*time.Second, 9*time.Second)) // the answer and its fact, read
	}
	if s.Done {
		p.last = s.ID // its news is told as the visit ends (news)
	}
	return s, nil
}

// news is what a visit's last result screen tells (play.Game.NewsOf): everything the visit's games earned, told as
// told, as a player sees it once they look.
func (w *world) news(p *player) error {
	if p.last == 0 {
		return nil
	}
	_, err := w.g.NewsOf(w.as(p), p.id, p.last)
	p.last = 0
	return err
}

// dayRun is the player's day's ten, played.
func (w *world) dayRun(p *player) error {
	s, err := w.g.StartDay(w.as(p), p.id)
	if err != nil {
		return fmt.Errorf("day: %w", err)
	}
	if s.Done {
		return nil
	}
	if s, err = w.playRun(p, s, -1); err != nil {
		return fmt.Errorf("day: %w", err)
	}
	if s.Done {
		p.played[w.day] = true
	}
	return nil
}

// recallRun is the player's Повторение after the day's ten, if facts are back (play.Game.StartRecall), maybe left
// half-way.
func (w *world) recallRun(p *player) error {
	s, err := w.g.StartRecall(w.as(p), p.id)
	if errors.Is(err, play.ErrNoRecall) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("recall: %w", err)
	}
	stop := -1
	if w.chance(0.05) {
		stop = w.r.IntN(max(1, s.Total))
	}
	if _, err := w.playRun(p, s, stop); err != nil {
		return fmt.Errorf("recall: %w", err)
	}
	return nil
}
