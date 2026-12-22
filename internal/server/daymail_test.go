package server

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

// The day's reminder by mail goes, at the player's hour, only to a player who asked for it, has an email (proved by
// the sign-in code: the only way one is set) and no notifications on any device, and hasn't played the day yet; once
// a day, none after three left unplayed, none in the night.
func TestDayMail(t *testing.T) {
	g := start(t)
	s := g.srv
	day := time.Date(2030, 3, 10, 0, 0, 0, 0, bulgaria())
	clock := day
	s.game.Now = func() time.Time { return clock }
	at := func(h, m int) time.Time {
		clock = day.Add(time.Duration(h)*time.Hour + time.Duration(m)*time.Minute)
		return clock
	}
	// Played yesterday and the day before at 10:00: reminded at 9:30.
	player := func(email string, on bool) int64 {
		_, id := g.guest()
		if email != "" {
			if _, err := g.db.Write.Exec(`UPDATE users SET email = ? WHERE id = ?`, email, id); err != nil {
				t.Fatal(err)
			}
		}
		if on {
			if err := s.setMailPref(t.Context(), id, mailDay, true); err != nil {
				t.Fatal(err)
			}
		}
		g.finishedDay(id, day.AddDate(0, 0, -1), 10*time.Hour)
		g.finishedDay(id, day.AddDate(0, 0, -2), 10*time.Hour)
		return id
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := g.db.Write.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	player("ana@example.bg", true)
	bo := player("bo@example.bg", true) // notifications on in a browser: they remind
	exec(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, created_at) VALUES ('e', ?, 'p', 'a', 0)`, bo)
	player("vi@example.bg", false) // never asked
	player("", true)               // no email
	gi := player("gi@example.bg", true)
	g.finishedDay(gi, day, 8*time.Hour) // played today before their hour
	ha := player("ha@example.bg", true) // three mails since they last played (on any weekday: they've played them all)
	exec(`DELETE FROM runs WHERE user_id = ?`, ha)
	g.everyWeekday(ha)
	g.finishedDay(ha, day.AddDate(0, 0, -4), 10*time.Hour)
	exec(`INSERT INTO day_mails (user_id, day, at) VALUES (?1, '2030-03-07', 0), (?1, '2030-03-08', 0), (?1, '2030-03-09', 0)`, ha)
	fe := player("fe@example.bg", true) // two since: one more
	exec(`DELETE FROM runs WHERE user_id = ?`, fe)
	g.everyWeekday(fe)
	g.finishedDay(fe, day.AddDate(0, 0, -3), 10*time.Hour)
	exec(`INSERT INTO day_mails (user_id, day, at) VALUES (?1, '2030-03-08', 0), (?1, '2030-03-09', 0)`, fe)

	if n := s.dayMails(t.Context(), at(9, 29)); n != 0 {
		t.Fatalf("before their hour: %d", n)
	}
	if n := s.dayMails(t.Context(), at(9, 30)); n != 2 {
		t.Fatalf("at their hour: %d", n)
	}
	if n := s.dayMails(t.Context(), at(9, 31)); n != 0 {
		t.Fatalf("again: %d", n)
	}
	s.dayMailing = reminders{} // a restart: what was in memory is gone, the claims aren't
	if n := s.dayMails(t.Context(), at(12, 0)); n != 0 {
		t.Fatalf("after a restart: %d", n)
	}
	g.outbox.Flush(t.Context())
	if len(g.inbox.got) != 2 {
		t.Fatalf("sent %+v", g.inbox.got)
	}
	for _, m := range g.inbox.got {
		if m.To != "ana@example.bg" && m.To != "fe@example.bg" {
			t.Fatalf("to %s", m.To)
		}
		if m.Subject != "Днешният брой те чака" || !strings.Contains(m.Text, m.Unsubscribe) ||
			!strings.Contains(m.Unsubscribe, "k=day") || !strings.Contains(m.Text, "/?from=mail") {
			t.Fatalf("the mail: %+v", m)
		}
	}

	// The next day: Ana and Gi again, Fe not (three since she last played). In the night, nobody.
	day = day.AddDate(0, 0, 1)
	if n := s.dayMails(t.Context(), at(22, 30)); n != 0 {
		t.Fatalf("in the night: %d", n)
	}
	if n := s.dayMails(t.Context(), at(9, 30)); n != 2 {
		t.Fatalf("the next day: %d", n)
	}
}

// The day's mail is asked for only with an email; off by default; stopped by its link with a tap, no sign-in needed (and
// a mail program's own button posts to it); a link not signed by the server does nothing, and a link from the streak's
// mail, sent before the streak went, says there's nothing to stop.
func TestDayMailPrefs(t *testing.T) {
	g := start(t)
	s := g.srv
	guest, _ := g.guest()
	if status, _ := guest.call("PATCH", "/api/mail/prefs", map[string]any{"kind": "day", "on": true}); status != 400 {
		t.Fatalf("a guest asked for it: %d", status)
	}
	ana, anaID := g.guest()
	if _, err := g.db.Write.Exec(`UPDATE users SET email = 'ana@example.bg' WHERE id = ?`, anaID); err != nil {
		t.Fatal(err)
	}
	if _, prefs := ana.call("GET", "/api/mail/prefs", nil); prefs["day"] != false || prefs["can"] != true || len(prefs) != 2 {
		t.Fatalf("prefs: %v", prefs)
	}
	for _, kind := range []string{"streak", "other"} {
		if status, _ := ana.call("PATCH", "/api/mail/prefs", map[string]any{"kind": kind, "on": true}); status != 400 {
			t.Fatalf("kind %q: %d", kind, status)
		}
	}
	if _, prefs := ana.call("PATCH", "/api/mail/prefs", map[string]any{"kind": "day", "on": true}); prefs["day"] != true ||
		prefs["can"] != true {
		t.Fatalf("turned on: %v", prefs)
	}
	link := strings.Replace(s.mailOffURL(anaID, mailDay), s.cfg.PublicURL, g.url, 1)
	if status, body := g.from("203.0.113.1", "GET", strings.TrimPrefix(link, g.url), ""); status != 200 ||
		!strings.Contains(body, "веднъж на ден") {
		t.Fatalf("the page: %d %s", status, body)
	}
	if on, _ := s.wantsMail(t.Context(), anaID, mailDay); !on {
		t.Fatal("opening the link turned the mail off")
	}
	forged := strings.Replace(link, "u="+fmt.Sprint(anaID), "u="+fmt.Sprint(anaID+1), 1)
	if _, body := g.from("203.0.113.1", "POST", strings.TrimPrefix(forged, g.url), ""); !strings.Contains(body, "не работи") {
		t.Fatalf("a forged link: %s", body)
	}
	if status, body := g.from("203.0.113.1", "POST", strings.TrimPrefix(link, g.url), ""); status != 200 ||
		!strings.Contains(body, "Няма да ти пишем") || !strings.Contains(body, "включи писмата пак") {
		t.Fatalf("turned off: %d %s", status, body)
	}
	if _, prefs := ana.call("GET", "/api/mail/prefs", nil); prefs["day"] != false {
		t.Fatalf("prefs after the link: %v", prefs)
	}
	// The link of a player since deleted: nothing left to stop, so done, and nothing kept of them.
	gone := strings.Replace(s.mailOffURL(anaID+1000, mailDay), s.cfg.PublicURL, "", 1)
	if _, body := g.from("203.0.113.1", "POST", gone, ""); !strings.Contains(body, "Готово") {
		t.Fatalf("a deleted player's link: %s", body)
	}
	var kept int
	if _ = g.db.Read.QueryRow(`SELECT count(*) FROM mail_prefs WHERE user_id = ?`, anaID+1000).Scan(&kept); kept != 0 {
		t.Fatal("a pref kept for a player who isn't there")
	}
	// The streak's mail, sent before the streak went: its link works, on a look and a post, and stops nothing.
	streak := strings.Replace(s.mailOffURL(anaID, mailStreakGone), s.cfg.PublicURL, "", 1)
	for _, method := range []string{"GET", "POST"} {
		if status, body := g.from("203.0.113.1", method, streak, ""); status != 200 ||
			!strings.Contains(body, "вече не ги пращаме") || strings.Contains(body, "не работи") {
			t.Fatalf("the streak's link, %s: %d %s", method, status, body)
		}
	}
	var rows int
	if _ = g.db.Read.QueryRow(`SELECT count(*) FROM mail_prefs WHERE kind = 'streak'`).Scan(&rows); rows != 0 {
		t.Fatal("the streak's link kept a pref")
	}
}

// Stopping reminders takes back a mail still waiting to go. A code to the same address and another player's
// reminder still go. A worker that had picked the player before the change can't queue another reminder after it.
func TestDayMailWithdrawn(t *testing.T) {
	g := start(t)
	s := g.srv
	ctx := t.Context()
	at := time.Date(2030, 3, 10, 20, 0, 0, 0, bulgaria())
	player := func(email string) int64 {
		t.Helper()
		_, id := g.guest()
		if _, err := g.db.Write.Exec(`UPDATE users SET email = ? WHERE id = ?`, email, id); err != nil {
			t.Fatal(err)
		}
		if err := s.setMailPref(ctx, id, mailDay, true); err != nil {
			t.Fatal(err)
		}
		return id
	}
	first := player("x@example.org")
	second := player("y@example.org")
	if n := s.dayMails(ctx, at); n != 2 {
		t.Fatalf("%d reminders queued", n)
	}
	if _, err := s.accounts.SendCode(ctx, "x@example.org", "", "test"); err != nil {
		t.Fatal(err)
	}
	if err := s.setMailPref(ctx, first, mailDay, false); err != nil {
		t.Fatal(err)
	}
	g.outbox.Flush(ctx)
	got := g.inbox.got
	if len(got) != 2 || got[0].To != "x@example.org" || got[0].Unsubscribe != "" ||
		got[1].Unsubscribe != s.mailOffURL(second, mailDay) {
		t.Errorf("wanted one code and only the second player's reminder, got %d messages", len(got))
	}
	next := at.AddDate(0, 0, 1)
	if sent, err := s.dayMail(ctx, next.Format(time.DateOnly), next, first); err != nil || sent {
		t.Errorf("a reminder after stopping mail: sent %v, err %v", sent, err)
	}
	if _, err := g.db.Write.Exec(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, created_at) VALUES ('e', ?, 'p', 'a', 0)`, second); err != nil {
		t.Fatal(err)
	}
	if sent, err := s.dayMail(ctx, next.Format(time.DateOnly), next, second); err != nil || sent {
		t.Errorf("a reminder after turning notifications on: sent %v, err %v", sent, err)
	}
}

