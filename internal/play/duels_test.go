package play

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/bank"
	"github.com/almanac-bg/almanac/internal/store"
)

// heard keeps the duels' news the game hands its teller (Game.DuelNews).
type heard struct {
	mu   sync.Mutex
	news []DuelNews
}

func (h *heard) listen(g *Game) {
	g.DuelNews = func(_ context.Context, n DuelNews) {
		h.mu.Lock()
		defer h.mu.Unlock()
		h.news = append(h.news, n)
	}
}

func (h *heard) take() []DuelNews {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := h.news
	h.news = nil
	return out
}

// playSide plays a player's side of a duel (PlayDuel), with these answers; it says their run.
func (w *world) playSide(user, duelID int64, answers []func(int64, int) json.RawMessage) int64 {
	w.t.Helper()
	run, err := w.g.PlayDuel(w.t.Context(), user, duelID)
	if err != nil {
		w.t.Fatalf("playing duel %d: %v", duelID, err)
	}
	if len(answers) > 0 {
		w.play(user, run, answers...)
	}
	return run
}

// duel is a duel a sends their friend b (made friends first, if they aren't), both sides played: a's answers, then
// b's. It says the duel.
func (w *world) duel(a, b int64, as, bs []func(int64, int) json.RawMessage) int64 {
	w.t.Helper()
	ctx := w.t.Context()
	if _, err := w.g.Friend(ctx, a, b); errors.Is(err, ErrNotFriends) {
		w.befriend(a, b)
	}
	id, err := w.g.DuelFriend(ctx, a, b)
	if err != nil {
		w.t.Fatalf("a duel: %v", err)
	}
	w.playSide(a, id, as)
	w.playSide(b, id, bs)
	return id
}

