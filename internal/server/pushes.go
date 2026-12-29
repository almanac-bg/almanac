package server

import (
	"cmp"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/almanac-bg/almanac/internal/push"
	"github.com/almanac-bg/almanac/internal/safe"
	"github.com/almanac-bg/almanac/internal/store"
)

// Notifications go out through a queue in the database (push_queue): notify saves a row for each player, in its own
// transaction or in the caller's (the day's reminder with its claim), and Push sends them,
// pushWorkers players at a time, each player's browsers at once, each send within pushTimeout. So a slow or dead
// device holds up only its own player's slot, and that for pushTimeout at most, a player has a few devices at most
// (pushDevices: notify.go), and the evening's reminders go out in seconds, whoever else is in the queue.
//
// Nights are quiet: from quietFrom to quietTo in Bulgaria nothing is sent. A row due then waits for the morning, or,
// if it's of no use by then (until: a day's reminder is the day's), is dropped. A push service is asked to keep one
// only until then too (its TTL), so that a phone away for the night isn't told of a day that's over in the morning.
//
// A restart loses nothing: what's queued stays queued. Push, stopping, finishes the sends it has begun and begins no
// more, so a deploy sends nothing twice. A crash can: a row being sent is leased (its next_at pushLease ahead) and is
// sent again once the lease is over, at most pushTries times in all. Each notification keeps its tag (push.Message)
// in the queue, so that a device shows one sent twice once.
//
// A row that reached none of the player's devices because their services were busy is tried again, after what the
// service asked or pushBackoff, while it's still of use (until). Each device's failures are kept: one gone (404/410, a
// subscription its service no longer knows) is forgotten at once; one refused or unreached at every try for
// pushForgetAfter, pushForgetTries tries at least, is forgotten then (a week, so that an outage of the service's, or a
// mistake of the game's own that refuses everyone, forgets nobody before it's seen and mended).

const (
	// pushWorkers is how many players' notifications are sent at once: enough that a few slow devices, or a slow
	// service, leave room for the rest.
	pushWorkers = 256
	// pushTick is how often the queue is looked at when nothing else says to.
	pushTick = 250 * time.Millisecond
	// quietFrom and quietTo are the night, in minutes of the day in Bulgaria: 22:00 to 08:00.
	quietFrom, quietTo = 22 * 60, 8 * 60
	// pushTimeout is how long a send to one device may take.
	pushTimeout = 5 * time.Second
	// pushLease is how long a row being sent is held from another try: past it, a crash's row is sent again.
	pushLease = time.Minute
	// pushTries is how many times a row is tried at most.
	pushTries = 3
	// pushTTL is how long a notification with no time of its own is of use: as long as the services keep it.
	pushTTL = push.MaxTTL
	// pushForgetAfter and pushForgetTries are how long, and how many tries, a device may refuse every push before
	// it's forgotten.
	pushForgetAfter = 7 * 24 * time.Hour
	pushForgetTries = 3
)

// pushBackoff are the waits before a busy row's second and third tries, when the service didn't ask for longer.
var pushBackoff = []time.Duration{30 * time.Second, 2 * time.Minute}

// pushQueue is the queue's state in memory: a nudge to look at it now.
type pushQueue struct {
	once sync.Once
	wake chan struct{}
}

// morning is when the night `at` falls in ends (quietTo in Bulgaria); zero if `at` isn't in the night.
func morning(at time.Time) time.Time {
	t := at.In(bulgaria())
	switch m := t.Hour()*60 + t.Minute(); {
	case m >= quietFrom:
		t = t.AddDate(0, 0, 1)
	case m >= quietTo:
		return time.Time{}
	}
	return time.Date(t.Year(), t.Month(), t.Day(), quietTo/60, quietTo%60, 0, 0, bulgaria())
}

// quiet is when a notification due at `at` may be sent: `at`, or the morning after a night.
func quiet(at time.Time) time.Time {
	if m := morning(at); !m.IsZero() {
		return m
	}
	return at
}

func (q *pushQueue) woken() chan struct{} {
	q.once.Do(func() { q.wake = make(chan struct{}, 1) })
	return q.wake
}

