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

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/store"
)

// A match as the database keeps it, call by call (arena.go has the rules): the match itself, its room's seats and
// where it is (arena_rooms), and each person's part of it (arena_matches: their turns and their count, and the
// questions it served them, arena_answers), by which they call it (its id is theirs). Each call reads the match and
// its people's parts, plays its step and writes them back in one transaction of the game's one writer, so a retry, a
// second tab or a restart of the server changes nothing; what only reads (the room as it fills, who has answered)
// waits on no write.
//
// The room: ИГРАЙ takes a seat in the room gathering, if one is (not starting in ArenaLast, a seat still free),
// else opens one, with the names the front page showed by the player sitting first. Its simulated seats sit down one
// by one until it starts (respread), the first slowly, the last quickly, all by ArenaLast before; a person joining
// takes the next seat none has sat in yet, and the rest are spread again over the time left. It starts at the moment
// it set (arenaWait), which a person joining puts off, never past ArenaGatherMost; at once if its one person asks
// (StartNow) or twenty people are in. Left before its first question, a seat is free: a simulated one takes it while
// the room gathers; once it has started, it stays the person's, left (the others saw them sit). The room goes with its
// last person, and an hour after it started, once it has ended for everyone (arenaDropRooms). It starts as the first call after that moment comes (the room polled,
// next): the deck is dealt then, one question for each it can ask, drawn as a chapter's game for several is, by
// everyone's past, those none of them has seen first (drawArena).
//
// The match: a question is served for everyone at once (next), once every person in it has asked for it or
// ArenaSync after the first did, so that a slow page never holds the others; its clock starts ArenaLead after, the
// same moment for all. Each question counts as seen by every person in the match then, whether still in to answer
// it or watching. The reveal waits for every simulated answer due and every person still in. A person who leaves, or
// goes ArenaIdle without a call, is counted at the last place of those still in, and their seat answers nothing
// after; the match goes on for the others. One out and done watching (finish) is told what's decided so far while
// another person still plays; with nobody left in it, the rest is played out at once.

// arenaNames are the names the server's players go by: abstract words, never a person's name (the owner, 9 Dec 2026:
// ten made-up „Мария“ beside the people read as fakes), one word each, no numbers. No two seats of a match share one,
// and none goes by a name a player has (arenaFreeNames).
var arenaNames = []string{
	"Енигма", "Зенит", "Ефир", "Призма", "Вектор", "Парадокс", "Хоризонт", "Спирала", "Фрактал", "Мираж",
	"Сияние", "Кварц", "Ехо", "Орбита", "Спектър", "Пулсар", "Квазар", "Синапс", "Аксиома", "Сигма",
	"Омега", "Алфа", "Делта", "Гама", "Ламбда", "Акорд", "Нюанс", "Контраст", "Баланс", "Импулс",
	"Матрица", "Магнит", "Комета", "Метеор", "Атом", "Неон", "Вихър", "Мълния", "Отблясък", "Полъх",
	"Порив", "Отзвук", "Безбрежие", "Миг", "Лъч", "Дъга", "Вълна", "Пламък", "Простор", "Загадка",
	"Хрумване", "Прозрение", "Мисъл", "Смисъл", "Логика", "Ритъм", "Хармония", "Абсолют", "Сянка", "Мъглявина",
}

// arenaKeys are arenaNames' keys, in their order (account.NameKey).
var arenaKeys = func() []string {
	keys := make([]string, len(arenaNames))
	for i, n := range arenaNames {
		keys[i] = account.NameKey(n)
	}
	return keys
}()

// arenaFreeNames are arenaNames but those a player goes by (a name is one player's: account.NameKey), in one query.
func arenaFreeNames(tx *sql.Tx) ([]string, error) {
	args := make([]any, len(arenaKeys))
	for i, k := range arenaKeys {
		args[i] = k
	}
	rows, err := tx.Query(`SELECT name_key FROM users WHERE name_key IN (?`+strings.Repeat(", ?", len(args)-1)+`)`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	held := map[string]bool{}
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, err
		}
		held[k] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var free []string
	for i, n := range arenaNames {
		if !held[arenaKeys[i]] {
			free = append(free, n)
		}
	}
	return free, nil
}

// sameName is whether two names are one, as two players' are told apart (account.NameKey).
func sameName(a, b string) bool { return account.NameKey(a) == account.NameKey(b) }

// arenaName is one of names (arenaFreeNames) that used hasn't, at random; with none left (players have taken nearly
// all of them), one of arenaNames that used hasn't, a player's or not.
func arenaName(names []string, used map[string]bool, r *rand.Rand) string {
	for _, pool := range [][]string{names, arenaNames} {
		var free []string
		for _, n := range pool {
			if !used[n] {
				free = append(free, n)
			}
		}
		if len(free) > 0 {
			n := free[r.IntN(len(free))]
			used[n] = true
			return n
		}
	}
	return arenaNames[r.IntN(len(arenaNames))]
}

// True and not, as a true-or-not's two options show.
const (
	arenaTrue  = "Вярно"
	arenaFalse = "Невярно"
)

// arenaOpponent is a simulated seat: its ability drawn round arenaMid (a little under the average person, so that a
// person who knows as much as most comes through more often than not), reading at a pace of its own, from a slow
// reader's to a quick one's (about 180 to 260 words a minute). Its опит is what it knows, honestly: ArenaFirst for the
// middle, arenaBotScale more for each step of ability more, so that a room says how strong it is, and a match is
// counted against what its seats are (arenaMove).
func arenaOpponent(name string, r *rand.Rand) arenaSeat {
	theta := arenaMid + arenaWide*r.NormFloat64()
	return arenaSeat{
		Name:  name,
		Exp:   int(jsRound(ArenaFirst + arenaBotScale*(theta-arenaMid))),
		Theta: theta,
		WPS:   between(r, 3, 4.4),
	}
}

func between(r *rand.Rand, a, b float64) float64 { return a + r.Float64()*(b-a) }

