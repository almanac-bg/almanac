package server

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"fmt"
	"html/template"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"

	"github.com/almanac-bg/almanac/internal/mail"
	"github.com/almanac-bg/almanac/internal/store"
)

// The mail a player may turn on or off (mail_prefs): the day's reminder by mail (daymail.go), off without a row, as it
// goes only to whoever asked for it. The player stops it with a switch in Настройки → Известия, or with the link in
// the mail, signed so that it needs no sign-in (mailOff); mail programs offer the same as a button of their own
// (mail.Message.Unsubscribe).

// mailKind is a kind of mail a player may turn on or off (mail_prefs).
type mailKind string

// mailStreakGone is the mail the game sent when a streak ended, until the streak went: a link
// to stop it, in a mail sent before, still works, and says there's nothing left to stop.
const mailStreakGone mailKind = "streak"

// mailLink is the way into the game from a mail to a player: it says it came from a mail, so that a browser with no
// session there (a mail app's own) asks to sign in by code, never a new game.
func (s *Server) mailLink() string {
	return s.cfg.PublicURL + "/?from=mail"
}

// wantsMail says whether a player gets a kind of mail: as they chose, else not.
func (s *Server) wantsMail(ctx context.Context, userID int64, kind mailKind) (bool, error) {
	var on bool
	err := s.db.Read.QueryRowContext(ctx, `SELECT coalesce((SELECT wanted FROM mail_prefs WHERE user_id = ? AND kind = ?), 0)`,
		userID, kind).Scan(&on)
	return on, err
}

func (s *Server) setMailPref(ctx context.Context, userID int64, kind mailKind, on bool) error {
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		// A player deleted since the mail went has nothing to stop: their link changes nothing, and isn't an error.
		_, err := tx.ExecContext(ctx, `INSERT INTO mail_prefs (user_id, kind, wanted)
			SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)
			ON CONFLICT (user_id, kind) DO UPDATE SET wanted = excluded.wanted`, userID, kind, on, userID)
		if err != nil || on {
			return err
		}
		return mail.Unsubscribe(tx, s.mailOffURL(userID, kind))
	})
}

// mailSign is the signature of a player's link to stop a kind of mail: only the server can make it.
func (s *Server) mailSign(userID int64, kind mailKind) string {
	h := hmac.New(sha256.New, s.accounts.Secret)
	fmt.Fprintf(h, "mail-off\x00%s\x00%d", kind, userID)
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil)[:18])
}

// mailOffURL is the link in a mail that stops that kind of mail, no sign-in needed.
func (s *Server) mailOffURL(userID int64, kind mailKind) string {
	q := url.Values{"u": {strconv.FormatInt(userID, 10)}, "k": {string(kind)}, "s": {s.mailSign(userID, kind)}}
	return s.cfg.PublicURL + "/mail/off?" + q.Encode()
}

var mailOffPage = template.Must(template.New("off").Parse(`{{if .Gone}}
<p role="status">Тези писма вече не ги пращаме. Не е нужно да правиш нищо.</p>
{{else if .Done}}
<p role="status">Готово. Няма да ти пишем повече за броя на деня.</p>
<p class="muted">Ако размислиш, включи писмата пак от <a href="/settings">Профил → Настройки → Известия</a>.</p>
{{else if .Bad}}
<p>Тази връзка не работи. Можеш да спреш писмата от <a href="/settings">Профил → Настройки → Известия</a>.</p>
{{else}}
<p>Пишем ти веднъж на ден, около часа, в който играеш, ако броят на деня още те чака.</p>
<form method="post"><button class="btn" type="submit">Спри писмата</button></form>
{{end}}`))

// mailOff stops a kind of mail by the signed link in it: shown, then turned off with a tap (a page that turned it off
// as it opened would be turned off by any program that opens the links in mail to check them); a mail program's own
// button posts straight to it. A link from the streak's mail, sent before the streak went, says there's nothing to stop
// (mailStreakGone), on a look and on a post alike.
func (s *Server) mailOff(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex")
	q := r.URL.Query()
	id, err := strconv.ParseInt(q.Get("u"), 10, 64)
	kind := mailKind(q.Get("k"))
	good := err == nil && (kind == mailStreakGone || kind == mailDay) &&
		hmac.Equal([]byte(q.Get("s")), []byte(s.mailSign(id, kind)))
	data := map[string]any{"Bad": !good, "Gone": good && kind == mailStreakGone}
	if good && kind == mailDay && r.Method == http.MethodPost {
		if err := s.setMailPref(r.Context(), id, kind, false); err != nil {
			slog.Error("mail off", "err", err)
			http.Error(w, "Нещо се обърка при нас. Опитай пак след малко.", http.StatusInternalServerError)
			return
		}
		data["Done"] = true
	}
	var body bytes.Buffer
	_ = mailOffPage.Execute(&body, data)
	s.plain(w, "Писма от АЛМАНАХ", nil, template.HTML(body.String()), plainMeta{})
}

// mailPrefs is the player's mail by kind (the day's reminder): whether they get it, and whether they
// can (an email, and notifications on no device: the mail is for whom nothing else reaches).
func (s *Server) mailPrefs(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	return s.mailPrefsOf(r.Context(), w, u.ID, u.Email != "")
}

func (s *Server) mailPrefsOf(ctx context.Context, w http.ResponseWriter, userID int64, email bool) error {
	day, err := s.wantsMail(ctx, userID, mailDay)
	if err != nil {
		return err
	}
	var reachable bool
	if err := s.db.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM push_subs WHERE user_id = ?1 AND `+activeDevice("?2")+`)`,
		userID, store.Now()).Scan(&reachable); err != nil {
		return err
	}
	return ok(w, map[string]bool{"day": day, "can": email && !reachable})
}

// setMailPrefs turns a kind of mail on or off for the player: on only with an email, which only the sign-in code
// sets (account.Verify).
func (s *Server) setMailPrefs(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	var in struct {
		Kind mailKind `json:"kind"`
		On   bool     `json:"on"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if in.Kind != mailDay || (in.On && u.Email == "") {
		return errBadRequest
	}
	if err := s.setMailPref(r.Context(), u.ID, in.Kind, in.On); err != nil {
		return err
	}
	return s.mailPrefsOf(r.Context(), w, u.ID, u.Email != "")
}