// One reminder a day, even if a player turns notifications on or off just after it reaches them.
func TestReminderChangesChannel(t *testing.T) {
	s, g, fake, subscribe := pushWorld(t)
	ctx := t.Context()
	at := time.Date(2030, 3, 10, 20, 0, 0, 0, bulgaria())
	s.game.Now = func() time.Time { return at }
	byMail, first := g.guest()
	byPush, second := g.guest()
	for _, id := range []int64{first, second} {
		if _, err := g.db.Write.Exec(`UPDATE users SET email = ? WHERE id = ?`, fmt.Sprintf("user%d@example.org", id), id); err != nil {
			t.Fatal(err)
		}
		if err := s.setMailPref(ctx, id, mailDay, true); err != nil {
			t.Fatal(err)
		}
	}
	subscribe(byPush, "/second")
	if s.remindSent(ctx, at) != 1 || fake.count("/second") != 1 || s.dayMails(ctx, at) != 1 {
		t.Fatal("wanted one reminder of each kind")
	}
	s.outbox.Flush(ctx)
	subscribe(byMail, "/first")
	if _, err := g.db.Write.Exec(`DELETE FROM push_subs WHERE user_id = ?`, second); err != nil {
		t.Fatal(err)
	}
	at = at.Add(time.Minute)
	if s.remindSent(ctx, at) != 0 || fake.count("/first") != 0 {
		t.Error("push after the day's mail")
	}
	if s.dayMails(ctx, at) != 0 {
		t.Error("mail after the day's push")
	}
	at = at.AddDate(0, 0, 1)
	if s.remindSent(ctx, at) != 1 || fake.count("/first") != 1 || s.dayMails(ctx, at) != 1 {
		t.Error("the next issue didn't follow the new settings")
	}
}