// poke tells Push that there's something new in the queue.
func (q *pushQueue) poke() {
	select {
	case q.woken() <- struct{}{}:
	default:
	}
}

// notice is a notification to queue. Its JSON holds the message and, for a friend request, who asked and by
// which shared issue (zero for a tag). Only Message goes to the browser. The rest have columns of their own.
type notice struct {
	push.Message
	Requester int64 `json:"requester,omitempty"`
	Via       int   `json:"via,omitempty"`
	kind      pushKind
	until     time.Time // zero: pushTTL
	day       string    // a day's reminder (remind.go)
}

// queuer queues notices in a transaction.
type queuer struct {
	stmt *sql.Stmt
	now  time.Time
}

func (s *Server) queuer(ctx context.Context, tx *sql.Tx) (*queuer, error) {
	stmt, err := tx.PrepareContext(ctx, `INSERT INTO push_queue (user_id, kind, message, day, next_at, until)
		SELECT ?1, ?2, ?3, nullif(?4, ''), ?5, ?6
		WHERE EXISTS (SELECT 1 FROM push_subs WHERE user_id = ?1)`)
	return &queuer{stmt: stmt, now: s.game.Now()}, err
}

// add queues n for a player, if they have a device to send it to and it's of use when it may go (in the night: the
// morning), and says whether it did.
func (q *queuer) add(ctx context.Context, n notice, userID int64) (bool, error) {
	until := n.until
	if until.IsZero() {
		until = q.now.Add(pushTTL)
	}
	next := quiet(q.now)
	if next.After(until) {
		return false, nil
	}
	// SQLite reuses row numbers as the queue empties. A new message needs its own tag, or it replaces an earlier
	// one still on the phone. The push service takes up to 32 characters.
	n.Tag = rand.Text()[:26]
	m, err := json.Marshal(n)
	if err != nil {
		return false, err
	}
	res, err := q.stmt.ExecContext(ctx, userID, string(n.kind), string(m), n.day, next.UnixMilli(), until.UnixMilli())
	if err != nil {
		return false, err
	}
	k, _ := res.RowsAffected()
	return k > 0, nil
}

func (q *queuer) close() { _ = q.stmt.Close() }

// queue queues n for each of these players in tx, and says for how many.
func (s *Server) queue(ctx context.Context, tx *sql.Tx, n notice, userIDs ...int64) (int, error) {
	q, err := s.queuer(ctx, tx)
	if err != nil {
		return 0, err
	}
	defer q.close()
	k := 0
	for _, id := range userIDs {
		ok, err := q.add(ctx, n, id)
		if err != nil {
			return k, err
		}
		if ok {
			k++
		}
	}
	return k, nil
}

// notify queues a message of a kind for these players, to go to every browser of theirs that asked for
// notifications, if they want that kind (sent by Push, soon after).
func (s *Server) notify(ctx context.Context, n notice, userIDs ...int64) {
	if s.push == nil || len(userIDs) == 0 {
		return
	}
	err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		_, err := s.queue(ctx, tx, n, userIDs...)
		return err
	})
	if err != nil {
		slog.Error("push", "err", err)
		return
	}
	s.pushq.poke()
}

// Push sends what's queued, as it comes, until ctx ends; then it finishes the sends under way and returns.
func (s *Server) Push(ctx context.Context) { s.pushes(ctx, false) }

// sendQueued sends what's queued and due now, and returns once nothing is left due or under way.
func (s *Server) sendQueued(ctx context.Context) { s.pushes(ctx, true) }

func (s *Server) pushes(ctx context.Context, untilIdle bool) {
	if s.push == nil {
		if !untilIdle {
			<-ctx.Done()
		}
		return
	}
	work := context.WithoutCancel(ctx) // a send begun is finished, within pushTimeout
	done := make(chan struct{}, pushWorkers)
	busy := 0
	tick := time.NewTicker(pushTick)
	defer tick.Stop()
	defer func() {
		for ; busy > 0; busy-- {
			<-done
		}
	}()
	for ctx.Err() == nil {
		if busy < pushWorkers {
			jobs, err := s.claimPushes(ctx, pushWorkers-busy)
			if err != nil && ctx.Err() == nil {
				slog.Error("push", "err", err)
			}
			for _, j := range jobs {
				busy++
				go func() {
					defer func() { done <- struct{}{} }()
					// A panic is the row's alone: its lease runs out, and it's tried again.
					safe.Do("push: a row", func() { s.deliver(work, j) })
				}()
			}
			if untilIdle && busy == 0 {
				return
			}
		}
		select {
		case <-ctx.Done():
		case <-done:
			busy--
		case <-s.pushq.woken():
		case <-tick.C:
		}
	}
}

