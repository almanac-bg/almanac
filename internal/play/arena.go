package play

import (
	"cmp"
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
)

// The Арена (almanac.bg/arena) is a match of twenty: the player and nineteen others the server plays, three rounds
// from nought and a final of two, every question on a 15-second clock (ArenaClock). It counts apart from the rest of
// the game: it writes nothing in the Алманах, and adds nothing to the day, its board, the streak, the chapters or the
// duels. What it keeps is the player's опит (experience), their numbers, and the questions it served them
// (arena_answers, answered or watched). Those are met, as a question played anywhere is: no game deals them to the
// player again while the bank has others (seenBy; the days ahead prefer questions nobody met there: ahead.go), and
// one met there and later right in a day's issue is grey, never ink (metBefore, arenaMetRule: ink.go). It never
// deals a question of today or the days ahead.
//
// A match (arena_matches, its state as JSON) is played against the server's clock, call by call: next serves a
// question and starts its clock, with when each simulated seat will answer (their plans: when, nothing else); the
// player's answer is taken at the time their screen says, within the line's delay of the server's (ArenaClamp), and
// none past the clock and play.Grace; reveal says the outcome once nobody can still answer, and after a round's last
// question who goes out (the cut), with their places. Everything that decides a number (the others' answers, the
// points, the standing, the cut, the final's points) is the server's; the client draws it.
//
// The rules are the approved mockup's (макет 46, its main.ts), ported: four questions, the best 12 go on; three, the
// best 6; three, the best 2; then a final, first to three points (ArenaFinalTo), each question's point to the faster
// right answer, capped at ArenaFinalMost questions. A right answer in a round earns 100 and up to 100 more for speed
// (arenaPoints); „Двойно“ doubles the player's gain on one question (once a match, not in the final), „50 на 50“ takes
// two wrong options off a choice (once a match). The standing in a round is the points, then the less time over the
// round's right answers (each `at` as sent, in milliseconds), then the seat. A player's place is decided the moment
// they go out (at a cut) or the final ends, and the match is counted then, once (arena_play.go): what they watch after
// changes nothing for them. A match left after its first question counts at the last place of those still in; in the
// room before it, it's free, and the match is deleted (nothing of it kept). A match left open (no call for ArenaIdle)
// is counted as left on the day of its last call: by the server within a minute after (ArenaFall), or as the player
// opens the Арена or starts another, whichever comes first, and always before the next day's fall of time away. The seats
// are simulated: their опит is drawn near the player's, and how well they play apart from it (arenaOpponent).
//
// Опит (arena_exp.go) moves by the place (ExpByPlace), never under nought, and falls with time away; the board ranks by
// it as it is today, for a player who looks and one who doesn't alike.

const (
	// ArenaSeats are a match's seats: the player and the others.
	ArenaSeats = 20
	// ArenaClock is every question's time.
	ArenaClock = 15 * time.Second
	// ArenaFinalTo is the points that win the final.
	ArenaFinalTo = 3
	// ArenaFinalMost is how many questions a final has at most: then the one ahead wins, and if level, the one whose
	// right answers in the final took less time together.
	ArenaFinalMost = 9
	// ArenaIdle is how long a match goes without a call before it's taken as left (closed by the server's minute, or as
	// the player next opens the Арена or starts another), and how long a question served counts its player as in the
	// Арена now (online).
	ArenaIdle = 2 * time.Minute
	// ArenaClamp is how much earlier than the server's clock the player's screen may say they answered: the line and
	// the paint between the question served and the question shown (the screen's clock starts one way down the line
	// and a 220 ms fade after the server's, which a phone on a fair line fits in). It's all a script that holds a
	// question and says it answered at once can gain, so it's no larger.
	ArenaClamp = 1200 * time.Millisecond
	// arenaSlack is what a reveal allows for the clocks of the screen and the server: a question is still open for
	// anyone this much before its last answer is due.
	arenaSlack = 500 * time.Millisecond
	// FaceCount is how many faces there are (the client's avatar.ts draws face n of them).
	FaceCount = 62400
)

// ExpByPlace is what a match does to опит, by its place: +50 for a win, down by steps to −15 for the last.
var ExpByPlace = [ArenaSeats]int{50, 30, 18, 15, 12, 10, 7, 5, 4, 3, 2, 1, 0, -2, -4, -6, -8, -10, -12, -15}

