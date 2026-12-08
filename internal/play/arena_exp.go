package play

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"strconv"
	"sync"
	"time"

	"github.com/almanac-bg/almanac/internal/store"
)

// A player's опит (experience) in the Арена, their face and their numbers (arena_players), and the boards.
//
// A match moves опит by its place (ExpByPlace), never under nought. Time away takes some back: the two days after a
// match's day cost nothing; from the third, each day takes 2 % of what's left (one at least while there's any), so a
// week away costs about a tenth and a month about two fifths; a match stops it. The days are Bulgaria's, so time away
// falls for everyone at once, as a day turns: the fall is applied to every player it's due for, looked at or not, the
// first time anything in the Арена ranks on a new day (arenaFallDue: before a board, a place, a count; and each minute
// by the server), so the stored опит is the опит now, and a player who looks and one who doesn't rank the same. A fall
// applied is a point on the player's line (arena_log, place 0: one for each stretch away, moved on as it grows) and
// is said on their front page (away: the days since the last match, and what they took) until their next match.
//
// A place in Bulgaria is 1 + the number of players with more опит, of those who have played a match: equal опит
// shares a place. The boards list equal опит by who reached it first, then by id (arena_players_board). A player with
// no match has no place.
//
// Faces are numbers the client draws (FaceCount of them): each player gets, as they first open the Арена, the lowest
// one nobody has, and may take another nobody has (ArenaSetFace). Past FaceCount players, a newcomer gets none, and
// shows the face of their id's remainder (arenaFace): one someone else has.