// A duel with a friend: the player plays first, and only then is it sent, the friend told; the friend plays the same
// ten, as the first was shown them, and the one who plays second sees both; the first is told the result. Each sees
// it from their side, with their record; a rematch is a new duel the other way round.
func TestFriendDuel(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	var h heard
	h.listen(w.g)
	ana, bo, cy := w.user(), w.user(), w.user()
	if _, err := w.g.DuelFriend(ctx, ana, bo); !errors.Is(err, ErrNotFriends) {
		t.Fatalf("a duel with someone not a friend: %v", err)
	}
	w.befriend(ana, bo)
	id, err := w.g.DuelFriend(ctx, ana, bo)
	if err != nil {
		t.Fatal(err)
	}

	// Not played by Ana yet: hers to play once its first question has shown, nothing of it Bo's.
	w.show(ana, w.playSide(ana, id, nil))
	if d, _ := w.g.DuelsOf(ctx, ana); len(d.Yours) != 1 || d.Yours[0].ID != id || !d.Yours[0].First || !d.Yours[0].Resume {
		t.Fatalf("Ana's duels before she played: %+v", d)
	}
	if d, _ := w.g.DuelsOf(ctx, bo); len(d.Yours)+len(d.Theirs)+len(d.Played) != 0 {
		t.Fatalf("Bo sees a duel not sent yet: %+v", d)
	}
	if _, err := w.g.PlayDuel(ctx, bo, id); !errors.Is(err, ErrNoDuel) {
		t.Fatalf("Bo plays a duel not sent yet: %v", err)
	}
	// Started again before she played it: the same duel, gone on with.
	if again, err := w.g.DuelFriend(ctx, ana, bo); err != nil || again != id {
		t.Fatalf("started again: %d %v, want %d", again, err, id)
	}

	aRun := w.playSide(ana, id, repeat(w.right, Length))
	if n := h.take(); len(n) != 1 || n[0] != (DuelNews{DuelID: id, From: ana, To: bo}) {
		t.Fatalf("Bo isn't told: %+v", n)
	}
	if d, _ := w.g.DuelsOf(ctx, ana); len(d.Theirs) != 1 || d.Theirs[0].State != DuelTheirs || len(d.Yours) != 0 {
		t.Fatalf("Ana's duels once sent: %+v", d)
	}
	db, _ := w.g.DuelsOf(ctx, bo)
	if len(db.Yours) != 1 || db.Yours[0].Until != store.Ms(w.clock.now().Add(DuelFor)) || db.Yours[0].Opponent.Points != 0 ||
		db.Yours[0].First || db.Yours[0].Resume {
		t.Fatalf("Bo's duels once sent: %+v", db)
	}
	if news, _ := w.g.FriendsNews(ctx, bo); !news {
		t.Fatal("no news for Bo of the duel sent him")
	}
	// Bo's turn: nothing of how Ana's answers went before he plays them (they come with his run, as far as he goes).
	d, err := w.g.DuelOf(ctx, bo, id)
	if err != nil || d.State != DuelYours || len(d.Opponent.Marks) != 0 || d.Opponent.Points != 0 || len(d.You.Marks) != 0 {
		t.Fatalf("Bo's turn: %+v %v", d, err)
	}

	// Bo plays the same ten, as Ana was shown them.
	bRun := w.playSide(bo, id, repeat(w.wrong, Length))
	if !slices.Equal(w.picks(aRun), w.picks(bRun)) {
		t.Fatalf("not the same ten: %+v / %+v", w.picks(aRun), w.picks(bRun))
	}
	if n := h.take(); len(n) != 1 || n[0] != (DuelNews{DuelID: id, From: bo, To: ana, Played: true}) {
		t.Fatalf("Ana isn't told the result: %+v", n)
	}
	if news, _ := w.g.FriendsNews(ctx, bo); news {
		t.Fatal("news for Bo of the duel he began and played himself")
	}
	if news, _ := w.g.FriendsNews(ctx, ana); !news {
		t.Fatal("no news for Ana of her duel's result")
	}
	d, err = w.g.DuelOf(ctx, ana, id)
	if err != nil || d.State != DuelWon || d.Record == nil ||
		*d.Record != (Record{Won: 1}) || len(d.Opponent.Marks) != Length || d.You.Points != Length*bank.MaxPoints {
		t.Fatalf("Ana's result: %+v %v", d, err)
	}
	if db, _ = w.g.DuelsOf(ctx, bo); len(db.Played) != 1 || db.Played[0].State != DuelLost ||
		db.Played[0].Record == nil || *db.Played[0].Record != (Record{Lost: 1}) {
		t.Fatalf("Bo's played: %+v", db)
	}
	// The list has a played duel whole, as its card shows it (there's no other page of it): how each question went for
	// the two.
	if p := db.Played[0]; len(p.You.Marks) != Length || len(p.Opponent.Marks) != Length || p.You.Marks[0].Right ||
		!p.Opponent.Marks[0].Right || p.RunID == 0 {
		t.Fatalf("Bo's played duel, as its card has it: %+v (%+v / %+v)", p, p.You, p.Opponent)
	}
	if _, err := w.g.PlayDuel(ctx, bo, id); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("played again: %v", err)
	}
	if _, err := w.g.DuelOf(ctx, cy, id); !errors.Is(err, ErrNoDuel) {
		t.Fatalf("Cy saw their duel: %v", err)
	}
	// A rematch: Bo sends one back, and wins it; the record has both.
	w.wait(time.Minute)
	re, err := w.g.DuelFriend(ctx, bo, ana)
	if err != nil || re == id {
		t.Fatalf("a rematch: %d %v", re, err)
	}
	w.playSide(bo, re, repeat(w.right, Length))
	w.playSide(ana, re, repeat(w.wrong, Length))
	if d, _ := w.g.DuelOf(ctx, ana, re); d.State != DuelLost || *d.Record != (Record{Won: 1, Lost: 1}) {
		t.Fatalf("the rematch: %+v", d)
	}
	if list, _ := w.g.FriendsOf(ctx, ana); len(list) != 1 || list[0].Won != 1 || list[0].Lost != 1 {
		t.Fatalf("Ana's friends: %+v", list)
	}
	// A duel's questions are gone over on any day, by each side its own game (Review), never by anyone else; a
	// chapter's game, played the same day, only on its day.
	chapter, err := w.g.StartChapter(ctx, ana, "history")
	if err != nil {
		t.Fatal(err)
	}
	w.play(ana, chapter.ID, repeat(w.right, len(w.picks(chapter.ID)))...)
	w.wait(48 * time.Hour)
	d, _ = w.g.DuelOf(ctx, ana, re)
	if r, err := w.g.Review(ctx, ana, d.RunID); err != nil || len(r) != Length || r[0].Right {
		t.Fatalf("a duel's questions two days later: %d, %v", len(r), err)
	}
	// A question whose kind or deal changed under an answer already given (a choice made a match again; an order of
	// three, dealt four now) can't show that answer: the review passes over it, and shows the rest.
	if _, err := w.db.Write.Exec(`UPDATE answers SET shown = '{"order":[2,0,1]}' WHERE run_id = ? AND n = 0`,
		d.RunID); err != nil {
		t.Fatal(err)
	}
	if r, err := w.g.Review(ctx, ana, d.RunID); err != nil || len(r) != Length-1 || r[0].N != 1 {
		t.Fatalf("a duel's review with an answer its question can't take: %d, %v", len(r), err)
	}
	if _, err := w.g.Review(ctx, cy, d.RunID); !errors.Is(err, ErrNoRun) {
		t.Fatalf("Cy went over Ana's game: %v", err)
	}
	if _, err := w.g.Review(ctx, ana, chapter.ID); !errors.Is(err, ErrReviewOver) {
		t.Fatalf("a chapter's game two days later: %v", err)
	}
}