// expMove is ExpByPlace for a place.
func expMove(place int) int {
	if place < 1 || place > ArenaSeats {
		return ExpByPlace[ArenaSeats-1]
	}
	return ExpByPlace[place-1]
}

// arenaRound is a round: its questions, how many go on, and each question's difficulty.
type arenaRound struct {
	q, keep int
	hard    []bank.Difficulty
}

var arenaRounds = []arenaRound{
	{4, 12, []bank.Difficulty{bank.Easy, bank.Easy, bank.Medium, bank.Medium}},
	{3, 6, []bank.Difficulty{bank.Medium, bank.Medium, bank.Medium}},
	{3, 2, []bank.Difficulty{bank.Hard, bank.Medium, bank.Hard}},
}

// finalRound is the final's number among the rounds.
var finalRound = len(arenaRounds)

// Errors of a match, a player's to cause.
var (
	ErrNoMatch      = errors.New("no such match")
	ErrMatchOver    = errors.New("the match is over for the player")
	ErrArenaStep    = errors.New("not the question now")
	ErrTooEarly     = errors.New("the question is still open")
	ErrAnswered     = errors.New("answered already")
	ErrArenaOut     = errors.New("out of the match")
	ErrArenaStillIn = errors.New("still in the match")
	ErrJoker        = errors.New("the joker can't be used now")
	ErrFaceTaken    = errors.New("someone has that face")
	ErrNoFace       = errors.New("no such face")
)

// arenaSeat is a seat of a match: a simulated player (how much more or less than most they know, and how fast they
// read: arenaPlanOf) or the player (You).
type arenaSeat struct {
	Name string  `json:"name"`
	Exp  int     `json:"exp"`
	You  bool    `json:"you,omitempty"`
	Edge float64 `json:"edge,omitempty"` // added to a question's share right: −0.12 to 0.12
	WPS  float64 `json:"wps,omitempty"`  // words read a second
	// Out is the round they went out in (1–3; 4: lost the final), 0 while in; Place their place once decided.
	Out   int `json:"out,omitempty"`
	Place int `json:"place,omitempty"`
	// Score and Time are this round's points and its right answers' seconds (the standing); Pts and FinalTime the
	// final's.
	Score     int     `json:"score,omitempty"`
	Time      float64 `json:"time,omitempty"`
	Pts       int     `json:"pts,omitempty"`
	FinalTime float64 `json:"ft,omitempty"`
}

// arenaCard is a question of the match's deck, dealt as it starts: one for each question it can ask (the rounds'
// ten, then the final's most), with the difficulty its place asks for.
type arenaCard struct {
	ID string          `json:"id"`
	D  bank.Difficulty `json:"d"`
}

// arenaPlan is when a simulated seat answers a question, whether right, and what it picks.
type arenaPlan struct {
	Seat int     `json:"seat"`
	At   float64 `json:"at"`
	OK   bool    `json:"ok"`
	Pick int     `json:"pick"`
}

// arenaAsk is the question showing: as served (its options shuffled, the right one's index), when, the others'
// plans, and the player's answer and jokers on it.
type arenaAsk struct {
	ID       string      `json:"id"`
	Cat      string      `json:"cat"`
	Text     string      `json:"text"`
	Options  []string    `json:"options"`
	Right    int         `json:"right"`
	TF       bool        `json:"tf,omitempty"`
	Served   int64       `json:"served"`
	Plans    []arenaPlan `json:"plans"`
	Answered bool        `json:"answered,omitempty"` // the player's answer came (Pick nil: past the clock, no answer)
	Pick     *int        `json:"pick,omitempty"`
	At       float64     `json:"at,omitempty"`
	Double   bool        `json:"double,omitempty"`
	Gone     []int       `json:"gone,omitempty"`
	Revealed bool        `json:"revealed,omitempty"`
	// Given is what the player sent (Pick, or none, may differ: past the clock), so that the same sent again is taken
	// as once; Shown, the reveal said, said again to a reveal asked again (a reply lost on the line).
	Given *int         `json:"given,omitempty"`
	Shown *ArenaReveal `json:"shown,omitempty"`
}

// arenaTurn is a question as the player played it (while in), for their numbers (count).
type arenaTurn struct {
	Round  int      `json:"round"` // 0–2, or 3 for the final
	Cat    string   `json:"cat"`
	Right  bool     `json:"right,omitempty"`
	At     *float64 `json:"at,omitempty"` // nil: no answer
	Gain   int      `json:"gain,omitempty"`
	First  bool     `json:"first,omitempty"`
	Double bool     `json:"double,omitempty"`
	Half   bool     `json:"half,omitempty"`
	Point  bool     `json:"point,omitempty"`
}

