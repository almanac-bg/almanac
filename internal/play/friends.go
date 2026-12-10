package play

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/almanac-bg/almanac/internal/store"
)

// Friends are two players who joined up: one asked and the other said yes. Asked by tag or by email; never without
// both. Each friend sees how the other did on the day's questions.

var (
	// ErrSelf is a player asking themselves to be friends.
	ErrSelf         = errors.New("one's own request")
	ErrNotFriends   = errors.New("not friends")
	ErrManyFriends  = errors.New("too many friends")
	ErrNoPlayer     = errors.New("no player with that tag")
	ErrNoRequest    = errors.New("no such request")
	ErrManyRequests = errors.New("too many requests waiting")
	// ErrManyWaiting is a request to someone MaxWaiting requests wait for already.
	ErrManyWaiting = errors.New("too many requests waiting for the one asked")
)

// MaxRequests is how many friend requests a player may have waiting for an answer.
const MaxRequests = 50

// MaxWaiting is how many friend requests may wait for one player's answer, or one address's: far more than the people
// anyone knows, and a bound on what strangers can pile on someone, who has no way to block them (DECISIONS.md).
const MaxWaiting = 100

// waitingFull says whether a request to a player (to; 0: not known) or an address (email) would go past MaxWaiting:
// requests waiting for the one asked as Requests lists them (to their id or their email, not declined). Never when one
// of the asker's waits there already, nor to a friend, nor when the one asked has asked the asker: a flood keeps no one
// from the people they know. It's read in the write that makes the request, so requests made at once can't pass it.
func waitingFull(tx *sql.Tx, from, to int64, email string) (bool, error) {
	var n int
	var mine, known bool
	err := tx.QueryRow(`WITH them AS (SELECT id, email FROM users WHERE id = ?2 OR email = ?3)
		SELECT count(*), coalesce(sum(r.from_id = ?1), 0) > 0,
			EXISTS (SELECT 1 FROM friends WHERE user_id = ?1 AND friend_id = (SELECT id FROM them))
			OR EXISTS (SELECT 1 FROM friend_requests c WHERE c.from_id = (SELECT id FROM them)
				AND (c.to_id = ?1 OR c.to_email = (SELECT email FROM users WHERE id = ?1)))
		FROM friend_requests r
		WHERE (r.to_id = (SELECT id FROM them) OR r.to_email = coalesce((SELECT email FROM them), ?3)) AND NOT r.declined`,
		from, to, sql.NullString{String: email, Valid: email != ""}).Scan(&n, &mine, &known)
	return n >= MaxWaiting && !mine && !known, err
}

// MaxFriends is how many friends a player may have: plenty for the people they know, too few for a list of strangers.
const MaxFriends = 200

// DayRights is how many of a day's ten a player got right, once they've finished it (played false before), as a viewer
// sees it (0: nobody signed in): a game played at a script's speed is its player's alone (fairFor).
func (g *Game) DayRights(ctx context.Context, userID int64, day string, viewer int64) (rights int, played bool, err error) {
	err = g.DB.Read.QueryRowContext(ctx, `SELECT r.rights FROM runs r WHERE r.user_id = ? AND r.kind = 'day' AND r.day = ?
		AND r.finished_at IS NOT NULL AND `+fairFor("r", "?"), userID, day, viewer).Scan(&rights)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	return rights, err == nil, err
}

