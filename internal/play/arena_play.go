package play

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/store"
)

// A match as the database keeps it, call by call (arena.go has the rules): each call reads the match, plays its step on
// the state and writes it back in one transaction of the game's one writer, so a retry, a second tab or a restart of
// the server changes nothing. The questions are dealt as the match starts, one for each it can ask (the deck: drawn
// as a chapter's game is, by the player's past, those they haven't seen first: drawArena), and each counts as seen by
// the player once served (arena_answers), whether they were still in to answer it or watching.

// arenaNames are the people-like names the others go by, and arenaNicks the rest's: one word each, no numbers (the
// mockup's names24 and nicks). No two seats of a match share a name.
var (
	arenaNames = []string{
		"Краси", "Деси", "Ники", "Мария", "Ивайло", "Звездичка", "Боби", "Тони", "Галя", "Сашо", "Владо", "Рая",
		"Митко", "Ели", "Калина", "Стефо", "Яна", "Пламен", "Теди", "Ками", "Мони", "Пепи", "Лъчо", "Ваня",
	}
	arenaNicks = []string{
		"Енигма", "Зенит", "Импулс", "Квазар", "Пулсар", "Ребус", "Орбита", "Спектър", "Призма", "Фантом", "Мистерия",
		"Нокаут", "Гамбит", "Ураган", "Циклон", "Сянка", "Неон", "Хаос", "Титан", "Блиц", "Абсолют", "Вектор", "Парадокс",
		"Синапс", "Гравитация", "Мат",
	}
)

// True and not, as a true-or-not's two options show.
const (
	arenaTrue  = "Вярно"
	arenaFalse = "Невярно"
)

// arenaOpponent is a simulated seat near the player's опит: within 150 either way; knowing a little more or less
// than most players (edge), and reading at a pace of their own, from a slow reader's to a quick one's (about 180 to
// 260 words a minute). Neither comes of the опит shown, so that it says nothing of how a seat will play (a room drawn
// again and again, for the weakest-looking, gains nothing).
func arenaOpponent(name string, exp int, r *rand.Rand) arenaSeat {
	return arenaSeat{
		Name: name,
		Exp:  max(0, int(jsRound(float64(exp)+between(r, -150, 150)))),
		Edge: between(r, -0.12, 0.12),
		WPS:  between(r, 3, 4.4),
	}
}

func between(r *rand.Rand, a, b float64) float64 { return a + r.Float64()*(b-a) }

// arenaSeatsFor seats a match as the room fills (the mockup's queue): those the front page showed sitting by the
// player first (seated: people's names only, none twice, the rest passed over), then the player, then people until
// 14 to 17 of them are in, then nicknames to the twenty.
func arenaSeatsFor(name string, exp int, seated []string, r *rand.Rand) []arenaSeat {
	used := map[string]bool{name: true}
	var seats []arenaSeat
	for _, n := range seated {
		if len(seats) == ArenaSeats-1 {
			break
		}
		if slices.Contains(arenaNames, n) && !used[n] {
			used[n] = true
			seats = append(seats, arenaOpponent(n, exp, r))
		}
	}
	seats = append(seats, arenaSeat{Name: name, Exp: exp, You: true})
	from := func(names []string) (string, bool) {
		var free []string
		for _, n := range names {
			if !used[n] {
				free = append(free, n)
			}
		}
		if len(free) == 0 {
			return "", false
		}
		n := free[r.IntN(len(free))]
		used[n] = true
		return n, true
	}
	people := 14 + r.IntN(4)
	for len(seats) < 1+people {
		n, ok := from(arenaNames)
		if !ok {
			break
		}
		seats = append(seats, arenaOpponent(n, exp, r))
	}
	for len(seats) < ArenaSeats {
		n, ok := from(arenaNicks)
		if !ok {
			n, _ = from(arenaNames)
		}
		seats = append(seats, arenaOpponent(n, exp, r))
	}
	return seats
}