// arenaMatch is a match as it stands.
type arenaMatch struct {
	Seats []arenaSeat `json:"seats"`
	Deck  []arenaCard `json:"deck"`
	// Round (0–2, finalRound) and K, the question within it; N, the questions served.
	Round int       `json:"round"`
	K     int       `json:"k"`
	N     int       `json:"n"`
	Ask   *arenaAsk `json:"ask,omitempty"`
	// The jokers spent.
	Doubled bool `json:"doubled,omitempty"`
	Halved  bool `json:"halved,omitempty"`
	// Duel is the final's two seats (the player first, if in it), and Lead the one ahead of the other after round 3:
	// the final's last tie-break.
	Duel  []int       `json:"duel,omitempty"`
	Lead  int         `json:"lead,omitempty"`
	Turns []arenaTurn `json:"turns,omitempty"`
	// Over: the final has ended. Done: the player's place counted (arena_play.go). Left: they left it.
	Over bool       `json:"over,omitempty"`
	Done *ArenaDone `json:"done,omitempty"`
	Left bool       `json:"left,omitempty"`
}

// ArenaDone is what a match came to for the player, as counted: their place, what it did to their опит (from, to,
// and the move: never under nought), and their place in Bulgaria after it and before (nil: none).
type ArenaDone struct {
	Place    int  `json:"place"`
	Move     int  `json:"move"`
	From     int  `json:"from"`
	Exp      int  `json:"exp"`
	Rank     *int `json:"rank"`
	RankFrom *int `json:"rankFrom"`
}

// ArenaPick is a seat's answer, revealed: its pick (nil: none), whether right, when (nil: none), and the points.
type ArenaPick struct {
	Seat  int      `json:"seat"`
	Pick  *int     `json:"pick"`
	Right bool     `json:"right"`
	At    *float64 `json:"at"`
	Gain  int      `json:"gain"`
}

// ArenaOut is a seat out at a cut, or placed at the match's end, with its place.
type ArenaOut struct {
	Seat  int `json:"seat"`
	Place int `json:"place"`
}

// ArenaReveal is a question's outcome (reveal).
type ArenaReveal struct {
	Right int         `json:"right"`
	Picks []ArenaPick `json:"picks"`
	// First: the player was the fastest right answer of all.
	First bool `json:"first"`
	// The final's: the seat that won the point (nil: nobody's), the two's points in the order of Duel, Duel itself
	// (from the reveal that ends round 3), and the winner once it ends.
	Point  *int       `json:"point"`
	Pts    []int      `json:"pts,omitempty"`
	Duel   []int      `json:"duel,omitempty"`
	Cut    []ArenaOut `json:"cut"`
	Winner *int       `json:"winner"`
	// Done is the player's count, in the reveal that decides their place.
	Done *ArenaDone `json:"done"`
}

// arenaPoints is a right answer's points at `at` seconds: 100, and up to 100 more the sooner it came.
func arenaPoints(at float64) int {
	return 100 + int(jsRound(100*max(0, 1-at/ArenaClock.Seconds())))
}

// jsRound rounds as the mockup's Math.round: half up.
func jsRound(x float64) float64 { return math.Floor(x + 0.5) }

// ms rounds seconds to the millisecond, as they're sent (`at`): what the standing compares is what the client adds up.
func ms(s float64) float64 { return math.Round(s*1000) / 1000 }

// you is the player's seat.
func (m *arenaMatch) you() int {
	return slices.IndexFunc(m.Seats, func(s arenaSeat) bool { return s.You })
}

// playing is whether the player is still in.
func (m *arenaMatch) playing() bool { return m.Seats[m.you()].Out == 0 }

// alive are the seats still in, in seat order.
func (m *arenaMatch) alive() []int {
	var out []int
	for i, s := range m.Seats {
		if s.Out == 0 {
			out = append(out, i)
		}
	}
	return out
}

// standing orders seats as a round ranks them: points, then less time, then seat.
func (m *arenaMatch) standing(seats []int) []int {
	out := slices.Clone(seats)
	slices.SortFunc(out, func(a, b int) int {
		sa, sb := m.Seats[a], m.Seats[b]
		return cmp.Or(cmp.Compare(sb.Score, sa.Score), cmp.Compare(sa.Time, sb.Time), cmp.Compare(a, b))
	})
	return out
}

