package play

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"math/rand/v2"
	"strconv"
	"time"

	"github.com/almanac-bg/almanac/internal/store"
)

// A player's опит (experience) in the Арена, their face and their numbers (arena_players), and the boards.
//
// Опит is a rating, as chess has (the owner, 8 Dec 2026: a number that only grew with the matches played said how
// much one played, not how well). A match is nineteen meetings, one with each other seat: won against each seat the
// player placed above, lost against each that placed above them (one still in when the player went out is above).
// Each meeting is expected to go to the higher опит by arenaExpect (arenaScale more: ten times in eleven), and moves
// the rating by arenaK/19 times what came of it less what was expected (arenaMove), so that coming where one was
// expected to moves it hardly at all, and nothing but placing better than one's опит says raises it: there is no
// ceiling, but the higher it is, the more a match has to show to lift it. Everyone starts at ArenaFirst, the middle of
// the simulated seats (arenaOpponent: their опит is how well they play), and moves twice as fast in their first
// ArenaNewGames matches (the points of their line: arena_log), to find their level soon; a meeting of a new player
// and one who isn't moves both at the slower pace, so that a newcomer's quick moves add no опит to the people's.
// The rating is kept as counted (arena_players.rating), and shown whole (exp). Time away takes nothing: a player who
// hasn't played a match in ArenaActiveDays is on no board and in no count of places (arenaActive), and is again with
// their next match.
//
// A place in Bulgaria is 1 + the number of players with more опит, of those active: equal опит shares a place. The
// boards list equal опит by who reached it first, then by id (arena_players_board). A player with no match has no
// place.
//
// Faces are numbers the client draws (FaceCount of them): each player gets, as they first open the Арена, the lowest
// one nobody has, and may take another nobody has (ArenaSetFace). Past FaceCount players, a newcomer gets none, and
// shows the face of their id's remainder (arenaFace): one someone else has.

// The rating (above).
const (
	ArenaFirst      = 1500
	arenaScale      = 1000
	arenaK          = 100
	arenaKNew       = 200
	ArenaNewGames   = 12
	ArenaActiveDays = 30
	// arenaLogKept is how many points of a player's line are kept, the latest.
	arenaLogKept = 60
	// arenaPlacesKept is how many of a player's places are kept in their numbers, the latest.
	arenaPlacesKept = 50
)

// arenaFace is a player's face in SQL over arena_players a: theirs, or, past FaceCount players, their id's.
var arenaFace = `coalesce(a.face, a.user_id % ` + strconv.Itoa(FaceCount) + `)`

// ArenaNumbers are what a player's answers in the Арена add up to (the mockup's Stats, but its log): the matches that
// reached round 2, round 3 and the final; their places (the latest first); the answers, the right ones, those given
// in time and their seconds together, the fastest right one; the most right in a row in a match; by chapter's name,
// right and asked; „Двойно“ taken and right with it, „50 на 50“ taken; the points, the best round's; and the questions
// where the player was the fastest right answer of everyone.
type ArenaNumbers struct {
	Reached   [3]int            `json:"reached"`
	Places    []int             `json:"places"`
	Answers   int               `json:"answers"`
	Right     int               `json:"right"`
	Timed     int               `json:"timed"`
	Time      float64           `json:"time"`
	Fastest   float64           `json:"fastest"`
	Streak    int               `json:"streak"`
	Cats      map[string][2]int `json:"cats"`
	Doubles   [2]int            `json:"doubles"`
	Halves    int               `json:"halves"`
	Points    int               `json:"points"`
	BestRound int               `json:"bestRound"`
	Firsts    int               `json:"firsts"`
}

// ArenaPoint is a point on a player's опит line: when (ms), their опит after the match, its place, what it moved,
// and their place in Bulgaria then (nil: none).
type ArenaPoint struct {
	At    int64 `json:"at"`
	Exp   int   `json:"exp"`
	Place int   `json:"place"`
	D     int   `json:"d"`
	Rank  *int  `json:"rank"`
}

// ArenaStats are a player's numbers and their line (oldest first).
type ArenaStats struct {
	ArenaNumbers
	Log []ArenaPoint `json:"log"`
}

