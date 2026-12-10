package play

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/store"
)

// Sharing the day's result (DECISIONS.md, „The direction“): the score and its shape, never the answers, with a way
// into the game. A player's finished day gets a link of its own the first time they share it (Share): /d/<issue>-
// <code>, the code eight random letters and digits (shares), so that nobody finds another's by counting. Whose it is
// stays with the run, and goes with it: a player who deletes their profile takes their links with them, and a guest's
// day that a sign-in drops (merge.go) its link. Opened (Shared), a link tells the day, its issue and the shape (how
// each of the ten went), never an answer. Whoever played the day by it may ask its owner to be friends (AskSharer);
// and a new player whose first game began by one is marked so, and nothing of whose (markByLink), for /admin's count.
//
// A shared link is a question (the owner, 2026-12-09, v7): as it's made, it takes one of the ten its sharer got right,
// the one the fewest have got right in the issue so far, the earlier of two alike (linkPick), and keeps it (its place
// in the issue: shares.question). Opened, it says that question (its chapter, its words for the card), how many in a
// hundred of the day's players know it now (Asked.Known, from KnownFrom of them), and the sharer's first name, the one
// they play under (FirstName; none for a name drawn for them: the link says „Някой“), with their face beside it. Never the answer, nor anything
// else of whose it is. A day's run begun on its page, the same day, deals that question first (linkFirst), the other
// nine after it in the issue's order.
//
// The text shared is the client's (game/share.ts); the picture a link shows where it's sent, internal/card.

// ErrNotShared is a game that can't be shared: only a finished day is.
var ErrNotShared = errors.New("only a finished day is shared")

// Share is a day's result as it's shared.
type Share struct {
	Code string `json:"-"`
	// Owner is whose day it is: never said (the link says a first name at most: Name), only asked by a request to
	// them (AskSharer).
	Owner int64  `json:"-"`
	Day   string `json:"day"`
	Issue int    `json:"issue"`
	// Shape is how each of the day's ten went, in the issue's order, as the tiles show it (and the card: internal/card):
	// '1' right, '2' close („близо“: not right, half a tile), '0' wrong or not answered, '3' a question that counts for
	// nobody (Mark.Void), which has no place in the score.
	Shape string `json:"shape"`
	// Name is the sharer's first name as the link says it (FirstName): "" for a name drawn for them, never chosen,
	// whom the link calls „Някой“.
	Name string `json:"name,omitempty"`
	// Face is the named sharer's face (Look.Face), beside their name in the dare: none with no name.
	Face *int `json:"face,omitempty"`
	// Asked is the question the link carries: nil for a link made before links did, a day with nothing right, or a
	// question that has come to count for nobody since (day.go).
	Asked *Asked `json:"asked,omitempty"`
}

// Asked is the question a shared link carries, as it stands.
type Asked struct {
	// N is its place in the issue (from 0).
	N       int    `json:"n"`
	Chapter string `json:"chapter"`
	// Text is what it asks, for the link's card and preview: the page that opens it deals it as any question, its
	// words with its time.
	Text string `json:"-"`
	// Known is how many in a hundred of the day's players who answered it got it right, rounded; -1 while fewer than
	// KnownFrom have.
	Known int `json:"known"`
}

// KnownFrom is how many of the day's players need to have answered a link's question before the link says how many
// in a hundred know it: fewer, and one player's luck would be a statistic said big on a card.
const KnownFrom = 100

// Rights is how many of the questions that count were right.
func (s Share) Rights() int { return strings.Count(s.Shape, "1") }

// Counted is how many questions count: the score is Rights of Counted.
func (s Share) Counted() int { return len(s.Shape) - strings.Count(s.Shape, "3") }

// Path is the link's path: /d/9-k4f2m7qa.
func (s Share) Path() string { return fmt.Sprintf("/d/%d-%s", s.Issue, s.Code) }

// months are the months as a date says them (20 ноември).
var months = [12]string{"януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври",
	"ноември", "декември"}

// DateWords is a day (YYYY-MM-DD) as a date says it: „20 ноември“.
func DateWords(day string) string {
	d, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return day
	}
	return fmt.Sprintf("%d %s", d.Day(), months[d.Month()-1])
}