// arenaSeatsFor are a new room's twenty seats, in the order they sit (the mockup's queue): those the front page showed
// sitting by its first person first (seated: of names, none twice, the rest passed over), no more than atOnce of them,
// then the person (you: their seat), then the rest of those shown, then others of names (arenaName) to the twenty.
// Those after the person are the simulated seats still to come, each a seat a person who joins may take.
func arenaSeatsFor(name string, exp int, seated []string, faces []int, atOnce int, names []string, r *rand.Rand) (seats []arenaSeat, you int) {
	used := map[string]bool{name: true}
	you = -1
	for k, n := range seated {
		if len(seats) == ArenaSeats-1 {
			break
		}
		if slices.Contains(names, n) && !used[n] {
			if len(seats) == atOnce {
				you = len(seats)
				seats = append(seats, arenaSeat{Exp: exp})
			}
			used[n] = true
			bot := arenaOpponent(n, r)
			if k < len(faces) {
				bot.Face = &faces[k]
			}
			seats = append(seats, bot)
		}
	}
	if you < 0 {
		you = len(seats)
		seats = append(seats, arenaSeat{Exp: exp})
	}
	for len(seats) < ArenaSeats {
		seats = append(seats, arenaOpponent(arenaName(names, used, r), r))
	}
	return seats, you
}

// arenaHeld are those of faces some player has, in one query.
func arenaHeld(tx *sql.Tx, faces []int) (map[int]bool, error) {
	held := map[int]bool{}
	if len(faces) == 0 {
		return held, nil
	}
	args := make([]any, len(faces))
	for i, f := range faces {
		args[i] = f
	}
	rows, err := tx.Query(`SELECT face FROM users WHERE face IN (?`+strings.Repeat(", ?", len(faces)-1)+`)`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var f int
		if err := rows.Scan(&f); err != nil {
			return nil, err
		}
		held[f] = true
	}
	return held, rows.Err()
}

// arenaFreeFaces are n faces for simulated seats, none a player's (theirs is theirs alone: SetFace) nor one of
// avoid, drawn at random from the upper half, since players are given the lowest free ones (a player may later take
// one a seat has: rare by chance, and only that player's to see).
func arenaFreeFaces(tx *sql.Tx, n int, avoid map[int]bool, r *rand.Rand) ([]int, error) {
	var out []int
	for range 5 {
		if len(out) >= n {
			break
		}
		var draw []int
		for len(draw) < n-len(out)+8 {
			f := FaceCount/2 + r.IntN(FaceCount-FaceCount/2)
			if !avoid[f] && !slices.Contains(out, f) && !slices.Contains(draw, f) {
				draw = append(draw, f)
			}
		}
		held, err := arenaHeld(tx, draw)
		if err != nil {
			return nil, err
		}
		for _, f := range draw {
			if !held[f] && len(out) < n {
				out = append(out, f)
			}
		}
	}
	return out, nil
}

// faceBots gives each simulated seat a face of its own (but `you`'s, a person's to be): the one it came with (the
// front page showed it by that face), while no player has it and no other seat does, else one drawn
// (arenaFreeFaces).
func (m *arenaMatch) faceBots(tx *sql.Tx, you int, r *rand.Rand) error {
	var bots, had []int
	for i, s := range m.Seats {
		if s.Match == 0 && i != you {
			bots = append(bots, i)
			if s.Face != nil {
				had = append(had, *s.Face)
			}
		}
	}
	held, err := arenaHeld(tx, had)
	if err != nil {
		return err
	}
	used := map[int]bool{}
	var need []int
	for _, i := range bots {
		if f := m.Seats[i].Face; f != nil && *f >= 0 && *f < FaceCount && !used[*f] && !held[*f] {
			used[*f] = true
			continue
		}
		need = append(need, i)
	}
	faces, err := arenaFreeFaces(tx, len(need), used, r)
	if err != nil {
		return err
	}
	for k, i := range need {
		m.Seats[i].Face = nil
		if k < len(faces) {
			m.Seats[i].Face = &faces[k]
		}
	}
	return nil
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
// take (Draw does the same). A slot for the easiest (arenaVeryEasy) takes an easy one among the third of them the
// most players know (hard: how hard each is, nil before the game has counted it: any easy one), and with none of
// those left, any easy one.
func drawArena(b *bank.Bank, slots []bank.Difficulty, seen map[string]int, barred, met, taken map[string]bool,
	hard *hardnesses, r *rand.Rand) []arenaCard {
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
	// the easiest third of the easy ones as counted: those counted easier than the cut; where the cut falls on the
	// label's own (questions not yet answered all sit there), only those counted easier than the label
	var easiest func(bank.Question) bool
	if hard != nil && slices.Contains(slots, arenaVeryEasy) {
		var hs []float64
		for _, q := range pool {
			if q.Base().Difficulty == bank.Easy {
				hs = append(hs, hard.of(q))
			}
		}
		if len(hs) > 0 {
			slices.Sort(hs)
			cut := hs[len(hs)/3]
			prior := hardnessOf(labelKnown[bank.Easy])
			easiest = func(q bank.Question) bool {
				h := hard.of(q)
				return q.Base().Difficulty == bank.Easy && h <= cut && (cut < prior || h < prior)
			}
		}
	}
	var deck []arenaCard
	for _, d := range slots {
		// No type asked: a choice or a true-or-not, of the difficulty if any is left (choose's fit by difficulty).
		// The easiest are a wish among those seen least: never one seen again while an easy one unseen is left.
		prefer := metFirst(nil, met)
		if d == arenaVeryEasy {
			d = bank.Easy
			if easiest != nil {
				prefer = metFirst([]func(bank.Question) bool{easiest}, met)
			}
		}
		q := choose(pool, slot{difficulty: d}, allowed, seenCount(seen), prefer, r)
		if q == nil {
			return deck
		}
		dealt[q.Base().ID] = true
		deck = append(deck, arenaCard{ID: q.Base().ID, D: d})
	}
	return deck
}

// arenaRoom is a match as a call plays it: its room's row, its state, and its people's parts by seat.
type arenaRoom struct {
	id     int64
	m      arenaMatch
	people map[int]*arenaPeer
}

// arenaPeer is a person's part of a match: its row (the person, whether it has ended for them) and what's theirs.
type arenaPeer struct {
	id, user int64
	ended    bool
	part     arenaPart
}

// parts are the people's parts by seat, as reveal takes them.
func (r *arenaRoom) parts() map[int]*arenaPart {
	out := map[int]*arenaPart{}
	for i, pe := range r.people {
		out[i] = &pe.part
	}
	return out
}

// loadRoom reads a match and its people's parts. A person's seat whose part is gone (a player deleted) is gone.
func loadRoom(tx *sql.Tx, id int64) (*arenaRoom, error) {
	r := &arenaRoom{id: id, people: map[int]*arenaPeer{}}
	var state string
	if err := tx.QueryRow(`SELECT state FROM arena_rooms WHERE id = ?`, id).Scan(&state); err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(state), &r.m); err != nil {
		return nil, err
	}
	rows, err := tx.Query(`SELECT id, user_id, ended IS NOT NULL, state FROM arena_matches WHERE room_id = ?`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byID := map[int64]*arenaPeer{}
	for rows.Next() {
		pe := &arenaPeer{}
		var part string
		if err := rows.Scan(&pe.id, &pe.user, &pe.ended, &part); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(part), &pe.part); err != nil {
			return nil, err
		}
		byID[pe.id] = pe
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i, s := range r.m.Seats {
		if s.Match == 0 {
			continue
		}
		if pe := byID[s.Match]; pe != nil {
			r.people[i] = pe
		} else {
			r.m.Seats[i].Gone = true
		}
	}
	return r, nil
}

// save writes a match and its people's parts back.
func (r *arenaRoom) save(tx *sql.Tx) error {
	state, err := json.Marshal(r.m)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE arena_rooms SET state = ?, starts = ?, started = ? WHERE id = ?`,
		string(state), r.m.Starts, r.m.Started, r.id); err != nil {
		return err
	}
	for _, pe := range r.people {
		part, err := json.Marshal(pe.part)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE arena_matches SET state = ? WHERE id = ?`, string(part), pe.id); err != nil {
			return err
		}
	}
	return nil
}