// A player has DuelsToOne duels open with one friend at most, and starts DuelsADay a day.
func TestDuelLimits(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cy := w.user(), w.user(), w.user()
	w.befriend(ana, bo)
	w.befriend(ana, cy)
	var ids []int64
	for range DuelsToOne {
		id, err := w.g.DuelFriend(ctx, ana, bo)
		if err != nil {
			t.Fatal(err)
		}
		w.playSide(ana, id, repeat(w.right, Length))
		ids = append(ids, id)
	}
	if _, err := w.g.DuelFriend(ctx, ana, bo); !errors.Is(err, ErrDuelsToOne) {
		t.Fatalf("one more with Bo: %v", err)
	}
	// Her list says so: no new duel with Bo until he plays one.
	full := func(who, friend int64) bool {
		list, err := w.g.FriendsOf(ctx, who)
		if err != nil {
			t.Fatal(err)
		}
		i := slices.IndexFunc(list, func(f Friend) bool { return f.ID == friend })
		return i >= 0 && list[i].Full
	}
	if !full(ana, bo) || full(ana, cy) || full(bo, ana) {
		t.Fatalf("full: Ana to Bo %v, to Cy %v; Bo to Ana %v", full(ana, bo), full(ana, cy), full(bo, ana))
	}
	// Bo sending Ana one is his: the other way round has its own.
	if _, err := w.g.DuelFriend(ctx, bo, ana); err != nil {
		t.Fatalf("Bo to Ana: %v", err)
	}
	// One played back, there's room for another.
	w.playSide(bo, ids[0], repeat(w.wrong, Length))
	if full(ana, bo) {
		t.Fatal("full after Bo played one")
	}
	if _, err := w.g.DuelFriend(ctx, ana, bo); err != nil {
		t.Fatalf("after Bo played one: %v", err)
	}

	// The day's: counted by the duels started today, whatever came of them.
	now := store.Ms(w.clock.now())
	for range DuelsADay {
		if _, err := w.db.Write.Exec(`INSERT INTO duels (a_id, b_id, created_at, expires_at, ended_at, outcome)
			VALUES (?, ?, ?, ?, ?, 'expired')`, ana, cy, now, now, now); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := w.g.DuelFriend(ctx, ana, cy); !errors.Is(err, ErrDuelsADay) {
		t.Fatalf("past the day's: %v", err)
	}
	w.wait(24 * time.Hour)
	if _, err := w.g.DuelFriend(ctx, ana, cy); err != nil {
		t.Fatalf("the next day: %v", err)
	}
}

// A friend has DuelFor from when a duel is sent: past it, one they never started lapses (and says who didn't play);
// one they left half-way counts as it stood. One whose first side was never finished goes, as if never started.
func TestDuelLapses(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	settle := func() {
		t.Helper()
		if err := w.g.SettleDue(ctx); err != nil {
			t.Fatal(err)
		}
		w.g.AftersDone(ctx)
	}

	// Sent two days after it was started: the friend's time runs from then.
	lapses, _ := w.g.DuelFriend(ctx, ana, bo)
	w.wait(2 * 24 * time.Hour)
	w.playSide(ana, lapses, repeat(w.right, Length))
	if d, _ := w.g.DuelOf(ctx, bo, lapses); d.Until != store.Ms(w.clock.now().Add(DuelFor)) {
		t.Fatalf("its time: %d, want %d", d.Until, store.Ms(w.clock.now().Add(DuelFor)))
	}
	// Bo starts another, answers three, and leaves it.
	halfway, _ := w.g.DuelFriend(ctx, ana, bo)
	w.playSide(ana, halfway, repeat(w.wrong, Length))
	w.playSide(bo, halfway, repeat(w.right, 3))
	// One Ana never finishes.
	left, _ := w.g.DuelFriend(ctx, bo, ana)
	abandoned := w.playSide(bo, left, repeat(w.right, 2))

	w.wait(DuelFor - time.Minute)
	settle()
	if d, _ := w.g.DuelOf(ctx, bo, lapses); d.State != DuelYours {
		t.Fatalf("lapsed early: %+v", d)
	}
	w.wait(2 * time.Minute)
	settle()
	if d, _ := w.g.DuelOf(ctx, ana, lapses); d.State != DuelExpired || d.Lapsed != "they" {
		t.Fatalf("Ana's lapsed duel: %+v", d)
	}
	if d, _ := w.g.DuelOf(ctx, bo, lapses); d.State != DuelExpired || d.Lapsed != "you" {
		t.Fatalf("Bo's lapsed duel: %+v", d)
	}
	if _, err := w.g.PlayDuel(ctx, bo, lapses); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("a lapsed duel played: %v", err)
	}
	// Three right and the rest not played beat ten wrong.
	if d, _ := w.g.DuelOf(ctx, bo, halfway); d.State != DuelWon || d.You.Points != 3*bank.MaxPoints {
		t.Fatalf("Bo's half-played duel: %+v", d)
	}
	if there, _ := w.g.DuelExists(ctx, left); there {
		t.Fatal("a duel never sent is still there")
	}
	if _, err := w.g.Show(ctx, bo, abandoned); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("the old tab could play the duel again after the sweep: %v", err)
	}
	if d, _ := w.g.DuelsOf(ctx, bo); len(d.Yours)+len(d.Theirs) != 0 {
		t.Fatalf("open duels left: %+v", d)
	}
}

// The first player can finish just as the duel's week ends. A restart can leave the send for AfterDue:
// SettleDue running first mustn't discard the finished side as one that was abandoned.
func TestDuelFinishedBeforeTheSend(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	a, b := w.user(), w.user()
	w.befriend(a, b)
	id, err := w.g.DuelFriend(ctx, a, b)
	if err != nil {
		t.Fatal(err)
	}
	run := w.playSide(a, id, repeat(w.right, Length-1))
	w.wait(DuelFor - 30*time.Second)
	if _, err := w.db.Write.Exec(`CREATE TEMP TRIGGER stop BEFORE UPDATE OF sent_at ON duels
		BEGIN SELECT RAISE(ABORT, 'stopped'); END`); err != nil {
		t.Fatal(err)
	}
	w.playOn(a, run, Length-1, w.right)
	w.g.AftersDone(ctx)
	if _, err := w.db.Write.Exec("DROP TRIGGER stop"); err != nil {
		t.Fatal(err)
	}
	w.wait(afterOwn)
	if err := w.g.SettleDue(ctx); err != nil {
		t.Fatal(err)
	}
	if err := w.g.AfterDue(ctx); err != nil {
		t.Fatal(err)
	}
	if d, err := w.g.DuelOf(ctx, b, id); err != nil || d.State != DuelYours || d.Until != store.Ms(w.clock.now().Add(DuelFor)) {
		t.Fatalf("the second player didn't get their week: %+v %v", d, err)
	}
}

