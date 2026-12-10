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

// The Арена (almanac.bg/arena) is a match of twenty: the people in its room and, in the seats nobody took, others the
// server plays, three rounds from nought and a final of two, every question on a 15-second clock (ArenaClock). It
// counts apart from the rest of the game: it writes nothing in the Алманах (only the issues do), and adds nothing to the day, its board, the streak, the chapters or the
// duels. What it keeps is the player's опит (experience), their numbers, and the questions it served them
// (arena_answers, answered or watched). Those are met, as a question played anywhere is: no game deals them to the
// player again while the bank has others (seenBy; the days ahead prefer questions nobody met there: ahead.go), and
// one met there and later right in a day's issue is grey, never ink (metBefore, arenaMetRule: ink.go). It never
// deals a question of today or the days ahead.
//
// A match (arena_rooms, its state as JSON; each person's part of it, arena_matches: arena_play.go) gathers its room,
// then is played against the server's clock, call by call, one question at a time for everyone in it: next serves a
// question and starts its clock, with when each simulated seat will answer (their plans: when, nothing else); a
// person's answer is taken at the time their screen says, within the line's delay of the server's (ArenaClamp), and
// none past the clock and play.Grace; reveal says the outcome once nobody can still answer, and after a round's last
// question who goes out (the cut), with their places. Everything that decides a number (the answers, the points, the
// standing, the cut, the final's points) is the server's; the client draws it.
//
// The rules are the approved mockup's (макет 46, its main.ts), ported: four questions, the best 12 go on; three, the
// best 6; three, the best 2; then a final, first to three points (ArenaFinalTo), each question's point to the faster
// right answer, capped at ArenaFinalMost questions. A right answer in a round earns 100 and up to 100 more for speed
// (arenaPoints); „Двойно“ doubles a person's gain on one question (once a match, not in the final), „50 на 50“ takes
// two wrong options off a choice (once a match), each person's own. The standing in a round is the points, then the less time over the
// round's right answers (each `at` as sent, in milliseconds), then the seat. A person's place is decided the moment
// they go out (at a cut) or the final ends, and the match is counted for them then, once (arena_play.go): what they
// watch after changes nothing for them. A match left after its first question counts at the last place of those still
// in, and the seat stays, answering nothing; left before it, it's free (the seat another's while the room gathers,
// still theirs, left, once it has started). With one seat or none left in, the match ends (settle). A match
// left open (no call for ArenaIdle) is counted as left on the day of its last call: by the server within a minute
// after (ArenaTidy), or as the player opens the Арена or starts another, whichever comes first. A simulated seat's
// опит says how well it plays (arenaOpponent).
//
// Опит (arena_exp.go) is a rating: a match is nineteen meetings, one with each other seat, and moves it by how they
// went against how they were expected to.

const (
	// ArenaSeats are a match's seats: its people and the simulated others.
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

	// A room (arena_play.go) starts ArenaAlone after it opens when its first person is alone and nobody else is about
	// (looking at the front page in the last ArenaAbout, not in a match); with others about, ArenaGather, and ArenaJoined more
	// for each person in it, ArenaGatherMost at most; full of people, at once. Nobody joins it in its last ArenaLast,
	// and its simulated seats have all sat down by then.
	ArenaAlone      = 6 * time.Second
	ArenaGather     = 20 * time.Second
	ArenaJoined     = 5 * time.Second
	ArenaGatherMost = 40 * time.Second
	ArenaAbout      = 20 * time.Second
	ArenaLast       = time.Second
	// A question is served once every person in the match has asked for it, or ArenaSync after the first did; its
	// clock starts ArenaLead after, the same moment for everyone (at once for one person alone). A page asked to wait
	// asks again after ArenaWait.
	ArenaSync = 6 * time.Second
	ArenaLead = 700 * time.Millisecond
	ArenaWait = 250 * time.Millisecond
)

// arenaRound is a round: its questions, how many go on, and each question's difficulty.
type arenaRound struct {
	q, keep int
	hard    []bank.Difficulty
}