// arenaPlayable is whether the Арена can ask a question: a choice without pictures (none over it, none as options),
// or a true-or-not without a picture, of a kind the game deals.
func arenaPlayable(q bank.Question) bool {
	if !bank.Playable(q) || q.Extra().Image != nil {
		return false
	}
	switch q := q.(type) {
	case *bank.Choice:
		return len(q.Pictures) == 0
	case *bank.TrueFalse:
		return true
	}
	return false
}

// drawArena deals a match's deck: a question for each of its difficulties (slots), of the Арена's kinds, never one
// barred (the days ahead's: DayQuestions), none twice (nor one in taken): those the player has seen least first
// (seen: seenAmong), then of a difficulty that fits, then one somebody has met (met), which the days to come won't
// take (Draw does the same).
func drawArena(b *bank.Bank, slots []bank.Difficulty, seen map[string]int, barred, met, taken map[string]bool,
	r *rand.Rand) []arenaCard {
	var pool []bank.Question
	for _, q := range b.Live("", "") {
		if arenaPlayable(q) {
			pool = append(pool, q)
		}
	}
	dealt := map[string]bool{}
	allowed := func(q bank.Question) bool {
		id := q.Base().ID
		return !dealt[id] && !taken[id] && !barred[id]
	}
	var deck []arenaCard
	for _, d := range slots {
		// No type asked: a choice or a true-or-not, of the difficulty if any is left (choose's fit by difficulty).
		q := choose(pool, slot{difficulty: d}, allowed, seenCount(seen), metFirst(nil, met), r)
		if q == nil {
			return deck
		}
		dealt[q.Base().ID] = true
		deck = append(deck, arenaCard{ID: q.Base().ID, D: d})
	}
	return deck
}

// ArenaSeat is a seat as the match shows it.
type ArenaSeat struct {
	Seat int    `json:"seat"`
	Name string `json:"name"`
	Exp  int    `json:"exp"`
	You  bool   `json:"you"`
}

// ArenaStarted is a match just started: its id and its seats, in the order they sat.
type ArenaStarted struct {
	ID    int64       `json:"-"`
	Seats []ArenaSeat `json:"seats"`
}