// count adds a match's turns, ended in place, to the numbers (the mockup's count).
func (n *ArenaNumbers) count(turns []arenaTurn, place int) {
	for i, keep := range []int{arenaRounds[0].keep, arenaRounds[1].keep, 2} {
		if place <= keep {
			n.Reached[i]++
		}
	}
	n.Places = append([]int{place}, n.Places...)[:min(len(n.Places)+1, arenaPlacesKept)]
	if n.Cats == nil {
		n.Cats = map[string][2]int{}
	}
	run, rounds := 0, make([]int, len(arenaRounds))
	for _, t := range turns {
		run = map[bool]int{true: run + 1, false: 0}[t.Right]
		n.Streak = max(n.Streak, run)
		c := n.Cats[t.Cat]
		c[1]++
		n.Answers++
		if t.Right {
			n.Right++
			c[0]++
			if t.At != nil && (n.Fastest == 0 || *t.At < n.Fastest) {
				n.Fastest = *t.At
			}
		}
		n.Cats[t.Cat] = c
		if t.At != nil {
			n.Timed++
			n.Time = ms(n.Time + *t.At)
		}
		if t.Double {
			n.Doubles[0]++
			if t.Right {
				n.Doubles[1]++
			}
		}
		if t.Half {
			n.Halves++
		}
		if t.First {
			n.Firsts++
		}
		n.Points += t.Gain
		if t.Round < len(rounds) {
			rounds[t.Round] += t.Gain
		}
	}
	for _, p := range rounds {
		n.BestRound = max(n.BestRound, p)
	}
}

// filled is the numbers with nothing nil: what the client is sent.
func (n ArenaNumbers) filled() ArenaNumbers {
	if n.Places == nil {
		n.Places = []int{}
	}
	if n.Cats == nil {
		n.Cats = map[string][2]int{}
	}
	return n
}

// bgDay is the Bulgarian day of t, as days since 1970-01-01.
func bgDay(t time.Time) int {
	y, m, d := t.In(Bulgaria).Date()
	return int(time.Date(y, m, d, 0, 0, 0, 0, time.UTC).Unix() / 86400)
}

// ArenaTidy counts the matches left open (no call for ArenaIdle: arenaCloseIdle), and drops the rooms done with. The
// server calls it each minute, so that a match left open counts minutes after its last call, on its own day. With
// nothing to do, it writes nothing.
func (g *Game) ArenaTidy(ctx context.Context) error {
	var open, done bool
	if err := g.read(ctx, func(tx *sql.Tx) error {
		return tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM arena_matches WHERE ended IS NULL AND touched < ?1),
			EXISTS (SELECT 1 FROM arena_rooms r WHERE r.starts < ?2 AND `+arenaRoomDone+`)`,
			store.Ms(g.Now().Add(-ArenaIdle)), store.Ms(g.Now().Add(-arenaRoomKept))).Scan(&open, &done)
	}); err != nil {
		return err
	}
	if open {
		if err := g.DB.Tx(ctx, func(tx *sql.Tx) error { return g.arenaCloseIdle(tx, g.Now()) }); err != nil {
			return err
		}
	}
	if done {
		if err := g.DB.Tx(ctx, func(tx *sql.Tx) error { return arenaDropRooms(tx, g.Now()) }); err != nil {
			return err
		}
	}
	return nil
}

// A room is kept arenaRoomKept after it starts, while anyone may still call it; then, once its match has ended for
// every person in it (arenaRoomDone, in SQL of a room r), it goes: each person's part stays (their count, and the
// questions it served them, still seen), a match from before rooms as far as a call is concerned.
const (
	arenaRoomKept = time.Hour
	arenaRoomDone = `NOT EXISTS (SELECT 1 FROM arena_matches m WHERE m.room_id = r.id AND m.ended IS NULL)`
)

// arenaDropRooms drops the rooms done with (arenaRoomKept, arenaRoomDone).
func arenaDropRooms(tx *sql.Tx, now time.Time) error {
	const done = `SELECT id FROM arena_rooms r WHERE r.starts < ? AND ` + arenaRoomDone
	before := store.Ms(now.Add(-arenaRoomKept))
	if _, err := tx.Exec(`UPDATE arena_matches SET room_id = NULL WHERE room_id IN (`+done+`)`, before); err != nil {
		return err
	}
	_, err := tx.Exec(`DELETE FROM arena_rooms WHERE id IN (`+done+`)`, before)
	return err
}

// arenaCloseIdle counts every match left open past ArenaIdle, everyone's, as left (arenaClose).
func (g *Game) arenaCloseIdle(tx *sql.Tx, now time.Time) error {
	rows, err := tx.Query(`SELECT DISTINCT user_id FROM arena_matches WHERE ended IS NULL AND touched < ?`,
		store.Ms(now.Add(-ArenaIdle)))
	if err != nil {
		return err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if err := g.arenaClose(tx, id, now, true); err != nil {
			return err
		}
	}
	return nil
}

// arenaLogAdd adds a point to a player's line, and lets the oldest past arenaLogKept go.
func arenaLogAdd(tx *sql.Tx, userID int64, p ArenaPoint) error {
	if _, err := tx.Exec(`INSERT INTO arena_log (user_id, at, exp, place, d, rank) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, p.At, p.Exp, p.Place, p.D, p.Rank); err != nil {
		return err
	}
	_, err := tx.Exec(`DELETE FROM arena_log WHERE user_id = ?1 AND id NOT IN (
		SELECT id FROM arena_log WHERE user_id = ?1 ORDER BY at DESC, id DESC LIMIT `+strconv.Itoa(arenaLogKept)+`)`, userID)
	return err
}