// Between the end of a duel and the sweep, a new challenge should be playable straight away.
func TestNewDuelBeforeSweep(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	a, b := w.user(), w.user()
	w.befriend(a, b)
	id, err := w.g.DuelFriend(ctx, a, b)
	if err != nil {
		t.Fatal(err)
	}
	w.playSide(a, id, repeat(w.right, 1))
	w.wait(DuelFor)
	next, err := w.g.DuelFriend(ctx, a, b)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.g.PlayDuel(ctx, a, next); err != nil {
		t.Fatalf("new challenge returned an expired duel: %v", err)
	}
}

// At the limit too: the list and the game agree there's room as soon as the week ends.
func TestDuelLimitBeforeSweep(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	a, b := w.user(), w.user()
	for range DuelsToOne {
		w.duel(a, b, repeat(w.right, Length), nil)
	}
	w.wait(DuelFor)
	if friends, err := w.g.FriendsOf(ctx, a); err != nil || len(friends) != 1 || friends[0].Full {
		t.Errorf("the button is still blocked by expired duels: %+v %v", friends, err)
	}
	if _, err := w.g.DuelFriend(ctx, a, b); err != nil {
		t.Fatalf("the game is blocked by expired duels: %v", err)
	}
}

// A duel made and left before its first question showed (a tap, then „Отказ“) isn't a duel yet: it isn't listed, a tap
// on the same duel again goes on with it, and DuelUnbegun after it was made it goes, with its run; the friend never
// hears of it. One begun stays, and is listed; its run is the duel's, never a chapter's game left to go on with.
func TestUnbegunDuelGoes(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	var h heard
	h.listen(w.g)
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	settle := func() {
		t.Helper()
		if err := w.g.SettleDue(ctx); err != nil {
			t.Fatal(err)
		}
	}
	id, err := w.g.DuelFriend(ctx, ana, bo)
	if err != nil {
		t.Fatal(err)
	}
	run := w.playSide(ana, id, nil)
	if d, _ := w.g.DuelsOf(ctx, ana); len(d.Yours)+len(d.Theirs) != 0 {
		t.Fatalf("listed before its first question: %+v", d)
	}
	if d, err := w.g.DuelOf(ctx, ana, id); err != nil || d.State != DuelYours || d.RunID != run {
		t.Fatalf("its own page: %+v %v", d, err)
	}
	w.wait(DuelUnbegun - time.Minute)
	settle()
	if again, err := w.g.DuelFriend(ctx, ana, bo); err != nil || again != id {
		t.Fatalf("tapped again: %d %v, want %d", again, err, id)
	}
	w.wait(2 * time.Minute)
	settle()
	if there, _ := w.g.DuelExists(ctx, id); there {
		t.Fatal("an unbegun duel is still there")
	}
	var runs int
	if err := w.db.Read.QueryRow(`SELECT count(*) FROM runs WHERE id = ?`, run).Scan(&runs); err != nil || runs != 0 {
		t.Fatalf("its run: %d %v", runs, err)
	}
	if _, err := w.g.PlayDuel(ctx, ana, id); !errors.Is(err, ErrDuelGone) {
		t.Fatalf("played once gone: %v", err)
	}

	// Begun: its first question shown, then left. It stays, hers to play.
	begun, err := w.g.DuelFriend(ctx, ana, bo)
	if err != nil {
		t.Fatal(err)
	}
	brun := w.playSide(ana, begun, nil)
	w.show(ana, brun)
	w.wait(2 * DuelUnbegun)
	settle()
	if d, _ := w.g.DuelsOf(ctx, ana); len(d.Yours) != 1 || d.Yours[0].ID != begun || d.Yours[0].RunID != brun {
		t.Fatalf("a begun duel: %+v", d)
	}
	if n := h.take(); len(n) != 0 {
		t.Fatalf("Bo told of a duel not sent: %+v", n)
	}
}

// Played second, the other side's answers come with the run as far as the player has come, and no further: nothing
// of the question shown, not even when they answered it (a duel isn't a race); how it went for them, once the
// player's own answer is in; their score, at the end. The one who plays first hears nothing of the other's (there's
// nothing yet).
func TestDuelTheOtherAsFarAsYouGo(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	id, err := w.g.DuelFriend(ctx, ana, bo)
	if err != nil {
		t.Fatal(err)
	}
	aRun := w.playSide(ana, id, nil)
	if s := w.show(ana, aRun); s.Against != nil {
		t.Fatalf("played first, the other's: %+v", s.Against)
	}
	w.play(ana, aRun, repeat(w.right, Length)...)

	run := w.playSide(bo, id, nil)
	if s, err := w.g.State(ctx, bo, run); err != nil || len(s.Against) != 0 {
		t.Fatalf("before the first question: %+v %v", s.Against, err)
	}
	// Having a run is not enough to resume: a question has to have been shown.
	if d, err := w.g.DuelsOf(ctx, bo); err != nil || len(d.Yours) != 1 || d.Yours[0].Resume {
		t.Fatalf("before seeing a question: %+v %v", d, err)
	}
	for n := range 3 {
		s := w.show(bo, run)
		if d, err := w.g.DuelsOf(ctx, bo); err != nil || len(d.Yours) != 1 || !d.Yours[0].Resume {
			t.Fatalf("during a received duel: %+v %v", d, err)
		}
		if len(s.Against) != n {
			t.Fatalf("question %d shown, the other's: %+v", n+1, s.Against)
		}
		w.wait(3 * time.Second)
		res, err := w.answer(bo, run, n, w.wrong(run, n))
		if err != nil {
			t.Fatal(err)
		}
		if a := res.State.Against; len(a) != n+1 || !a[n].Right {
			t.Fatalf("question %d answered, the other's: %+v", n+1, a)
		}
	}
	// Nothing of it in the duel either, until its end.
	if d, err := w.g.DuelOf(ctx, bo, id); err != nil || len(d.Opponent.Marks) != 0 {
		t.Fatalf("the duel mid-run: %+v %v", d.Opponent, err)
	}
	for n := 3; n < Length; n++ {
		w.show(bo, run)
		w.wait(3 * time.Second)
		res, err := w.answer(bo, run, n, w.wrong(run, n))
		if err != nil {
			t.Fatal(err)
		}
		if a := res.State.Against; len(a) != n+1 || !a[n].Right { // the last one too, as the run ends
			t.Fatalf("question %d answered, the other's: %+v", n+1, a)
		}
	}
	if d, err := w.g.DuelOf(ctx, bo, id); err != nil || len(d.Opponent.Marks) != Length || !d.Opponent.Marks[0].Right {
		t.Fatalf("the duel's end: %+v %v", d.Opponent, err)
	}
}

