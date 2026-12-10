package play

import (
	"context"
	"database/sql"
	"strconv"
)

// A guest who signs in to an account they have already brings their game along (Merge), and a player who goes
// (deletes their account, or a guest nobody uses) leaves others' history as it was (Forget).
//
// Merge is a list of steps, each naming the references to a player it carries: a column that points to a player
// ("table.column") or one of the player's own (users.*). What it leaves with the guest, to go with them, is in
// mergeLeft, with why. A test (merge_test.go) holds the two against the schema: a table that points to players, or a
// player's column, that neither names fails it, so a new one can't be lost to every guest who signs in.

// mergeStep is a step of Merge: its SQL, where ?1 is the account and ?2 the guest.
type mergeStep struct {
	carries []string
	sql     string
}

var mergeSteps = []mergeStep{
	// One game of a day is ever a player's, and of a day both played the better is the day's (review 2026-12-10: a
	// guest's 6 of 10 gave way to the account's 3): finished over begun and left, then more right, then the nearer
	// number; even, the account's. An account's game that a guest's beats goes, the link it was shared by (shares) now
	// the guest's game's unless that has its own, and the guest's comes by the next step; every other game of the
	// guest's comes too, but one of a day the account keeps, which goes with the guest. Nothing in ink goes with either
	// (Merge: inkKept).
	{sql: `WITH w AS (` + accountWorse + `) UPDATE OR IGNORE shares
		SET run_id = (SELECT better FROM w WHERE worse = shares.run_id) WHERE run_id IN (SELECT worse FROM w)`},
	{sql: `DELETE FROM runs WHERE id IN (SELECT worse FROM (` + accountWorse + `))`},
	// So too a recall: one a day (recall.go), the account's if it has one that day, the guest's then going with them.
	{carries: []string{"runs.user_id"}, sql: `UPDATE runs SET user_id = ?1 WHERE user_id = ?2
		AND NOT (kind IN ('day', 'recall') AND EXISTS (SELECT 1 FROM runs m
			WHERE m.user_id = ?1 AND m.kind = runs.kind AND m.day = runs.day))`},
	// The guest's friends become the account's (the two aren't friends with themselves), as many as the account has
	// room for (MaxFriends: the guest, who goes, takes none of it), the latest first: a guest's game brought along can't
	// give it more friends than befriending could. What the guest was told of them comes along (a yes told isn't told
	// again).
	{carries: []string{"friends.user_id", "friends.friend_id"}, sql: `INSERT INTO friends (user_id, friend_id, since, asked, told)
		SELECT ?1, friend_id, since, asked, told FROM friends WHERE user_id = ?2 AND friend_id <> ?1
			AND friend_id NOT IN (SELECT friend_id FROM friends WHERE user_id = ?1)
		ORDER BY since DESC LIMIT max(0, ` + strconv.Itoa(MaxFriends) + ` - (SELECT count(*) FROM friends WHERE user_id = ?1
			AND friend_id <> ?2))`},
	{sql: `INSERT OR IGNORE INTO friends (user_id, friend_id, since, asked, told)
		SELECT user_id, ?1, since, asked, told FROM friends WHERE friend_id = ?2 AND user_id <> ?1
			AND user_id IN (SELECT friend_id FROM friends WHERE user_id = ?1)`},
	{sql: `DELETE FROM friends WHERE user_id = ?2 OR friend_id = ?2`},
	// The days the guest played on were the account's player's: the same person, so not a player who left.
	{carries: []string{"active_days.user_id"},
		sql: `INSERT OR IGNORE INTO active_days (user_id, day) SELECT ?1, day FROM active_days WHERE user_id = ?2`},
	{sql: `DELETE FROM active_days WHERE user_id = ?2`},
	// The guest's book is written again with the account's, from all their games now, and with whatever either had
	// in ink (Merge: rewriteFacts, inkKept).
	{carries: []string{"facts.user_id"}, sql: `DELETE FROM facts WHERE user_id IN (?1, ?2)`},
	// The guest's ranks are the account's, the higher of the two in each chapter (a rank never falls), told as the
	// higher was; then they're counted again from the book the two share now (Merge: rewriteBook: the ink too), and a
	// rank that rises by it is told with the next news.
	{carries: []string{"ranks.user_id"}, sql: `INSERT INTO ranks (user_id, chapter, level, ink, told)
		SELECT ?1, chapter, level, ink, told FROM ranks WHERE user_id = ?2 AND true
		ON CONFLICT (user_id, chapter) DO UPDATE SET level = max(ranks.level, excluded.level),
			told = max(ranks.told, excluded.told)`},
	// The guest's notifications come along, with what they chose of them (unless the account has chosen), the days
	// they were reminded on, and those on their way (but a day's reminder the account has one of). So does what they chose of mails, though a guest gets none.
	{carries: []string{"push_subs.user_id"}, sql: `UPDATE push_subs SET user_id = ?1 WHERE user_id = ?2`},
	{carries: []string{"push_prefs.user_id"}, sql: `INSERT OR IGNORE INTO push_prefs (user_id, kind, wanted)
		SELECT ?1, kind, wanted FROM push_prefs WHERE user_id = ?2`},
	{carries: []string{"push_reminded.user_id"}, sql: `UPDATE OR IGNORE push_reminded SET user_id = ?1 WHERE user_id = ?2`},
	{carries: []string{"push_queue.user_id"}, sql: `UPDATE push_queue SET user_id = ?1 WHERE user_id = ?2
		AND (day IS NULL OR day NOT IN (SELECT day FROM push_queue WHERE user_id = ?1 AND day IS NOT NULL))`},
	{carries: []string{"mail_prefs.user_id"}, sql: `INSERT OR IGNORE INTO mail_prefs (user_id, kind, wanted)
		SELECT ?1, kind, wanted FROM mail_prefs WHERE user_id = ?2`},
	{carries: []string{"streak_mails.user_id"}, sql: `UPDATE OR IGNORE streak_mails SET user_id = ?1 WHERE user_id = ?2`},
	{carries: []string{"day_mails.user_id"}, sql: `UPDATE OR IGNORE day_mails SET user_id = ?1 WHERE user_id = ?2`},
	// Friend requests: the guest's become the account's, but one to the account, by its id or its address: it would be
	// a request to itself.
	{sql: `DELETE FROM friend_requests WHERE from_id = ?2 AND to_email = (SELECT email FROM users WHERE id = ?1)`},
	{carries: []string{"friend_requests.from_id", "friend_requests.to_id"},
		sql: `UPDATE OR IGNORE friend_requests SET from_id = ?1 WHERE from_id = ?2 AND (to_id IS NULL OR to_id <> ?1)`},
	{sql: `UPDATE OR IGNORE friend_requests SET to_id = ?1 WHERE to_id = ?2 AND from_id <> ?1`},
	{sql: `DELETE FROM friend_requests WHERE from_id = ?2 OR to_id = ?2`},
	// The links the guest has asked by (AskSharer), still asked by: asking again by one takes no more of it.
	{carries: []string{"share_asks.from_id"}, sql: `UPDATE OR IGNORE share_asks SET from_id = ?1 WHERE from_id = ?2`},
	{sql: `DELETE FROM share_asks WHERE from_id = ?2`},
	// The Арена: the row with more matches is the player's (its опит, numbers and line), the other goes (a guest who
	// has only opened it has one, and none played: the account's, if it has one); every match comes
	// along, with the questions it served (arena_answers, by its match), still seen.
	{sql: `DELETE FROM arena_log WHERE user_id = CASE WHEN ` + guestArenaKept + ` THEN ?1 ELSE ?2 END`},
	{carries: []string{"arena_log.user_id"}, sql: `UPDATE arena_log SET user_id = ?1 WHERE user_id = ?2`},
	{sql: `DELETE FROM arena_players WHERE user_id = CASE WHEN ` + guestArenaKept + ` THEN ?1 ELSE ?2 END`},
	{carries: []string{"arena_players.user_id"}, sql: `UPDATE arena_players SET user_id = ?1 WHERE user_id = ?2`},
	{carries: []string{"arena_matches.user_id"}, sql: `UPDATE arena_matches SET user_id = ?1 WHERE user_id = ?2`},
	// Вечерта: the guest's seats, with what they answered, come along but on an evening the account was in the hall
	// too (one seat an evening: the account's stays), whose seat goes with the guest; what it met stays met, on the
	// account's seat (as met, never as its answers: the account's game is the account's).
	{sql: `INSERT OR IGNORE INTO evening_answers (seat_id, n, question_id, at)
		SELECT a.id, x.n, x.question_id, x.at FROM evening_seats g CROSS JOIN evening_answers x ON x.seat_id = g.id
		JOIN evening_seats a ON a.day = g.day AND a.user_id = ?1 WHERE g.user_id = ?2`},
	{carries: []string{"evening_seats.user_id"}, sql: `UPDATE OR IGNORE evening_seats SET user_id = ?1 WHERE user_id = ?2`},
	// The guest's groups become the account's, the account in each once, in it if either was (its friends with them
	// came by the friends' step); the groups the guest made, the account's.
	{carries: []string{"chat_group_members.user_id"}, sql: `INSERT INTO chat_group_members (group_id, user_id, joined,
			left_at)
		SELECT group_id, ?1, joined, left_at FROM chat_group_members WHERE user_id = ?2 AND true
		ON CONFLICT (group_id, user_id) DO UPDATE SET left_at = NULL WHERE excluded.left_at IS NULL`},
	{sql: `DELETE FROM chat_group_members WHERE user_id = ?2`},
	{carries: []string{"chat_groups.user_id"}, sql: `UPDATE chat_groups SET user_id = ?1 WHERE user_id = ?2`},
	// The questions the guest reported, still theirs.
	{carries: []string{"reports.user_id"}, sql: `UPDATE reports SET user_id = ?1 WHERE user_id = ?2`},
	// What the guest has been told of their streak, so that it isn't told twice.
	{carries: []string{"users.streak_told"},
		sql: `UPDATE users SET streak_told = CASE WHEN substr(g.streak_told, instr(g.streak_told, ':') + 1)
			> substr(users.streak_told, instr(users.streak_told, ':') + 1) THEN g.streak_told ELSE users.streak_told END
		FROM (SELECT streak_told FROM users WHERE id = ?2) g
		WHERE users.id = ?1`},
	// The player came in when the earlier of the two did, and was last seen when the later was; and last looked at
	// Приятели when the later of the two did (play.FriendsNews).
	{carries: []string{"users.created_at", "users.seen_at", "users.friends_seen_at"},
		sql: `UPDATE users SET created_at = min(users.created_at, g.created_at), seen_at = max(users.seen_at, g.seen_at),
			friends_seen_at = max(users.friends_seen_at, g.friends_seen_at)
		FROM (SELECT created_at, seen_at, friends_seen_at FROM users WHERE id = ?2) g WHERE users.id = ?1`},
}