// befriend makes two players friends (if they aren't yet) and settles any requests between them, in the write that
// read what made them friends (a request), so that one called off meanwhile can't. a is the one who asked (whose
// request b accepted): told of the yes (AcceptedOf), once.
func (g *Game) befriend(tx *sql.Tx, a, b int64) error {
	if _, err := tx.Exec(`DELETE FROM friend_requests WHERE (from_id = ?1 AND (to_id = ?2
		OR to_email = (SELECT email FROM users WHERE id = ?2))) OR (from_id = ?2 AND (to_id = ?1
		OR to_email = (SELECT email FROM users WHERE id = ?1)))`, a, b); err != nil {
		return err
	}
	var already bool
	if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?)`, a, b).
		Scan(&already); err != nil || already {
		return err
	}
	for _, who := range []int64{a, b} {
		var n int
		if err := tx.QueryRow(`SELECT count(*) FROM friends WHERE user_id = ?`, who).Scan(&n); err != nil {
			return err
		}
		if n >= MaxFriends {
			return ErrManyFriends
		}
	}
	now := store.Ms(g.Now())
	_, err := tx.Exec(`INSERT OR IGNORE INTO friends (user_id, friend_id, since, asked) VALUES (?, ?, ?, 1), (?, ?, ?, 0)`,
		a, b, now, b, a, now)
	return err
}

// Sent is what came of a friend request: sent, or (when the other had asked first) friends at once.
type Sent struct {
	Friends bool   `json:"friends,omitempty"`
	Name    string `json:"name,omitempty"` // whom it went to, when asked by tag (an email's owner stays unknown)
	// Now is friends made by this request (the other had asked too), not friends from before.
	Now bool `json:"now,omitempty"`
	// Waiting is a request by tag sent before and still waiting: asked again, it only waits on.
	Waiting bool `json:"waiting,omitempty"`
	// New is a request to a player (To) made now, not one sent before and waiting still: theirs to hear of.
	New bool  `json:"-"`
	To  int64 `json:"-"`
}

// Request asks a player to be friends: by their tag, or by an email address. An email request waits for whoever has
// the address, or signs in with it later, and the sender learns nothing about whether anyone does. to is already a
// normal tag or email (account.NormalTag, account.NormalEmail); byEmail says which. A request by a shared link
// (AskSharer) stands apart: asked by tag too, the same player has two. Neither side may have too many waiting: the
// sender MaxRequests (ErrManyRequests), the one asked MaxWaiting (ErrManyWaiting: waitingFull).
func (g *Game) Request(ctx context.Context, from int64, to string, byEmail bool) (Sent, error) {
	var mine sql.NullString // the sender's email: requests to it are to them
	if err := g.DB.Read.QueryRowContext(ctx, `SELECT email FROM users WHERE id = ?`, from).Scan(&mine); err != nil {
		return Sent{}, err
	}
	var other int64 // whom the request is to, when known
	var name string
	var err error
	if byEmail {
		if mine.Valid && to == mine.String {
			return Sent{}, ErrSelf
		}
		// Told only to someone this address's owner has already asked: they know each other.
		err = g.DB.Read.QueryRowContext(ctx, `SELECT u.id, u.name FROM users u JOIN friend_requests r ON r.from_id = u.id
			WHERE u.email = ? AND (r.to_id = ? OR r.to_email = ?)`, to, from, mine.String).Scan(&other, &name)
		if errors.Is(err, sql.ErrNoRows) {
			other, err = 0, nil
		}
	} else {
		err = g.DB.Read.QueryRowContext(ctx, `SELECT id, name FROM users WHERE tag = ?`, to).Scan(&other, &name)
		if errors.Is(err, sql.ErrNoRows) {
			return Sent{}, ErrNoPlayer
		}
	}
	if err != nil {
		return Sent{}, err
	}
	if other == from {
		return Sent{}, ErrSelf
	}
	if other != 0 {
		if _, err := g.Friend(ctx, from, other); err == nil {
			return Sent{Friends: true, Name: name}, nil
		}
	}
	var waiting bool // sent before, and waiting still
	// The other asked first, or at the same moment (asked in this transaction, every write's in turn): friends now.
	crossed := false
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		if other != 0 {
			if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM friend_requests WHERE from_id = ?
				AND (to_id = ? OR to_email = ?))`, other, from, mine.String).Scan(&crossed); err != nil {
				return err
			}
			if crossed {
				return g.befriend(tx, other, from)
			}
		}
		email := ""
		if byEmail {
			email = to
		}
		if full, err := waitingFull(tx, from, other, email); err != nil || full {
			return cmp.Or(err, ErrManyWaiting)
		}
		// Waiting is one by tag: one by a link to the same player is a request apart, which says nothing of whom.
		var n int
		if err := tx.QueryRow(`SELECT count(*), coalesce(sum(to_id = ?2 AND via_issue IS NULL), 0) > 0
			FROM friend_requests WHERE from_id = ?1`, from, other).Scan(&n, &waiting); err != nil {
			return err
		}
		if n >= MaxRequests && !waiting {
			return ErrManyRequests
		}
		now := store.Ms(g.Now())
		if byEmail {
			_, err := tx.Exec(`INSERT INTO friend_requests (from_id, to_email, at) VALUES (?, ?, ?)
				ON CONFLICT (from_id, to_email) WHERE to_email IS NOT NULL DO UPDATE SET at = excluded.at`, from, to, now)
			return err
		}
		_, err := tx.Exec(`INSERT INTO friend_requests (from_id, to_id, at) VALUES (?, ?, ?)
			ON CONFLICT (from_id, to_id) WHERE to_id IS NOT NULL AND via_issue IS NULL DO UPDATE SET at = excluded.at`,
			from, other, now)
		return err
	})
	switch {
	case err != nil:
		return Sent{}, err
	case crossed:
		return Sent{Friends: true, Now: true, Name: name}, nil
	case byEmail:
		return Sent{}, nil
	}
	return Sent{Name: name, New: !waiting, Waiting: waiting, To: other}, nil
}