// arenaMatchOf reads a player's part (id) and its match: the room nil for a match from before rooms (ended), the seat
// theirs. One that isn't theirs is ErrNoMatch.
func arenaMatchOf(tx *sql.Tx, userID, id int64) (*arenaRoom, int, *arenaPeer, error) {
	var room sql.NullInt64
	me := &arenaPeer{id: id, user: userID}
	var part string
	err := tx.QueryRow(`SELECT room_id, ended IS NOT NULL, state FROM arena_matches WHERE id = ? AND user_id = ?`,
		id, userID).Scan(&room, &me.ended, &part)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, -1, nil, ErrNoMatch
	}
	if err != nil {
		return nil, -1, nil, err
	}
	if !room.Valid {
		_ = json.Unmarshal([]byte(part), &me.part)
		return nil, -1, me, nil
	}
	r, err := loadRoom(tx, room.Int64)
	if err != nil {
		return nil, -1, nil, err
	}
	seat := r.m.seatOf(id)
	if seat < 0 || r.people[seat] == nil {
		return nil, -1, nil, ErrNoMatch
	}
	return r, seat, r.people[seat], nil
}

// withMatch plays fn on a player's match in a transaction of the one writer (arenaMatchOf).
func (g *Game) withMatch(ctx context.Context, userID, id int64,
	fn func(*sql.Tx, *arenaRoom, int, *arenaPeer, time.Time) error) error {
	return g.DB.Tx(ctx, func(tx *sql.Tx) error {
		r, seat, me, err := arenaMatchOf(tx, userID, id)
		if err != nil {
			return err
		}
		return fn(tx, r, seat, me, g.Now())
	})
}