// accountWorse is, in Merge's SQL, the account's games of the day (worse) that a guest's game of the same day beats
// (better): one finished and played as a person plays (not a script's, not a second play in one browser), against
// one begun and left, or with more right, or as many and the nearer number.
const accountWorse = `SELECT a.id AS worse, g.id AS better FROM runs a
	JOIN runs g ON g.user_id = ?2 AND g.kind = 'day' AND g.day = a.day
	WHERE a.user_id = ?1 AND a.kind = 'day' AND g.finished_at IS NOT NULL AND g.shadow = 0 AND NOT g.pencil
		AND (a.finished_at IS NULL OR g.rights > a.rights OR g.rights = a.rights AND g.closeness > a.closeness)`

// guestArenaKept is, in Merge's SQL, whether the guest's Арена is the one kept: they have one, with more matches than
// the account's, or the account has none.
const guestArenaKept = `EXISTS (SELECT 1 FROM arena_players g WHERE g.user_id = ?2
	AND g.games > coalesce((SELECT a.games FROM arena_players a WHERE a.user_id = ?1), -1))`

// mergeLeft are the references to a player that Merge leaves with the guest, to go with them, and why.
var mergeLeft = map[string]string{
	"users.id": "the account's",
	"users.name": "the account's, but where it's still the one drawn for it and the guest chose theirs: then the " +
		"guest's, with its tag (account.fold, once the guest is gone: a tag is one player's)",
	"users.tag":        "the account's (friends know it by it), or the guest's with its chosen name (account.fold)",
	"users.name_key":   "users.name's, which it goes with (account.fold)",
	"users.email":      "the account's (a guest has none)",
	"users.face":       "the account's: friends know it by it, and the guest's goes free with them",
	"users.admin":      "the account's (a guest is never one)",
	"sessions.user_id": "a guest's sessions end: the browser that signed in gets the account's (account.Verify)",
	"handoffs.user_id": "a link that moves the guest to another device: nothing to move once it's the account",
	"suspensions.user_id": "a suspended guest has no session to sign in from, so is never merged; the account's " +
		"own suspension is its own",
}