// card is the deck's card for the question now.
func (m *arenaMatch) card() int {
	if m.Round >= finalRound {
		n := 0
		for _, r := range arenaRounds {
			n += r.q
		}
		return n + m.K
	}
	n := 0
	for _, r := range arenaRounds[:m.Round] {
		n += r.q
	}
	return n + m.K
}

// arenaSlots are a match's difficulties, card by card: the rounds', then the final's, each medium or hard at random.
func arenaSlots(r *rand.Rand) []bank.Difficulty {
	var out []bank.Difficulty
	for _, round := range arenaRounds {
		out = append(out, round.hard...)
	}
	for range ArenaFinalMost {
		out = append(out, []bank.Difficulty{bank.Medium, bank.Hard}[r.IntN(2)])
	}
	return out
}

// arenaQ is what a simulated seat's answer goes by: the question's difficulty and kind, how many words there are to
// read (the question and its options), and how many players know it, above what guessing gets right (the game's
// count of its hardness: hardnesses.of, its label's until its answers say).
type arenaQ struct {
	D     bank.Difficulty
	TF    bool
	Words int
	Known float64
}

// arenaThink is the median seconds a seat thinks after reading, by difficulty (a wrong answer a third longer).
var arenaThink = map[bank.Difficulty]float64{bank.Easy: 1.5, bank.Medium: 2.2, bank.Hard: 2.9}

// arenaPlanOf is when a simulated seat answers and whether right, as a person would: right as often as players are
// on that question (what they know of it, and a guess at the rest), give or take the seat's edge; and in the time it
// takes to read the question and its options at the seat's pace, then think, longer on a hard question and on a
// wrong answer. The slowest answer in the last two seconds, spread over them (bunched at one moment, twenty answers
// came in at once). A wrong one picks one of the wrong options.
func arenaPlanOf(s arenaSeat, seat int, q arenaQ, options, right int, r *rand.Rand) arenaPlan {
	chance := 0.25
	if q.TF {
		chance = 0.5
	}
	p := chance + q.Known*(1-chance) + s.Edge
	if math.Abs(s.Edge) < 1 { // an edge of ±1: a test's seat that always (never) knows
		p = min(0.93, max(0.05, p))
	}
	ok := r.Float64() < p
	wps := s.WPS
	if wps <= 0 {
		wps = 3.6
	}
	think := arenaThink[q.D] * math.Exp(r.NormFloat64()*0.4)
	if !ok {
		think *= 4.0 / 3
	}
	at := 0.5 + float64(max(q.Words, 4))/wps + think
	if late := ArenaClock.Seconds() - 2; at > late {
		at = late + 1.6*r.Float64()
	}
	plan := arenaPlan{Seat: seat, At: ms(at), OK: ok, Pick: right}
	if !plan.OK && options > 1 {
		plan.Pick = r.IntN(options - 1)
		if plan.Pick >= right {
			plan.Pick++
		}
	}
	return plan
}

// plans are the simulated seats' plans for the question now: every seat still in but the player.
func (m *arenaMatch) plans(q arenaQ, options, right int, r *rand.Rand) []arenaPlan {
	var out []arenaPlan
	for _, i := range m.alive() {
		if !m.Seats[i].You {
			out = append(out, arenaPlanOf(m.Seats[i], i, q, options, right, r))
		}
	}
	return out
}

// answer takes the player's answer to the question showing, `elapsed` after it was served: given at `at` by their
// screen, taken no later than the server's clock and no earlier than ArenaClamp before it; none past the clock and
// Grace. Once a question; „Двойно“ once a match, not in the final.
func (m *arenaMatch) answer(elapsed time.Duration, pick int, at float64, double bool) error {
	ask := m.Ask
	if ask == nil || ask.Revealed {
		return ErrArenaStep
	}
	if !m.playing() {
		return ErrArenaOut
	}
	if ask.Answered {
		if ask.Given != nil && *ask.Given == pick {
			return nil // the same answer again: a retry
		}
		return ErrAnswered
	}
	if double && (m.Doubled || m.Round >= finalRound) {
		return ErrJoker
	}
	if pick < 0 || pick >= len(ask.Options) || slices.Contains(ask.Gone, pick) {
		return ErrBadAnswer
	}
	ask.Answered, ask.Given = true, &pick
	if elapsed > ArenaClock+Grace {
		return nil // past the clock: no answer
	}
	e := elapsed.Seconds()
	taken := e
	if !math.IsNaN(at) && !math.IsInf(at, 0) && at >= 0 {
		taken = min(at, e)
	}
	taken = max(taken, e-ArenaClamp.Seconds(), 0)
	if taken > ArenaClock.Seconds() {
		return nil
	}
	ask.Pick, ask.At = &pick, ms(taken)
	if double {
		ask.Double, m.Doubled = true, true
	}
	return nil
}