// A subscription ends with its session, even before the hourly sweep. A reminder still in flight
// waits for its outcome, but a push that reached no device doesn't rule out mail.
func TestReminderWhenLastSessionExpires(t *testing.T) {
	s, g, fake, subscribe := pushWorld(t)
	ctx := t.Context()
	at := time.Date(2030, 3, 10, 21, 59, 0, 0, bulgaria())
	s.game.Now = func() time.Time { return at }
	p, id := g.guest()
	if _, err := g.db.Write.Exec(`UPDATE users SET email = 'player@example.org' WHERE id = ?`, id); err != nil {
		t.Fatal(err)
	}
	if err := s.setMailPref(ctx, id, mailDay, true); err != nil {
		t.Fatal(err)
	}
	subscribe(p, "/device")
	if s.remind(ctx, at) != 1 {
		t.Fatal("wanted a push in the queue")
	}
	if _, err := g.db.Write.Exec(`UPDATE sessions SET expires_at = 0 WHERE user_id = ?`, id); err != nil {
		t.Fatal(err)
	}
	if s.dayMails(ctx, at) != 0 {
		t.Error("mail while a push was outstanding")
	}
	s.sendQueued(ctx)
	if fake.count("/device") != 0 || s.dayMails(ctx, at) != 1 {
		t.Error("the player should have received only a mail")
	}
	at = at.AddDate(0, 0, 1)
	if s.remind(ctx, at) != 0 {
		t.Error("reminder claimed for an expired session")
	}
}