// arenaStep plays a step of a match still on for the player (ErrMatchOver once it has ended for them, but for next,
// which says it's over), and keeps it, and that the player was there (touched: a match without a call for ArenaIdle
// is closed).
func (g *Game) arenaStep(ctx context.Context, userID, id int64,
	step func(*sql.Tx, *arenaRoom, int, *arenaPeer, time.Time) error) error {
	return g.withMatch(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, me *arenaPeer, now time.Time) error {
		if r == nil || me.ended && !r.m.Over {
			return ErrMatchOver
		}
		if err := step(tx, r, seat, me, now); err != nil {
			return err
		}
		if err := r.save(tx); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE arena_matches SET touched = ? WHERE id = ?`, store.Ms(now), me.id)
		return err
	})
}

// arenaWait is how long after it opens a room starts, by the people in it and whether anyone else is about.
func arenaWait(people int, about bool) time.Duration {
	switch {
	case people >= ArenaSeats:
		return 0
	case people <= 1 && !about:
		return ArenaAlone
	}
	return min(ArenaGatherMost, ArenaGather+time.Duration(people)*ArenaJoined)
}

// free is the seat a person joining at `at` (ms after the room opened) takes: the first that no one has sat in yet
// (a simulated one still to come); with none, the simulated seat that sat last, which makes room for them (the
// server's players give way to people, the owner, 8 Dec); -1 when all twenty are people.
func (m *arenaMatch) free(at int64) int {
	if i := slices.IndexFunc(m.Seats, func(s arenaSeat) bool { return s.Match == 0 && s.Sat > at }); i >= 0 {
		return i
	}
	last := -1
	for i, s := range m.Seats {
		if s.Match == 0 && (last < 0 || s.Sat >= m.Seats[last].Sat) {
			last = i
		}
	}
	return last
}

// respread spreads the simulated seats still to come over the time left (from `at`, ms after the room opened, to
// ArenaLast before it starts), in seat order: the first slowly, the last quickly, as people come into a room.
func (m *arenaMatch) respread(at int64) {
	var coming []int
	for i, s := range m.Seats {
		if s.Match == 0 && s.Sat > at {
			coming = append(coming, i)
		}
	}
	fill := m.Starts - m.Opened - ArenaLast.Milliseconds()
	for k, i := range coming {
		m.Seats[i].Sat = at
		if fill > at {
			m.Seats[i].Sat = at + 1 + int64(float64(fill-at-1)*math.Pow(float64(k+1)/float64(len(coming)), 0.75))
		}
	}
}

// name is a name no seat of the match has, for a simulated seat: one of names (arenaName).
func (m *arenaMatch) name(names []string, r *rand.Rand) string {
	used := map[string]bool{}
	for _, s := range m.Seats {
		used[s.Name] = true
	}
	return arenaName(names, used, r)
}

// arenaJoinable is the room a person joining takes a seat in: the first gathering, not starting in ArenaLast, with a
// seat still free; nil for none.
func arenaJoinable(tx *sql.Tx, now time.Time) (*arenaRoom, error) {
	rows, err := tx.Query(`SELECT id FROM arena_rooms WHERE started = 0 AND starts > ? ORDER BY id`,
		store.Ms(now.Add(ArenaLast)))
	if err != nil {
		return nil, err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for _, id := range ids {
		r, err := loadRoom(tx, id)
		if err != nil {
			return nil, err
		}
		if r.m.free(store.Ms(now)-r.m.Opened) >= 0 {
			return r, nil
		}
	}
	return nil, nil
}

// arenaWho is a person's name and face, as a room shows them.
func arenaWho(tx *sql.Tx, userID int64) (name string, face int, err error) {
	err = tx.QueryRow(`SELECT u.name, `+faceColumn+` FROM users u JOIN arena_players a ON a.user_id = u.id
		WHERE u.id = ?`, userID).Scan(&name, &face)
	return name, face, err
}

// ArenaSeat is a seat as the room shows it: its name and опит (New: a person in their first ArenaNewGames matches),
// its face (nil: a simulated seat of a room from before they had one, the client's to draw), whether it's a person's
// and the player's, and when it sat down (ms after the room opened).
type ArenaSeat struct {
	Seat   int    `json:"seat"`
	Name   string `json:"name"`
	Exp    int    `json:"exp"`
	New    bool   `json:"new,omitempty"`
	Face   *int   `json:"face,omitempty"`
	Person bool   `json:"person,omitempty"`
	You    bool   `json:"you,omitempty"`
	At     int64  `json:"at"`
}

// ArenaRoom is a room as a person in it sees it: their match (ID: theirs, to call it by), their seat, the seats taken
// so far in seat order (all twenty once it has started), how long until it starts (ms), whether they're the only
// person in it, and whether it has started.
type ArenaRoom struct {
	ID       int64       `json:"-"`
	Seat     int         `json:"seat"`
	Seats    []ArenaSeat `json:"seats"`
	StartsIn int64       `json:"startsIn"`
	Alone    bool        `json:"alone"`
	Started  bool        `json:"started,omitempty"`
}

// view is the room as the person in seat sees it now.
func (r *arenaRoom) view(tx *sql.Tx, seat int, now time.Time) (ArenaRoom, error) {
	m := &r.m
	out := ArenaRoom{Seat: seat, Seats: []ArenaSeat{}, Started: m.Started, Alone: true,
		StartsIn: max(0, m.Starts-store.Ms(now))}
	if pe := r.people[seat]; pe != nil {
		out.ID = pe.id
	}
	at := store.Ms(now) - m.Opened
	for i, s := range m.Seats {
		if s.Sat > at && !m.Started {
			continue
		}
		v := ArenaSeat{Seat: i, Name: s.Name, Exp: s.Exp, New: s.New, Face: s.Face, You: i == seat, At: s.Sat}
		if s.Match != 0 {
			v.Name, v.Face, v.Person = "Играч", nil, true // a player gone from the game
			if pe := r.people[i]; pe != nil {
				name, face, err := arenaWho(tx, pe.user)
				if err != nil {
					return out, err
				}
				v.Name, v.Face = name, &face
			}
			if i != seat && !s.Gone {
				out.Alone = false
			}
		}
		out.Seats = append(out.Seats, v)
	}
	return out, nil
}

// ArenaStart takes the player into the room gathering, or opens one (seated: the names the front page showed by the
// player, who sit first in a room it opens, and their faces there), and says the room. Their seat in a room still gathering is theirs again
// (a second tab); a match they have open is closed first, as left, and what the front page said of leaving is said
// no more.
func (g *Game) ArenaStart(ctx context.Context, userID int64, seated []string, faces []int) (ArenaRoom, error) {
	rnd := rand.New(rand.NewPCG(newSeed(), newSeed()))
	var out ArenaRoom
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		now := g.Now()
		if err := g.arenaJoin(tx, userID); err != nil {
			return err
		}
		var mine int64
		err := tx.QueryRow(`SELECT m.id FROM arena_matches m JOIN arena_rooms r ON r.id = m.room_id
			WHERE m.user_id = ? AND m.ended IS NULL AND r.started = 0 ORDER BY m.id DESC LIMIT 1`, userID).Scan(&mine)
		if err == nil {
			r, seat, _, err := arenaMatchOf(tx, userID, mine)
			if err != nil {
				return err
			}
			if err := g.arenaBegin(ctx, tx, r, now, false); err != nil {
				return err
			}
			if err := r.save(tx); err != nil {
				return err
			}
			out, err = r.view(tx, seat, now)
			return err
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err := g.arenaClose(tx, userID, now, false); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE arena_players SET note = NULL WHERE user_id = ?`, userID); err != nil {
			return err
		}
		var name string
		var exp int
		if err := tx.QueryRow(`SELECT u.name, a.exp FROM users u JOIN arena_players a ON a.user_id = u.id
			WHERE u.id = ?`, userID).Scan(&name, &exp); err != nil {
			return err
		}
		isNew, err := arenaIsNew(tx, userID)
		if err != nil {
			return err
		}
		names, err := arenaFreeNames(tx)
		if err != nil {
			return err
		}
		r, err := arenaJoinable(tx, now)
		if err != nil {
			return err
		}
		seat := -1
		if r == nil {
			// a new room: alone, it starts soon; with someone else on the front page, it waits for them, and those the
			// front page showed sit no more than half of it at once, the rest over the wait: a room that waits fills as
			// it does, never full from the first moment (the owner, 8 Dec)
			var about bool
			if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM arena_players p WHERE p.looked > ? AND p.user_id <> ?
				AND NOT EXISTS (SELECT 1 FROM arena_matches m WHERE m.user_id = p.user_id AND m.ended IS NULL))`,
				store.Ms(now.Add(-ArenaAbout)), userID).Scan(&about); err != nil {
				return err
			}
			r = &arenaRoom{people: map[int]*arenaPeer{}}
			r.m = arenaMatch{Opened: store.Ms(now), Starts: store.Ms(now.Add(arenaWait(1, about)))}
			atOnce := ArenaSeats - 1
			if about {
				atOnce = ArenaSeats / 2
			}
			r.m.Seats, seat = arenaSeatsFor(name, exp, seated, faces, atOnce, names, rnd)
			if err := r.m.faceBots(tx, seat, rnd); err != nil {
				return err
			}
			for i := seat + 1; i < len(r.m.Seats); i++ {
				r.m.Seats[i].Sat = math.MaxInt32 // to come
			}
			res, err := tx.Exec(`INSERT INTO arena_rooms (opened, starts, state) VALUES (?, ?, '{}')`, r.m.Opened, r.m.Starts)
			if err != nil {
				return err
			}
			if r.id, err = res.LastInsertId(); err != nil {
				return err
			}
		}
		res, err := tx.Exec(`INSERT INTO arena_matches (user_id, room_id, created, touched, state) VALUES (?, ?, ?, ?, '{}')`,
			userID, r.id, store.Ms(now), store.Ms(now))
		if err != nil {
			return err
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		at := store.Ms(now) - r.m.Opened
		if seat < 0 { // a seat in the room gathering (free); a simulated seat still to come of the same name goes by another
			seat = r.m.free(at)
			if r.m.Seats[seat].Sat <= at {
				// one that has sat gives way: one of the person's own name, if one has sat, so no two show it
				if i := slices.IndexFunc(r.m.Seats, func(s arenaSeat) bool { return s.Match == 0 && sameName(s.Name, name) }); i >= 0 {
					seat = i
				}
			}
			for i, s := range r.m.Seats {
				if s.Match == 0 && s.Sat > at && sameName(s.Name, name) {
					r.m.Seats[i].Name = r.m.name(names, rnd)
				}
			}
			r.m.Seats[seat] = arenaSeat{Exp: exp}
		}
		r.m.Seats[seat].Match, r.m.Seats[seat].Sat, r.m.Seats[seat].New = id, at, isNew
		r.people[seat] = &arenaPeer{id: id, user: userID}
		filling := slices.ContainsFunc(r.m.Seats, func(s arenaSeat) bool { return s.Match == 0 && s.Sat > at })
		// another person in: a room with seats still to come waits longer for more (one full of faces starts as it would:
		// nobody watches a full room wait), and full of people, it starts
		if n := len(r.m.persons()); n >= ArenaSeats {
			r.m.Starts = store.Ms(now)
		} else if n > 1 && filling {
			r.m.Starts = max(r.m.Starts, r.m.Opened+arenaWait(n, true).Milliseconds())
		}
		r.m.respread(at)
		if err := g.arenaBegin(ctx, tx, r, now, false); err != nil {
			return err
		}
		if err := r.save(tx); err != nil {
			return err
		}
		out, err = r.view(tx, seat, now)
		return err
	})
	return out, err
}

// arenaBegin starts a room whose moment has come (or at once: now): every seat sits down, and the deck is dealt, by
// the past of everyone in it.
func (g *Game) arenaBegin(ctx context.Context, tx *sql.Tx, r *arenaRoom, now time.Time, at bool) error {
	m := &r.m
	if m.Started || !at && store.Ms(now) < m.Starts {
		return nil
	}
	if at {
		m.Starts = store.Ms(now)
	}
	sat := store.Ms(now) - m.Opened
	stale := map[string]int{}
	for i := range m.Seats {
		m.Seats[i].Sat = min(m.Seats[i].Sat, sat)
		if pe := r.people[i]; pe != nil && !m.Seats[i].Gone {
			one := map[string]bool{}
			if err := seenBy(ctx, tx, pe.user, one); err != nil {
				return err
			}
			for q := range one {
				stale[q]++
			}
		}
	}
	bars, err := g.days(tx)
	if err != nil {
		return err
	}
	rnd := rand.New(rand.NewPCG(newSeed(), newSeed()))
	slots := arenaSlots()
	// how hard each question is, as last counted (never waited for here, in the writer: nil before the first count)
	var hard *hardnesses
	if last := g.hard.peek(now, g.Bank(), g.hardCounter()); last != nil {
		hard = last.v
	}
	deck := drawArena(g.Bank(), slots, stale, bars.all, bars.met, nil, hard, rnd)
	if len(deck) < len(slots) {
		return ErrNoQuestion
	}
	m.Deck, m.Started = deck, true
	return nil
}

// ArenaRoomOf is the room as the player in it sees it (polled while it gathers): read alone, but for starting it once
// its moment has come.
func (g *Game) ArenaRoomOf(ctx context.Context, userID, id int64) (ArenaRoom, error) {
	var out ArenaRoom
	due := false
	err := g.read(ctx, func(tx *sql.Tx) error {
		r, seat, me, err := arenaMatchOf(tx, userID, id)
		if err != nil {
			return err
		}
		if r == nil || me.ended {
			return ErrMatchOver
		}
		if due = !r.m.Started && store.Ms(g.Now()) >= r.m.Starts; due {
			return nil
		}
		out, err = r.view(tx, seat, g.Now())
		return err
	})
	if err != nil || !due {
		return out, err
	}
	err = g.arenaStep(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, _ *arenaPeer, now time.Time) error {
		if err := g.arenaBegin(ctx, tx, r, now, false); err != nil {
			return err
		}
		out, err = r.view(tx, seat, now)
		return err
	})
	return out, err
}

// ArenaStartNow starts the room at once („Почни веднага“): only while the player is the one person in it
// (ErrNotAlone). Started already, it says so.
func (g *Game) ArenaStartNow(ctx context.Context, userID, id int64) (ArenaRoom, error) {
	var out ArenaRoom
	err := g.arenaStep(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, _ *arenaPeer, now time.Time) error {
		if !r.m.Started {
			if len(r.m.persons()) > 1 {
				return ErrNotAlone
			}
			if err := g.arenaBegin(ctx, tx, r, now, true); err != nil {
				return err
			}
		}
		var err error
		out, err = r.view(tx, seat, now)
		return err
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

// ArenaPlan is when a simulated seat answers the question (nil: it lets the clock run out): nothing else of it shows
// before the reveal.
type ArenaPlan struct {
	Seat int      `json:"seat"`
	At   *float64 `json:"at"`
}

// ArenaNext is the question now (next): its number in the match (N: its answer, its „50 на 50“ and its reveal name
// it), its round and place in it, the question, the simulated seats' plans, and in how many ms its clock starts
// (StartsIn: below nought, it started that long ago); or Wait, ms to ask again after (the others not ready yet); or
// Over once the match has ended.
type ArenaNext struct {
	Over     bool           `json:"over,omitempty"`
	Wait     int64          `json:"wait,omitempty"`
	N        int            `json:"n"`
	Round    int            `json:"round"`
	K        int            `json:"k"`
	Final    bool           `json:"final"`
	Q        *ArenaQuestion `json:"q"`
	Plans    []ArenaPlan    `json:"plans"`
	StartsIn int64          `json:"startsIn"`
}

// ArenaNextQuestion is the match's next question for the player: while one is showing (not revealed yet), that one,
// its clock as it was; else, once every person in the match has asked for it (or ArenaSync after the first did), a new
// one, its clock starting ArenaLead from now for everyone (at once for one person alone); before that, wait.
func (g *Game) ArenaNextQuestion(ctx context.Context, userID, id int64) (ArenaNext, error) {
	// how hard each question is for the game's players, which the simulated seats answer by: kept, read before the
	// writer is taken
	hard, err := g.hardness(ctx)
	if err != nil {
		return ArenaNext{}, err
	}
	var out ArenaNext
	err = g.arenaStep(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, me *arenaPeer, now time.Time) error {
		// closed as left (gone quiet too long) while the others played on: nothing more to ask for
		if me.part.Left {
			return ErrMatchOver
		}
		m := &r.m
		if err := g.arenaBegin(ctx, tx, r, now, false); err != nil {
			return err
		}
		if !m.Started {
			out = ArenaNext{Wait: min(ArenaWait.Milliseconds(), max(1, m.Starts-store.Ms(now)))}
			return nil
		}
		if m.Over {
			out = ArenaNext{Over: true}
			return nil
		}
		if m.Ask == nil || m.Ask.Revealed {
			if m.Seats[seat].Gone {
				return ErrMatchOver
			}
			m.Seats[seat].Want = m.N + 1
			if m.Pending == 0 {
				m.Pending = store.Ms(now)
			}
			// those still in who asked for the last question are waited for (one who didn't, gone quiet, isn't till
			// they ask), ArenaSync from the first ask at most, a watcher's too; those out, watching, never are
			people := m.persons()
			ready := true
			for _, i := range people {
				if w := m.Seats[i].Want; m.Seats[i].Out == 0 && w >= m.N {
					ready = ready && w == m.N+1
				}
			}
			if !ready && store.Ms(now)-m.Pending < ArenaSync.Milliseconds() {
				out = ArenaNext{Wait: ArenaWait.Milliseconds()}
				return nil
			}
			starts := now.Add(ArenaLead)
			if len(people) <= 1 {
				starts = now
			}
			if err := g.arenaDeal(ctx, tx, hard, r, starts); err != nil {
				return err
			}
			m.Pending = 0
		}
		// one who comes to the question showing (late once) is waited for again from the next on
		if m.Seats[seat].Want < m.N {
			m.Seats[seat].Want = m.N
		}
		ask := m.Ask
		out = ArenaNext{N: m.N, Round: min(m.Round, finalRound), K: m.K, Final: m.Round >= finalRound,
			Q:     &ArenaQuestion{Cat: ask.Cat, Text: ask.Text, Options: ask.Options, TF: ask.TF},
			Plans: []ArenaPlan{}, StartsIn: ask.Served - store.Ms(now)}
		for _, p := range ask.Plans {
			plan := ArenaPlan{Seat: p.Seat}
			if !p.None {
				plan.At = &p.At
			}
			out.Plans = append(out.Plans, plan)
		}
		return nil
	})
	return out, err
}

// arenaDeal serves the deck's question, its clock starting at `starts`: its options shuffled, the simulated seats'
// plans, kept as seen by every person in the match (and as their being in the Арена now). One gone from the bank
// since the match started, or drawn since for a day (KeepDays may draw one mid-match: the days' questions are never
// the Арена's), is replaced by another, drawn as the deck was.
func (g *Game) arenaDeal(ctx context.Context, tx *sql.Tx, hard *hardnesses, r *arenaRoom, starts time.Time) error {
	m := &r.m
	b := g.Bank()
	rnd := rand.New(rand.NewPCG(newSeed(), newSeed()))
	c := m.Deck[m.card()]
	bars, err := g.days(tx)
	if err != nil {
		return err
	}
	people := m.persons()
	q, ok := b.Get(c.ID)
	if !ok || !arenaPlayable(q) || bars.all[c.ID] {
		stale := map[string]int{}
		for _, i := range people {
			seen := map[string]bool{}
			if err := seenBy(ctx, tx, r.people[i].user, seen); err != nil {
				return err
			}
			for q := range seen {
				stale[q]++
			}
		}
		taken := map[string]bool{}
		for _, d := range m.Deck {
			taken[d.ID] = true
		}
		more := drawArena(b, []bank.Difficulty{c.D}, stale, bars.all, bars.met, taken, hard, rnd)
		if len(more) == 0 {
			return ErrNoQuestion
		}
		m.Deck[m.card()] = more[0]
		q, _ = b.Get(more[0].ID)
	}
	if m.Ask != nil && m.Ask.Shown != nil {
		m.Prev = m.Ask.Shown
	}
	ask := &arenaAsk{ID: q.Base().ID, Text: q.Base().Text, Served: store.Ms(starts)}
	for _, cat := range b.Categories {
		if cat.ID == q.Base().Category {
			ask.Cat = cat.Name
		}
	}
	// how the players who got it wrong spread over its options, as shown (the right one's nought)
	var wrong []float64
	crowd := g.Crowd(q)
	switch q := q.(type) {
	case *bank.Choice:
		ask.Options = append([]string{q.Answer}, q.Wrong...)
		order := rnd.Perm(len(ask.Options))
		shown := make([]string, len(order))
		if crowd != nil && len(crowd.Picks) == len(order) {
			wrong = make([]float64, len(order))
		}
		for i, o := range order {
			shown[i] = ask.Options[o]
			if o == 0 {
				ask.Right = i
			} else if wrong != nil {
				wrong[i] = crowd.Picks[o] * float64(crowd.Answers)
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
	ask.Plans = m.plans(arenaQ{D: c.D, TF: ask.TF, Words: words, Hard: hard.of(q), Final: m.Round >= finalRound,
		Wrong: wrong}, len(ask.Options), ask.Right, rnd)
	m.Ask = ask
	m.N++
	for _, i := range people {
		pe := r.people[i]
		if _, err := tx.Exec(`INSERT INTO arena_answers (match_id, n, question_id, at) VALUES (?, ?, ?, ?)`,
			pe.id, m.N-1, ask.ID, ask.Served); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE arena_matches SET served_at = ? WHERE id = ?`, ask.Served, pe.id); err != nil {
			return err
		}
	}
	return nil
}