// A friend has a week to play a duel sent to them: open for six days and a half, gone
// past seven.
func TestDuelWaitsAWeek(t *testing.T) {
	if DuelFor != 7*24*time.Hour {
		t.Fatalf("a friend has %v", DuelFor)
	}
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	id, err := w.g.DuelFriend(ctx, ana, bo)
	if err != nil {
		t.Fatal(err)
	}
	w.playSide(ana, id, repeat(w.right, Length))
	w.wait(6*24*time.Hour + 12*time.Hour)
	if err := w.g.SettleDue(ctx); err != nil {
		t.Fatal(err)
	}
	if d, _ := w.g.DuelOf(ctx, bo, id); d.State != DuelYours {
		t.Fatalf("after six days and a half: %+v", d)
	}
	w.wait(13 * time.Hour)
	if err := w.g.SettleDue(ctx); err != nil {
		t.Fatal(err)
	}
	if d, _ := w.g.DuelOf(ctx, bo, id); d.State != DuelExpired || d.Lapsed != "you" {
		t.Fatalf("after a week: %+v", d)
	}
}

// A duel ends when its week does, not when the sweep comes by a minute later: past its time, one the friend never
// began can't be begun, one begun can't be played on (it's ended as it stood), and nobody is told the friend played it.
func TestDuelEndsWithItsWeek(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	var h heard
	h.listen(w.g)
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	unbegun, _ := w.g.DuelFriend(ctx, ana, bo)
	w.playSide(ana, unbegun, repeat(w.wrong, Length))
	begun, _ := w.g.DuelFriend(ctx, ana, bo)
	w.playSide(ana, begun, repeat(w.wrong, Length))
	h.take()

	w.wait(DuelFor - 2*time.Minute)
	run := w.playSide(bo, begun, repeat(w.right, 3))
	w.show(bo, run) // the fourth, showing as the week ends
	w.wait(2*time.Minute + 20*time.Second)

	if _, err := w.g.PlayDuel(ctx, bo, unbegun); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("a duel begun after its time: %v", err)
	}
	if _, err := w.g.PlayDuel(ctx, bo, begun); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("a duel gone on with after its time: %v", err)
	}
	if _, err := w.answer(bo, run, 3, w.right(run, 3)); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("a duel answered after its time: %v", err)
	}
	if _, err := w.g.Show(ctx, bo, run); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("a duel's question shown after its time: %v", err)
	}
	if err := w.g.SettleDue(ctx); err != nil {
		t.Fatal(err)
	}
	w.g.AftersDone(ctx)
	if d, _ := w.g.DuelOf(ctx, bo, unbegun); d.State != DuelExpired || d.Lapsed != "you" {
		t.Fatalf("the duel never begun: %+v", d)
	}
	if d, _ := w.g.DuelOf(ctx, bo, begun); d.State != DuelWon || d.You.Points != 3*bank.MaxPoints || !d.You.Done {
		t.Fatalf("the duel begun, as it stood: %+v", d)
	}
	if news := h.take(); len(news) != 0 {
		t.Fatalf("news of duels ended by their time: %+v", news)
	}
}

// The sweep ends a duel as it read it: one begun since (PlayDuel, a moment before its time) isn't marked lapsed, and one
// sent since isn't deleted.
func TestSweepRereadsTheDuel(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	id, _ := w.g.DuelFriend(ctx, ana, bo)
	w.playSide(ana, id, repeat(w.wrong, Length))
	if err := w.g.endOne(ctx, due{id: id}); err != nil { // read as never sent
		t.Fatal(err)
	}
	if there, _ := w.g.DuelExists(ctx, id); !there {
		t.Fatal("a duel sent since the sweep read it is deleted")
	}
	w.playSide(bo, id, repeat(w.right, 2))
	if err := w.g.endOne(ctx, due{id: id, sent: true}); err != nil { // read as sent, not begun
		t.Fatal(err)
	}
	if d, _ := w.g.DuelOf(ctx, bo, id); d.State != DuelYours {
		t.Fatalf("a duel begun since the sweep read it: %+v", d)
	}
}