// FriendRequest is a friend request as one of the two sees it: who asked (to the one asked), or whom it went to (to
// the one who asked: a player, or an email address).
type FriendRequest struct {
	ID   int64  `json:"id"`
	At   int64  `json:"at"`
	Name string `json:"name,omitempty"`
	Tag  string `json:"tag,omitempty"`
	// Email is the address a request went to, shown only to its sender.
	Email string `json:"email,omitempty"`
	Look  *Look  `json:"look,omitempty"`
	// Via is the issue whose shared link the request came by (AskSharer): to the one asked, „по връзката ти от Брой
	// 13“; to its sender, it stands in for whom it went to, who stays unnamed unless they say yes (a request apart from
	// one by tag to the same player, which names them).
	Via int `json:"via,omitempty"`
}

// Requests are a player's friend requests: those waiting for their answer, and those they sent.
func (g *Game) Requests(ctx context.Context, userID int64) (in, out []FriendRequest, err error) {
	db := g.DB.Read
	rows, err := db.QueryContext(ctx, `SELECT r.id, r.at, coalesce(r.via_issue, 0), u.id, u.name, u.tag, `+faceColumn+`
		FROM friend_requests r JOIN users u ON u.id = r.from_id
		WHERE (r.to_id = ?1 OR r.to_email = (SELECT email FROM users WHERE id = ?1)) AND NOT r.declined
		ORDER BY r.at DESC`, userID)
	if err != nil {
		return nil, nil, err
	}
	in = []FriendRequest{}
	for rows.Next() {
		var r FriendRequest
		var id int64
		var face int
		if err := rows.Scan(&r.ID, &r.At, &r.Via, &id, &r.Name, &r.Tag, &face); err != nil {
			rows.Close()
			return nil, nil, err
		}
		look := Look{Face: face}
		r.Look = &look
		in = append(in, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	// One made by a shared link names nobody to its sender (AskSharer).
	rows, err = db.QueryContext(ctx, `SELECT r.id, r.at, coalesce(r.via_issue, 0),
			iif(r.via_issue IS NULL, coalesce(u.name, ''), ''), iif(r.via_issue IS NULL, coalesce(u.tag, ''), ''),
			coalesce(r.to_email, '')
		FROM friend_requests r LEFT JOIN users u ON u.id = r.to_id WHERE r.from_id = ? ORDER BY r.at DESC`, userID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	out = []FriendRequest{}
	for rows.Next() {
		var r FriendRequest
		if err := rows.Scan(&r.ID, &r.At, &r.Via, &r.Name, &r.Tag, &r.Email); err != nil {
			return nil, nil, err
		}
		out = append(out, r)
	}
	return in, out, rows.Err()
}

// Accept says yes to a friend request sent to this player: the two are friends. The request is read in the write that
// makes them friends: one its sender has called off is ErrNoRequest, however close the two came.
func (g *Game) Accept(ctx context.Context, userID, requestID int64) (name string, err error) {
	err = g.DB.Tx(ctx, func(tx *sql.Tx) error {
		var from int64
		err := tx.QueryRow(`SELECT r.from_id, u.name FROM friend_requests r JOIN users u ON u.id = r.from_id
			WHERE r.id = ?1 AND (r.to_id = ?2 OR r.to_email = (SELECT email FROM users WHERE id = ?2)) AND NOT r.declined`,
			requestID, userID).Scan(&from, &name)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			return ErrNoRequest
		case err != nil:
			return err
		case from == userID:
			return ErrSelf
		}
		return g.befriend(tx, from, userID)
	})
	if err != nil {
		return "", err
	}
	return name, nil
}

// Withdraw drops a friend request: its sender calls it off, or the one asked says no (the sender isn't told). A no to
// a request by email leaves it waiting in its sender's list until it runs out (account.EmailRequestDays), as one to an
// address without a player does: had it gone at once, the sender would know the address has one (review 2026-11-18,
// S29). So does a no to one by a shared link, until its sender calls it off: had it gone, with one by tag to the same
// player gone at the same time, the sender would know whose the link was (AskSharer). The one asked sees it no more.
func (g *Game) Withdraw(ctx context.Context, userID, requestID int64) error {
	var n int64
	err := g.DB.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE friend_requests SET declined = 1 WHERE id = ?1 AND from_id <> ?2 AND NOT declined
			AND (to_email = (SELECT email FROM users WHERE id = ?2) OR (to_id = ?2 AND via_issue IS NOT NULL))`,
			requestID, userID)
		if err != nil {
			return err
		}
		if n, _ = res.RowsAffected(); n > 0 {
			return nil
		}
		res, err = tx.Exec(`DELETE FROM friend_requests WHERE id = ?1 AND (from_id = ?2 OR to_id = ?2)`, requestID, userID)
		if err != nil {
			return err
		}
		n, _ = res.RowsAffected()
		return nil
	})
	if err == nil && n == 0 {
		return ErrNoRequest
	}
	return err
}

// FriendsNews says whether something has come to Приятели since the player last looked there (SawFriends), on any
// device: a friend request to them. It's the dot on Приятели: news, not a list of what waits. One query, on an index:
// light enough for a page to ask every half minute.
func (g *Game) FriendsNews(ctx context.Context, userID int64) (bool, error) {
	var news bool
	err := g.DB.Read.QueryRowContext(ctx, `SELECT
		EXISTS (SELECT 1 FROM friend_requests r WHERE (r.to_id = u.id OR r.to_email = u.email) AND NOT r.declined
			AND r.at > u.friends_seen_at)
		FROM users u WHERE u.id = ?1`, userID).Scan(&news)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return news, err
}

// SawFriends keeps that the player has looked at Приятели now: what came before is seen, on every device
// (FriendsNews).
func (g *Game) SawFriends(ctx context.Context, userID int64) error {
	_, err := g.DB.Write.ExecContext(ctx, `UPDATE users SET friends_seen_at = max(friends_seen_at, ?) WHERE id = ?`,
		store.Ms(g.Now()), userID)
	return err
}

// AcceptedRecent is how long a friend's yes waits to be told (AcceptedOf): past it, it's old news.
const AcceptedRecent = 7 * 24 * time.Hour

// Accepted is a friend who said yes to the player's request.
type Accepted struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// AcceptedOf is the latest friend who said yes to the player's request in the last AcceptedRecent, and whose yes the
// player hasn't been told of yet (ToldAccepted); or nil. Приятели tells it once, in a line over the friends.
func (g *Game) AcceptedOf(ctx context.Context, userID int64) (*Accepted, error) {
	var a Accepted
	err := g.DB.Read.QueryRowContext(ctx, `SELECT f.friend_id, u.name FROM friends f JOIN users u ON u.id = f.friend_id
		WHERE f.user_id = ? AND f.asked = 1 AND NOT f.told AND f.since >= ?
		ORDER BY f.since DESC LIMIT 1`, userID, store.Ms(g.Now().Add(-AcceptedRecent))).Scan(&a.ID, &a.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &a, nil
}

// ToldAccepted keeps that the player has been told of a friend's yes (AcceptedOf), on the friendship itself
// (friends.told): it isn't told again on any device, and a friendship ended and begun again is told again.
// ErrNotFriends if the two aren't friends.
func (g *Game) ToldAccepted(ctx context.Context, userID, friendID int64) error {
	res, err := g.DB.Write.ExecContext(ctx, `UPDATE friends SET told = 1 WHERE user_id = ? AND friend_id = ?`,
		userID, friendID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFriends
	}
	return nil
}

// Unfriend ends a friendship, for both.
func (g *Game) Unfriend(ctx context.Context, userID, friendID int64) error {
	_, err := g.DB.Write.ExecContext(ctx, `DELETE FROM friends WHERE (user_id = ?1 AND friend_id = ?2)
		OR (user_id = ?2 AND friend_id = ?1)`, userID, friendID)
	return err
}

// Friend returns a friend's name, or ErrNotFriends.
func (g *Game) Friend(ctx context.Context, userID, friendID int64) (string, error) {
	var name string
	err := g.DB.Read.QueryRowContext(ctx, `SELECT u.name FROM friends f JOIN users u ON u.id = f.friend_id
		WHERE f.user_id = ? AND f.friend_id = ?`, userID, friendID).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFriends
	}
	return name, err
}

// Friend is a friend as the player's list shows them: who they are (not their day, which is the day's board's).
type Friend struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Tag   string `json:"tag"`
	Since int64  `json:"since"`
	Look
	// Month is the player's month against them (TalliesOf); none before they played a day of it together.
	Month *Tally `json:"month,omitempty"`
	// Today is their right answers in today's issue, as others see it (othersSee); none before they finish it.
	Today *int `json:"today,omitempty"`
}

// FriendsOf lists a player's friends, each with the month against them and today's right answers: those who played
// today first, the best first, then the rest by name.
func (g *Game) FriendsOf(ctx context.Context, userID int64) ([]Friend, error) {
	db := g.DB.Read
	rows, err := db.QueryContext(ctx, `SELECT u.id, u.name, u.tag, f.since, `+faceColumn+`, t.rights
		FROM friends f JOIN users u ON u.id = f.friend_id
		LEFT JOIN runs t ON t.user_id = u.id AND t.kind = 'day' AND t.day = ?2 AND t.finished_at IS NOT NULL
			AND `+othersSee("t")+`
		WHERE f.user_id = ?1`, userID, g.Today())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Friend
	for rows.Next() {
		var f Friend
		var face int
		var today sql.NullInt64
		if err := rows.Scan(&f.ID, &f.Name, &f.Tag, &f.Since, &face, &today); err != nil {
			return nil, err
		}
		f.Look = Look{Face: face}
		if today.Valid {
			n := int(today.Int64)
			f.Today = &n
		}
		list = append(list, f)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	tallies, err := g.TalliesOf(ctx, userID)
	if err != nil {
		return nil, err
	}
	for i := range list {
		if t, ok := tallies[list[i].ID]; ok {
			list[i].Month = &t
		}
	}
	// Today's first, best first; then by name, as a list of people is read: Latin before Cyrillic, each in its
	// alphabet's order, which lower case in Unicode keeps for Bulgarian.
	slices.SortStableFunc(list, func(a, b Friend) int {
		switch {
		case a.Today != nil && b.Today != nil && *a.Today != *b.Today:
			return *b.Today - *a.Today
		case a.Today != nil && b.Today == nil:
			return -1
		case a.Today == nil && b.Today != nil:
			return 1
		}
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return list, nil
}

// FriendsBoard is the day's board among a player and their friends: everyone of them who finished it, best first,
// placed as the day's board is (placed: equal ones share a place, the player first among their equals).
// Empty while none of their friends has. A game played at a script's speed is on it for its player alone (fairFor).
// Once the player has finished the day, the first FriendTrails rows and their own carry how each of the ten went (Trail),
// as Днес shows them beside the result; before that, nothing of how the others' went.
func (g *Game) FriendsBoard(ctx context.Context, day string, userID int64) ([]Score, error) {
	return g.friendsBoard(ctx, day, userID, FriendTrails)
}

// NotPlayed is the names of a player's friends who haven't finished the day yet, in no order: Днес's result says them
// under the rivals („Деси, Тодор и Ивана още не са играли.“), with the way to send them the day's question. Nobody's
// game is told by it that Приятели doesn't tell already (today's right answers beside each friend).
func (g *Game) NotPlayed(ctx context.Context, day string, userID int64) ([]string, error) {
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT u.name FROM friends f JOIN users u ON u.id = f.friend_id
		WHERE f.user_id = ?1 AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.user_id = f.friend_id AND r.kind = 'day'
			AND r.day = ?2 AND r.finished_at IS NOT NULL)
		ORDER BY u.id`, userID, day)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var names []string
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			return nil, err
		}
		names = append(names, n)
	}
	return names, rows.Err()
}