// half takes two wrong options off the question showing („50 на 50“): once a match, a choice's only, before the
// player answers.
func (m *arenaMatch) half(elapsed time.Duration, r *rand.Rand) ([]int, error) {
	ask := m.Ask
	if ask == nil || ask.Revealed {
		return nil, ErrArenaStep
	}
	if !m.playing() {
		return nil, ErrArenaOut
	}
	if len(ask.Gone) > 0 {
		return ask.Gone, nil // asked again: a retry
	}
	if m.Halved || ask.TF || ask.Answered || elapsed > ArenaClock+Grace || len(ask.Options) < 3 {
		return nil, ErrJoker
	}
	var wrong []int
	for i := range ask.Options {
		if i != ask.Right {
			wrong = append(wrong, i)
		}
	}
	r.Shuffle(len(wrong), func(i, j int) { wrong[i], wrong[j] = wrong[j], wrong[i] })
	ask.Gone = slices.Sorted(slices.Values(wrong[:2]))
	m.Halved = true
	return ask.Gone, nil
}

// open is whether the question showing is still open for anyone `elapsed` after it was served: a simulated seat's
// answer still due, or the player's, while in and the clock runs (arenaSlack allowed for the clocks).
func (m *arenaMatch) open(elapsed time.Duration) bool {
	ask := m.Ask
	last := 0.0
	for _, p := range ask.Plans {
		last = max(last, p.At)
	}
	e := (elapsed + arenaSlack).Seconds()
	return e < last || m.playing() && !ask.Answered && e < ArenaClock.Seconds()
}

// reveal settles the question showing: the answers and their points, the standing; after a round's last question,
// the cut; in the final, the point, and the winner once it's decided. It says whether it decided the player's place
// (placed: out at the cut, or the final's end), which the caller counts.
func (m *arenaMatch) reveal() (out ArenaReveal, placed bool) {
	ask := m.Ask
	ask.Revealed = true
	ps := m.alive()
	y := m.you()
	playing := m.playing()
	final := m.Round >= finalRound
	type outcome struct {
		right bool
		at    float64
		pick  *int
	}
	got := map[int]outcome{}
	for _, p := range ask.Plans {
		got[p.Seat] = outcome{p.OK, p.At, &p.Pick}
	}
	if playing {
		got[y] = outcome{ask.Pick != nil && *ask.Pick == ask.Right, ask.At, ask.Pick}
	}
	first := playing && got[y].right
	for _, i := range ps {
		if o := got[i]; i != y && o.right && first && o.at <= got[y].at {
			first = false
		}
	}
	out = ArenaReveal{Right: ask.Right, First: first, Picks: []ArenaPick{}}
	gains := map[int]int{}
	if !final {
		for _, i := range ps {
			o := got[i]
			if o.right {
				gains[i] = arenaPoints(o.at)
				if i == y && ask.Double {
					gains[i] *= 2
				}
				m.Seats[i].Score += gains[i]
				m.Seats[i].Time += o.at
			}
		}
	}
	for _, i := range ps {
		o := got[i]
		p := ArenaPick{Seat: i, Pick: o.pick, Right: o.right, Gain: gains[i]}
		if o.pick != nil {
			p.At = &o.at
		}
		out.Picks = append(out.Picks, p)
	}
	var turn *arenaTurn
	if playing {
		turn = &arenaTurn{Round: m.Round, Cat: ask.Cat, Right: got[y].right, Gain: gains[y], First: first,
			Double: ask.Double, Half: len(ask.Gone) > 0}
		if ask.Pick != nil {
			at := ask.At
			turn.At = &at
		}
	}
	if final {
		w := -1
		for _, i := range ps { // the faster right answer; on the same time, the seat first
			if o := got[i]; o.right {
				m.Seats[i].FinalTime += o.at
				if w < 0 || o.at < got[w].at {
					w = i
				}
			}
		}
		if w >= 0 {
			m.Seats[w].Pts++
			out.Point = &w
		}
		if turn != nil {
			turn.Point = w == y
			m.Turns = append(m.Turns, *turn)
		}
		m.K++
		if m.Seats[m.Duel[0]].Pts >= ArenaFinalTo || m.Seats[m.Duel[1]].Pts >= ArenaFinalTo || m.K >= ArenaFinalMost {
			win, lose := m.finalOrder()
			m.Seats[win].Place = 1
			m.Seats[lose].Place, m.Seats[lose].Out = 2, finalRound+1
			m.Over = true
			out.Winner = &win
			placed = playing
		}
		out.Duel, out.Pts = m.Duel, m.pts()
		return out, placed
	}
	if turn != nil {
		m.Turns = append(m.Turns, *turn)
	}
	m.K++
	if m.K < arenaRounds[m.Round].q {
		return out, false
	}
	cut, placed := m.cut()
	out.Cut = cut
	if m.Round >= finalRound {
		out.Duel, out.Pts = m.Duel, m.pts()
	}
	return out, placed
}