// As many points: a draw, however much quicker one was (time never counts); more points win, by however few.
func TestDuelEvenIsADraw(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	duel := func(more int) DuelView {
		t.Helper()
		id, err := w.g.DuelFriend(ctx, ana, bo)
		if err != nil {
			t.Fatal(err)
		}
		w.playSide(ana, id, repeat(w.right, Length))
		// Ana's game took ten minutes longer than Bo's will, and is worth `more` points more.
		if _, err := w.db.Write.Exec(`UPDATE runs SET points = points + ?
			WHERE id = (SELECT a_run FROM duels WHERE id = ?)`, more, id); err != nil {
			t.Fatal(err)
		}
		if _, err := w.db.Write.Exec(`UPDATE answers SET ms = ms + 60000
			WHERE run_id = (SELECT a_run FROM duels WHERE id = ?)`, id); err != nil {
			t.Fatal(err)
		}
		w.playSide(bo, id, repeat(w.right, Length))
		d, err := w.g.DuelOf(ctx, bo, id)
		if err != nil || !d.You.Done || !d.Opponent.Done {
			t.Fatalf("not both played: %+v (%v)", d, err)
		}
		return d
	}
	if d := duel(0); d.State != DuelDraw || d.You.Points != d.Opponent.Points || d.You.Points == 0 {
		t.Fatalf("even, ten minutes apart: %+v", d)
	}
	if list, _ := w.g.DuelsOf(ctx, ana); len(list.Played) == 0 || list.Played[0].State != DuelDraw {
		t.Fatalf("Ana's duels: %+v", list)
	}
	if d := duel(5); d.State != DuelLost || d.Opponent.Points != d.You.Points+5 {
		t.Fatalf("Ana's five points more: %+v", d)
	}
}

// Приятели lists the last ten duels played, the latest first, and no more.
func TestDuelsListsTheLastTen(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo := w.user(), w.user()
	var ids []int64
	for range DuelsShown + 2 {
		ids = append(ids, w.duel(ana, bo, repeat(w.right, Length), repeat(w.wrong, Length)))
		w.wait(time.Minute)
	}
	list, err := w.g.DuelsOf(ctx, ana)
	if err != nil || len(list.Played) != DuelsShown || DuelsShown != 10 {
		t.Fatalf("%d played listed, want %d: %v", len(list.Played), DuelsShown, err)
	}
	for i, p := range list.Played {
		if want := ids[len(ids)-1-i]; p.ID != want || len(p.Opponent.Marks) != Length {
			t.Fatalf("the %d-th listed is duel %d, want %d: %+v", i, p.ID, want, p)
		}
	}
	// One not listed any more is still the player's, by itself (an old link to it).
	if d, err := w.g.DuelOf(ctx, ana, ids[0]); err != nil || d.State != DuelWon {
		t.Fatalf("the first: %+v %v", d, err)
	}
}

// Friends no more: the duels open between them end with it, as if their time were up (none left a „Твой ред“ that
// can't be played); the record between them stays.
func TestUnfriendEndsTheirDuels(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	var h heard
	h.listen(w.g)
	ana, bo := w.user(), w.user()
	w.befriend(ana, bo)
	// Another pair's duel, due: the sweep's to end, not Bo's click.
	cy, dan := w.user(), w.user()
	w.befriend(cy, dan)
	theirs, _ := w.g.DuelFriend(ctx, cy, dan)
	w.playSide(cy, theirs, repeat(w.right, Length))
	w.wait(DuelFor + time.Second)
	played := w.duel(ana, bo, repeat(w.right, Length), repeat(w.wrong, Length))
	sent, _ := w.g.DuelFriend(ctx, ana, bo)
	w.playSide(ana, sent, repeat(w.right, Length))
	halfway, _ := w.g.DuelFriend(ctx, ana, bo)
	w.playSide(ana, halfway, repeat(w.wrong, Length))
	w.playSide(bo, halfway, repeat(w.right, 3))
	unsent, _ := w.g.DuelFriend(ctx, bo, ana)
	w.playSide(bo, unsent, repeat(w.right, 2))
	h.take()

	if err := w.g.Unfriend(ctx, bo, ana); err != nil {
		t.Fatal(err)
	}
	w.g.AftersDone(ctx)
	if news := h.take(); len(news) != 0 {
		t.Fatalf("news of duels ended with the friendship: %+v", news)
	}
	if d, _ := w.g.DuelOf(ctx, dan, theirs); d.State != DuelYours {
		t.Fatalf("another pair's duel ended by an unfriending: %+v", d)
	}
	for _, who := range []int64{ana, bo} {
		if d, _ := w.g.DuelsOf(ctx, who); len(d.Yours)+len(d.Theirs) != 0 {
			t.Fatalf("open duels left for %d: %+v", who, d)
		}
	}
	// Ended with the friendship, not let lapse: no one is said not to have played it in time.
	for _, who := range []int64{ana, bo} {
		if d, _ := w.g.DuelOf(ctx, who, sent); d.State != DuelExpired || d.Lapsed != "" {
			t.Fatalf("the duel sent, as %d sees it: %+v", who, d)
		}
	}
	if _, err := w.g.PlayDuel(ctx, bo, sent); !errors.Is(err, ErrDuelOver) {
		t.Fatalf("a duel played after unfriending: %v", err)
	}
	if d, _ := w.g.DuelOf(ctx, bo, halfway); d.State != DuelWon || d.You.Points != 3*bank.MaxPoints {
		t.Fatalf("the duel half-played: %+v", d)
	}
	if there, _ := w.g.DuelExists(ctx, unsent); there {
		t.Fatal("a duel never sent is still there")
	}
	if d, _ := w.g.DuelOf(ctx, ana, played); d.State != DuelWon {
		t.Fatalf("a duel played: %+v", d)
	}
}