// queued is a row of the queue, as it's sent.
type queued struct {
	notice
	id, user int64
	tries    int
}

// claimPushes leases up to n rows that are due, the oldest first.
func (s *Server) claimPushes(ctx context.Context, n int) ([]queued, error) {
	now := s.game.Now().UnixMilli()
	var due bool
	// Looked at first on the readers' side: a lease is a write, and the queue is mostly empty.
	if err := s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM push_queue WHERE next_at <= ?)`, now).
		Scan(&due); err != nil || !due {
		return nil, err
	}
	rows, err := s.db.Write.QueryContext(ctx, `UPDATE push_queue SET next_at = ?1, tries = tries + 1
		WHERE id IN (SELECT id FROM push_queue WHERE next_at <= ?2 ORDER BY next_at, id LIMIT ?3)
		RETURNING id, user_id, kind, message, coalesce(day, ''), until, tries`,
		now+pushLease.Milliseconds(), now, n)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []queued
	for rows.Next() {
		var j queued
		var m string
		var until int64
		if err := rows.Scan(&j.id, &j.user, &j.kind, &m, &j.day, &until, &j.tries); err != nil {
			return out, err
		}
		j.until = time.UnixMilli(until)
		_ = json.Unmarshal([]byte(m), &j.notice)
		out = append(out, j)
	}
	return out, rows.Err()
}

// device is a browser's subscription, as a row of the queue is sent to it, and how many tries it has refused.
type device struct {
	sub     push.Subscription
	session []byte
	fails   int
}

// activeDevice is the condition on push_subs for a live subscription. A session can have expired since
// the last hourly clean-up. Older subscriptions may have no session (0052_device_sessions).
func activeDevice(now string) string {
	return `(session IS NULL OR EXISTS (SELECT 1 FROM sessions WHERE token_hash = session AND expires_at > ` + now + `))`
}

// devices are a player's browsers that want notifications of a kind (the newest pushDevices).
func (s *Server) devices(ctx context.Context, userID int64, kind pushKind) ([]device, error) {
	rows, err := s.db.Read.QueryContext(ctx, `SELECT endpoint, p256dh, auth, session, fails FROM push_subs
		WHERE user_id = ?1 AND `+wants(kind, "?1")+` AND `+activeDevice("?3")+`
		ORDER BY created_at DESC LIMIT ?2`, userID, pushDevices, store.Now())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []device
	for rows.Next() {
		var d device
		if err := rows.Scan(&d.sub.Endpoint, &d.sub.Keys.P256dh, &d.sub.Keys.Auth, &d.session, &d.fails); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// errSendBroke is a send that panicked (stopped and told by package safe): the game's own.
var errSendBroke = errors.New("push: the send broke off")

// sendTo sends m to a device, within pushTimeout.
func (s *Server) sendTo(ctx context.Context, d device, m push.Message) (err error) {
	ctx, cancel := context.WithTimeout(ctx, pushTimeout)
	defer cancel()
	if !safe.Do("push: a send", func() { err = s.push.Send(ctx, d.sub, m) }) {
		err = errSendBroke
	}
	return err
}

// deliver sends a row of the queue to the player's devices, and keeps what came of it: the row done (or tried again
// later), the devices gone or failing forgotten or counted, a day's reminder's devices reached. In the night it sends
// nothing: the row waits for the morning, or, of no use by then, is done.
func (s *Server) deliver(ctx context.Context, j queued) {
	now := s.game.Now()
	if at := quiet(now); at.After(now) {
		if !at.After(j.until) {
			s.pushDone(ctx, j, nil, nil, againUntried, at)
		} else {
			s.pushDone(ctx, j, nil, nil, 0, now)
		}
		return
	}
	devices, err := s.devices(ctx, j.user, j.kind)
	if err != nil {
		slog.Error("push", "err", err)
		return // the lease runs out, and it's tried again
	}
	if len(devices) == 0 {
		s.pushDone(ctx, j, nil, nil, 0, now)
		return
	}
	m, ok, err := s.message(ctx, j, now)
	if err != nil {
		slog.Error("push", "err", err)
		return // the lease runs out, and it's tried again
	}
	if !ok {
		s.pushDone(ctx, j, nil, nil, 0, now)
		return
	}
	m.Kind = cmp.Or(m.Kind, string(j.kind)) // a message may say more of itself (the day's last reminder: "stop")
	m.Tag = j.Tag                           // the day's reminder was written just now
	if m.Tag == "" {
		m.Tag = "n" + strconv.FormatInt(j.id, 10) // a retry from before tags were kept in the queue
	}
	// The service keeps it only while it's of use: a day's reminder dies with its day, not delivered the next morning
	// to a phone that was away (asleep, out of reach) for the night.
	m.TTL = max(j.until.Sub(now), time.Second)
	errs := make([]error, len(devices))
	var wg sync.WaitGroup
	for i, d := range devices {
		wg.Go(func() {
			if !safe.Do("push: a device", func() { errs[i] = s.sendTo(ctx, d, m) }) {
				errs[i] = errSendBroke
			}
		})
	}
	wg.Wait()

	reached, gone := 0, 0
	var wait time.Duration
	busy := false
	for i, err := range errs {
		var b *push.Busy
		var r *push.Refused
		switch {
		case err == nil:
			reached++
		case errors.Is(err, push.ErrGone):
			gone++
		case errors.As(err, &b):
			busy, wait = true, max(wait, b.After)
			slog.Warn("push", "err", err, "kind", m.Kind)
		case errors.As(err, &r):
			slog.Warn("push", "err", err, "kind", m.Kind)
			// A device's, mostly; but a 401 or 403 from a browser's service is the game's key it won't take, for all.
			s.Problem("push: a service refused a device's push: " + plainKind(err.Error(), "", 160))
		default: // the game's own: says nothing of the device
			devices[i].fails = -1
			slog.Warn("push", "err", err, "kind", m.Kind)
			// A message it can't send, a send that broke off: told.
			s.Problem("push: the game's own send failed: " + plainKind(err.Error(), "", 160))
		}
	}
	switch {
	case reached > 0:
	case busy && j.tries < pushTries: // tried and busy: again after a while, a try spent
		next := now.Add(max(wait, pushBackoff[min(j.tries, len(pushBackoff))-1]))
		if !next.After(j.until) {
			s.pushDone(ctx, j, devices, errs, again, next)
			return
		}
	}
	s.pushDone(ctx, j, devices, errs, reached, now)
}

// message is a row's message as it's sent, and whether it's still to be sent: a row too late, or tried too often, or
// for a player who no longer needs it, isn't.
func (s *Server) message(ctx context.Context, j queued, now time.Time) (push.Message, bool, error) {
	if now.After(j.until) || j.tries > pushTries {
		return j.Message, false, nil
	}
	if j.day == "" {
		ok, err := s.stillNews(ctx, j)
		return j.Message, ok, err
	}
	// A day's reminder is written as it's sent, and not sent to one who has played the day since it was queued.
	var playedToday bool
	if err := s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM runs WHERE user_id = ?1 AND kind = 'day'
			AND day = ?2 AND finished_at IS NOT NULL)`, j.user, j.day).
		Scan(&playedToday); err != nil || playedToday {
		return j.Message, false, err
	}
	if j.Message.Kind == "stop" {
		return s.lastReminder(ctx, j.user), true, nil
	}
	return s.reminder(ctx, j.day, j.user), true, nil
}