// cut ends a round: the seats under the line go out, their places counted from the bottom of those still in, in the
// standing's order; the rest start the next round from nought. After round 3, the final's two. placed: the player went.
func (m *arenaMatch) cut() (going []ArenaOut, placed bool) {
	round := arenaRounds[m.Round]
	order := m.standing(m.alive())
	for n, i := range order[min(round.keep, len(order)):] {
		m.Seats[i].Out, m.Seats[i].Place = m.Round+1, round.keep+n+1
		going = append(going, ArenaOut{Seat: i, Place: m.Seats[i].Place})
		placed = placed || m.Seats[i].You
	}
	for _, i := range m.alive() {
		m.Seats[i].Score, m.Seats[i].Time = 0, 0
	}
	m.Round++
	m.K = 0
	if m.Round == finalRound {
		two := order[:min(2, len(order))]
		m.Lead = two[0]
		m.Duel = slices.Clone(two)
		if len(m.Duel) == 2 && m.Seats[m.Duel[1]].You {
			m.Duel[0], m.Duel[1] = m.Duel[1], m.Duel[0]
		}
	}
	return going, placed
}

// finalOrder is the final's winner and loser: more points; level (at the cap), less time over their right answers in
// it; level again, the one ahead after round 3.
func (m *arenaMatch) finalOrder() (win, lose int) {
	a, b := m.Duel[0], m.Duel[1]
	sa, sb := m.Seats[a], m.Seats[b]
	switch {
	case sa.Pts != sb.Pts:
		if sa.Pts > sb.Pts {
			return a, b
		}
		return b, a
	case sa.FinalTime != sb.FinalTime:
		if sa.FinalTime < sb.FinalTime {
			return a, b
		}
		return b, a
	case m.Lead == b:
		return b, a
	}
	return a, b
}

// pts are the final's points, in the order of Duel.
func (m *arenaMatch) pts() []int {
	out := make([]int, len(m.Duel))
	for n, i := range m.Duel {
		out[n] = m.Seats[i].Pts
	}
	return out
}

// leave puts the player out at the last place of those still in, and says it.
func (m *arenaMatch) leave() int {
	y := m.you()
	place := len(m.alive())
	m.Seats[y].Place, m.Seats[y].Out = place, min(m.Round+1, finalRound+1)
	m.Left = true
	return place
}

// playOut plays the rest of the match at once, from where it is (the mockup's simulateRest, which began the round
// under way again; here its questions asked go on counting): the question showing is settled as it would have been,
// then every question left, its plans drawn as next would. The player is out of it: nothing here moves them.
func (m *arenaMatch) playOut(r *rand.Rand) {
	if m.Ask != nil && !m.Ask.Revealed {
		m.reveal()
	}
	for !m.Over && m.card() < len(m.Deck) {
		// a question of the deck's difficulty, of a usual length, as most answer it
		d := m.Deck[m.card()].D
		q := arenaQ{D: d, Words: 16, Known: labelKnown[d]}
		m.Ask = &arenaAsk{Options: make([]string, bank.ChoiceOptions), Plans: m.plans(q, bank.ChoiceOptions, 0, r)}
		m.reveal()
	}
}

// places are every seat's place, once all are decided.
func (m *arenaMatch) places() []ArenaOut {
	out := make([]ArenaOut, len(m.Seats))
	for i, s := range m.Seats {
		out[i] = ArenaOut{Seat: i, Place: s.Place}
	}
	return out
}