// ArenaAnswered is who has answered the question showing so far (the simulated seats whose time has come, and the
// people whose answer has), never what; and the people gone from the match (left, or closed), whom nobody waits for.
type ArenaAnswered struct {
	Seats []int `json:"seats"`
	Gone  []int `json:"gone"`
}

// ArenaAnsweredOf is who has answered the question showing (polled while it shows): read alone.
func (g *Game) ArenaAnsweredOf(ctx context.Context, userID, id int64) (ArenaAnswered, error) {
	out := ArenaAnswered{Seats: []int{}, Gone: []int{}}
	err := g.read(ctx, func(tx *sql.Tx) error {
		r, _, _, err := arenaMatchOf(tx, userID, id)
		if err != nil {
			return err
		}
		if r == nil {
			return ErrMatchOver
		}
		m := &r.m
		for i, s := range m.Seats {
			if s.Match != 0 && s.Gone {
				out.Gone = append(out.Gone, i)
			}
		}
		ask := m.Ask
		if ask == nil || ask.Revealed {
			return nil
		}
		e := store.Ms(g.Now()) - ask.Served
		for i, s := range m.Seats {
			if a := ask.Answers[i]; s.Match != 0 && a != nil && a.Answered {
				out.Seats = append(out.Seats, i)
			}
		}
		for _, p := range ask.Plans {
			if !p.None && int64(math.Round(p.At*1000)) <= e {
				out.Seats = append(out.Seats, p.Seat)
			}
		}
		slices.Sort(out.Seats)
		return nil
	})
	return out, err
}