// Merge moves a guest's progress to the account they signed in to (account.Accounts.Merge), where it doesn't clash
// with the account's own (mergeSteps say what of it, and how), then writes its book again and counts its ranks from it
// (rewriteBook). The book is the two books together (review 2026-12-10: 93 facts in ink came out 90): a fact either
// had in ink stays in ink (inkKept), whichever game of a day both played is kept, and however the two players'
// meetings with its question fall in time; and a grade never falls (ranks).
func (g *Game) Merge(tx *sql.Tx, from, to int64) error {
	var ink string
	if err := tx.QueryRow(inkHad, to, from).Scan(&ink); err != nil {
		return err
	}
	for _, s := range mergeSteps {
		if _, err := tx.Exec(s.sql, to, from); err != nil {
			return err
		}
	}
	if err := rewriteFacts(tx, to); err != nil {
		return err
	}
	if _, err := tx.Exec(inkKept, to, ink); err != nil {
		return err
	}
	return countRanksIn(context.Background(), tx, tx, g.Bank(), to, g.Now())
}

// inkHad is, before guest ?2 is merged into account ?1, every fact either has in ink, as JSON: the question, when it
// was written, and the kind and day of the game that wrote it (that game may go in the merge: inkKept finds the
// account's of its kind and day).
const inkHad = `SELECT coalesce(json_group_array(json_array(f.question_id, f.at, r.kind, r.day)), '[]')
	FROM facts f LEFT JOIN runs r ON r.id = f.run_id WHERE f.user_id IN (?1, ?2) AND f.ink`