// rowQuerier reads a row: a transaction, or a pool.
type rowQuerier interface {
	QueryRow(query string, args ...any) *sql.Row
}

// arenaActive is, in SQL of arena_players a on a day `now`, whether the player is on the boards and in the count of
// places: a match played in the last ArenaActiveDays.
func arenaActive(now time.Time) string {
	return `a.games > 0 AND a.last_day > ` + strconv.Itoa(bgDay(now)-ArenaActiveDays)
}

// arenaRank is the place in Bulgaria an опит gives a player now: one after everyone else with more, of those active
// (userID: the player, left out of the count; 0 for none).
func arenaRank(q rowQuerier, userID int64, exp int, now time.Time) (int, error) {
	var n int
	err := q.QueryRow(`SELECT 1 + count(*) FROM arena_players a WHERE `+arenaActive(now)+` AND a.exp > ? AND a.user_id <> ?`,
		exp, userID).Scan(&n)
	return n, err
}

// arenaExpect is how often a player of rating r is expected to place above one of rating o (in a meeting of a match).
func arenaExpect(r, o float64) float64 { return 1 / (1 + math.Pow(10, (o-r)/arenaScale)) }

// arenaMove is what a match does to the rating r of the seat that placed in its place (isNew: in its first
// ArenaNewGames matches): for each other seat, arenaK/19 (arenaKNew, a new player meeting a simulated seat or
// another new one) times the meeting's outcome (1 placed above it, 0 below; a seat still in is above) less what was
// expected of it by the two seats' опит as the match began.
func arenaMove(m *arenaMatch, seat int, r float64, isNew bool) float64 {
	place := m.Seats[seat].Place
	var d float64
	for i, s := range m.Seats {
		if i == seat {
			continue
		}
		won := 0.0
		switch {
		case s.Place > place:
			won = 1
		case s.Place == place:
			won = 0.5
		}
		k := float64(arenaK)
		if isNew && (s.Match == 0 || s.New) {
			k = arenaKNew
		}
		d += k / float64(len(m.Seats)-1) * (won - arenaExpect(r, float64(s.Exp)))
	}
	return d
}

// arenaWinMove is what a win against a room of simulated seats in the middle (ArenaFirst) would do to a rating r.
func arenaWinMove(r float64, isNew bool) float64 {
	k := float64(arenaK)
	if isNew {
		k = arenaKNew
	}
	return k * (1 - arenaExpect(r, ArenaFirst))
}

// arenaIsNew is whether a player is in their first ArenaNewGames matches: the points of their line, which started
// again with the rating.
func arenaIsNew(q rowQuerier, userID int64) (bool, error) {
	var n int
	err := q.QueryRow(`SELECT count(*) FROM arena_log WHERE user_id = ?`, userID).Scan(&n)
	return n < ArenaNewGames, err
}