// ArenaFallFree are the days after a match's day that cost nothing; arenaFall is what each day after takes.
const (
	ArenaFallFree = 2
	arenaFall     = 0.02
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

// ArenaPoint is a point on a player's опит line: when (ms), their опит after it, the match's place (0: time away took
// some), what it moved, and their place in Bulgaria then (nil: none).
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

// fallOf is what `due` days away do to опит: what's left, and what they took.
func fallOf(exp, due int) (left, lost int) {
	for i := 0; i < due && exp > 0; i++ {
		n := max(1, int(jsRound(float64(exp)*arenaFall)))
		exp -= n
		lost += n
	}
	return exp, lost
}

// arenaFell is the day the fall was last applied to everyone (arenaFallDue).
type arenaFell struct {
	mu  sync.Mutex
	day int
}

// arenaFallDue applies the fall of time away to every player it's due for today, once a day (the first call of a day
// does, under a lock: the others wait for it), so that the опит stored is the опит now. The matches left open are
// counted first (arenaCloseIdle), each on the day it was played, so that a fall never comes before a match played
// before it.
func (g *Game) arenaFallDue(ctx context.Context) error {
	now := g.Now()
	today := bgDay(now)
	g.arenaFell.mu.Lock()
	defer g.arenaFell.mu.Unlock()
	if g.arenaFell.day == today {
		return nil
	}
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		if err := g.arenaCloseIdle(tx, now); err != nil {
			return err
		}
		// A player with a match still open (left in the minutes before midnight, not idle long enough to be closed
		// yet) falls when it's counted: arenaCount takes the fall due by the match's own day, and the days after are
		// the next falls'.
		rows, err := tx.Query(`SELECT user_id FROM arena_players p WHERE games > 0 AND exp > 0
			AND ?1 - last_day - `+strconv.Itoa(ArenaFallFree)+` > faded
			AND NOT EXISTS (SELECT 1 FROM arena_matches m WHERE m.user_id = p.user_id AND m.ended IS NULL)`, today)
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
		lost := map[int64]int{}
		for _, id := range ids {
			if lost[id], err = arenaFallOne(tx, id, today, now); err != nil {
				return err
			}
		}
		// The line's points after every fall, so that each says the place it left the player in.
		for _, id := range ids {
			if err := arenaLogFall(tx, id, now, lost[id]); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil {
		g.arenaFell.day = today
	}
	return err
}

// ArenaFall counts the matches left open (no call for ArenaIdle: arenaCloseIdle), and applies the fall of time away
// that's due. The server calls it each minute, so that a match left open counts minutes after its last call, on its
// own day, and a new day's falls are applied before anyone asks. With nothing left open, it writes nothing.
func (g *Game) ArenaFall(ctx context.Context) error {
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
	return g.arenaFallDue(ctx)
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

// arenaFallOne applies a player's fall due on day today, and says what it took; the player's front page says it.
func arenaFallOne(tx *sql.Tx, userID int64, today int, now time.Time) (int, error) {
	var exp, last, faded, games int
	var away sql.NullString
	err := tx.QueryRow(`SELECT exp, last_day, faded, games, away FROM arena_players WHERE user_id = ?`, userID).
		Scan(&exp, &last, &faded, &games, &away)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil || games == 0 || exp == 0 {
		return 0, err
	}
	days := today - last
	due := max(0, days-ArenaFallFree) - faded
	if due <= 0 {
		return 0, nil
	}
	left, lost := fallOf(exp, due)
	was := [2]int{}
	if away.Valid {
		_ = json.Unmarshal([]byte(away.String), &was)
	}
	said, _ := json.Marshal([2]int{days, was[1] + lost})
	_, err = tx.Exec(`UPDATE arena_players SET exp = ?, faded = faded + ?, away = ?, reached = ? WHERE user_id = ?`,
		left, due, string(said), store.Ms(now), userID)
	return lost, err
}

// arenaLogFall puts a fall on the player's line: on the point of the same stretch away, if the line's last is one,
// else a new point.
func arenaLogFall(tx *sql.Tx, userID int64, now time.Time, lost int) error {
	if lost == 0 {
		return nil
	}
	var exp int
	if err := tx.QueryRow(`SELECT exp FROM arena_players WHERE user_id = ?`, userID).Scan(&exp); err != nil {
		return err
	}
	rank, err := arenaRank(tx, userID, exp)
	if err != nil {
		return err
	}
	var id int64
	var place int
	err = tx.QueryRow(`SELECT id, place FROM arena_log WHERE user_id = ? ORDER BY at DESC, id DESC LIMIT 1`, userID).
		Scan(&id, &place)
	if err == nil && place == 0 {
		_, err = tx.Exec(`UPDATE arena_log SET at = ?, exp = ?, d = d - ?, rank = ? WHERE id = ?`,
			store.Ms(now), exp, lost, rank, id)
		return err
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	return arenaLogAdd(tx, userID, ArenaPoint{At: store.Ms(now), Exp: exp, Place: 0, D: -lost, Rank: &rank})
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

// arenaRank is the place in Bulgaria an опит gives a player: one after everyone else with more, of those who have
// played (userID: the player, left out of the count; 0 for none).
func arenaRank(q rowQuerier, userID int64, exp int) (int, error) {
	var n int
	err := q.QueryRow(`SELECT 1 + count(*) FROM arena_players WHERE games > 0 AND exp > ? AND user_id <> ?`, exp, userID).
		Scan(&n)
	return n, err
}

// arenaCount counts a match for a person (their part), ended in place at a moment (now; a match left open, closed
// later: its last call, as time belongs to the match, and it's closed before any fall after it: arenaFallDue): their
// опит (the fall due before it first), their numbers, a point on their line, and what it came to (part.Done).
func (g *Game) arenaCount(tx *sql.Tx, userID int64, part *arenaPart, place int, now time.Time) error {
	today := bgDay(now)
	lost, err := arenaFallOne(tx, userID, today, now)
	if err != nil {
		return err
	}
	if err := arenaLogFall(tx, userID, now, lost); err != nil {
		return err
	}
	var from, games, best int
	var stats string
	if err := tx.QueryRow(`SELECT exp, games, best, stats FROM arena_players WHERE user_id = ?`, userID).
		Scan(&from, &games, &best, &stats); err != nil {
		return err
	}
	done := ArenaDone{Place: place, From: from}
	if games > 0 {
		r, err := arenaRank(tx, userID, from)
		if err != nil {
			return err
		}
		done.RankFrom = &r
	}
	done.Exp = max(0, from+expMove(place))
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
	if _, err := tx.Exec(`UPDATE arena_players SET exp = ?, reached = ?, last_day = ?, faded = 0, away = NULL,
		games = games + 1, wins = wins + ?, finals = finals + ?, best = ?, stats = ? WHERE user_id = ?`,
		done.Exp, store.Ms(now), today, place == 1, place <= 2, best, string(counted), userID); err != nil {
		return err
	}
	r, err := arenaRank(tx, userID, done.Exp)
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

// ArenaMe is the player as the Арена's front page and profile show them: their place in Bulgaria (nil before their
// first match) among Players, their numbers, what time away took since their last match (away: days, lost) and what
// leaving a match cost (note), each said until their next match starts.
type ArenaMe struct {
	Name    string  `json:"name"`
	Face    int     `json:"face"`
	Exp     int     `json:"exp"`
	Place   *int    `json:"place"`
	Players int     `json:"players"`
	Games   int     `json:"games"`
	Wins    int     `json:"wins"`
	Finals  int     `json:"finals"`
	Best    int     `json:"best"`
	Away    *[2]int `json:"away"`
	Note    *string `json:"note"`
}

// ArenaFront is the Арена's front page and the player's profile: the player, their numbers, how many are in the
// Арена now (a question served to them in the last ArenaIdle, the player too), and the room gathering (nil: none),
// which pressing ИГРАЙ joins.
type ArenaFront struct {
	Me     ArenaMe    `json:"me"`
	Stats  ArenaStats `json:"stats"`
	Online int        `json:"online"`
	Room   *ArenaOpen `json:"room"`
}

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
	if err := g.arenaFallDue(ctx); err != nil {
		return ArenaFront{}, err
	}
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
	var away, note sql.NullString
	var stats string
	if err := tx.QueryRow(`SELECT u.name, `+arenaFace+`, a.exp, a.games, a.wins, a.finals, a.best, a.away, a.note,
		a.stats FROM arena_players a JOIN users u ON u.id = a.user_id WHERE a.user_id = ?`, userID).
		Scan(&me.Name, &me.Face, &me.Exp, &me.Games, &me.Wins, &me.Finals, &me.Best, &away, &note, &stats); err != nil {
		return err
	}
	if away.Valid {
		var a [2]int
		if json.Unmarshal([]byte(away.String), &a) == nil {
			me.Away = &a
		}
	}
	if note.Valid {
		me.Note = &note.String
	}
	if me.Games > 0 {
		p, err := arenaRank(tx, userID, me.Exp)
		if err != nil {
			return err
		}
		me.Place = &p
	}
	if err := tx.QueryRow(`SELECT count(*) FROM arena_players WHERE games > 0`).Scan(&me.Players); err != nil {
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
	if err := tx.QueryRow(`SELECT count(DISTINCT user_id) FROM arena_matches WHERE served_at > ?`,
		store.Ms(now.Add(-ArenaIdle))).Scan(&out.Online); err != nil {
		return err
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
	if err := g.arenaFallDue(ctx); err != nil {
		return ArenaBoard{}, err
	}
	out := ArenaBoard{Top: []ArenaRow{}, Around: []ArenaRow{}, Friends: []ArenaFriend{}}
	err := g.read(ctx, func(tx *sql.Tx) error {
		if err := tx.QueryRow(`SELECT count(*) FROM arena_players WHERE games > 0`).Scan(&out.Players); err != nil {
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
		top, err := rows(`WHERE a.games > 0 ORDER BY ` + boardOrder + ` LIMIT 10`)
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
		var reached int64
		err = tx.QueryRow(`SELECT exp, games, reached FROM arena_players WHERE user_id = ?`, userID).Scan(&exp, &games, &reached)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if friends, err := tx.Query(`SELECT u.name, `+arenaFace+`, a.exp, a.user_id = ?1 FROM arena_players a
			JOIN users u ON u.id = a.user_id
			WHERE a.user_id = ?1 OR a.games > 0 AND a.user_id IN (SELECT friend_id FROM friends WHERE user_id = ?1)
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
		win, err := arenaRank(tx, userID, exp+ExpByPlace[0])
		if err != nil {
			return err
		}
		if games == 0 {
			out.Win = &win
			return nil
		}
		place, err := arenaRank(tx, userID, exp)
		if err != nil {
			return err
		}
		out.Me = &ArenaPlace{Place: place, Exp: exp}
		if win < place {
			out.Win = &win
		}
		var above sql.NullInt64
		if err := tx.QueryRow(`SELECT min(exp) FROM arena_players WHERE games > 0 AND exp > ?`, exp).Scan(&above); err != nil {
			return err
		}
		if above.Valid {
			up := int(above.Int64) - exp + 1
			to, err := arenaRank(tx, userID, exp+up)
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
		before, err := rows(`WHERE a.games > 0 AND `+ahead+` ORDER BY a.exp, a.reached DESC, a.user_id DESC LIMIT 2`,
			exp, reached, userID)
		if err != nil {
			return err
		}
		after, err := rows(`WHERE a.games > 0 AND a.user_id <> ?3 AND NOT `+ahead+` ORDER BY `+boardOrder+` LIMIT 2`,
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
			if around[i].Place, err = arenaRank(tx, 0, around[i].Exp); err != nil {
				return err
			}
		}
		out.Around = around
		return nil
	})
	return out, err
}