// shapeOf is a trail's shape, as Share has it.
func shapeOf(trail []Mark) string {
	var b strings.Builder
	for _, m := range trail {
		switch {
		case m.Void:
			b.WriteByte('3')
		case m.Right:
			b.WriteByte('1')
		case m.Close:
			b.WriteByte('2')
		default:
			b.WriteByte('0')
		}
	}
	return b.String()
}

// codeLetters are what a link's code is made of: letters and digits that can't be read as one another (no l, o, 0,
// 1), 32 of them, so that eight are 40 bits.
const codeLetters = "abcdefghijkmnpqrstuvwxyz23456789"

// CodeLength is how long a link's code is.
const CodeLength = 8

func newCode() string {
	b := make([]byte, CodeLength)
	_, _ = rand.Read(b) // never fails (crypto/rand)
	for i := range b {
		b[i] = codeLetters[b[i]%byte(len(codeLetters))]
	}
	return string(b)
}

// Share is a player's finished day as it's shared, with its link: made the first time it's asked for (and counted
// then, share:day: the days shared), the same one after. A game that isn't the player's is ErrNoRun; one that isn't
// a finished day, ErrNotShared.
func (g *Game) Share(ctx context.Context, userID, runID int64) (Share, error) {
	st, err := g.State(ctx, userID, runID)
	if err != nil {
		return Share{}, err
	}
	if st.Kind != "day" || !st.Done {
		return Share{}, ErrNotShared
	}
	sh := Share{Owner: userID, Day: st.Day, Issue: Issue(st.Day), Shape: shapeOf(IssueTrail(st))}
	picks, err := runPicks(ctx, g.DB.Read, runID)
	if err != nil {
		return Share{}, err
	}
	// Made already (the result asks for its link on every visit): a read, no write.
	var asked sql.NullInt64
	err = g.DB.Read.QueryRowContext(ctx, `SELECT code, question FROM shares WHERE run_id = ?`, runID).
		Scan(&sh.Code, &asked)
	if err == nil {
		return sh, g.linkOf(ctx, &sh, picks, asked)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return Share{}, err
	}
	pick, err := g.linkPick(ctx, st.Day, picks, sh.Shape)
	if err != nil {
		return Share{}, err
	}
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		// Made meanwhile, in another tab: that one.
		err := tx.QueryRow(`SELECT code, question FROM shares WHERE run_id = ?`, runID).Scan(&sh.Code, &asked)
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if pick >= 0 {
			asked = sql.NullInt64{Int64: int64(pick), Valid: true}
		}
		// A code taken already (one in a trillion): another.
		for range 3 {
			sh.Code = newCode()
			res, err := tx.Exec(`INSERT INTO shares (code, run_id, created_at, question) VALUES (?, ?, ?, ?)
				ON CONFLICT DO NOTHING`, sh.Code, runID, g.Now().UnixMilli(), asked)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 1 {
				return nil
			}
		}
		return errors.New("share: no free code")
	})
	if err != nil {
		return Share{}, err
	}
	return sh, g.linkOf(ctx, &sh, picks, asked)
}

// Sent marks a player's shared day as sent (shares.sent: „Изпрати“ used, the first time), which /admin counts as a
// day shared: its link is made already for the result's card (Share), which counts for nothing. A read when it's
// marked already; ErrNoRun for a day of someone else's or one with no link.
func (g *Game) Sent(ctx context.Context, userID, runID int64) error {
	var sent bool
	err := g.DB.Read.QueryRowContext(ctx, `SELECT s.sent IS NOT NULL FROM shares s JOIN runs r ON r.id = s.run_id
		WHERE s.run_id = ? AND r.user_id = ?`, runID, userID).Scan(&sent)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNoRun
	}
	if err != nil || sent {
		return err
	}
	_, err = g.DB.Write.ExecContext(ctx, `UPDATE shares SET sent = ? WHERE run_id = ? AND sent IS NULL`,
		g.Now().UnixMilli(), runID)
	return err
}