// arenaCount counts a match for the person in seat (their part), placed (m.Seats[seat].Place) at a moment (now; a
// match left open, closed later: its last call, as time belongs to the match): their опит (arenaMove), their
// numbers, a point on their line, and what it came to (part.Done).
func (g *Game) arenaCount(tx *sql.Tx, userID int64, part *arenaPart, m *arenaMatch, seat int, now time.Time) error {
	place := m.Seats[seat].Place
	var from, games, best int
	var rating float64
	var stats string
	if err := tx.QueryRow(`SELECT exp, rating, games, best, stats FROM arena_players WHERE user_id = ?`, userID).
		Scan(&from, &rating, &games, &best, &stats); err != nil {
		return err
	}
	isNew, err := arenaIsNew(tx, userID)
	if err != nil {
		return err
	}
	done := ArenaDone{Place: place, From: from}
	if games > 0 {
		r, err := arenaRank(tx, userID, from, now)
		if err != nil {
			return err
		}
		done.RankFrom = &r
	}
	rating = max(0, rating+arenaMove(m, seat, rating, isNew))
	done.Exp, done.Rating = int(jsRound(rating)), rating
	done.Move = done.Exp - from
	var n ArenaNumbers
	if err := json.Unmarshal([]byte(stats), &n); err != nil {
		return err
	}
	n.count(part.Turns, place)
	counted, err := json.Marshal(n)
	if err != nil {
		return err
	}
	if best == 0 || place < best {
		best = place
	}
	if _, err := tx.Exec(`UPDATE arena_players SET exp = ?, rating = ?, reached = ?, last_day = ?,
		games = games + 1, wins = wins + ?, finals = finals + ?, best = ?, stats = ? WHERE user_id = ?`,
		done.Exp, rating, store.Ms(now), bgDay(now), place == 1, place <= 2, best, string(counted), userID); err != nil {
		return err
	}
	r, err := arenaRank(tx, userID, done.Exp, now)
	if err != nil {
		return err
	}
	done.Rank = &r
	part.Done = &done
	return arenaLogAdd(tx, userID, ArenaPoint{At: store.Ms(now), Exp: done.Exp, Place: place, D: done.Move, Rank: &r})
}

// arenaJoin makes the player one of the Арена's, if they aren't: the lowest face nobody has (none past FaceCount).
func (g *Game) arenaJoin(tx *sql.Tx, userID int64) error {
	_, err := tx.Exec(`INSERT INTO arena_players (user_id, face)
		SELECT ?1, CASE WHEN NOT EXISTS (SELECT 1 FROM arena_players WHERE face = 0) THEN 0 ELSE
			(SELECT min(a.face) + 1 FROM arena_players a WHERE a.face IS NOT NULL AND a.face + 1 < ?2
				AND NOT EXISTS (SELECT 1 FROM arena_players b WHERE b.face = a.face + 1)) END
		WHERE NOT EXISTS (SELECT 1 FROM arena_players WHERE user_id = ?1)`, userID, FaceCount)
	return err
}

// ArenaSetFace gives the player another face, if nobody has it (ErrFaceTaken).
func (g *Game) ArenaSetFace(ctx context.Context, userID int64, face int) error {
	if face < 0 || face >= FaceCount {
		return ErrNoFace
	}
	return g.DB.Tx(ctx, func(tx *sql.Tx) error {
		if err := g.arenaJoin(tx, userID); err != nil {
			return err
		}
		var whose int64
		err := tx.QueryRow(`SELECT user_id FROM arena_players WHERE face = ?`, face).Scan(&whose)
		if err == nil && whose != userID {
			return ErrFaceTaken
		}
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		_, err = tx.Exec(`UPDATE arena_players SET face = ? WHERE user_id = ?`, face, userID)
		return err
	})
}

// ArenaMe is the player as the Арена's front page and profile show them: their опит (and the rating it's shown from,
// as counted, and whether they're in their first ArenaNewGames matches: the page says what leaving would cost), their
// place in Bulgaria (nil before their first match) among Players (those active), their numbers, and what leaving a
// match cost (note), said until their next match starts.
type ArenaMe struct {
	Name    string  `json:"name"`
	Face    int     `json:"face"`
	Exp     int     `json:"exp"`
	Rating  float64 `json:"rating"`
	New     bool    `json:"new"`
	Place   *int    `json:"place"`
	Players int     `json:"players"`
	Games   int     `json:"games"`
	Wins    int     `json:"wins"`
	Finals  int     `json:"finals"`
	Best    int     `json:"best"`
	Note    *string `json:"note"`
}

// ArenaFront is the Арена's front page and the player's profile: the player, their numbers, how many are in the
// Арена now (a question served to them in the last ArenaIdle, or waiting in a room for its first; the player too),
// the room gathering (nil: none), which pressing ИГРАЙ joins, and the others its ring shows: names and faces no
// player has (they come into the room by them).
type ArenaFront struct {
	Me     ArenaMe     `json:"me"`
	Stats  ArenaStats  `json:"stats"`
	Online int         `json:"online"`
	Room   *ArenaOpen  `json:"room"`
	Ring   []ArenaRing `json:"ring"`
}