// The duels played are all a player's, a page of DuelsShown at a time, the latest ended first, as Приятели lists the
// first of them; the other side sees those sent to them. A page past the last is the last.
func TestDuelsPlayedByPage(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, cy := w.user(), w.user()
	w.befriend(ana, cy)
	const n = 2*DuelsShown + 3
	for i := range n {
		at := store.Ms(w.clock.now().Add(time.Duration(i) * time.Minute))
		var sent any
		if i%2 == 0 {
			sent = at // sent to Cy: hers too
		}
		if _, err := w.db.Write.Exec(`INSERT INTO duels (a_id, b_id, created_at, sent_at, expires_at, ended_at,
			outcome) VALUES (?, ?, ?, ?, ?, ?, 'expired')`, ana, cy, at, sent, at, at); err != nil {
			t.Fatal(err)
		}
	}
	list, err := w.g.DuelsOf(ctx, ana)
	if err != nil || list.PlayedAll != n || len(list.Played) != DuelsShown {
		t.Fatalf("Ana's duels: %d of %d, %v", len(list.Played), list.PlayedAll, err)
	}
	ids := func(vs []DuelView) []int64 {
		out := []int64{}
		for _, v := range vs {
			out = append(out, v.ID)
		}
		return out
	}
	var all []int64
	for page := 1; page <= 3; page++ {
		p, err := w.g.DuelsPlayed(ctx, ana, page)
		if err != nil || p.Page != page || p.Pages != 3 {
			t.Fatalf("page %d: %+v %v", page, p, err)
		}
		if page == 1 && !slices.Equal(ids(p.Duels), ids(list.Played)) {
			t.Fatalf("the first page isn't Приятели's list: %v, %v", ids(p.Duels), ids(list.Played))
		}
		all = append(all, ids(p.Duels)...)
	}
	if len(all) != n || !slices.IsSortedFunc(all, func(a, b int64) int { return cmp.Compare(b, a) }) {
		t.Fatalf("all the pages: %v", all)
	}
	if p, _ := w.g.DuelsPlayed(ctx, ana, 9); p.Page != 3 || len(p.Duels) != 3 {
		t.Fatalf("past the last: %+v", p)
	}
	if p, _ := w.g.DuelsPlayed(ctx, ana, 0); p.Page != 1 || len(p.Duels) != DuelsShown {
		t.Fatalf("before the first: %+v", p)
	}
	if list, _ := w.g.DuelsOf(ctx, cy); list.PlayedAll != (n+1)/2 {
		t.Fatalf("Cy's: %d", list.PlayedAll)
	}
	if p, _ := w.g.DuelsPlayed(ctx, w.user(), 1); p.Pages != 1 || len(p.Duels) != 0 {
		t.Fatalf("none: %+v", p)
	}
}

// The number on Приятели (FriendsWaiting) counts what waits for the player: a friend request to them until they answer
// it, and a friend's duel from the moment it's sent until they've played it to the end (begun isn't played), whatever
// their looks at Приятели. Never what waits for the friend: a duel sent, a request asked.
func TestFriendsWaiting(t *testing.T) {
	w := setup(t)
	ctx := t.Context()
	ana, bo, cy, dee := w.user(), w.user(), w.user(), w.user()
	w.befriend(ana, bo)
	w.befriend(cy, bo)
	waiting := func(user int64, want int, why string) {
		t.Helper()
		got, err := w.g.FriendsWaiting(ctx, user)
		if err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Fatalf("%s: %d waiting, want %d", why, got, want)
		}
	}
	waiting(bo, 0, "nothing yet")
	waiting(999_999, 0, "nobody")
	first, err := w.g.DuelFriend(ctx, ana, bo)
	if err != nil {
		t.Fatal(err)
	}
	run, err := w.g.PlayDuel(ctx, ana, first)
	if err != nil {
		t.Fatal(err)
	}
	waiting(bo, 0, "a duel not sent yet")
	w.play(ana, run, repeat(w.right, Length)...)
	waiting(bo, 1, "a duel sent")
	waiting(ana, 0, "Ana's duel sent, waiting for Bo")
	later, err := w.g.DuelFriend(ctx, cy, bo)
	if err != nil {
		t.Fatal(err)
	}
	w.playSide(cy, later, repeat(w.right, Length))
	// Dee asks Bo (player2) to be friends.
	if _, err := w.g.Request(ctx, dee, "player2", false); err != nil {
		t.Fatal(err)
	}
	waiting(bo, 3, "two duels and a request")
	waiting(dee, 0, "Dee's request, waiting for Bo")
	if err := w.g.SawFriends(ctx, bo); err != nil {
		t.Fatal(err)
	}
	waiting(bo, 3, "looked at, nothing answered")
	w.playSide(bo, first, repeat(w.wrong, Length-1))
	waiting(bo, 3, "a duel begun, not played to the end")
	w.playSide(bo, later, repeat(w.wrong, Length))
	waiting(bo, 2, "one duel played")
	in, _, err := w.g.Requests(ctx, bo)
	if err != nil || len(in) != 1 {
		t.Fatalf("Bo's requests: %+v %v", in, err)
	}
	if err := w.g.Withdraw(ctx, bo, in[0].ID); err != nil {
		t.Fatal(err)
	}
	waiting(bo, 1, "the request said no to")
	w.wait(DuelFor)
	waiting(bo, 0, "time up, before the next sweep")
}