// Shared is the day a link shares (its issue and code: the link's path, /d/<issue>-<code>), as it stands: ErrNoRun
// for a link that isn't, or is no more.
func (g *Game) Shared(ctx context.Context, issue int, code string) (Share, error) {
	if len(code) != CodeLength {
		return Share{}, ErrNoRun
	}
	var runID, userID int64
	var asked sql.NullInt64
	var stored string
	err := g.DB.Read.QueryRowContext(ctx, `SELECT r.id, r.user_id, s.question, r.questions FROM shares s
		JOIN runs r ON r.id = s.run_id WHERE s.code = ?`, code).Scan(&runID, &userID, &asked, &stored)
	if errors.Is(err, sql.ErrNoRows) {
		return Share{}, ErrNoRun
	}
	if err != nil {
		return Share{}, err
	}
	st, err := g.State(ctx, userID, runID)
	if err != nil {
		return Share{}, err
	}
	if Issue(st.Day) != issue {
		return Share{}, ErrNoRun
	}
	var picks []Pick
	if err := json.Unmarshal([]byte(stored), &picks); err != nil {
		return Share{}, err
	}
	sh := Share{Code: code, Owner: userID, Day: st.Day, Issue: issue, Shape: shapeOf(IssueTrail(st))}
	return sh, g.linkOf(ctx, &sh, picks, asked)
}

// runPicks are a run's picks (its questions, in the issue's order for a day's).
func runPicks(ctx context.Context, db querier, runID int64) ([]Pick, error) {
	var stored string
	if err := db.QueryRowContext(ctx, `SELECT questions FROM runs WHERE id = ?`, runID).Scan(&stored); err != nil {
		return nil, err
	}
	var picks []Pick
	return picks, json.Unmarshal([]byte(stored), &picks)
}

// linkPick is the question a link to a finished day (its picks, its shape) carries: of those its sharer got right, the
// one the fewest have got right in the issue so far (dayKnown: the smallest share of its answers right), the earlier
// in the issue of two alike; -1 for none right. One that counts for nobody is never it, and one that can't be answered
// from its words alone (wordless) only if every one right is such: the card and the preview have only its words.
func (g *Game) linkPick(ctx context.Context, day string, picks []Pick, shape string) (int, error) {
	best, bestN, bestRight, bestSeen := -1, 0, 0, false
	for p, c := range []byte(shape) {
		if c != '1' || p >= len(picks) || picks[p].Void {
			continue
		}
		q, ok := g.Bank().Get(picks[p].ID)
		if !ok {
			continue
		}
		seen := wordless(q)
		if best >= 0 && seen && !bestSeen {
			continue
		}
		n, right, err := g.dayKnown(ctx, day, q)
		if err != nil {
			return -1, err
		}
		if n == 0 {
			// None counted, not even the sharer's own (the question changed since it was dealt: versions.go): nothing
			// known of how hard it is, so it goes after any with a count, as if everyone knew it.
			n, right = 1, 1
		}
		// Words alone over a picture or a puzzle; then right/n < bestRight/bestN, without a division.
		if best < 0 || (bestSeen && !seen) || right*bestN < bestRight*n {
			best, bestN, bestRight, bestSeen = p, n, right, seen
		}
	}
	return best, nil
}

// wordless is whether a question can't be answered from its words alone, which are all a link's card and preview have
// of it: one asked by its picture („Чие е това знаме?“), or a puzzle, whose words only say what to do with its items
// („Свържи растението с напитката…“: review 2026-12-10).
func wordless(q bank.Question) bool {
	return bank.HasPictures(q) || slices.Contains(puzzleKinds, q.Base().Type)
}

// dayKnown is how many of the people who played a day's issue have answered one of its questions, this version of
// it (versions.go), and how many of them right, as last counted (knownCache: a link's page, its card and its share
// all ask it). Never with an answer to it where a shared link dealt it first: whoever opened the link has seen it
// on the link's card and its preview, maybe long before, and could have looked it up (play.go, runs.first).
func (g *Game) dayKnown(ctx context.Context, day string, q bank.Question) (n, right int, err error) {
	counted := g.CountedOf(q)
	key := day + " " + q.Base().ID + " " + strconv.FormatInt(counted.Version, 10)
	now := g.Now()
	if k, ok := g.known.get(key, now); ok {
		return k.n, k.right, nil
	}
	start, _ := dayBounds(day)
	// The question's answers since the day began (answers_question), each run looked up by its key, as
	// countDayCrowd reads them.
	err = g.DB.Read.QueryRowContext(ctx, `SELECT count(*), coalesce(sum(a.is_right), 0) FROM answers a
		CROSS JOIN runs r ON r.id = a.run_id
		WHERE a.question_id = ? AND a.at >= ? AND (a.version = ? OR a.version IS NULL AND a.at >= ?)
			AND r.kind = 'day' AND r.day = ? AND (r.first IS NULL OR r.first <> a.n) AND `+othersSee("r"),
		q.Base().ID, start, counted.Version, counted.From, day).Scan(&n, &right)
	if err == nil {
		g.known.put(key, knownAt{at: now, n: n, right: right})
	}
	return n, right, err
}