// ArenaRing is one of the others the front page's ring shows: a name of the server's players' (arenaFreeNames) and a
// face no player has.
type ArenaRing struct {
	Name string `json:"name"`
	Face int    `json:"face"`
}

// arenaRingSize is how many others the front page gets for its ring: more than its twenty seats, so that those who
// come and go are not always the same.
const arenaRingSize = 24

// ArenaOpen is the room gathering as the front page shows it: how many seats are taken, and the people in it.
type ArenaOpen struct {
	N      int           `json:"n"`
	People []ArenaPerson `json:"people"`
}

// ArenaPerson is a person in a room, as others see them.
type ArenaPerson struct {
	Name string `json:"name"`
	Face int    `json:"face"`
	Exp  int    `json:"exp"`
}

// arenaLooked is how stale the moment a player last opened the front page (arena_players.looked: whether a room
// waits for them, ArenaAbout) may grow before it's written again: so that opening it isn't a write each time.
const arenaLooked = 10 * time.Second

// ArenaFrontOf is the player's front page. Opening it makes them one of the Арена's (a face), closes a match they
// left open (counted as left), and, as they look at it (look: the page shown, not refreshed behind), keeps when (a
// room starting waits for those about), in the one writer; read alone, with none of it to do, it waits on no write.
func (g *Game) ArenaFrontOf(ctx context.Context, userID int64, look bool) (ArenaFront, error) {
	var out ArenaFront
	now := g.Now()
	write := false
	since := int64(math.MinInt64) // not looking: one of the Арена's already is enough
	if look {
		since = store.Ms(now.Add(-arenaLooked))
	}
	err := g.read(ctx, func(tx *sql.Tx) error {
		var joined, left bool
		if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM arena_players WHERE user_id = ?1 AND looked >= ?3),
			EXISTS (SELECT 1 FROM arena_matches WHERE user_id = ?1 AND ended IS NULL AND touched < ?2)`,
			userID, store.Ms(now.Add(-ArenaIdle)), since).Scan(&joined, &left); err != nil {
			return err
		}
		if write = !joined || left; write {
			return nil
		}
		return g.arenaFront(tx, userID, now, &out)
	})
	if err != nil || !write {
		return out, err
	}
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		now := g.Now()
		if err := g.arenaJoin(tx, userID); err != nil {
			return err
		}
		if look {
			if _, err := tx.Exec(`UPDATE arena_players SET looked = ? WHERE user_id = ?`, store.Ms(now), userID); err != nil {
				return err
			}
		}
		if err := g.arenaClose(tx, userID, now, true); err != nil {
			return err
		}
		return g.arenaFront(tx, userID, now, &out)
	})
	return out, err
}

// arenaFront reads the player's front page (ArenaFrontOf), one of the Арена's already.
func (g *Game) arenaFront(tx *sql.Tx, userID int64, now time.Time, out *ArenaFront) error {
	me := &out.Me
	var note sql.NullString
	var stats string
	if err := tx.QueryRow(`SELECT u.name, `+arenaFace+`, a.exp, a.rating, a.games, a.wins, a.finals, a.best, a.note,
		a.stats FROM arena_players a JOIN users u ON u.id = a.user_id WHERE a.user_id = ?`, userID).
		Scan(&me.Name, &me.Face, &me.Exp, &me.Rating, &me.Games, &me.Wins, &me.Finals, &me.Best, &note, &stats); err != nil {
		return err
	}
	if note.Valid {
		me.Note = &note.String
	}
	var err error
	if me.New, err = arenaIsNew(tx, userID); err != nil {
		return err
	}
	if me.Games > 0 {
		p, err := arenaRank(tx, userID, me.Exp, now)
		if err != nil {
			return err
		}
		me.Place = &p
	}
	if err := tx.QueryRow(`SELECT count(*) FROM arena_players a WHERE ` + arenaActive(now)).Scan(&me.Players); err != nil {
		return err
	}
	if err := json.Unmarshal([]byte(stats), &out.Stats.ArenaNumbers); err != nil {
		return err
	}
	out.Stats.ArenaNumbers = out.Stats.ArenaNumbers.filled()
	line, err := arenaLine(tx, userID)
	if err != nil {
		return err
	}
	out.Stats.Log = line
	// in the Арена now: served a question lately, or waiting in a room for its first
	if err := tx.QueryRow(`SELECT count(*) FROM (SELECT user_id FROM arena_matches WHERE served_at > ?
		UNION SELECT m.user_id FROM arena_rooms r JOIN arena_matches m ON m.room_id = r.id
		WHERE r.started = 0 AND m.ended IS NULL)`, store.Ms(now.Add(-ArenaIdle))).Scan(&out.Online); err != nil {
		return err
	}
	rnd := rand.New(rand.NewPCG(newSeed(), newSeed()))
	names, err := arenaFreeNames(tx)
	if err != nil {
		return err
	}
	faces, err := arenaFreeFaces(tx, arenaRingSize, nil, rnd)
	if err != nil {
		return err
	}
	out.Ring = []ArenaRing{}
	used := map[string]bool{}
	for _, f := range faces {
		out.Ring = append(out.Ring, ArenaRing{Name: arenaName(names, used, rnd), Face: f})
	}
	r, err := arenaJoinable(tx, now)
	if err != nil || r == nil {
		return err
	}
	open := &ArenaOpen{People: []ArenaPerson{}}
	at := store.Ms(now) - r.m.Opened
	for i, s := range r.m.Seats {
		if s.Sat <= at {
			open.N++
		}
		if pe := r.people[i]; pe != nil && !s.Gone {
			name, face, err := arenaWho(tx, pe.user)
			if err != nil {
				return err
			}
			open.People = append(open.People, ArenaPerson{Name: name, Face: face, Exp: s.Exp})
		}
	}
	out.Room = open
	return nil
}

// arenaLine is a player's опит line, oldest first.
func arenaLine(tx *sql.Tx, userID int64) ([]ArenaPoint, error) {
	rows, err := tx.Query(`SELECT at, exp, place, d, rank FROM (SELECT * FROM arena_log WHERE user_id = ?
		ORDER BY at DESC, id DESC LIMIT `+strconv.Itoa(arenaLogKept)+`) ORDER BY at, id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ArenaPoint{}
	for rows.Next() {
		var p ArenaPoint
		var rank sql.NullInt64
		if err := rows.Scan(&p.At, &p.Exp, &p.Place, &p.D, &rank); err != nil {
			return nil, err
		}
		if rank.Valid {
			r := int(rank.Int64)
			p.Rank = &r
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// ArenaRow is a player on a board: their place, name, face and опит, and whether it's the player looking.
type ArenaRow struct {
	Place int    `json:"place"`
	Name  string `json:"name"`
	Face  int    `json:"face"`
	Exp   int    `json:"exp"`
	You   bool   `json:"you"`
}

// ArenaFriend is a friend on the friends' board (the player too).
type ArenaFriend struct {
	Name string `json:"name"`
	Face int    `json:"face"`
	Exp  int    `json:"exp"`
	You  bool   `json:"you"`
}

// ArenaPlace is the player's place and опит.
type ArenaPlace struct {
	Place int `json:"place"`
	Exp   int `json:"exp"`
}

// ArenaBoard is the Арена's boards: Bulgaria's ten at the top, the player's place and the two either side of them
// (when they're not among the ten), how much опит passes the one right above them (Up: absent when they're first)
// and the place it gives (UpTo: places are shared, so not always one up), the place a win would give now (Win: absent
// when it's no better), and the player's friends who have played, with the player, by опит.
type ArenaBoard struct {
	Players int           `json:"players"`
	Top     []ArenaRow    `json:"top"`
	Me      *ArenaPlace   `json:"me"`
	Around  []ArenaRow    `json:"around"`
	Up      *int          `json:"up,omitempty"`
	UpTo    *int          `json:"upTo,omitempty"`
	Win     *int          `json:"win,omitempty"`
	Friends []ArenaFriend `json:"friends"`
}

// boardOrder is the boards' order: опит, then who reached it first, then id (arena_players_board).
const boardOrder = `a.exp DESC, a.reached, a.user_id`

// ArenaBoardOf is the boards as the player sees them.
func (g *Game) ArenaBoardOf(ctx context.Context, userID int64) (ArenaBoard, error) {
	out := ArenaBoard{Top: []ArenaRow{}, Around: []ArenaRow{}, Friends: []ArenaFriend{}}
	now := g.Now()
	active := arenaActive(now)
	err := g.read(ctx, func(tx *sql.Tx) error {
		if err := tx.QueryRow(`SELECT count(*) FROM arena_players a WHERE ` + active).Scan(&out.Players); err != nil {
			return err
		}
		rows := func(q string, args ...any) ([]ArenaRow, error) {
			rs, err := tx.Query(`SELECT a.user_id, u.name, `+arenaFace+`, a.exp FROM arena_players a
				JOIN users u ON u.id = a.user_id `+q, args...)
			if err != nil {
				return nil, err
			}
			defer rs.Close()
			var list []ArenaRow
			for rs.Next() {
				var id int64
				var r ArenaRow
				if err := rs.Scan(&id, &r.Name, &r.Face, &r.Exp); err != nil {
					return nil, err
				}
				r.You = id == userID
				list = append(list, r)
			}
			return list, rs.Err()
		}
		top, err := rows(`WHERE ` + active + ` ORDER BY ` + boardOrder + ` LIMIT 10`)
		if err != nil {
			return err
		}
		for i := range top {
			top[i].Place = i + 1
			if i > 0 && top[i].Exp == top[i-1].Exp {
				top[i].Place = top[i-1].Place
			}
			out.Top = append(out.Top, top[i])
		}
		var exp, games int
		var rating float64
		var reached int64
		err = tx.QueryRow(`SELECT exp, rating, games, reached FROM arena_players WHERE user_id = ?`, userID).
			Scan(&exp, &rating, &games, &reached)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if friends, err := tx.Query(`SELECT u.name, `+arenaFace+`, a.exp, a.user_id = ?1 FROM arena_players a
			JOIN users u ON u.id = a.user_id
			WHERE a.user_id = ?1 OR `+active+` AND a.user_id IN (SELECT friend_id FROM friends WHERE user_id = ?1)
			ORDER BY `+boardOrder, userID); err != nil {
			return err
		} else {
			defer friends.Close()
			for friends.Next() {
				var f ArenaFriend
				if err := friends.Scan(&f.Name, &f.Face, &f.Exp, &f.You); err != nil {
					return err
				}
				out.Friends = append(out.Friends, f)
			}
			if err := friends.Err(); err != nil {
				return err
			}
		}
		isNew, err := arenaIsNew(tx, userID)
		if err != nil {
			return err
		}
		win, err := arenaRank(tx, userID, int(jsRound(rating+arenaWinMove(rating, isNew))), now)
		if err != nil {
			return err
		}
		if games == 0 {
			out.Win = &win
			return nil
		}
		place, err := arenaRank(tx, userID, exp, now)
		if err != nil {
			return err
		}
		out.Me = &ArenaPlace{Place: place, Exp: exp}
		if win < place {
			out.Win = &win
		}
		var above sql.NullInt64
		if err := tx.QueryRow(`SELECT min(a.exp) FROM arena_players a WHERE `+active+` AND a.exp > ?`, exp).Scan(&above); err != nil {
			return err
		}
		if above.Valid {
			up := int(above.Int64) - exp + 1
			to, err := arenaRank(tx, userID, exp+up, now)
			if err != nil {
				return err
			}
			out.Up, out.UpTo = &up, &to
		}
		for _, r := range out.Top {
			if r.You {
				return nil
			}
		}
		// Ahead of the player in the board's order, and after.
		ahead := `(a.exp > ?1 OR a.exp = ?1 AND (a.reached < ?2 OR a.reached = ?2 AND a.user_id < ?3))`
		before, err := rows(`WHERE `+active+` AND `+ahead+` ORDER BY a.exp, a.reached DESC, a.user_id DESC LIMIT 2`,
			exp, reached, userID)
		if err != nil {
			return err
		}
		after, err := rows(`WHERE `+active+` AND a.user_id <> ?3 AND NOT `+ahead+` ORDER BY `+boardOrder+` LIMIT 2`,
			exp, reached, userID)
		if err != nil {
			return err
		}
		var around []ArenaRow
		for i := len(before) - 1; i >= 0; i-- {
			around = append(around, before[i])
		}
		me, err := rows(`WHERE a.user_id = ?`, userID)
		if err != nil {
			return err
		}
		around = append(append(around, me...), after...)
		for i := range around {
			if around[i].Place, err = arenaRank(tx, 0, around[i].Exp, now); err != nil {
				return err
			}
		}
		out.Around = around
		return nil
	})
	return out, err
}