// ArenaHalf takes two wrong options off the question showing for the player („50 на 50“: n, its number), and says
// which. Its time
// on the clock is when it came, before it waits for the writer, as an answer's is.
func (g *Game) ArenaHalf(ctx context.Context, userID, id int64, n int) ([]int, error) {
	came := g.Now()
	var gone []int
	err := g.arenaStep(ctx, userID, id, func(_ *sql.Tx, r *arenaRoom, seat int, _ *arenaPeer, _ time.Time) error {
		m := &r.m
		// one for another question (n), or sent before this one's clock started, isn't for this
		if m.Ask == nil || n != m.N || came.UnixMilli() < m.Ask.Served {
			return ErrArenaStep
		}
		// a question played: leaving costs from now on
		m.Seats[seat].Want = max(m.Seats[seat].Want, m.N)
		var err error
		gone, err = m.half(seat, came.Sub(time.UnixMilli(m.Ask.Served)), rand.New(rand.NewPCG(newSeed(), newSeed())))
		return err
	})
	return gone, err
}

// ArenaAnswer takes the player's answer to the question showing (n, its number): the option's index as shown, and when their screen
// says it was given (seconds since it showed). Nothing of the outcome shows before the reveal. It's on the clock as
// it came, before it waits for the writer: a wait there (another's write) never costs the player time.
func (g *Game) ArenaAnswer(ctx context.Context, userID, id int64, n, pick int, at float64, double bool) error {
	came := g.Now()
	return g.arenaStep(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, me *arenaPeer, _ time.Time) error {
		m := &r.m
		// one for another question (n), or sent before this one's clock started, isn't for this
		if m.Ask == nil || n != m.N || came.UnixMilli() < m.Ask.Served {
			return ErrArenaStep
		}
		m.Seats[seat].Want = max(m.Seats[seat].Want, m.N)
		if err := m.answer(seat, came.Sub(time.UnixMilli(m.Ask.Served)), pick, at, double); err != nil {
			return err
		}
		if a := m.Ask.Answers[seat]; a != nil && a.Pick != nil {
			if _, err := tx.Exec(`UPDATE arena_answers SET pick = ?, is_right = ?, ms = ? WHERE match_id = ? AND n = ?`,
				*a.Pick, *a.Pick == m.Ask.Right, int64(jsRound(a.At*1000)), me.id, m.N-1); err != nil {
				return err
			}
		}
		return nil
	})
}