// knownFresh is how long a day's question's count (dayKnown) is kept before it's counted again: a percentage on a
// link a minute old says the same.
const knownFresh = time.Minute

// knownCache keeps the days' questions' counts (dayKnown), each for knownFresh.
type knownCache struct {
	mu sync.Mutex
	by map[string]knownAt
}

type knownAt struct {
	at       time.Time
	n, right int
}

// get is a count kept, if it's fresh (and not from the clock's future).
func (c *knownCache) get(key string, now time.Time) (knownAt, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	k, ok := c.by[key]
	age := now.Sub(k.at)
	return k, ok && age >= 0 && age < knownFresh
}

// put keeps a count, and forgets those no longer fresh.
func (c *knownCache) put(key string, k knownAt) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.by == nil {
		c.by = map[string]knownAt{}
	}
	for other, o := range c.by {
		if age := k.at.Sub(o.at); age < 0 || age >= knownFresh {
			delete(c.by, other)
		}
	}
	c.by[key] = k
}

// linkOf fills in what a link says besides its day: whose (Share.Name) and the question it carries (Share.Asked), the
// one at place `asked` among the day's picks, as it stands now. A link made with no question (a day with none right,
// or made before links carried one) names nobody: it was shared on those terms.
func (g *Game) linkOf(ctx context.Context, sh *Share, picks []Pick, asked sql.NullInt64) error {
	if !asked.Valid {
		return nil
	}
	var name string
	var face int
	if err := g.DB.Read.QueryRowContext(ctx, `SELECT u.name, `+faceColumn+` FROM users u WHERE u.id = ?`, sh.Owner).
		Scan(&name, &face); err != nil {
		return err
	}
	if !(account.User{ID: sh.Owner, Name: name}).Drawn() {
		sh.Name = FirstName(name)
		sh.Face = &face
	}
	p := int(asked.Int64)
	if p < 0 || p >= len(picks) || picks[p].Void {
		return nil
	}
	q, ok := g.Bank().Get(picks[p].ID)
	if !ok {
		return nil
	}
	n, right, err := g.dayKnown(ctx, sh.Day, q)
	if err != nil {
		return err
	}
	sh.Asked = &Asked{N: p, Chapter: q.Base().Category, Text: q.Base().Text, Known: KnownShare(n, right)}
	return nil
}

// KnownShare is how many in a hundred of n answers right were: rounded, -1 under KnownFrom answers.
func KnownShare(n, right int) int {
	if n < KnownFrom {
		return -1
	}
	return int(math.Round(100 * float64(right) / float64(n)))
}

// FirstName is a player's name as a link and Днес say it: its first word („Мария“ of „Мария Петрова“), but with the
// next where that's a number („Мила 85“: the word alone names nobody), and whole where the next word is in small
// letters (a name drawn, „Тиха река“: the first word alone is no name); never parted at a line's end.
// web/src/game/knew.ts, shortName, the same (both answer testdata/first_names.json).
func FirstName(name string) string {
	words := strings.Fields(name)
	switch {
	case len(words) == 0:
		return ""
	case len(words) > 1 && strings.Trim(words[1], "0123456789") == "":
		return words[0] + "\u00a0" + words[1]
	case len(words) > 1 && unicode.IsLower([]rune(words[1])[0]):
		return strings.Join(words, "\u00a0")
	}
	return words[0]
}