// ArenaStart starts a match: the player's open one (if any) is closed first, as left, and what the front page said
// of leaving and of time away is said no more. The seated are the names the front page showed by the player.
func (g *Game) ArenaStart(ctx context.Context, userID int64, seated []string) (ArenaStarted, error) {
	if err := g.arenaFallDue(ctx); err != nil {
		return ArenaStarted{}, err
	}
	seen, err := g.seenAmong(ctx, []int64{userID})
	if err != nil {
		return ArenaStarted{}, err
	}
	r := rand.New(rand.NewPCG(newSeed(), newSeed()))
	var out ArenaStarted
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		now := g.Now()
		if err := g.arenaJoin(tx, userID); err != nil {
			return err
		}
		if err := g.arenaClose(tx, userID, now, false); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE arena_players SET note = NULL, away = NULL WHERE user_id = ?`, userID); err != nil {
			return err
		}
		var name string
		var exp int
		if err := tx.QueryRow(`SELECT u.name, a.exp FROM users u JOIN arena_players a ON a.user_id = u.id
			WHERE u.id = ?`, userID).Scan(&name, &exp); err != nil {
			return err
		}
		bars, err := g.days(tx)
		if err != nil {
			return err
		}
		slots := arenaSlots(r)
		deck := drawArena(g.Bank(), slots, seen, bars.all, bars.met, nil, r)
		if len(deck) < len(slots) {
			return ErrNoQuestion
		}
		m := arenaMatch{Seats: arenaSeatsFor(name, exp, seated, r), Deck: deck}
		state, err := json.Marshal(m)
		if err != nil {
			return err
		}
		res, err := tx.Exec(`INSERT INTO arena_matches (user_id, created, touched, state) VALUES (?, ?, ?, ?)`,
			userID, store.Ms(now), store.Ms(now), string(state))
		if err != nil {
			return err
		}
		if out.ID, err = res.LastInsertId(); err != nil {
			return err
		}
		for i, s := range m.Seats {
			out.Seats = append(out.Seats, ArenaSeat{Seat: i, Name: s.Name, Exp: s.Exp, You: s.You})
		}
		return nil
	})
	return out, err
}

// ArenaQuestion is a question as the match shows it: its chapter's name, its words, its options (shuffled; a
// true-or-not's two, Вярно and Невярно).
type ArenaQuestion struct {
	Cat     string   `json:"cat"`
	Text    string   `json:"text"`
	Options []string `json:"options"`
	TF      bool     `json:"tf"`
}

// ArenaPlan is when a simulated seat answers the question: nothing else of it shows before the reveal.
type ArenaPlan struct {
	Seat int     `json:"seat"`
	At   float64 `json:"at"`
}

// ArenaNext is the question now (next), or Over once the match has ended.
type ArenaNext struct {
	Over  bool           `json:"over,omitempty"`
	Round int            `json:"round"`
	K     int            `json:"k"`
	Final bool           `json:"final"`
	Q     *ArenaQuestion `json:"q"`
	Plans []ArenaPlan    `json:"plans"`
}

// ArenaNextQuestion serves the match's next question and starts its clock; while one is showing (not revealed yet),
// that one again, its clock as it was.
func (g *Game) ArenaNextQuestion(ctx context.Context, userID, id int64) (ArenaNext, error) {
	// how hard each question is for the game's players, which the simulated seats answer by: kept, read before the
	// writer is taken
	hard, err := g.hardness(ctx)
	if err != nil {
		return ArenaNext{}, err
	}
	var out ArenaNext
	err = g.arenaStep(ctx, userID, id, func(tx *sql.Tx, m *arenaMatch, now time.Time) (bool, error) {
		if m.Over {
			out = ArenaNext{Over: true}
			return false, nil
		}
		if m.Ask == nil || m.Ask.Revealed {
			if err := g.arenaDeal(ctx, tx, hard, userID, id, m, now); err != nil {
				return false, err
			}
		}
		ask := m.Ask
		out = ArenaNext{Round: min(m.Round, finalRound), K: m.K, Final: m.Round >= finalRound,
			Q:     &ArenaQuestion{Cat: ask.Cat, Text: ask.Text, Options: ask.Options, TF: ask.TF},
			Plans: []ArenaPlan{}}
		for _, p := range ask.Plans {
			out.Plans = append(out.Plans, ArenaPlan{Seat: p.Seat, At: p.At})
		}
		return ask.Served == store.Ms(now), nil
	})
	return out, err
}

// arenaDeal serves the deck's question for now: its options shuffled, the others' plans, kept as seen by the player.
// One gone from the bank since the match started, or drawn since for a day (KeepDays may draw one mid-match: the
// days' questions are never the Арена's), is replaced by another, drawn as the deck was.
func (g *Game) arenaDeal(ctx context.Context, tx *sql.Tx, hard *hardnesses, userID, id int64, m *arenaMatch,
	now time.Time) error {
	b := g.Bank()
	r := rand.New(rand.NewPCG(newSeed(), newSeed()))
	c := m.Deck[m.card()]
	bars, err := g.days(tx)
	if err != nil {
		return err
	}
	q, ok := b.Get(c.ID)
	if !ok || !arenaPlayable(q) || bars.all[c.ID] {
		seen := map[string]bool{}
		if err := seenBy(ctx, tx, userID, seen); err != nil {
			return err
		}
		stale := map[string]int{}
		for q := range seen {
			stale[q] = 1
		}
		taken := map[string]bool{}
		for _, d := range m.Deck {
			taken[d.ID] = true
		}
		more := drawArena(b, []bank.Difficulty{c.D}, stale, bars.all, bars.met, taken, r)
		if len(more) == 0 {
			return ErrNoQuestion
		}
		m.Deck[m.card()] = more[0]
		q, _ = b.Get(more[0].ID)
	}
	ask := &arenaAsk{ID: q.Base().ID, Text: q.Base().Text, Served: store.Ms(now)}
	for _, cat := range b.Categories {
		if cat.ID == q.Base().Category {
			ask.Cat = cat.Name
		}
	}
	switch q := q.(type) {
	case *bank.Choice:
		ask.Options = append([]string{q.Answer}, q.Wrong...)
		order := r.Perm(len(ask.Options))
		shown := make([]string, len(order))
		for i, o := range order {
			shown[i] = ask.Options[o]
			if o == 0 {
				ask.Right = i
			}
		}
		ask.Options = shown
	case *bank.TrueFalse:
		ask.Options, ask.TF = []string{arenaTrue, arenaFalse}, true
		if !q.Answer {
			ask.Right = 1
		}
	}
	words := len(strings.Fields(ask.Text))
	for _, o := range ask.Options {
		words += len(strings.Fields(o))
	}
	known := 1 / (1 + math.Exp(hard.of(q)))
	ask.Plans = m.plans(arenaQ{D: c.D, TF: ask.TF, Words: words, Known: known}, len(ask.Options), ask.Right, r)
	m.Ask = ask
	m.N++
	_, err = tx.Exec(`INSERT INTO arena_answers (match_id, n, question_id, at) VALUES (?, ?, ?, ?)`,
		id, m.N-1, ask.ID, ask.Served)
	return err
}

// ArenaHalf takes two wrong options off the question showing („50 на 50“), and says which. Its time on the clock is
// when it came, before it waits for the writer, as an answer's is.
func (g *Game) ArenaHalf(ctx context.Context, userID, id int64) ([]int, error) {
	came := g.Now()
	var gone []int
	err := g.arenaStep(ctx, userID, id, func(_ *sql.Tx, m *arenaMatch, _ time.Time) (bool, error) {
		// one sent before this question was served is for the one before it, not this
		if m.Ask == nil || came.UnixMilli() < m.Ask.Served {
			return false, ErrArenaStep
		}
		var err error
		gone, err = m.half(came.Sub(time.UnixMilli(m.Ask.Served)), rand.New(rand.NewPCG(newSeed(), newSeed())))
		return false, err
	})
	return gone, err
}

// ArenaAnswer takes the player's answer to the question showing: the option's index as shown, and when their screen
// says it was given (seconds since it showed). Nothing of the outcome shows before the reveal. It's on the clock as
// it came, before it waits for the writer: a wait there (another's write) never costs the player time.
func (g *Game) ArenaAnswer(ctx context.Context, userID, id int64, pick int, at float64, double bool) error {
	came := g.Now()
	return g.arenaStep(ctx, userID, id, func(tx *sql.Tx, m *arenaMatch, _ time.Time) (bool, error) {
		// one sent before this question was served is for the one before it, not this
		if m.Ask == nil || came.UnixMilli() < m.Ask.Served {
			return false, ErrArenaStep
		}
		if err := m.answer(came.Sub(time.UnixMilli(m.Ask.Served)), pick, at, double); err != nil {
			return false, err
		}
		if ask := m.Ask; ask.Pick != nil {
			if _, err := tx.Exec(`UPDATE arena_answers SET pick = ?, is_right = ?, ms = ? WHERE match_id = ? AND n = ?`,
				*ask.Pick, *ask.Pick == ask.Right, int64(jsRound(ask.At*1000)), id, m.N-1); err != nil {
				return false, err
			}
		}
		return false, nil
	})
}

// ArenaRevealed settles the question showing, once nobody can still answer it (ErrTooEarly before): the answers,
// the points, the cut and the final's point; and counts the match if this decided the player's place.
func (g *Game) ArenaRevealed(ctx context.Context, userID, id int64) (ArenaReveal, error) {
	if err := g.arenaFallDue(ctx); err != nil {
		return ArenaReveal{}, err
	}
	var out ArenaReveal
	err := g.arenaStep(ctx, userID, id, func(tx *sql.Tx, m *arenaMatch, now time.Time) (bool, error) {
		if m.Ask != nil && m.Ask.Shown != nil {
			out = *m.Ask.Shown // asked again before the next question: what it said
			return false, nil
		}
		if m.Ask == nil || m.Ask.Revealed {
			return false, ErrArenaStep
		}
		if m.open(now.Sub(time.UnixMilli(m.Ask.Served))) {
			return false, ErrTooEarly
		}
		var placed bool
		out, placed = m.reveal()
		if placed && m.Done == nil {
			if err := g.arenaCount(tx, userID, m, m.Seats[m.you()].Place, now); err != nil {
				return false, err
			}
			out.Done = m.Done
		}
		shown := out
		m.Ask.Shown = &shown
		return false, nil
	})
	return out, err
}

// ArenaFinished is a match played out for a player out of it: their count, and every seat's place.
type ArenaFinished struct {
	Done   *ArenaDone `json:"done"`
	Places []ArenaOut `json:"places"`
}

// ArenaFinish plays the rest of the match at once for a player who is out and done watching (the mockup's
// „Резултат ›“), and ends it: every seat's place.
func (g *Game) ArenaFinish(ctx context.Context, userID, id int64) (ArenaFinished, error) {
	var out ArenaFinished
	err := g.withMatch(ctx, userID, id, func(tx *sql.Tx, m *arenaMatch, ended bool, now time.Time) error {
		if m.Done == nil {
			return ErrArenaStillIn
		}
		if m.Left {
			out.Done = m.Done
			return g.arenaEnd(tx, id, m, now)
		}
		m.playOut(rand.New(rand.NewPCG(newSeed(), newSeed())))
		out = ArenaFinished{Done: m.Done, Places: m.places()}
		return g.arenaEnd(tx, id, m, now)
	})
	return out, err
}

// ArenaLeave ends the match for the player: before its first question, free (nil, and the match is gone); later,
// while in, counted at the last place of those still in; ended already (closed as left, played out), what it was
// counted with, so that the page can say what leaving cost. Leaving is said again (the page's leave and its beacon
// both): a match gone, or never the player's, has nothing to leave (nil), as one left free.
func (g *Game) ArenaLeave(ctx context.Context, userID, id int64) (*ArenaDone, error) {
	if err := g.arenaFallDue(ctx); err != nil {
		return nil, err
	}
	var done *ArenaDone
	err := g.withMatch(ctx, userID, id, func(tx *sql.Tx, m *arenaMatch, ended bool, now time.Time) error {
		if ended {
			done = m.Done
			return nil
		}
		gone, err := g.arenaQuit(tx, userID, id, m, now)
		if err != nil || gone {
			return err
		}
		done = m.Done
		return g.arenaEnd(tx, id, m, now)
	})
	if errors.Is(err, ErrNoMatch) {
		return nil, nil
	}
	return done, err
}

// arenaQuit is the player leaving a match (id) not counted yet: before its first question, free, and the match is
// deleted (gone: it served nothing, and kept it would make its guest someone to keep); else at the last place of those
// still in, with the note the front page says of it.
func (g *Game) arenaQuit(tx *sql.Tx, userID, id int64, m *arenaMatch, now time.Time) (gone bool, err error) {
	if m.Done != nil || m.Over {
		return false, nil
	}
	if m.N == 0 {
		_, err := tx.Exec(`DELETE FROM arena_matches WHERE id = ?`, id)
		return true, err
	}
	place := m.leave()
	if err := g.arenaCount(tx, userID, m, place, now); err != nil {
		return false, err
	}
	_, err = tx.Exec(`UPDATE arena_players SET note = ? WHERE user_id = ?`, leftNote(place, m.Done.Move), userID)
	return false, err
}

// leftNote is what leaving a match cost, as the front page says it (the mockup's quit).
func leftNote(place, move int) string {
	if move == 0 {
		return "Напусна мача: " + ordinalPlace(place) + " място, опитът е същият"
	}
	return "Напусна мача: " + ordinalPlace(place) + " място, " + signed(move) + " опит"
}

// ordinalPlace is a place with „място“ after it, as the mockup writes it: „1‑во“, „20‑о“, „100‑тно“ (a hyphen that
// doesn't break).
func ordinalPlace(n int) string {
	t := n % 100
	e := []string{"о", "во", "ро", "то", "то", "о", "о", "о", "о", "о"}[n%10]
	switch {
	case n%1000 == 0:
		e = "но"
	case t == 0:
		e = "тно"
	case t >= 11 && t <= 19:
		e = "о"
	}
	return strconv.Itoa(n) + "‑" + e
}

// signed is a number with its sign: „+5“, „−15“ (a minus, not a hyphen).
func signed(n int) string {
	if n >= 0 {
		return "+" + strconv.Itoa(n)
	}
	return "−" + strconv.Itoa(-n)
}

// arenaClose closes the player's open matches: all (a new match starts), or those left open past ArenaIdle (idle):
// each counted as left if it was started and isn't counted yet.
func (g *Game) arenaClose(tx *sql.Tx, userID int64, now time.Time, idle bool) error {
	q := `SELECT id, touched, state FROM arena_matches WHERE user_id = ? AND ended IS NULL`
	args := []any{userID}
	if idle {
		q += ` AND touched < ?`
		args = append(args, store.Ms(now.Add(-ArenaIdle)))
	}
	q += ` ORDER BY touched, id` // two left open (an account's and a guest's, merged): counted in the order played
	rows, err := tx.Query(q, args...)
	if err != nil {
		return err
	}
	type open struct {
		id, touched int64
		m           arenaMatch
	}
	var opens []open
	for rows.Next() {
		var o open
		var state string
		if err := rows.Scan(&o.id, &o.touched, &state); err != nil {
			rows.Close()
			return err
		}
		if err := json.Unmarshal([]byte(state), &o.m); err != nil {
			rows.Close()
			return err
		}
		opens = append(opens, o)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, o := range opens {
		// It counts when the player was last in it (the day it was played, not the day it's closed).
		gone, err := g.arenaQuit(tx, userID, o.id, &o.m, time.UnixMilli(o.touched))
		if err != nil {
			return err
		}
		if gone {
			continue
		}
		if err := g.arenaEnd(tx, o.id, &o.m, now); err != nil {
			return err
		}
	}
	return nil
}

// arenaEnd ends a match for the player, as it stands.
func (g *Game) arenaEnd(tx *sql.Tx, id int64, m *arenaMatch, now time.Time) error {
	state, err := json.Marshal(m)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`UPDATE arena_matches SET state = ?, touched = ?, ended = coalesce(ended, ?) WHERE id = ?`,
		string(state), store.Ms(now), store.Ms(now), id)
	return err
}

// arenaStep plays a step of a match still on for the player (ErrMatchOver once it's ended for them, but for next,
// which says it's over), and keeps it: served says a question was served now.
func (g *Game) arenaStep(ctx context.Context, userID, id int64, step func(*sql.Tx, *arenaMatch, time.Time) (bool, error)) error {
	return g.withMatch(ctx, userID, id, func(tx *sql.Tx, m *arenaMatch, ended bool, now time.Time) error {
		if ended && !m.Over {
			return ErrMatchOver
		}
		served, err := step(tx, m, now)
		if err != nil {
			return err
		}
		state, err := json.Marshal(m)
		if err != nil {
			return err
		}
		q := `UPDATE arena_matches SET state = ?, touched = ? WHERE id = ?`
		args := []any{string(state), store.Ms(now), id}
		if served {
			q = `UPDATE arena_matches SET state = ?, touched = ?, served_at = ? WHERE id = ?`
			args = []any{string(state), store.Ms(now), store.Ms(now), id}
		}
		_, err = tx.Exec(q, args...)
		return err
	})
}

// withMatch reads a player's match in a transaction of the one writer and hands it to fn, with whether it has ended
// for them; a match that isn't theirs is ErrNoMatch.
func (g *Game) withMatch(ctx context.Context, userID, id int64,
	fn func(*sql.Tx, *arenaMatch, bool, time.Time) error) error {
	return g.DB.Tx(ctx, func(tx *sql.Tx) error {
		var state string
		var ended sql.NullInt64
		err := tx.QueryRow(`SELECT state, ended FROM arena_matches WHERE id = ? AND user_id = ?`, id, userID).
			Scan(&state, &ended)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNoMatch
		}
		if err != nil {
			return err
		}
		var m arenaMatch
		if err := json.Unmarshal([]byte(state), &m); err != nil {
			return err
		}
		return fn(tx, &m, ended.Valid, g.Now())
	})
}