// ArenaRevealed settles the question showing (n, its number), once nobody can still answer it (ErrTooEarly before):
// the answers, the points, the cut and the final's point, the same for everyone; and counts the match for each person
// whose place it decided. The player is told it as theirs (view). Asked for the question before (the others moved on
// meanwhile: ArenaSync), its reveal as it was; for one before that, ErrBehind.
func (g *Game) ArenaRevealed(ctx context.Context, userID, id int64, n int) (ArenaReveal, error) {
	var out ArenaReveal
	err := g.arenaStep(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, me *arenaPeer, now time.Time) error {
		m := &r.m
		switch {
		case m.Ask == nil || n > m.N:
			return ErrArenaStep
		case n == m.N-1 && m.Prev != nil:
			out = m.Prev.view(seat, &me.part)
			return nil
		case n < m.N:
			return ErrBehind
		}
		if m.Ask.Shown == nil {
			if m.Ask.Revealed { // played out, nobody's to see
				return ErrArenaStep
			}
			if m.open(now.Sub(time.UnixMilli(m.Ask.Served))) {
				return ErrTooEarly
			}
			shown := m.reveal(r.parts())
			for _, i := range shown.Placed {
				if pe := r.people[i]; pe != nil && pe.part.Done == nil {
					if err := g.arenaCount(tx, pe.user, &pe.part, m, i, now); err != nil {
						return err
					}
				}
			}
			m.Ask.Shown = &shown
		}
		out = m.Ask.Shown.view(seat, &me.part)
		return nil
	})
	return out, err
}

// ArenaFinished is a match as a person out of it and done watching sees it last: their count, and the places decided
// (every seat's, once the match is over).
type ArenaFinished struct {
	Done   *ArenaDone `json:"done"`
	Places []ArenaOut `json:"places"`
}