// linkFirst is the place in today's issue (its picks) of the question that a new day's run begun on a page opened at
// a shared link (ByLink) deals first: the link's, if it's a link to today's issue that carries one, and of someone
// else's day; -1 for none (the issue's order). With it, the link's code, which the run keeps (runs.via: Answered).
func linkFirst(ctx context.Context, tx *sql.Tx, userID int64, today string, picks []Pick) (int, string, error) {
	l, ok := ctx.Value(linkKey{}).(link)
	if !ok || len(l.code) != CodeLength || IssueDay(l.issue) != today {
		return -1, "", nil
	}
	var p int
	err := tx.QueryRow(`SELECT s.question FROM shares s JOIN runs o ON o.id = s.run_id
		WHERE s.code = ? AND o.day = ? AND o.user_id <> ? AND s.question IS NOT NULL`, l.code, today, userID).Scan(&p)
	if errors.Is(err, sql.ErrNoRows) {
		return -1, "", nil
	}
	if err != nil || p < 0 || p >= len(picks) || picks[p].Void {
		return -1, "", err
	}
	return p, l.code, nil
}

// Via is the shared day a player's day's ten came by (runs.via: its link dealt them its question first), someone
// else's, as their Днес shows it on every visit and device: the share as the link says it (Share), its link (to ask
// its owner to be friends by: AskSharer), and whether they have asked already (Sent; a no leaves it so, as the asker
// sees it: AskSharer).
type Via struct {
	Share
	Link string `json:"link"`
	Sent bool   `json:"sent,omitempty"`
}