// LinkAnswer is a friend's answer to the question a player's shared link carries: who, and whether they knew it.
type LinkAnswer struct {
	Name string `json:"name"`
	Look
	Right bool `json:"right"`
}

// Answered is the latest answer a friend gave to the question the player's shared link carries (a link of theirs to
// the issue of `day` or the one before it), dealt to the friend first by that link (runs.via: never by another's link
// that carries the same question, which isn't the player's to hear of): Днес's cover says it („Мария отговори на въпроса ти: знаеше го.“). Nil for none. A friend's ten are the
// player's to see once both have played (FriendsBoard): this is one of them, said sooner.
func (g *Game) Answered(ctx context.Context, day string, userID int64) (*LinkAnswer, error) {
	var a LinkAnswer
	var face int
	err := g.DB.Read.QueryRowContext(ctx, `SELECT u.name, `+faceColumn+`, a.is_right
		FROM runs m
		JOIN shares s ON s.run_id = m.id AND s.question IS NOT NULL
		JOIN friends f ON f.user_id = m.user_id
		JOIN runs r ON r.user_id = f.friend_id AND r.kind = 'day' AND r.day = m.day AND r.via = s.code
		JOIN answers a ON a.run_id = r.id AND a.n = s.question
		JOIN users u ON u.id = r.user_id
		WHERE m.user_id = ?1 AND m.kind = 'day' AND m.day IN (?2, ?3)
		ORDER BY a.at DESC LIMIT 1`, userID, day, DayShift(day, -1)).Scan(&a.Name, &face, &a.Right)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	a.Look = Look{Face: face}
	return &a, nil
}