// A player who played one day gets three mails, whatever the weekdays, and no more (review 2026-11-20: 21 reminders
// to a one-day player).
func TestDayMailOneDayPlayer(t *testing.T) {
	g := start(t)
	s := g.srv
	_, id := g.guest()
	if _, err := g.db.Write.Exec(`UPDATE users SET email = 'ana@example.bg' WHERE id = ?`, id); err != nil {
		t.Fatal(err)
	}
	if err := s.setMailPref(t.Context(), id, mailDay, true); err != nil {
		t.Fatal(err)
	}
	g.finishedDay(id, time.Date(2030, 3, 6, 0, 0, 0, 0, bulgaria()), 10*time.Hour) // one Wednesday
	sent := 0
	for d := 7; d <= 37; d++ {
		s.game.Now = func() time.Time { return time.Date(2030, 3, d, 12, 0, 0, 0, bulgaria()) }
		sent += s.dayMails(t.Context(), s.game.Now())
	}
	if sent != RemindIgnored {
		t.Fatalf("a one-day player got %d mails in a month, want %d", sent, RemindIgnored)
	}
}

// everyWeekday puts a finished day's game on each day of a week in January 2030: a player who plays every weekday.
func (g *game) everyWeekday(userID int64) {
	for d := 7; d <= 13; d++ {
		g.finishedDay(userID, time.Date(2030, 1, d, 0, 0, 0, 0, bulgaria()), 10*time.Hour)
	}
}