// A duel's question shown before its week ends gets its full time, as a day's does (pastClose): an answer in time is
// taken though the week ended meanwhile, and the sweep waits for it. What isn't answered is the sweep's, never a
// look's: a run opened past the duel's time, its last question's own time run out (before the week ended, or only
// after), isn't played out by the look, and nobody is told the friend played it (review of #762).
func TestDuelGivesItsLastQuestionItsTime(t *testing.T) {
	type duelOn struct {
		w           *world
		h           *heard
		bo, id, run int64
		ends        time.Time // the duel's week
		limit       time.Duration
	}
	// nineIn has Ana's side played, and Bo's nine of ten, an hour before the week ends.
	nineIn := func(t *testing.T) duelOn {
		w := setup(t)
		d := duelOn{w: w, h: &heard{}}
		d.h.listen(w.g)
		ana := w.user()
		d.bo = w.user()
		w.befriend(ana, d.bo)
		d.id, _ = w.g.DuelFriend(t.Context(), ana, d.bo)
		w.playSide(ana, d.id, repeat(w.wrong, Length))
		var ends int64
		if err := w.db.Read.QueryRow(`SELECT expires_at FROM duels WHERE id = ?`, d.id).Scan(&ends); err != nil {
			t.Fatal(err)
		}
		d.ends = time.UnixMilli(ends)
		w.clock.set(d.ends.Add(-time.Hour))
		d.run = w.playSide(d.bo, d.id, repeat(w.right, Length-1))
		q, _ := w.b.Get(w.picks(d.run)[Length-1].ID)
		d.limit = Limit(q)
		d.h.take()
		return d
	}
	// standing is how the duel stands for Bo once the sweep has come by: its state, and Bo's answers.
	standing := func(t *testing.T, d duelOn) (string, int) {
		t.Helper()
		if err := d.w.g.SettleDue(t.Context()); err != nil {
			t.Fatal(err)
		}
		d.w.g.AftersDone(t.Context())
		v, err := d.w.g.DuelOf(t.Context(), d.bo, d.id)
		if err != nil {
			t.Fatal(err)
		}
		var answers int
		_ = d.w.db.Read.QueryRow(`SELECT count(*) FROM answers WHERE run_id = ?`, d.run).Scan(&answers)
		return v.State, answers
	}

	t.Run("answered in its time past the week", func(t *testing.T) {
		d := nineIn(t)
		d.w.clock.set(d.ends.Add(-5 * time.Second))
		d.w.show(d.bo, d.run)
		d.w.clock.set(d.ends.Add(3 * time.Second))
		if state, _ := standing(t, d); state != DuelYours {
			t.Fatalf("the sweep, a question in its time: %s", state)
		}
		if got, err := d.w.g.PlayDuel(t.Context(), d.bo, d.id); err != nil || got != d.run {
			t.Fatalf("returning to the last question in its time: %d %v", got, err)
		}
		if n, err := d.w.g.FriendsWaiting(t.Context(), d.bo); err != nil || n != 1 {
			t.Fatalf("the open last question should still be waiting: %d %v", n, err)
		}
		d.w.clock.set(d.ends.Add(d.limit - 10*time.Second))
		if res, err := d.w.answer(d.bo, d.run, Length-1, d.w.right(d.run, Length-1)); err != nil || res.TimedOut ||
			!res.State.Done {
			t.Fatalf("an answer in its time, past the week: %+v %v", res, err)
		}
		if state, answers := standing(t, d); state != DuelWon || answers != Length {
			t.Fatalf("the duel played out in time: %s, %d answers", state, answers)
		}
		if news := d.h.take(); len(news) != 1 || !news[0].Played {
			t.Fatalf("the news of a duel played out in time: %+v", news)
		}
	})
	for _, c := range []struct {
		why   string
		shown time.Duration // before the week ends
	}{
		{"its time run out before the week ended", 2 * time.Minute},
		{"its time running past the week", 5 * time.Second},
	} {
		t.Run(c.why, func(t *testing.T) {
			d := nineIn(t)
			d.w.clock.set(d.ends.Add(-c.shown))
			d.w.show(d.bo, d.run)
			d.w.clock.set(d.ends.Add(-c.shown + d.limit + LateGrace + time.Second)) // past its own time
			if d.w.clock.now().Before(d.ends) {
				d.w.clock.set(d.ends.Add(time.Second))
			}
			if s, err := d.w.g.State(t.Context(), d.bo, d.run); err != nil || s.Done || s.At != Length-1 {
				t.Fatalf("the run looked at past the week: %+v %v", s, err)
			}
			d.w.clock.set(d.ends.Add(LongestLimit + LateGrace + time.Second))
			if s, err := d.w.g.State(t.Context(), d.bo, d.run); err != nil || s.Done {
				t.Fatalf("the run looked at past the week, its question's grace over: %+v %v", s, err)
			}
			if state, answers := standing(t, d); state != DuelWon || answers != Length-1 {
				t.Fatalf("the duel ended by its time: %s, %d answers", state, answers)
			}
			if news := d.h.take(); len(news) != 0 {
				t.Fatalf("news of a duel ended by its time: %+v", news)
			}
		})
	}
}