// inkKept writes in ink, in account ?1's book once it's written again from their games, every fact of inkHad (?2)
// that isn't in ink there already: the earlier of two, by the account's game of the kind and day that wrote it, and
// kept (facts.kept): the rule over the games together (a question the account met before the guest got it right)
// would say pencil, and every later rewrite of the book (rewriteFacts) leaves it as it is.
const inkKept = `INSERT INTO facts (user_id, question_id, ink, at, run_id, kept)
	SELECT ?1, x.value ->> 0, 1, min(x.value ->> 1), (SELECT k.id FROM runs k
		WHERE k.user_id = ?1 AND k.kind = x.value ->> 2 AND k.day = x.value ->> 3), 1
	FROM json_each(?2) x WHERE true GROUP BY x.value ->> 0
	ON CONFLICT (user_id, question_id) DO UPDATE SET ink = 1, at = excluded.at, run_id = excluded.run_id, kept = 1
		WHERE NOT facts.ink`

// GoneName is how a player who's gone (deleted, or a guest cleared) shows in others' history.
const GoneName = "Изтрит играч"

// Forget keeps others' history of a player who goes (account.Accounts.Forget: in the transaction that deletes them,
// before), as it was without them; what was theirs alone, or nobody's once they're gone, goes.
//
//   - Friend requests to their address go.
//   - The days they played on (active_days, which has no reference to users: the retention counts keep a player who
//     went, or those who never came back would drop out and make them look better) are kept as a tombstone, the id
//     made negative: counted still, nobody's. An id is never a player's again (users' AUTOINCREMENT), so a newcomer
//     never starts with someone else's days. Only the days that count for /admin (personDay, retention.go) are kept:
//     once the player's games are gone, nothing could tell the others apart.
func Forget(tx *sql.Tx, id int64) error {
	if err := forgetDaysUncounted(tx, id); err != nil {
		return err
	}
	for _, q := range []string{
		`DELETE FROM friend_requests WHERE to_email = (SELECT email FROM users WHERE id = ?1)`,
		`UPDATE OR REPLACE active_days SET user_id = -user_id WHERE user_id = ?1`,
	} {
		if _, err := tx.Exec(q, id); err != nil {
			return err
		}
	}
	return nil
}

// forgetDaysUncounted lets go of a player's days that /admin doesn't count (personDay): while their games are there to
// tell.
func forgetDaysUncounted(tx *sql.Tx, id int64) error {
	var first, last sql.NullString
	if err := tx.QueryRow(`SELECT min(day), max(day) FROM active_days WHERE user_id = ?`, id).Scan(&first, &last); err != nil ||
		!first.Valid {
		return err
	}
	_, err := tx.Exec(`WITH `+boundsCTE+` DELETE FROM active_days WHERE user_id = ?2 AND day NOT IN (
		SELECT a.day FROM b JOIN active_days a ON a.day = b.day WHERE a.user_id = ?2 AND `+personDay+`)`,
		dayBoundsJSON(first.String, last.String), id)
	return err
}
