package play

import (
	"database/sql"
	"encoding/json"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
)

// Every reference to a player in the schema (a column that points to users, a column named for one without the
// reference, and every one of users' own) is carried by a step of Merge or left with the guest on purpose
// (mergeLeft): a new table or column can't be lost, unseen, to every guest who signs in.
func TestMergeCoversTheSchema(t *testing.T) {
	w := setup(t)
	rows, err := w.db.Read.Query(`
		SELECT m.name || '.' || f."from" FROM sqlite_schema m, pragma_foreign_key_list(m.name) f
			WHERE m.type = 'table' AND f."table" = 'users'
		UNION SELECT m.name || '.' || c.name FROM sqlite_schema m, pragma_table_info(m.name) c
			WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND (m.name = 'users'
				OR c.name IN ('user_id', 'player_id') OR c.name LIKE '%\_user\_id' ESCAPE '\')`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	refs := map[string]bool{}
	for rows.Next() {
		var ref string
		if err := rows.Scan(&ref); err != nil {
			t.Fatal(err)
		}
		refs[ref] = true
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	named := map[string]string{}
	for _, s := range mergeSteps {
		for _, ref := range s.carries {
			if named[ref] != "" {
				t.Errorf("%s carried twice", ref)
			}
			named[ref] = "carried"
		}
	}
	for ref := range mergeLeft {
		if named[ref] != "" {
			t.Errorf("%s both carried and left", ref)
		}
		named[ref] = "left"
	}
	for ref := range refs {
		if named[ref] == "" {
			t.Errorf("%s refers to a player: Merge must carry it from a guest to the account (a step in mergeSteps "+
				"naming it), or say why it's left to go with the guest (mergeLeft)", ref)
		}
	}
	for ref := range named {
		if !refs[ref] {
			t.Errorf("%s, named in Merge, isn't in the schema", ref)
		}
	}
}

// What else of a guest comes to the account: the questions they reported, their notifications on the way, their look
// and what they've been told, and when they came.
func TestMergeCarriesTheRest(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	guest, owner, yes := w.user(), w.user(), w.user()
	// The guest asked a friend, who said yes, and has been told of it.
	w.befriend(guest, yes)
	if err := w.g.ToldAccepted(ctx, guest, yes); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		`UPDATE users SET face = 7, streak_told = 'forgiven:2026-11-12',
			created_at = 5, seen_at = 900, friends_seen_at = 700 WHERE id = ?2`,
		`UPDATE users SET face = 3, streak_told = 'ended:2026-11-01', created_at = 10,
			seen_at = 100, friends_seen_at = 50 WHERE id = ?1`,
		`INSERT INTO reports (question_id, user_id, text, at) VALUES ('his-001', ?2, 'Грешен отговор', 1)`,
		`INSERT INTO push_reminded (user_id, day, at) VALUES (?2, '2026-11-11', 1), (?1, '2026-11-11', 2), (?2, '2026-11-10', 3)`,
		`INSERT INTO push_queue (user_id, kind, message, day, next_at, until) VALUES
			(?2, 'day', '{}', '2026-11-12', 1, 9), (?1, 'day', '{}', '2026-11-12', 1, 9), (?2, 'friends', '{}', NULL, 1, 9)`,
	} {
		if _, err := w.db.Write.Exec(q, owner, guest); err != nil {
			t.Fatal(q, err)
		}
	}
	if err := w.db.Tx(ctx, func(tx *sql.Tx) error { return w.g.Merge(tx, guest, owner) }); err != nil {
		t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`DELETE FROM users WHERE id = ?`, guest); err != nil {
		t.Fatal(err)
	}

	var reports, reminded, queued int
	var face int
	var streak string
	var created, seen, looked int
	if err := w.db.Read.QueryRow(`SELECT
		(SELECT count(*) FROM reports WHERE user_id = ?1), (SELECT count(*) FROM push_reminded WHERE user_id = ?1),
		(SELECT count(*) FROM push_queue WHERE user_id = ?1),
		face, streak_told, created_at, seen_at, friends_seen_at FROM users WHERE id = ?1`, owner).
		Scan(&reports, &reminded, &queued, &face, &streak, &created, &seen, &looked); err != nil {
		t.Fatal(err)
	}
	if reports != 1 || reminded != 2 || queued != 2 {
		t.Fatalf("%d reports, reminded on %d days, %d pushes on the way", reports, reminded, queued)
	}
	if face != 3 || streak != "forgiven:2026-11-12" {
		t.Fatalf("the face, the account's, and told: %d, %q", face, streak)
	}
	if created != 5 || seen != 900 || looked != 700 {
		t.Fatalf("came at %d, seen %d, looked at Приятели %d", created, seen, looked)
	}
	if a, err := w.g.AcceptedOf(ctx, owner); err != nil || a != nil {
		t.Fatalf("a yes told to the guest, told again: %+v (%v)", a, err)
	}
	if n := w.count(`SELECT count(*) FROM friends WHERE user_id = ?1 AND friend_id = ?2`, owner, yes); n != 1 {
		t.Fatalf("the guest's friend isn't the account's: %d", n)
	}
}

// A player who deletes their account takes what's theirs, and nothing of others': their name and address stay
// nowhere, and their friends keep their own games.
func TestForgetKeepsOthersHistory(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cy := w.user(), w.user(), w.user()
	const name, email = "Боян Неповторимия", "boyan@example.bg"
	if _, err := w.db.Write.Exec(`UPDATE users SET name = ?, email = ? WHERE id = ?`, name, email, bo); err != nil {
		t.Fatal(err)
	}
	accounts := &account.Accounts{DB: w.db, Forget: []func(*sql.Tx, int64) error{Forget}}

	// Ana and Bo are friends, and both played the day; Cy asked Bo to be friends by his address; a mail to him is on
	// its way.
	w.befriend(ana, bo)
	w.dayGame(ana, nil)
	w.dayGame(bo, nil)
	if _, err := w.g.Request(ctx, cy, email, true); err != nil {
		t.Fatal(err)
	}
	if _, err := w.db.Write.Exec(`INSERT INTO outbox (message, next_at, created_at) VALUES (?, 1, 1)`,
		`{"to":"`+email+`","subject":"Серия","text":"Здравей"}`); err != nil {
		t.Fatal(err)
	}

	if err := accounts.Delete(ctx, bo); err != nil {
		t.Fatal(err)
	}
	// Nothing anywhere has his name or address.
	for _, s := range []string{name, email} {
		if where := holding(t, w, s); len(where) > 0 {
			t.Errorf("%q is still in %v", s, where)
		}
	}
	if friends, err := w.g.FriendsOf(ctx, ana); err != nil || len(friends) != 0 {
		t.Fatalf("Ana's friends after Bo went: %+v %v", friends, err)
	}
	if n := w.count(`SELECT count(*) FROM runs WHERE user_id = ? AND finished_at IS NOT NULL`, ana); n != 1 {
		t.Fatalf("Ana's games after Bo went: %d", n)
	}
}

// holding are the table.column where some row holds s.
func holding(t *testing.T, w *world, s string) []string {
	t.Helper()
	rows, err := w.db.Read.Query(`SELECT m.name, c.name FROM sqlite_schema m, pragma_table_info(m.name) c
		WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'`)
	if err != nil {
		t.Fatal(err)
	}
	var cols [][2]string
	for rows.Next() {
		var c [2]string
		if err := rows.Scan(&c[0], &c[1]); err != nil {
			t.Fatal(err)
		}
		cols = append(cols, c)
	}
	rows.Close()
	var where []string
	for _, c := range cols {
		var n int
		if err := w.db.Read.QueryRow(`SELECT count(*) FROM "`+c[0]+`" WHERE instr(CAST("`+c[1]+`" AS TEXT), ?) > 0`, s).
			Scan(&n); err != nil {
			t.Fatal(err)
		}
		if n > 0 {
			where = append(where, c[0]+"."+c[1])
		}
	}
	return where
}

// fold folds a guest into an account as signing in does: Merge, then the guest goes.
func (w *world) fold(guest, owner int64) {
	w.t.Helper()
	err := w.db.Tx(w.t.Context(), func(tx *sql.Tx) error {
		if err := w.g.Merge(tx, guest, owner); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM users WHERE id = ?`, guest)
		return err
	})
	if err != nil {
		w.t.Fatal(err)
	}
}

// since makes a player one who came d before now.
func (w *world) since(user int64, d time.Duration) {
	w.t.Helper()
	if _, err := w.db.Write.Exec(`UPDATE users SET created_at = ? WHERE id = ?`, w.clock.now().Add(-d).UnixMilli(), user); err != nil {
		w.t.Fatal(err)
	}
}

// A guest's day brought to an account that was there already is the account's day like any other: its streak, its
// place on the day's board, and its friends see it there (audit 2026-11-24, C-25: it was a shadow, hidden from them).
// The account has the day: no other guest's comes after it, nor a game of its own.
func TestMergeBringsAGuestsDay(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	day := w.g.Today()
	owner, scout, best, rival := w.user(), w.user(), w.user(), w.user()
	w.since(owner, 30*24*time.Hour)
	w.dayGame(scout, nil, repeat(w.wrong, Length)...)
	run := w.dayGame(best, nil)
	w.dayGame(rival, nil, repeat(w.wrong, Length)...)
	w.fold(best, owner)
	if w.shadow(run) != 0 {
		t.Fatalf("the guest's day brought to the account: shadow %d", w.shadow(run))
	}
	if b, err := w.g.BoardOf(ctx, day, rival); err != nil || b.Players != 3 {
		t.Fatalf("the board as another sees it: %+v %v", b, err)
	}
	w.befriend(rival, owner)
	if f, err := w.g.FriendsBoard(ctx, day, rival); err != nil || len(f) != 2 {
		t.Fatalf("the day among the account's friend: %+v %v", f, err)
	}
	if b, err := w.g.BoardOf(ctx, day, owner); err != nil || b.Place != 1 {
		t.Fatalf("the board as the account sees it: %+v %v", b, err)
	}
	if s, err := w.g.Streak(ctx, owner); err != nil || s != 1 {
		t.Fatalf("the account's streak: %d %v", s, err)
	}
	// A worse game of a day the account has: the account's stays.
	w.fold(scout, owner)
	if n := w.count(`SELECT count(*) FROM runs WHERE user_id = ? AND kind = 'day' AND day = ?`, owner, day); n != 1 {
		t.Fatalf("the account has %d games of the day", n)
	}
	if s, err := w.g.StartDay(ctx, owner); err != nil || s.ID != run || !s.Done {
		t.Fatalf("the account's day after: %+v %v", s, err)
	}
}

// A day the account began and left, that the guest played through, is the guest's game: the finished one is the day's,
// as everywhere else (audit 2026-11-24, A25b-1). Kept the other way, the merge deleted a day the person played, and
// with it their streak.
func TestMergeKeepsTheFinishedDay(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	owner, guest := w.user(), w.user()
	w.since(owner, 30*24*time.Hour)
	w.daysPlayed(owner, 4, 3, 1)
	twoBack := DayShift(w.g.Today(), -2)
	left := func(day string) {
		if _, err := w.db.Write.Exec(`INSERT INTO runs (user_id, kind, day, questions, at, started_at)
			VALUES (?, 'day', ?, '[{"id":""}]', 1, ?)`, owner, day, w.clock.now().UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	left(twoBack)
	st, err := w.g.StartDay(ctx, owner)
	if err != nil {
		t.Fatal(err)
	}
	w.play(owner, st.ID, w.right, w.right)
	w.dayPlayed(guest, twoBack, 7)
	today := w.dayGame(guest, nil)
	w.fold(guest, owner)
	if s, err := w.g.StartDay(ctx, owner); err != nil || s.ID != today || !s.Done {
		t.Fatalf("the account's day after: %+v %v", s, err)
	}
	if n := w.count(`SELECT count(*) FROM runs WHERE user_id = ? AND kind = 'day' AND day = ? AND finished_at IS NOT NULL`,
		owner, twoBack); n != 1 {
		t.Fatalf("the day two back: %d finished games", n)
	}
	if s, err := w.g.Streak(ctx, owner); err != nil || s != 5 {
		t.Fatalf("the account's streak: %d %v", s, err)
	}
}

// Two books brought together are both books (review 2026-12-10: a guest with 93 facts in ink signed in to a profile
// that had played their last two days too, and came out with 90, the day's 6 of 10 given way to the profile's 3): every
// fact in ink in either stays in ink, the better game of a day both played is the day's (its link shared with it), and
// a grade never falls.
func TestMergeKeepsBothBooks(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	owner, guest := w.user(), w.user()
	w.since(owner, 30*24*time.Hour)
	// The two play the same two days apart: the account three right, the guest six others.
	some := func(right func(int) bool) []func(int64, int) json.RawMessage {
		out := make([]func(int64, int) json.RawMessage, Length)
		for n := range out {
			out[n] = w.wrong
			if right(n) {
				out[n] = w.right
			}
		}
		return out
	}
	three := some(func(n int) bool { return n < 3 })
	six := some(func(n int) bool { return n >= 4 })
	var ownRuns, guestRuns []int64
	for range 2 {
		ownRuns = append(ownRuns, w.dayGame(owner, nil, three...))
		guestRuns = append(guestRuns, w.dayGame(guest, nil, six...))
		w.wait(24 * time.Hour)
	}
	w.dayGame(guest, nil, six...) // a day the account didn't play
	sent, err := w.g.Share(ctx, owner, ownRuns[1])
	if err != nil {
		t.Fatal(err)
	}
	ownBook, guestBook := w.book(owner), w.book(guest)
	ranks := map[string]int{}
	for _, r := range append(w.mustRanks(owner), w.mustRanks(guest)...) {
		ranks[r.Chapter] = max(ranks[r.Chapter], r.Level)
	}
	w.fold(guest, owner)

	book := w.book(owner)
	inked := 0
	for _, before := range []map[string]bool{ownBook, guestBook} {
		for id, ink := range before {
			if ink && !book[id] {
				t.Errorf("%s: in ink before the merge, %v after", id, book[id])
			}
			if ink {
				inked++
			}
		}
	}
	if n := w.count(`SELECT count(*) FROM facts WHERE user_id = ? AND ink`, owner); n < 24 || inked != 6+18 {
		t.Fatalf("%d facts in ink after, %d in the two books before", n, inked)
	}
	for _, r := range w.mustRanks(owner) {
		if r.Level < ranks[r.Chapter] {
			t.Errorf("%s: grade %d, %d before", r.Chapter, r.Level, ranks[r.Chapter])
		}
	}
	for i, id := range guestRuns {
		if n := w.count(`SELECT count(*) FROM runs WHERE id = ? AND user_id = ?`, id, owner); n != 1 {
			t.Errorf("day %d: the guest's 6 of 10 isn't the day's", i+1)
		}
		if n := w.count(`SELECT count(*) FROM runs WHERE id = ?`, ownRuns[i]); n != 0 {
			t.Errorf("day %d: the account's 3 of 10 is still there", i+1)
		}
	}
	if n := w.count(`SELECT count(*) FROM runs WHERE user_id = ? AND kind = 'day'`, owner); n != 3 {
		t.Fatalf("%d days, not 3", n)
	}
	if sh, err := w.g.Shared(ctx, sent.Issue, sent.Code); err != nil || sh.Owner != owner {
		t.Fatalf("the account's link of the day: %+v %v", sh, err)
	}
	if n := w.count(`SELECT count(*) FROM facts WHERE user_id = ? AND ink AND run_id IS NULL`, owner); n != 0 {
		t.Fatalf("%d facts in ink by no game", n)
	}
}

// A guest's friends come to the account only as far as it has room (MaxFriends), the latest first, both ways.
func TestMergeFriendsWithinMax(t *testing.T) {
	w := setup(t)
	owner, guest := w.user(), w.user()
	befriend := func(a, b int64, since int) {
		if _, err := w.db.Write.Exec(`INSERT INTO friends (user_id, friend_id, since) VALUES (?1, ?2, ?3), (?2, ?1, ?3)`,
			a, b, since); err != nil {
			t.Fatal(err)
		}
	}
	for i := range MaxFriends - 2 {
		befriend(owner, w.user(), i)
	}
	both := w.user()
	befriend(owner, both, 0)
	befriend(guest, both, 0)
	old, newer, newest := w.user(), w.user(), w.user()
	befriend(guest, old, 1)
	befriend(guest, newer, 2)
	befriend(guest, newest, 3)
	w.fold(guest, owner)
	friends := func(a, b int64) bool {
		return w.count(`SELECT count(*) FROM friends WHERE user_id = ? AND friend_id = ?`, a, b) == 1
	}
	if n := w.count(`SELECT count(*) FROM friends WHERE user_id = ?`, owner); n != MaxFriends {
		t.Fatalf("the account has %d friends", n)
	}
	if !friends(owner, newest) || !friends(newest, owner) || friends(owner, newer) || friends(newer, owner) ||
		friends(owner, old) || !friends(owner, both) || !friends(both, owner) {
		t.Fatal("the friends the guest brought")
	}
}

// The account's room for the guest's friends doesn't count the guest itself, who goes (audit 2026-11-24, A25b-4): an
// account a friend short of MaxFriends but for the guest takes two of the guest's.
func TestMergeFriendsRoomLeavesTheGuestOut(t *testing.T) {
	w := setup(t)
	owner, guest := w.user(), w.user()
	befriend := func(a, b int64) {
		if _, err := w.db.Write.Exec(`INSERT INTO friends (user_id, friend_id, since) VALUES (?1, ?2, 0), (?2, ?1, 0)`,
			a, b); err != nil {
			t.Fatal(err)
		}
	}
	for range MaxFriends - 2 {
		befriend(owner, w.user())
	}
	befriend(owner, guest)
	befriend(guest, w.user())
	befriend(guest, w.user())
	w.fold(guest, owner)
	if n := w.count(`SELECT count(*) FROM friends WHERE user_id = ?`, owner); n != MaxFriends {
		t.Fatalf("the account has %d friends, room for %d", n, MaxFriends)
	}
}

// A request the guest sent to the account's own address isn't the account's: it would be one to itself (audit
// 2026-11-24, A25b-3). The guest's others are.
func TestMergeDropsARequestToOneself(t *testing.T) {
	w := setup(t)
	owner, guest := w.user(), w.user()
	for _, q := range []string{
		`UPDATE users SET email = 'me@example.org' WHERE id = ?1`,
		`INSERT INTO friend_requests (from_id, to_email, at) VALUES (?2, 'me@example.org', 1), (?2, 'you@example.org', 1)`,
	} {
		if _, err := w.db.Write.Exec(q, owner, guest); err != nil {
			t.Fatal(q, err)
		}
	}
	w.fold(guest, owner)
	if n := w.count(`SELECT count(*) FROM friend_requests WHERE from_id = ? AND to_email = 'me@example.org'`, owner); n != 0 {
		t.Fatalf("the account asks itself: %d", n)
	}
	if n := w.count(`SELECT count(*) FROM friend_requests WHERE from_id = ? AND to_email = 'you@example.org'`, owner); n != 1 {
		t.Fatalf("the guest's other request: %d", n)
	}
}

// The days a player who goes played on are kept for the retention counts, as nobody's: a tombstone (review
// 2026-11-18, S15).
func TestForgetLeavesTheDaysAsNobodys(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	accounts := &account.Accounts{DB: w.db, Forget: []func(*sql.Tx, int64) error{Forget}}
	gone := w.user()
	w.playDay(gone)
	// A day played only at a script's speed doesn't count (D1): once the games are gone, nothing could tell it, so it
	// goes with them.
	w.stored(gone, "chapter", "2026-11-10", true, true)
	if err := accounts.Delete(ctx, gone); err != nil {
		t.Fatal(err)
	}
	if n := w.count(`SELECT count(*) FROM active_days WHERE user_id = ?`, gone); n != 0 {
		t.Fatalf("%d days still the player's", n)
	}
	if n := w.count(`SELECT count(*) FROM active_days WHERE user_id = ?`, -gone); n != 1 {
		t.Fatalf("%d days kept as nobody's", n)
	}
	if a, err := w.g.Activity(ctx, w.g.Today()); err != nil || playedOn(a, w.g.Today()) != 1 {
		t.Fatalf("played today: %v", err)
	}
}

// Every column named for a player is a reference to users (what's theirs goes with them, by the schema, or is kept
// without them), or is listed here with why not: an id kept without one could become someone else's.
func TestPlayerColumnsRefer(t *testing.T) {
	unlinked := map[string]string{
		"active_days.user_id": "kept after a player goes, for the retention counts, as a tombstone (Forget)",
	}
	w := setup(t)
	rows, err := w.db.Read.Query(`SELECT m.name || '.' || c.name FROM sqlite_schema m, pragma_table_info(m.name) c
		WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'
			AND (c.name IN ('user_id', 'player_id') OR c.name LIKE '%\_user\_id' ESCAPE '\')
			AND NOT EXISTS (SELECT 1 FROM pragma_foreign_key_list(m.name) f WHERE f."from" = c.name AND f."table" = 'users')`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	seen := map[string]bool{}
	for rows.Next() {
		var col string
		if err := rows.Scan(&col); err != nil {
			t.Fatal(err)
		}
		seen[col] = true
		if unlinked[col] == "" {
			t.Errorf("%s names a player without a reference to users: make it one (REFERENCES users (id)), or list "+
				"it here with why not, and see that Forget leaves nothing of the player's there", col)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	for col := range unlinked {
		if !seen[col] {
			t.Errorf("%s, listed without a reference, has one or is gone", col)
		}
	}
}