// stillNews checks again at send time, perhaps after a night. A duel's result is news until the sender looks
// at Приятели (play.FriendsNews). An invitation waits until the friend starts the duel or it ends, and a
// friend request while that particular request still waits for them.
func (s *Server) stillNews(ctx context.Context, j queued) (bool, error) {
	still := true
	var err error
	if id, ok := strings.CutPrefix(j.URL, "/duel/"); ok {
		err = s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM duels d JOIN users u ON u.id = ?2
			WHERE d.id = CAST(?1 AS INTEGER) AND (
				(d.a_id = u.id AND d.ended_at > u.friends_seen_at)
				OR (d.b_id = u.id AND d.b_run IS NULL AND d.ended_at IS NULL)))`, id, j.user).Scan(&still)
	} else if j.kind == pushFriends && j.URL == "/friends" {
		// Only a row queued before the requester was kept (?2 = 0) may stand for any request.
		err = s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM friend_requests
			WHERE to_id = ?1 AND NOT declined AND (?2 = 0 OR (from_id = ?2 AND coalesce(via_issue, 0) = ?3)))`,
			j.user, j.Requester, j.Via).Scan(&still)
	}
	return still, err
}

// What pushDone is told for a row to go again at `at`, in place of the devices it reached: again, a try spent;
// againUntried, none (held back by the night).
const (
	again        = -1
	againUntried = -2
)