// The rounds start easy and grow harder, and the final is a medium question (the owner, 8 Dec 2026: the Арена is for
// fun, and a „лесен“ one many can't answer was no fun): the first round three of the easiest and an easy one, the
// second two easy and a medium, the third two medium and a hard.
var arenaRounds = []arenaRound{
	{4, 12, []bank.Difficulty{arenaVeryEasy, arenaVeryEasy, arenaVeryEasy, bank.Easy}},
	{3, 6, []bank.Difficulty{bank.Easy, bank.Easy, bank.Medium}},
	{3, 2, []bank.Difficulty{bank.Medium, bank.Medium, bank.Hard}},
}

// arenaVeryEasy is a slot for one of the easiest of the easy questions: among the third of them the most players know
// (the game's count of their hardness; any easy one before it has counted). It is no label of the bank's: the card
// dealt for it is an easy question.
const arenaVeryEasy bank.Difficulty = "very-easy"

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
	ErrNotAlone     = errors.New("others are in the room")
	ErrBehind       = errors.New("the match went on without the player")
	ErrFaceTaken    = errors.New("someone has that face")
	ErrNoFace       = errors.New("no such face")
)

// arenaSeat is a seat of a match: a simulated player (its name, how much more or less than most they know, and how
// fast they read: arenaPlanOf) or a person (Match: their part, arena_matches; their name is theirs, never kept here),
// and when it sat down, in ms after the room opened (a simulated seat's may be ahead: it sits then). Exp is its опит
// as the match began (a person's: theirs then; New: in their first ArenaNewGames matches).
type arenaSeat struct {
	Name  string  `json:"name,omitempty"`
	Exp   int     `json:"exp"`
	New   bool    `json:"new,omitempty"`
	Match int64   `json:"match,omitempty"`
	Sat   int64   `json:"sat"`
	Theta float64 `json:"theta,omitempty"` // what it knows: its ability, on the game's scale (mastery.go)
	WPS   float64 `json:"wps,omitempty"`   // words read a second
	Face  *int    `json:"face,omitempty"`  // its face: one no player had as it sat (a person's is theirs, never kept here)
	// A person's: no longer in the match (left, closed, done watching); left it while in (Left: counted as left, or,
	// before its first question, free); the question they've asked for (next: the number it will be); their jokers
	// spent.
	Gone    bool `json:"gone,omitempty"`
	Left    bool `json:"left,omitempty"`
	Want    int  `json:"want,omitempty"`
	Doubled bool `json:"doubled,omitempty"`
	Halved  bool `json:"halved,omitempty"`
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

// arenaPlan is when a simulated seat answers a question, whether right, and what it picks; None: it lets the clock run
// out.
type arenaPlan struct {
	Seat int     `json:"seat"`
	At   float64 `json:"at"`
	OK   bool    `json:"ok"`
	Pick int     `json:"pick"`
	None bool    `json:"none,omitempty"`
}

// arenaAsk is the question showing: as served (its options shuffled, the right one's index), when its clock starts
// (Served: for everyone at once, a moment after it's served), the simulated seats' plans, the people's answers by seat,
// and once revealed, what the reveal said (Shown: said again to a reveal asked again, a reply lost on the line, and to
// each person who asks).
type arenaAsk struct {
	ID       string               `json:"id"`
	Cat      string               `json:"cat"`
	Text     string               `json:"text"`
	Options  []string             `json:"options"`
	Right    int                  `json:"right"`
	TF       bool                 `json:"tf,omitempty"`
	Served   int64                `json:"served"`
	Plans    []arenaPlan          `json:"plans"`
	Answers  map[int]*arenaAnswer `json:"answers,omitempty"`
	Revealed bool                 `json:"revealed,omitempty"`
	Shown    *arenaShown          `json:"shown,omitempty"`
}

// arenaAnswer is a person's answer to the question showing, and their „50 на 50“ on it: Answered once it came (Pick
// nil: past the clock, no answer); Given, what they sent, so that the same sent again is taken as once.
type arenaAnswer struct {
	Answered bool    `json:"answered,omitempty"`
	Given    *int    `json:"given,omitempty"`
	Pick     *int    `json:"pick,omitempty"`
	At       float64 `json:"at,omitempty"`
	Double   bool    `json:"double,omitempty"`
	Gone     []int   `json:"gone,omitempty"`
}

// arenaShown is a reveal as everyone's (view makes it a person's: their First, their Done, the final's two with them
// first), and the seats it placed.
type arenaShown struct {
	ArenaReveal
	Placed []int `json:"placed,omitempty"`
}

// arenaTurn is a question as a person played it (while in), for their numbers (count).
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

// arenaMatch is a match as it stands: its room (when it opened and when it starts, in ms; Started once it has), its
// twenty seats, the deck (dealt as it starts), where it is, and when the first person asked for the next question
// (Pending: those still in are waited for, ArenaSync at most).
type arenaMatch struct {
	Opened  int64       `json:"opened"`
	Starts  int64       `json:"starts"`
	Started bool        `json:"started,omitempty"`
	Seats   []arenaSeat `json:"seats"`
	Deck    []arenaCard `json:"deck,omitempty"`
	// Round (0–2, finalRound) and K, the question within it; N, the questions served.
	Round   int       `json:"round"`
	K       int       `json:"k"`
	N       int       `json:"n"`
	Ask     *arenaAsk `json:"ask,omitempty"`
	Pending int64     `json:"pending,omitempty"`
	// Prev is the reveal of the question before the one showing: said again to a person a question behind (their
	// reveal asked as the others moved on).
	Prev *arenaShown `json:"prev,omitempty"`
	// Duel is the final's two seats, the one ahead after round 3 first (Lead: the final's last tie-break).
	Duel []int `json:"duel,omitempty"`
	Lead int   `json:"lead,omitempty"`
	// Over: the final has ended.
	Over bool `json:"over,omitempty"`
}

// arenaPart is what of a match is a person's alone (arena_matches.state): their turns (for their numbers), their
// count once their place is decided, and whether they left it while in.
type arenaPart struct {
	Turns []arenaTurn `json:"turns,omitempty"`
	Done  *ArenaDone  `json:"done,omitempty"`
	Left  bool        `json:"left,omitempty"`
}

// ArenaDone is what a match came to for a person, as counted: their place, what it did to their опит (from, to,
// and the move: never under nought), and their place in Bulgaria after it and before (nil: none).
type ArenaDone struct {
	Place    int     `json:"place"`
	Move     int     `json:"move"`
	From     int     `json:"from"`
	Exp      int     `json:"exp"`
	Rating   float64 `json:"rating"`
	Rank     *int    `json:"rank"`
	RankFrom *int    `json:"rankFrom"`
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

// ArenaReveal is a question's outcome (reveal), as a person sees it.
type ArenaReveal struct {
	Right int         `json:"right"`
	Picks []ArenaPick `json:"picks"`
	// First: the person was the fastest right answer of all.
	First bool `json:"first"`
	// The final's: the seat that won the point (nil: nobody's), the two's points in the order of Duel, Duel itself
	// (from the reveal that ends round 3; the person first, if one of the two), and the winner once it ends.
	Point  *int       `json:"point"`
	Pts    []int      `json:"pts,omitempty"`
	Duel   []int      `json:"duel,omitempty"`
	Cut    []ArenaOut `json:"cut"`
	Winner *int       `json:"winner"`
	// Left: every person's seat that has left the match while in so far (or been closed as left), with its place.
	Left []ArenaOut `json:"left"`
	// Done is the person's count, in the reveal that decides their place.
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

// seatOf is a person's seat, by their part (match); -1 for none.
func (m *arenaMatch) seatOf(match int64) int {
	return slices.IndexFunc(m.Seats, func(s arenaSeat) bool { return s.Match == match })
}

// persons are the seats of the people still in the match or watching it (not Gone), in seat order.
func (m *arenaMatch) persons() []int {
	var out []int
	for i, s := range m.Seats {
		if s.Match != 0 && !s.Gone {
			out = append(out, i)
		}
	}
	return out
}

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

// arenaSlots are a match's difficulties, card by card: the rounds', then the final's, each a medium one.
func arenaSlots() []bank.Difficulty {
	var out []bank.Difficulty
	for _, round := range arenaRounds {
		out = append(out, round.hard...)
	}
	for range ArenaFinalMost {
		out = append(out, bank.Medium)
	}
	return out
}

// The simulated seats know and answer as people do (arenaPlanOf), on the game's own scale of what players know
// (mastery.go: an ability against a question's hardness, nought for the average player): a seat's ability is drawn
// round arenaMid, a little under the average person, arenaWide either way, and its опит says it (arenaOpponent).
const (
	// arenaClockKnown is the share of what one knows of a question that comes through against the Арена's clock: the
	// hardness is counted in the game's other places, whose clocks are generous (20 seconds for a true or false, 35 for
	// a choice), and fifteen seconds lose some of it.
	arenaClockKnown = 0.85
	// arenaMid and arenaWide are the seats' abilities: their middle and how far they spread (one standard deviation),
	// fitted (TestArenaSeatsAsHard) so that a person who knows as much as the average player comes through the first
	// round, to the final and to a win as often as against the seats before them (the owner's easing, 8 Dec 2026), at
	// a quick, a usual or a slow pace, and the seats differ as much as those did.
	arenaMid  = -0.45
	arenaWide = 0.6
	// arenaBotScale is how much опит a whole step of ability is worth, fitted (TestArenaSeatsShowTheirOpit) so that a
	// seat's опит says how it plays: two seats a gap apart place one above the other as often as the rating expects.
	arenaBotScale = 250.0
	// arenaSure is an ability a test gives a seat that always knows (or, below nought, never does, and answers wrong).
	arenaSure = 50
	// arenaGuessing is the median seconds a seat that doesn't know a question takes after reading it, before it
	// guesses: longer than one that knows an easy or a medium one thinks (on a hard one, about as long), and the
	// slowest still in the last two seconds (as all are), so that a question of nineteen seats ends well before its
	// clock as a rule.
	arenaGuessing = 2.5
	// arenaSilentFinal is how many of the seats that don't know a question of the final let it go unanswered.
	arenaSilentFinal = 0.01
)

// arenaQ is what a simulated seat's answer goes by: the question's difficulty and kind, how many words there are to
// read (the question and its options), how hard it is (the game's count: hardnesses.of, its label's until its answers
// say), whether it is the final's, and how players who got it wrong spread over its options as shown (nil: none
// counted; the right one's is nought).
type arenaQ struct {
	D     bank.Difficulty
	TF    bool
	Words int
	Hard  float64
	Final bool
	Wrong []float64
}

// arenaThink is the median seconds a seat that knows thinks after reading, by difficulty.
var arenaThink = map[bank.Difficulty]float64{bank.Easy: 1.5, bank.Medium: 2.2, bank.Hard: 2.9}

// arenaSilent is how many of the seats that don't know a question let the clock run out, by difficulty: few, as each
// holds the question for everyone to its end.
var arenaSilent = map[bank.Difficulty]float64{bank.Easy: 0.005, bank.Medium: 0.01, bank.Hard: 0.02}

// arenaPlanOf is when a simulated seat answers and what, as a person would. It knows the question as often as its
// ability over the question's hardness says (and the clock takes some of that): then it answers once it has read the
// question and its options at its own pace, and thought, longer on a harder question. Not knowing it, it lets the
// clock run out now and then (None), and else guesses (later, but on a hard question), right as often as a guess is, and wrong where the
// players who got it wrong went most. The slowest answer in the last two seconds, spread over them (twenty answers
// at one moment came in at once).
func arenaPlanOf(s arenaSeat, seat int, q arenaQ, options, right int, r *rand.Rand) arenaPlan {
	wps := s.WPS
	if wps <= 0 {
		wps = 3.6
	}
	read := 0.4 + float64(max(q.Words, 4))/wps
	plan := arenaPlan{Seat: seat, Pick: right}
	var knows bool
	switch {
	case s.Theta >= arenaSure:
		knows = true
	case s.Theta <= -arenaSure:
		knows = false
	default:
		knows = r.Float64() < sigmoid(s.Theta-q.Hard)*arenaClockKnown
	}
	late := func(at float64) float64 {
		if last := ArenaClock.Seconds() - 2; at > last {
			at = last + 1.6*r.Float64()
		}
		return ms(at)
	}
	if knows {
		plan.OK = true
		plan.At = late(read + arenaThink[q.D]*math.Exp(r.NormFloat64()*0.35))
		return plan
	}
	silent := arenaSilent[q.D]
	if q.Final {
		silent = arenaSilentFinal
	}
	if s.Theta > -arenaSure && r.Float64() < silent {
		plan.None = true
		return plan
	}
	plan.At = late(read + arenaGuessing*math.Exp(r.NormFloat64()*0.4))
	if s.Theta > -arenaSure && r.IntN(max(options, 2)) == 0 {
		plan.OK = true // a lucky guess
		return plan
	}
	plan.Pick = arenaWrongPick(q.Wrong, options, right, r)
	return plan
}

// arenaWrongPick is a wrong option, as players who got the question wrong went (each option counted one more, so
// that none is never picked), or any wrong one alike with none counted.
func arenaWrongPick(wrong []float64, options, right int, r *rand.Rand) int {
	if options < 2 {
		return right
	}
	sum := 0.0
	if len(wrong) == options {
		for i, w := range wrong {
			if i != right {
				sum += w + 1
			}
		}
		x := r.Float64() * sum
		for i, w := range wrong {
			if i == right {
				continue
			}
			if x -= w + 1; x < 0 {
				return i
			}
		}
	}
	pick := r.IntN(options - 1)
	if pick >= right {
		pick++
	}
	return pick
}

// plans are the simulated seats' plans for the question now: every seat still in but the people's. They take no
// joker: „Двойно“ taken by them made the first round harder for everyone who didn't take theirs at once (a model of
// it, 8 Dec 2026), against the owner's easing.
func (m *arenaMatch) plans(q arenaQ, options, right int, r *rand.Rand) []arenaPlan {
	var out []arenaPlan
	for _, i := range m.alive() {
		if m.Seats[i].Match == 0 {
			out = append(out, arenaPlanOf(m.Seats[i], i, q, options, right, r))
		}
	}
	return out
}

// answer takes a person's (seat's) answer to the question showing, `elapsed` after its clock started: given at `at`
// by their screen, taken no later than the server's clock and no earlier than ArenaClamp before it; none past the
// clock and Grace. Once a question; „Двойно“ once a match, not in the final, nor on a question „50 на 50“ took two off
// (one joker a question).
func (m *arenaMatch) answer(seat int, elapsed time.Duration, pick int, at float64, double bool) error {
	ask := m.Ask
	if ask == nil || ask.Revealed {
		return ErrArenaStep
	}
	s := &m.Seats[seat]
	if s.Out != 0 || s.Gone {
		return ErrArenaOut
	}
	a := ask.Answers[seat]
	if a != nil && a.Answered {
		if a.Given != nil && *a.Given == pick {
			return nil // the same answer again: a retry
		}
		return ErrAnswered
	}
	if double && (s.Doubled || m.Round >= finalRound || a != nil && len(a.Gone) > 0) {
		return ErrJoker
	}
	if pick < 0 || pick >= len(ask.Options) || a != nil && slices.Contains(a.Gone, pick) {
		return ErrBadAnswer
	}
	if a == nil {
		a = &arenaAnswer{}
		if ask.Answers == nil {
			ask.Answers = map[int]*arenaAnswer{}
		}
		ask.Answers[seat] = a
	}
	a.Answered, a.Given = true, &pick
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
	a.Pick, a.At = &pick, ms(taken)
	if double {
		a.Double, s.Doubled = true, true
	}
	return nil
}

// half takes two wrong options off the question showing for a person („50 на 50“): once a match, a choice's only,
// before they answer.
func (m *arenaMatch) half(seat int, elapsed time.Duration, r *rand.Rand) ([]int, error) {
	ask := m.Ask
	if ask == nil || ask.Revealed {
		return nil, ErrArenaStep
	}
	s := &m.Seats[seat]
	if s.Out != 0 || s.Gone {
		return nil, ErrArenaOut
	}
	a := ask.Answers[seat]
	if a != nil && len(a.Gone) > 0 {
		return a.Gone, nil // asked again: a retry
	}
	if s.Halved || ask.TF || a != nil && a.Answered || elapsed > ArenaClock+Grace || len(ask.Options) < 3 {
		return nil, ErrJoker
	}
	var wrong []int
	for i := range ask.Options {
		if i != ask.Right {
			wrong = append(wrong, i)
		}
	}
	r.Shuffle(len(wrong), func(i, j int) { wrong[i], wrong[j] = wrong[j], wrong[i] })
	if a == nil {
		a = &arenaAnswer{}
		if ask.Answers == nil {
			ask.Answers = map[int]*arenaAnswer{}
		}
		ask.Answers[seat] = a
	}
	a.Gone = slices.Sorted(slices.Values(wrong[:2]))
	s.Halved = true
	return a.Gone, nil
}

// open is whether the question showing is still open for anyone `elapsed` after its clock started: a simulated
// seat's answer still due (arenaSlack allowed for the clocks), or a person's, while they're in and an answer sent as
// the clock ran out may still be on its way (ArenaClamp: a slower line's).
func (m *arenaMatch) open(elapsed time.Duration) bool {
	ask := m.Ask
	last := 0.0
	for _, p := range ask.Plans {
		if !p.None {
			last = max(last, p.At)
		}
	}
	e := (elapsed + arenaSlack).Seconds()
	if e < last {
		return true
	}
	for _, i := range m.persons() {
		if a := ask.Answers[i]; m.Seats[i].Out == 0 && (a == nil || !a.Answered) && elapsed < ArenaClock+ArenaClamp {
			return true
		}
	}
	return false
}

// firstOf is whether a seat was the fastest right answer of all: right, and every other right one slower.
func firstOf(picks []ArenaPick, seat int) bool {
	i := slices.IndexFunc(picks, func(p ArenaPick) bool { return p.Seat == seat })
	if i < 0 || !picks[i].Right {
		return false
	}
	for _, p := range picks {
		if p.Seat != seat && p.Right && *p.At <= *picks[i].At {
			return false
		}
	}
	return true
}

// reveal settles the question showing, the same for everyone: the answers and their points, the standing; after a
// round's last question, the cut; in the final, the point, and the winner once it's decided; and the match's end as
// soon as one seat or none is left in (settle). Each person still in gets their turn (parts: their parts by seat).
// Placed are the seats whose place it decided, which the caller counts.
func (m *arenaMatch) reveal(parts map[int]*arenaPart) arenaShown {
	ask := m.Ask
	ask.Revealed = true
	ps := m.alive()
	final := m.Round >= finalRound
	type outcome struct {
		right  bool
		at     float64
		pick   *int
		double bool
	}
	got := map[int]outcome{}
	for _, p := range ask.Plans {
		if !p.None {
			got[p.Seat] = outcome{p.OK, p.At, &p.Pick, false}
		}
	}
	for _, i := range ps {
		if a := ask.Answers[i]; m.Seats[i].Match != 0 && a != nil && a.Pick != nil {
			got[i] = outcome{*a.Pick == ask.Right, a.At, a.Pick, a.Double}
		}
	}
	out := arenaShown{ArenaReveal: ArenaReveal{Right: ask.Right, Picks: []ArenaPick{}}}
	gains := map[int]int{}
	if !final {
		for _, i := range ps {
			if o := got[i]; o.right {
				gains[i] = arenaPoints(o.at)
				if o.double {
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
	point := -1
	if final {
		for _, i := range ps { // the faster right answer; on the same time, the seat first
			if o := got[i]; o.right {
				m.Seats[i].FinalTime += o.at
				if point < 0 || o.at < got[point].at {
					point = i
				}
			}
		}
		if point >= 0 {
			m.Seats[point].Pts++
			out.Point = &point
		}
	}
	turns := map[int]*arenaTurn{}
	for _, i := range ps {
		if parts[i] == nil {
			continue
		}
		a := ask.Answers[i]
		if a == nil {
			a = &arenaAnswer{}
		}
		t := arenaTurn{Round: m.Round, Cat: ask.Cat, Right: got[i].right, Gain: gains[i], First: firstOf(out.Picks, i),
			Double: a.Double, Half: len(a.Gone) > 0, Point: final && point == i}
		if a.Pick != nil {
			at := a.At
			t.At = &at
		}
		turns[i] = &t
	}
	for _, i := range ps {
		if t := turns[i]; t != nil {
			parts[i].Turns = append(parts[i].Turns, *t)
		}
	}
	m.K++
	if final {
		if len(m.alive()) >= 2 {
			a, b := m.Duel[0], m.Duel[1]
			if m.Seats[a].Pts >= ArenaFinalTo || m.Seats[b].Pts >= ArenaFinalTo || m.K >= ArenaFinalMost {
				win, lose := m.finalOrder()
				m.Seats[lose].Place, m.Seats[lose].Out = 2, finalRound+1
				m.Seats[win].Place = 1
				out.Placed = append(out.Placed, lose, win)
				m.Over = true
				out.Winner = &win
			}
		}
	} else if m.K >= arenaRounds[m.Round].q {
		out.Cut = m.cut()
		for _, c := range out.Cut {
			out.Placed = append(out.Placed, c.Seat)
		}
	}
	placed, win := m.settle()
	out.Placed = append(out.Placed, placed...)
	if win != nil {
		out.Winner = win
	}
	if m.Round >= finalRound {
		out.Duel, out.Pts = m.Duel, m.pts()
	}
	out.Left = m.leftSeats()
	return out
}

// settle ends a match with one seat or none still in (the rest gone out, or left): the one, if any, first.
func (m *arenaMatch) settle() (placed []int, winner *int) {
	alive := m.alive()
	if m.Over || len(alive) > 1 {
		return nil, nil
	}
	m.Over = true
	if len(alive) == 0 {
		return nil, nil
	}
	w := alive[0]
	m.Seats[w].Place = 1
	return []int{w}, &w
}

// leftSeats are the people's seats that have left the match while in, with their places, in seat order.
func (m *arenaMatch) leftSeats() []ArenaOut {
	out := []ArenaOut{}
	for i, s := range m.Seats {
		if s.Left {
			out = append(out, ArenaOut{Seat: i, Place: s.Place})
		}
	}
	return out
}

// view is a reveal as a person (seat, their part) sees it: whether they were first, their count if it placed them,
// and the final's two with them first.
func (s arenaShown) view(seat int, part *arenaPart) ArenaReveal {
	out := s.ArenaReveal
	out.First = firstOf(out.Picks, seat)
	if part != nil && slices.Contains(s.Placed, seat) {
		out.Done = part.Done
	}
	if len(out.Duel) == 2 && out.Duel[1] == seat {
		out.Duel = []int{out.Duel[1], out.Duel[0]}
		if len(out.Pts) == 2 {
			out.Pts = []int{out.Pts[1], out.Pts[0]}
		}
	}
	return out
}

// cut ends a round: the seats under the line go out, their places counted from the bottom of those still in, in the
// standing's order; the rest start the next round from nought. After round 3, the final's two, the one ahead first.
func (m *arenaMatch) cut() (going []ArenaOut) {
	round := arenaRounds[m.Round]
	order := m.standing(m.alive())
	for n, i := range order[min(round.keep, len(order)):] {
		m.Seats[i].Out, m.Seats[i].Place = m.Round+1, round.keep+n+1
		going = append(going, ArenaOut{Seat: i, Place: m.Seats[i].Place})
	}
	for _, i := range m.alive() {
		m.Seats[i].Score, m.Seats[i].Time = 0, 0
	}
	m.Round++
	m.K = 0
	if m.Round == finalRound && len(order) > 0 {
		two := order[:min(2, len(order))]
		m.Lead = two[0]
		m.Duel = slices.Clone(two)
	}
	return going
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

// leave puts a person's seat out at the last place of those still in, and says it; its seat stays, answering
// nothing. Between questions, one seat or none left in ends the match at once (settle: placed, the one left in,
// whom the caller counts); during one, its reveal does.
func (m *arenaMatch) leave(seat int) (place int, placed []int) {
	place = len(m.alive())
	s := &m.Seats[seat]
	s.Place, s.Out, s.Left = place, min(m.Round+1, finalRound+1), true
	if m.Ask == nil || m.Ask.Revealed {
		placed, _ = m.settle()
	}
	return place, placed
}

// playOut plays the rest of the match at once, from where it is (the mockup's simulateRest, which began the round
// under way again; here its questions asked go on counting): the question showing is settled as it would have been,
// then every question left, its plans drawn as next would. No person is in it: nothing here moves anyone's count.
func (m *arenaMatch) playOut(r *rand.Rand) {
	if m.Ask != nil && !m.Ask.Revealed {
		m.reveal(nil)
	}
	for !m.Over && m.card() < len(m.Deck) {
		// a question of the deck's difficulty, of a usual length, as most answer it
		d := m.Deck[m.card()].D
		q := arenaQ{D: d, Words: 16, Hard: hardnessOf(labelKnown[d]), Final: m.Round >= finalRound}
		m.Ask = &arenaAsk{Options: make([]string, bank.ChoiceOptions), Plans: m.plans(q, bank.ChoiceOptions, 0, r)}
		m.reveal(nil)
	}
}

// places are the seats' places decided so far (every seat's, once the match is over), in seat order.
func (m *arenaMatch) places() []ArenaOut {
	out := []ArenaOut{}
	for i, s := range m.Seats {
		if s.Place > 0 {
			out = append(out, ArenaOut{Seat: i, Place: s.Place})
		}
	}
	return out
}