// ViaOf is the shared day the player's ten of a day came by (Via), nil for none (dealt in the issue's order, or by
// the player's own link). Днес keeps its sharer as the rival of one with no friends, and the ask, after a reload or on
// another device (review 2026-12-10: they lived in the page alone).
func (g *Game) ViaOf(ctx context.Context, userID int64, day string) (*Via, error) {
	var code sql.NullString
	err := g.DB.Read.QueryRowContext(ctx, `SELECT via FROM runs WHERE user_id = ? AND kind = 'day' AND day = ?`,
		userID, day).Scan(&code)
	if errors.Is(err, sql.ErrNoRows) || err == nil && code.String == "" {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	sh, err := g.Shared(ctx, Issue(day), code.String)
	if errors.Is(err, ErrNoRun) || err == nil && sh.Owner == userID {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	v := &Via{Share: sh, Link: fmt.Sprintf("%d-%s", sh.Issue, sh.Code)}
	err = g.DB.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?
		AND via_issue = ?)`, userID, sh.Owner, sh.Issue).Scan(&v.Sent)
	return v, err
}

// SharerAsks is how many people one shared link may bring its owner friend requests from (AskSharer): enough for the
// people a day is shared with in a chat, few for a link posted where thousands see it.
const SharerAsks = 20

// ErrSharerAsked is a shared link that SharerAsks people have asked its owner by already.
var ErrSharerAsked = errors.New("the link has asked its owner enough")

// ErrPlayShared is a player asking by a shared link before they've finished the day it shares.
var ErrPlayShared = errors.New("the day shared isn't played yet")

// AskSharer asks the owner of a shared day (its link: issue and code) to be friends, for a player who played that day
// by it (DECISIONS.md, Friends): a friend request, which the one asked sees with the link's issue, and which names
// nobody to its sender (Requests, relation) unless they say yes. Only while the link's day is today's, or yesterday's
// within DayGrace (one finished in the grace after midnight): a link opened after its day opens today's issue,
// another ten. A link that isn't, or of another day, is ErrNoRun; one whose day the sender hasn't finished,
// ErrPlayShared. A link brings its owner requests from SharerAsks people at most, each counted once (share_asks), so a
// no doesn't make room for another, nor does a request called off and made again take more.
//
// Nothing it says or does tells its sender whose the link is, whoever they guess: it's a request apart from one by
// tag to the same player (both stand, and both show in the sender's list), held to MaxRequests as any other, made the
// same to a friend already and to one MaxWaiting requests wait for already (who never see it: it's made as declined,
// where a refusal would tell whose the link is to a sender who had filled someone's list), to a player who has asked
// the sender first (no friends at once: the sender has their request to say yes to), and to anyone; asked of oneself,
// nothing is made, and it answers as if it were.
func (g *Game) AskSharer(ctx context.Context, from int64, issue int, code string) (Sent, error) {
	sh, err := g.Shared(ctx, issue, code)
	if err != nil {
		return Sent{}, err
	}
	today := g.Today()
	if _, end := dayBounds(sh.Day); sh.Day != today &&
		(sh.Day != DayShift(today, -1) || g.Now().After(time.UnixMilli(end).Add(DayGrace))) {
		return Sent{}, ErrNoRun
	}
	var played bool
	if err := g.DB.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM runs WHERE user_id = ? AND kind = 'day'
		AND day = ? AND finished_at IS NOT NULL)`, from, sh.Day).Scan(&played); err != nil {
		return Sent{}, err
	}
	if !played {
		return Sent{}, ErrPlayShared
	}
	if sh.Owner == from {
		return Sent{}, nil
	}
	var sent Sent
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		// One of the link's SharerAsks, the first time this sender asks by it.
		if _, err := tx.Exec(`INSERT INTO share_asks (code, from_id) SELECT ?1, ?2
			WHERE (SELECT count(*) FROM share_asks WHERE code = ?1) < ?3 ON CONFLICT DO NOTHING`,
			code, from, SharerAsks); err != nil {
			return err
		}
		var counted bool
		if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM share_asks WHERE code = ? AND from_id = ?)`, code, from).
			Scan(&counted); err != nil {
			return err
		}
		if !counted {
			return ErrSharerAsked
		}
		var n int
		var waiting, friends bool
		if err := tx.QueryRow(`SELECT count(*), coalesce(sum(to_id = ?2 AND via_issue = ?3), 0) > 0,
				EXISTS (SELECT 1 FROM friends WHERE user_id = ?1 AND friend_id = ?2)
			FROM friend_requests WHERE from_id = ?1`, from, sh.Owner, issue).Scan(&n, &waiting, &friends); err != nil {
			return err
		}
		if n >= MaxRequests && !waiting {
			return ErrManyRequests
		}
		full, err := waitingFull(tx, from, sh.Owner, "")
		if err != nil {
			return err
		}
		declined := 0 // to a friend already, or to one with too many waiting: theirs never to see
		if friends || full {
			declined = 1
		}
		if _, err := tx.Exec(`INSERT INTO friend_requests (from_id, to_id, at, via_issue, declined) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT (from_id, to_id, via_issue) WHERE via_issue IS NOT NULL DO UPDATE SET at = excluded.at`,
			from, sh.Owner, store.Ms(g.Now()), issue, declined); err != nil {
			return err
		}
		sent = Sent{New: !waiting && declined == 0, To: sh.Owner}
		return nil
	})
	return sent, err
}

// linkKey keeps in a context the shared link a page was opened at (ByLink).
type linkKey struct{}

type link struct {
	issue int
	code  string
}

// ByLink is ctx with the shared day's link (its issue and code) the page that plays a game was opened at: a new
// player's first game, begun there, is marked as one played by a link (markByLink).
func ByLink(ctx context.Context, issue int, code string) context.Context {
	return context.WithValue(ctx, linkKey{}, link{issue, code})
}

// markByLink marks a player's first game as played by a shared link (runs_by_link), at its first answer, since that
// comes from the page the link opened (a reload, or a later visit, goes on at the day's address, without it): a day's
// issue, by someone who had no game before it, on a page opened at a link (ByLink) to anyone's shared day but their
// own (of any day: one gone by opens today's). That it came by a link is all that's kept, not whose. /admin's „Нови
// по връзка“ counts the new whose first game it still is, played at a person's pace (Activity, as /admin counts
// people: People; a game is found a script's only after some of its answers): a guest who signs in to an account that
// played before isn't new, and isn't counted.
func (g *Game) markByLink(ctx context.Context, tx *sql.Tx, r *run) error {
	l, ok := ctx.Value(linkKey{}).(link)
	if !ok || r.kind != "day" || r.shadow == ShadowScript || len(l.code) != CodeLength {
		return nil
	}
	_, err := tx.Exec(`INSERT OR IGNORE INTO runs_by_link (run_id) SELECT ?1
		WHERE NOT EXISTS (SELECT 1 FROM runs WHERE user_id = ?2 AND id <> ?1)
		AND EXISTS (SELECT 1 FROM shares s JOIN runs o ON o.id = s.run_id WHERE s.code = ?3 AND o.day = ?4
			AND o.user_id <> ?2)`, r.id, r.userID, l.code, IssueDay(l.issue))
	return err
}