// pushDone keeps what came of a row's try, in one write: each device's failures (errs, by devices); then the row
// done, with the devices it reached (a day's reminder keeps that), or to go again at `at` (again, againUntried).
func (s *Server) pushDone(ctx context.Context, j queued, devices []device, errs []error, reached int, at time.Time) {
	ms := at.UnixMilli()
	err := s.db.Tx(ctx, func(tx *sql.Tx) error {
		// Deleting a player takes the row with them, even during a send. Its number may be another push's by now.
		const thisPush = ` WHERE id = ? AND coalesce(message ->> 'tag', '') = ?`
		var row sql.Result
		var err error
		if reached < 0 {
			untried := 0
			if reached == againUntried {
				untried = 1 // its claim counted it
			}
			row, err = tx.ExecContext(ctx, `UPDATE push_queue SET next_at = ?, tries = tries - ?`+thisPush, ms, untried, j.id, j.Tag)
		} else {
			row, err = tx.ExecContext(ctx, `DELETE FROM push_queue`+thisPush, j.id, j.Tag)
		}
		if err != nil {
			return err
		}
		if n, _ := row.RowsAffected(); n == 0 {
			return nil
		}
		for i, d := range devices {
			err := errs[i]
			if d.fails < 0 || err == nil && d.fails == 0 { // the game's own failure, or nothing to clear
				continue
			}
			// A later subscription to the same endpoint may already belong to a different player.
			const thisDevice = ` WHERE endpoint = ?1 AND user_id = ?2 AND session IS ?3 AND p256dh = ?4 AND auth = ?5`
			args := []any{d.sub.Endpoint, j.user, d.session, d.sub.Keys.P256dh, d.sub.Keys.Auth}
			var q string
			switch {
			case err == nil:
				q = `UPDATE push_subs SET fails = 0, failing_since = NULL` + thisDevice
			case errors.Is(err, push.ErrGone):
				q = `DELETE FROM push_subs` + thisDevice
			default:
				q = `UPDATE push_subs SET fails = fails + 1, failing_since = coalesce(failing_since, ?6)` + thisDevice
				if _, err := tx.ExecContext(ctx, q, append(args, s.game.Now().UnixMilli())...); err != nil {
					return err
				}
				q = `DELETE FROM push_subs` + thisDevice + ` AND fails >= ?6 AND failing_since <= ?7`
				args = append(args, pushForgetTries, s.game.Now().Add(-pushForgetAfter).UnixMilli())
			}
			if _, err := tx.ExecContext(ctx, q, args...); err != nil {
				return err
			}
		}
		if j.day == "" || reached <= 0 {
			return nil
		}
		_, err = tx.ExecContext(ctx, `UPDATE push_reminded SET delivered = ? WHERE user_id = ? AND day = ?`, reached, j.user, j.day)
		return err
	})
	if err != nil {
		slog.Error("push", "err", err)
	}
}