// ArenaFinish ends the match for a player who is out and done watching (the mockup's „Резултат ›“): with another
// person still in, the places decided so far; with none, the rest played out at once, and every seat's place.
func (g *Game) ArenaFinish(ctx context.Context, userID, id int64) (ArenaFinished, error) {
	var out ArenaFinished
	err := g.withMatch(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, me *arenaPeer, now time.Time) error {
		if me.part.Done == nil {
			if r == nil || me.ended {
				return ErrMatchOver
			}
			return ErrArenaStillIn
		}
		out.Done = me.part.Done
		out.Places = []ArenaOut{}
		if r != nil {
			out.Places = r.m.places()
		}
		if r == nil || me.part.Left {
			return arenaEnd(tx, me.id, now)
		}
		m := &r.m
		if !slices.ContainsFunc(m.persons(), func(i int) bool { return m.Seats[i].Out == 0 }) && !m.Over {
			m.playOut(rand.New(rand.NewPCG(newSeed(), newSeed())))
		}
		out.Places = m.places()
		m.Seats[seat].Gone = true
		if err := r.save(tx); err != nil {
			return err
		}
		return arenaEnd(tx, me.id, now)
	})
	return out, err
}

// ArenaLeave ends the match for the player: before its first question, free (nil); later,
// while in, counted at the last place of those still in; out already, nothing more; ended already (closed as left, played out),
// what it was counted with, so that the page can say what leaving cost. Leaving is said again (the page's leave and
// its beacon both): a match gone, or never the player's, has nothing to leave (nil), as one left free.
func (g *Game) ArenaLeave(ctx context.Context, userID, id int64) (*ArenaDone, error) {
	var done *ArenaDone
	err := g.withMatch(ctx, userID, id, func(tx *sql.Tx, r *arenaRoom, seat int, me *arenaPeer, now time.Time) error {
		if r == nil || me.ended {
			done = me.part.Done
			return nil
		}
		if err := g.arenaQuit(tx, r, seat, me, now, now); err != nil {
			return err
		}
		done = me.part.Done
		return nil
	})
	if errors.Is(err, ErrNoMatch) {
		return nil, nil
	}
	return done, err
}

// arenaQuit is a person (seat, me) leaving a match not ended for them, at a moment (`at`: a match closed later, its
// last call): before its first question, free, their part deleted (it served nothing, and kept it would make its
// guest someone to keep), and the match gone with its last person; their seat a simulated one's while the room
// gathers, else theirs still, left, as the others saw them sit. After it, while in, at the last place of those still
// in, with the note the front page says of it. It keeps the match, and ends it for them.
func (g *Game) arenaQuit(tx *sql.Tx, r *arenaRoom, seat int, me *arenaPeer, at, now time.Time) error {
	m := &r.m
	var placed []int
	// before their first question (none dealt yet, or the first never asked for: a line lost as the room gathered),
	// leaving is free
	if m.N == 0 || m.Seats[seat].Want == 0 && me.part.Done == nil {
		if _, err := tx.Exec(`DELETE FROM arena_matches WHERE id = ?`, me.id); err != nil {
			return err
		}
		delete(r.people, seat)
		if len(r.people) == 0 {
			if _, err := tx.Exec(`UPDATE arena_matches SET room_id = NULL WHERE room_id = ?`, r.id); err != nil {
				return err
			}
			_, err := tx.Exec(`DELETE FROM arena_rooms WHERE id = ?`, r.id)
			return err
		}
		if !m.Started {
			// a simulated seat takes theirs, still to come
			rnd := rand.New(rand.NewPCG(newSeed(), newSeed()))
			names, err := arenaFreeNames(tx)
			if err != nil {
				return err
			}
			m.Seats[seat] = arenaOpponent(m.name(names, rnd), rnd)
			m.Seats[seat].Sat = math.MaxInt32
			if err := m.faceBots(tx, -1, rnd); err != nil {
				return err
			}
			m.respread(store.Ms(now) - m.Opened)
			return r.save(tx)
		}
		// started: the others have seen them sit, so the seat stays theirs, left (uncounted: they played nothing)
		_, placed = m.leave(seat)
		m.Seats[seat].Gone = true
	} else {
		if m.Seats[seat].Out == 0 && me.part.Done == nil && !m.Over {
			var place int
			place, placed = m.leave(seat)
			if err := g.arenaCount(tx, me.user, &me.part, m, seat, at); err != nil {
				return err
			}
			me.part.Left = true
			if _, err := tx.Exec(`UPDATE arena_players SET note = ? WHERE user_id = ?`,
				leftNote(place, me.part.Done.Move), me.user); err != nil {
				return err
			}
		}
		m.Seats[seat].Gone = true
	}
	// the one left in, if the leaving ended the match: counted
	for _, i := range placed {
		if pe := r.people[i]; pe != nil && pe.part.Done == nil {
			if err := g.arenaCount(tx, pe.user, &pe.part, m, i, now); err != nil {
				return err
			}
		}
	}
	if m.N == 0 {
		return r.save(tx)
	}
	if err := r.save(tx); err != nil {
		return err
	}
	return arenaEnd(tx, me.id, now)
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
// each counted as left if it had started and their place wasn't decided yet, on the day of their last call.
func (g *Game) arenaClose(tx *sql.Tx, userID int64, now time.Time, idle bool) error {
	q := `SELECT id, touched FROM arena_matches WHERE user_id = ? AND ended IS NULL`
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
	type open struct{ id, touched int64 }
	var opens []open
	for rows.Next() {
		var o open
		if err := rows.Scan(&o.id, &o.touched); err != nil {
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
		r, seat, me, err := arenaMatchOf(tx, userID, o.id)
		if err != nil {
			return err
		}
		if r == nil {
			if err := arenaEnd(tx, o.id, now); err != nil {
				return err
			}
			continue
		}
		if err := g.arenaQuit(tx, r, seat, me, time.UnixMilli(o.touched), now); err != nil {
			return err
		}
	}
	return nil
}

// arenaEnd ends a match for its person (their part).
func arenaEnd(tx *sql.Tx, id int64, now time.Time) error {
	_, err := tx.Exec(`UPDATE arena_matches SET ended = coalesce(ended, ?) WHERE id = ?`, store.Ms(now), id)
	return err
}