// friendsBoard is FriendsBoard with the trails of its first `trails` rows (and the player's own).
func (g *Game) friendsBoard(ctx context.Context, day string, userID int64, trails int) ([]Score, error) {
	// From the player and their friends to each one's game of the day (runs_one_a_day): CROSS JOIN keeps that order,
	// so it costs as many as they are, not as many as the day has players.
	rows, err := g.DB.Read.QueryContext(ctx, `SELECT r.id, u.id, u.name, u.tag, r.rights, r.closeness,
			`+countedOf("r.questions")+`, `+faceColumn+`
		FROM (SELECT ?2 AS id UNION SELECT friend_id FROM friends WHERE user_id = ?2) f
		CROSS JOIN runs r ON r.user_id = f.id AND r.kind = 'day' AND r.day = ?1
		JOIN users u ON u.id = r.user_id
		WHERE r.finished_at IS NOT NULL AND `+fairFor("r", "?2")+`
		ORDER BY `+resultOrder("r")+`, r.user_id <> ?2, r.id`, day, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var board []Score
	var runs []int64  // each row's game
	var users []int64 // and its player
	others, played := false, false
	for rows.Next() {
		var s Score
		var run, id int64
		var face int
		if err := rows.Scan(&run, &id, &s.Name, &s.Tag, &s.Rights, &s.tie.closeness, &s.Of, &face); err != nil {
			return nil, err
		}
		s.Me, s.Look = id == userID, Look{Face: face}
		others, played = others || !s.Me, played || s.Me
		board, runs, users = append(board, s), append(runs, run), append(users, id)
	}
	if err := rows.Err(); err != nil || !others {
		return nil, err
	}
	rows.Close()
	placed(board)
	if !played {
		return board, nil
	}
	// The month against each friend, up to the day (talliesTo).
	tallies, err := g.talliesTo(ctx, userID, day)
	if err != nil {
		return nil, err
	}
	for i, id := range users {
		if t, ok := tallies[id]; ok && !board[i].Me {
			board[i].Month = &t
		}
	}
	// The trails, in one read: the first rows', and the player's own wherever it is.
	at := map[int64]int{}
	var ids []int64
	for i, run := range runs {
		if i < trails || board[i].Me {
			at[run] = i
			ids = append(ids, run)
		}
	}
	marks, err := trailsOf(ctx, g.DB.Read, day, ids)
	if err != nil {
		return nil, err
	}
	for run, i := range at {
		board[i].Trail = marks[run]
	}
	return board, nil
}

// FriendDay is a friend's game of the day as the player's questions gone over show it, beside each question: who, and
// how each of the ten went for them.
type FriendDay struct {
	Name string `json:"name"`
	// Face is their face.
	Face int `json:"face"`
	// Marks are the ten in the issue's order, as a share says them (Share.Shape): '1' right, '2' close (not right),
	// '0' wrong or not answered, '3' a question that counts for nobody.
	Marks string `json:"marks"`
}

// FriendsOn is how the player's friends did with each question of the player's game of the day (run), for its
// questions gone over: every friend who finished that day's issue (the run's day, not today's: a game finished in the
// grace after midnight is gone over beside its own day's friends), in the order of the day's friends' board (best
// first), each with their ten marks. As the board, never before the player has finished the day (ErrOutOfStep), and a
// game played at a script's speed left out (fairFor); and, as the questions themselves, only on the day they can be
// gone over (ErrReviewOver). Not a day's game: none. A player has at most MaxFriends, so it's at most that many rows of
// ten marks, read as the board reads its first rows' (trailsOf): one read of their answers.
func (g *Game) FriendsOn(ctx context.Context, userID, runID int64) ([]FriendDay, error) {
	r, err := scanRun(g.DB.Read.QueryRowContext(ctx, `SELECT `+runColumns+` FROM runs WHERE id = ? AND user_id = ?`,
		runID, userID))
	if err != nil {
		return nil, err
	}
	if !r.finished {
		return nil, ErrOutOfStep
	}
	if open, err := g.reviewOpen(ctx, r); err != nil {
		return nil, err
	} else if !open {
		return nil, ErrReviewOver
	}
	if r.kind != "day" {
		return []FriendDay{}, nil
	}
	board, err := g.friendsBoard(ctx, r.day, userID, MaxFriends+1)
	if err != nil {
		return nil, err
	}
	out := []FriendDay{}
	for _, s := range board {
		if !s.Me {
			out = append(out, FriendDay{Name: s.Name, Face: s.Face, Marks: shapeOf(s.Trail)})
		}
	}
	return out, nil
}
