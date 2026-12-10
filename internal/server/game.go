package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/play"
)

// today is the day screen's state: the day and its issue (play.Issue), on a national day or a name day its name (bank.DayName),
// the viewer's streak and run (if any), once it's played how many facts in pencil come back (recall; before it, how
// many will after it: pencil), whether they've finished a game yet, how many have played the day (and how well on
// average), and their friends' day (before it's played, a friend's answer to the player's shared question: answered;
// after, the friends who haven't played: notPlayed).
func (s *Server) today(w http.ResponseWriter, r *http.Request) error {
	u, err := s.user(r)
	if err != nil {
		return err
	}
	out, err := s.todayOf(r.Context(), u)
	if err != nil {
		return err
	}
	return ok(w, out)
}

// todayOf is the day screen's state for u (nil: a visitor), as GET /api/day sends it and the page of Днес has it
// in its boot (pages.go).
func (s *Server) todayOf(ctx context.Context, u *account.User) (map[string]any, error) {
	day := s.game.Today()
	out := map[string]any{"day": day, "issue": play.Issue(day), "streak": 0, "run": nil}
	chapters, err := s.game.IssueChapters(ctx, day)
	if err != nil {
		return nil, err
	}
	out["chapters"] = chapters
	if name := bank.DayName(day); name != "" {
		out["national"] = name
	}
	var viewer int64
	done := false // the viewer has finished the day's ten
	if u != nil {
		viewer = u.ID
		// The player's runs settled by their own clocks before anything of their days is read (the minute's sweep
		// does it as each day closes; this is for a look sooner): a day whose tenth ran out with nobody there counts
		// for the streak and its notices on the first look, as on the next.
		if err := s.game.SettleLeft(ctx, u.ID); err != nil {
			return nil, err
		}
		s.game.AfterWait(ctx, u.ID) // a game just finished: what it brought (its notes) is in
		streak, err := s.game.StreakOf(ctx, u.ID)
		if err != nil {
			return nil, err
		}
		out["streak"], out["spare"] = streak.Days, streak.Spare
		// What came of the days just missed, told on Днес once (play.TellStreak: the client says when it has): the
		// week forgave one; or it had forgiven what it does already and the streak ended, and a new one begins.
		recent := s.game.Now().In(play.Bulgaria).AddDate(0, 0, -3).Format(time.DateOnly)
		told, err := s.game.StreakTold(ctx, u.ID)
		if err != nil {
			return nil, err
		}
		if n := len(streak.Forgiven); n > 0 && streak.Forgiven[n-1] >= recent && told != "forgiven:"+streak.Forgiven[n-1] {
			out["forgiven"] = streak.Forgiven[n-1]
		}
		if e := streak.Ended; e != nil && e.On >= recent && e.Days >= 2 {
			if told != "ended:"+e.On {
				out["ended"] = e
			}
		} else if e != nil && out["forgiven"] == nil && streak.Days <= 1 {
			// Back after days away, the streak ended since the last day played (and not just now: that's told as its
			// end, above): welcomed back, once, never with a streak's number (an ended one is never named).
			last, err := s.game.LastDay(ctx, u.ID)
			if err != nil {
				return nil, err
			}
			if e.On > last && s.game.Away(last) && told != "back:"+last {
				out["back"] = map[string]any{"last": last}
			}
		}
		// Whether today is their first day (no game finished before it): its result says less of where they stand.
		if out["firstDay"], err = s.game.FirstDay(ctx, u.ID, day); err != nil {
			return nil, err
		}
		// A game that ended without its result on screen: its news is told on Днес, once (play/told.go).
		if untold, err := s.game.Untold(ctx, u.ID); err != nil {
			return nil, err
		} else if untold != 0 {
			out["untold"] = untold
		}
		// Yesterday's issue left half-way just before midnight, while it can still be finished (play.DayGrace): Днес
		// offers it first, with its own day, issue and chapters.
		if open, err := s.game.Unfinished(ctx, u.ID); err != nil {
			return nil, err
		} else if open != nil {
			chapters, err := s.game.IssueChapters(ctx, open.Day)
			if err != nil {
				return nil, err
			}
			midnight, _ := time.ParseInLocation(time.DateOnly, day, play.Bulgaria)
			y := map[string]any{"day": open.Day, "issue": play.Issue(open.Day), "chapters": chapters, "run": open,
				"until": midnight.Add(play.DayGrace).UnixMilli()}
			if name := bank.DayName(open.Day); name != "" {
				y["national"] = name
			}
			out["yesterday"] = y
		}
		var runID int64
		err = s.db.Read.QueryRowContext(ctx, `SELECT id FROM runs WHERE user_id = ? AND kind = 'day' AND day = ?`, u.ID, day).Scan(&runID)
		switch {
		case err == nil:
			st, err := s.game.State(ctx, u.ID, runID)
			if err != nil {
				return nil, err
			}
			out["run"] = st
			done = st.Done
			// Dealt by someone's shared link: its day, its sharer and the ask, kept (play.ViaOf).
			if v, err := s.game.ViaOf(ctx, u.ID, day); err != nil {
				return nil, err
			} else if v != nil {
				out["via"] = v
			}
			// Once the ten are played, how many facts in pencil come back today (play.RecallDue: none once begun).
			if done {
				if out["recall"], err = s.game.RecallDue(ctx, u.ID); err != nil {
					return nil, err
				}
				// And once it's played, how it went: the result says it under its dial.
				if r, err := s.game.RecalledOn(ctx, u.ID, day); err != nil {
					return nil, err
				} else if r != nil {
					out["recalled"] = r
				}
			}
		case !errors.Is(err, sql.ErrNoRows): // a failure to read is no "not started"
			return nil, err
		}
		if !done {
			// Before the ten: how many facts in pencil come back after them (the cover says so), and a friend's answer to
			// the question the player's shared link carries.
			if out["pencil"], err = s.game.RecallAhead(ctx, u.ID); err != nil {
				return nil, err
			}
			if a, err := s.game.Answered(ctx, day, u.ID); err != nil {
				return nil, err
			} else if a != nil {
				out["answered"] = a
			}
		}
	}
	board, err := s.game.BoardOf(ctx, day, viewer)
	if err != nil {
		return nil, err
	}
	// The player's place is told once they've played the day. How many played, and how well on average, is anyone's.
	if !done {
		board.Place = 0
	}
	out["board"] = board
	// Вечерта, as Днес says it: on the result, when tonight's is; on the cover, the player's place last night.
	if out["evening"], err = s.game.EveningLineOf(ctx, viewer, day); err != nil {
		return nil, err
	}
	if u != nil {
		friends, err := s.game.FriendsBoard(ctx, day, u.ID)
		if err != nil {
			return nil, err
		}
		out["friends"] = friends
		// Once the player has played: the friends who haven't yet, whom the result names under the rivals.
		if done {
			if out["notPlayed"], err = s.game.NotPlayed(ctx, day, u.ID); err != nil {
				return nil, err
			}
		}
		// No friend has played yet: whether there's any, for the boards to ask a player with none to add one.
		if friends == nil {
			var has bool
			if err := s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM friends WHERE user_id = ?)`, u.ID).
				Scan(&has); err != nil {
				return nil, err
			}
			out["befriended"] = has
		}
	}
	return out, nil
}

func (s *Server) startDay(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	if s.playedHere(r, s.game.Today()) {
		// This browser started today's issue already, as someone else: a run begun now writes grey (handoff.go).
		ctx = play.SecondPlay(ctx, u.ID)
	}
	// Via is the shared link the page was opened at („13-k4f2m7qa“), if any: a new run deals its question first
	// (play.StartDay). A start that sends none (no body) is any other.
	var in struct {
		Via string `json:"via"`
	}
	_ = readJSON(r, &in)
	if m := linkOf.FindStringSubmatch(in.Via); m != nil {
		issue, _ := strconv.Atoi(m[1])
		ctx = play.ByLink(ctx, issue, m[2])
	}
	st, err := s.game.StartDay(ctx, u.ID)
	if err != nil {
		return err
	}
	s.markPlayed(w, st.Day)
	return ok(w, st)
}

// startRecall is the player's recall today (play.StartRecall): the facts in pencil back a week after they last met
// them, once the day's ten are played.
func (s *Server) startRecall(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	if !s.limits.allow("recall:"+strconv.FormatInt(u.ID, 10), 120, time.Hour) {
		return errTooMany
	}
	st, err := s.game.StartRecall(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return ok(w, st)
}

// runOf is the player and the run a request names.
func (s *Server) runOf(r *http.Request) (int64, int64, error) {
	u, err := s.mustUser(r)
	if err != nil {
		return 0, 0, err
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0, 0, errNotFound
	}
	return u.ID, id, nil
}

func (s *Server) runState(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	st, err := s.game.State(r.Context(), user, id)
	if err != nil {
		return err
	}
	return ok(w, st)
}

func (s *Server) show(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	st, err := s.game.Show(r.Context(), user, id)
	if err != nil {
		return err
	}
	return ok(w, st)
}

// start starts a question's time once its pictures are in on the player's screen (play.Start).
func (s *Server) start(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	var in struct {
		N int `json:"n"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	st, err := s.game.Start(r.Context(), user, id, in.N)
	if err != nil {
		return err
	}
	return ok(w, st)
}

func (s *Server) answer(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	// InTime: the screen timed the answer within the question's limit, so it's taken if it comes within
	// play.LateGrace (play/late.go).
	var in struct {
		N      int             `json:"n"`
		Answer json.RawMessage `json:"answer"`
		InTime bool            `json:"inTime"`
		// Via is the shared day's link the page playing it was opened at („13-k4f2m7qa“), if any: a new player's first
		// game, ended, is counted as one who came by a link (play.ByLink), and nothing else is kept of it.
		Via string `json:"via"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	if m := linkOf.FindStringSubmatch(in.Via); m != nil {
		issue, _ := strconv.Atoi(m[1])
		ctx = play.ByLink(ctx, issue, m[2])
	}
	res, err := s.game.AnswerTimed(ctx, user, id, in.N, in.Answer, in.InTime)
	if err != nil {
		return err
	}
	// The day's ten played: the facts in pencil back today are the last question's way on (Повторение).
	if res.State.Done && res.State.Kind == "day" {
		if res.Recall, err = s.game.RecallDue(ctx, user); err != nil {
			return err
		}
	}
	return ok(w, res)
}

func (s *Server) review(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	items, err := s.game.Review(r.Context(), user, id)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"questions": items})
}

// reviewFriends is how the player's friends did with each of the day's questions, for its questions gone over
// (play.FriendsOn): asked as the dialog opens, so a friend who played since is there.
func (s *Server) reviewFriends(w http.ResponseWriter, r *http.Request) error {
	user, id, err := s.runOf(r)
	if err != nil {
		return err
	}
	friends, err := s.game.FriendsOn(r.Context(), user, id)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"friends": friends})
}

func (s *Server) stats(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	st, err := s.game.StatsOf(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return ok(w, st)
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
