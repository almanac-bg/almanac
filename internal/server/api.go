package server

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/play"
	"github.com/almanac-bg/almanac/internal/store"
)

// apiError is an error a player can be shown: a code for the client, and the words for the player.
type apiError struct {
	status  int
	code    string
	message string
}

func (e *apiError) Error() string { return e.code }

var (
	errNotFound   = &apiError{http.StatusNotFound, "not_found", "Не намираме това, което търсиш."}
	errBadRequest = &apiError{http.StatusBadRequest, "bad_request", "Нещо се обърка. Опитай пак."}
	errSignedOut  = &apiError{http.StatusUnauthorized, "signed_out", "Първо влез в профила си."}
	// The Арена is for players with a profile (arenaUser).
	errArenaProfile = &apiError{http.StatusForbidden, "profile_needed", "Арената е за играчи с профил. Влез в профила си."}
	errTooMany      = &apiError{http.StatusTooManyRequests, "too_many", "Твърде много опити. Опитай пак малко по-късно."}
)

// playerErrors are the errors a player may cause, as the API answers them.
var playerErrors = map[error]*apiError{
	play.ErrNoRun:        {http.StatusNotFound, "no_run", "Няма такава игра."},
	play.ErrNoRecall:     {http.StatusConflict, "no_recall", "Днес няма какво да повториш."},
	play.ErrOutOfStep:    {http.StatusConflict, "out_of_step", "Играта е продължила другаде. Зареждаме я наново."},
	play.ErrBadAnswer:    {http.StatusBadRequest, "bad_answer", "Този отговор не е за този въпрос."},
	play.ErrNoQuestion:   {http.StatusServiceUnavailable, "no_questions", "В момента няма въпроси за игра."},
	play.ErrDayOver:      {http.StatusGone, "day_over", "Денят на тази игра свърши. Днешният брой те чака."},
	play.ErrReviewOver:   {http.StatusGone, "review_over", "Въпросите на една игра могат да се преглеждат само в деня, в който е играна."},
	play.ErrNotShared:    {http.StatusConflict, "not_shared", "Споделя се само завършен брой."},
	play.ErrSelf:         {http.StatusConflict, "self", "Това си ти. Добави друг играч."},
	play.ErrNotFriends:   {http.StatusNotFound, "not_friends", "Не сте приятели в играта."},
	play.ErrManyFriends:  {http.StatusConflict, "many_friends", "Списъкът с приятели е пълен: побира до 200 души."},
	play.ErrNoGroup:      {http.StatusNotFound, "no_group", "Тази група вече я няма."},
	play.ErrGroupFull:    {http.StatusConflict, "group_full", "Групата е пълна: побира до 50 души."},
	play.ErrManyGroups:   {http.StatusConflict, "many_groups", "Вече си в 20 групи. Излез от някоя, за да влезеш в нова."},
	play.ErrNotInGroup:   {http.StatusNotFound, "not_in_group", "Не си в тази група."},
	play.ErrInGroupOnce:  {http.StatusConflict, "in_group", "Вече си в тази група."},
	play.ErrNotice:       {http.StatusBadRequest, "no_notice", "Няма такова известие."},
	play.ErrNoPlayer:     {http.StatusNotFound, "no_player", "Няма играч с такова потребителско име."},
	play.ErrNoRequest:    {http.StatusNotFound, "no_request", "Поканата вече я няма."},
	play.ErrManyRequests: {http.StatusConflict, "many_requests", "Твърде много покани чакат отговор. Изчакай да отговорят на някоя от тях."},
	play.ErrManyWaiting: {http.StatusConflict, "many_waiting",
		"Твърде много покани вече чакат отговор от този човек. Опитай пак по-късно."},
	play.ErrNoMatch:      {http.StatusNotFound, "no_match", "Няма такъв мач."},
	play.ErrMatchOver:    {http.StatusGone, "match_over", "Този мач вече свърши за теб."},
	play.ErrArenaStep:    {http.StatusConflict, "not_now", "Този въпрос вече мина."},
	play.ErrTooEarly:     {http.StatusConflict, "too_early", "Въпросът още не е свършил."},
	play.ErrAnswered:     {http.StatusConflict, "answered", "Вече отговори на този въпрос."},
	play.ErrArenaOut:     {http.StatusConflict, "out", "Вече не си в мача."},
	play.ErrArenaStillIn: {http.StatusConflict, "still_in", "Още си в мача."},
	play.ErrJoker:        {http.StatusConflict, "joker", "Жокерът не може да се използва сега."},
	play.ErrNotAlone:     {http.StatusConflict, "not_alone", "В стаята има и други играчи."},
	play.ErrBehind:       {http.StatusConflict, "behind", "Мачът продължи без теб."},
	play.ErrEveningClosed: {http.StatusConflict, "evening_closed",
		fmt.Sprintf("Залата не е отворена сега. Вечерта е всеки ден в %d:00.", play.EveningHour)},
	play.ErrEveningDayFirst: {http.StatusConflict, "day_first",
		fmt.Sprintf("Първо изиграй днешните 10. После — Вечерта в %d:00.", play.EveningHour)},
	play.ErrEveningStep:    {http.StatusConflict, "evening_step", "Този въпрос вече мина."},
	play.ErrEveningOut:     {http.StatusConflict, "evening_out", "Вече не си в играта: гледаш."},
	play.ErrFaceTaken:      {http.StatusConflict, "face_taken", "Това лице вече е на друг играч."},
	play.ErrNoFace:         {http.StatusBadRequest, "no_face", "Няма такова лице."},
	account.ErrBadEmail:    {http.StatusBadRequest, "bad_email", "Това не прилича на имейл."},
	account.ErrTooSoon:     {http.StatusTooManyRequests, "too_soon", "Току-що ти пратихме код. Провери пощата си."},
	account.ErrBadCode:     {http.StatusBadRequest, "bad_code", "Грешен код."},
	account.ErrCodeExpired: {http.StatusBadRequest, "code_expired", "Кодът вече не важи. Поискай нов."},
	account.ErrCodeTries:   {http.StatusBadRequest, "code_tries", "Твърде много опити. Поискай нов код."},
	account.ErrCodesBusy:   {http.StatusServiceUnavailable, "codes_busy", "Точно сега пращаме много кодове. Опитай пак след минута."},
	account.ErrAddressBusy: {http.StatusTooManyRequests, "address_busy",
		"Вече пратихме няколко кода на този адрес. Провери пощата си (и папката за спам) или опитай пак по-късно."},
	account.ErrNoMail: {http.StatusBadRequest, "no_mail",
		"Писмата ни не стигат до този адрес. Провери дали е изписан вярно, или опитай с друг."},
	account.ErrNoHandoff: {http.StatusNotFound, "no_handoff", "Тази връзка вече не работи: играта ти остана там, където я започна."},
	account.ErrHandoffSignedIn: {http.StatusConflict, "handoff_signed_in",
		"Тук вече играеш с профила си. За да добавиш към него играта от другото място, влез с имейла си там, където я започна."},
	account.ErrHandoffHere: {http.StatusConflict, "handoff_here",
		"Тук вече имаш своя игра. Двете игри се събират само с имейл: запази тази с имейл, после влез със същия имейл там, където е другата."},
	account.ErrBadName: {http.StatusBadRequest, "bad_name",
		"Името трябва да е от 2 до 30 знака: букви на кирилица или латиница, цифри, интервали, точки или тирета, с поне една буква."},
	account.ErrNameScripts: {http.StatusBadRequest, "bad_name",
		"Пиши всяка дума от името само на кирилица или само на латиница, без да ги смесваш."},
	account.ErrNameLink:     {http.StatusBadRequest, "bad_name", "След точка в името трябва да има интервал: името не може да е адрес на сайт."},
	account.ErrNameReserved: {http.StatusBadRequest, "reserved_name", "Това име е запазено за играта. Избери друго."},
	account.ErrNameRude:     {http.StatusBadRequest, "bad_name", "Това име звучи грубо. Избери друго."},
	account.ErrNameTaken:    {http.StatusConflict, "taken_name", "Това име е заето. Избери друго."},
	account.ErrGroupEmpty:   {http.StatusBadRequest, "group_name", "Напиши име на групата."},
	account.ErrGroupLong: {http.StatusBadRequest, "group_name",
		fmt.Sprintf("Името на групата е до %d знака.", account.GroupNameMax)},
	account.ErrGroupChars: {http.StatusBadRequest, "group_name",
		"В името на групата може да има букви, цифри, препинателни знаци, кавички и едно емоджи."},
	account.ErrGroupEmoji:  {http.StatusBadRequest, "group_name", "В името на групата може да има само едно емоджи."},
	account.ErrGroupLetter: {http.StatusBadRequest, "group_name", "В името на групата трябва да има поне една буква."},
	account.ErrBadTag:      {http.StatusBadRequest, "bad_tag", "Потребителското име трябва да е от 3 до 20 знака: латински букви, цифри, точка или _, като първият е буква. Точката не може да е последна, нито две една след друга."},
	account.ErrTagTaken:    {http.StatusConflict, "tag_taken", "Това потребителско име е заето. Избери друго."},
	account.ErrSuspended:   {http.StatusForbidden, "suspended", "Този профил е спрян от екипа на играта."},
}

// versionHeader names the game's version on every API answer: a page loaded before a deploy sees it's another and
// loads itself anew at a moment that costs the player nothing (web/src/fresh.ts).
const versionHeader = "X-Almanac-Version"

// apiHandler runs an API handler: its error becomes a JSON answer, an unexpected one a 500 that's logged. A request
// past its rate (mayCall) isn't run.
func (s *Server) apiHandler(h func(http.ResponseWriter, *http.Request) error) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set(versionHeader, s.cfg.Version)
		var err error
		if s.mayCall(r) {
			err = h(w, r)
		} else {
			err = errTooMany
		}
		if err == nil {
			return
		}
		// The player went away (closed the page mid-request): nobody to answer, nothing wrong.
		if errors.Is(err, context.Canceled) && r.Context().Err() != nil {
			w.WriteHeader(499)
			return
		}
		var ae *apiError
		if !errors.As(err, &ae) {
			for known, e := range playerErrors {
				if errors.Is(err, known) {
					ae = e
				}
			}
		}
		if ae == nil {
			slog.Error("api", "method", r.Method, "route", route(r), "err", err)
			s.problems.add(fmt.Sprintf("server: %s %s: %v", r.Method, r.Pattern, err))
			ae = &apiError{http.StatusInternalServerError, "server", "Нещо се обърка при нас. Опитай пак."}
		}
		writeJSON(w, ae.status, map[string]string{"error": ae.code, "message": ae.message})
	})
}

// How many writes (any API request but a GET) may come in callsPer: from a browser's session, from a network, and
// from a site (address.go). Every write takes the database's one writer, so one client sending thousands a second
// would make everyone's slow (review 2026-11-18, S11). A player answers, taps and moves on at a few a second at
// most; a school's or an office's network has a few hundred at once; a site, a few such networks. The
// rest of the limits are per action; this is the floor under all of them.
//
// Reads (a GET or a HEAD) have a budget of their own, as generous: the read pool is a few connections, and one client
// asking for its book or its friends in a loop would hold them all (audit 2026-11-24, С3). A page asks for a few things
// as it opens and Приятели once every 15 seconds; a network of a few hundred players opening pages fits many times.
const (
	callsPer      = 10 * time.Second
	writesSession = 100
	writesNet     = 600
	writesSite    = 2000
	readsSession  = 300
	readsNet      = 1500
	readsSite     = 5000
)

// mayCall counts a request against its session's, network's and site's rate, the writes' or the reads' (writesSession
// …, readsSession …), and says whether it's within them. The session is kept by its token's hash, never the token
// itself: the counts are saved to a file over a restart.
func (s *Server) mayCall(r *http.Request) bool {
	what, session, net, site := "write", writesSession, writesNet, writesSite
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		what, session, net, site = "read", readsSession, readsNet, readsSite
	}
	if token := s.session(r); token != "" {
		key := account.SessionKey(token)
		if !s.limits.allow(what+":session:"+base64.RawURLEncoding.EncodeToString(key[:12]), session, callsPer) {
			return false
		}
	}
	return s.allowFrom(r, what, net, site, callsPer)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

func ok(w http.ResponseWriter, v any) error {
	writeJSON(w, http.StatusOK, v)
	return nil
}

// readJSON decodes a small JSON body into v, refusing anything else. A field v doesn't have is passed over: a page
// from the release before a deploy, or after one gone back, sends what this one doesn't know, and refusing it would
// fail every step of a game until the player left. Lax on the wire, strict in the bank (bank's strictJSON).
func readJSON(r *http.Request, v any) error {
	if mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mt != "application/json" {
		return errBadRequest
	}
	dec := json.NewDecoder(io.LimitReader(r.Body, 64<<10))
	if err := dec.Decode(v); err != nil {
		return errBadRequest
	}
	return nil
}

// user is who's signed in, or nil. A session it moves on (account.Session: once a day at most) has its cookie set
// again, to last as long: the browser would otherwise drop it SessionDays after it was first set, however often the
// player plays.
func (s *Server) user(r *http.Request) (*account.User, error) {
	token := s.session(r)
	u, renewed, err := s.accounts.Session(r.Context(), token)
	if w, ok := r.Context().Value(writerKey{}).(http.ResponseWriter); ok {
		if renewed {
			s.setSession(w, token)
		}
		// A cookie whose session has ended (signed out from another device, sent out by a sign-in elsewhere): said on
		// the answer, so that a page open as its player knows, whatever it asked (fresh.ts; review 2026-12-10: a page
		// opened on Днес as a new guest without a word). The cookie stays: a sign-in in another tab may be setting a
		// new one while this answer is on its way.
		if token != "" && u == nil && err == nil {
			w.Header().Set("X-Almanac-Session", "ended")
		}
	}
	return u, err
}

// writerKey keeps a request's ResponseWriter in its context (withWriter), for user to set the session's cookie
// again from wherever it's asked.
type writerKey struct{}

func withWriter(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), writerKey{}, w)))
	})
}

// session is the token of the browser's session, as its cookie has it ("": none).
func (s *Server) session(r *http.Request) string {
	if c, err := r.Cookie(s.cookie); err == nil {
		return c.Value
	}
	return ""
}

// mustUser is who's signed in, or errSignedOut.
func (s *Server) mustUser(r *http.Request) (*account.User, error) {
	u, err := s.user(r)
	if err == nil && u == nil {
		err = errSignedOut
	}
	return u, err
}

func (s *Server) setSession(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name: s.cookie, Value: token, Path: "/",
		MaxAge:   account.SessionDays * 24 * 60 * 60,
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode,
	})
}

func (s *Server) clearSession(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: s.cookie, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode})
}

// health says whether the game is up, for the monitors that poll it (README: Наблюдение) and for a deploy: its
// version, its bank, whether the database reads and takes writes; and, when its disk runs low or its mail isn't going
// out, so ("disk": "low", "mail": "failing": the mail that would tell of those may not get out). A server that can't
// write answers 503, so that a monitor that only looks at the status hears of it: one that reads still plays nothing
// (every answer is a write). The write is probed at most every probeEvery (a row in kv, through the one writer), and
// a failed one is a problem told.
func (s *Server) health(w http.ResponseWriter, r *http.Request) error {
	if err := s.db.Read.PingContext(r.Context()); err != nil {
		return err
	}
	writes, low := s.probeWrites(r.Context())
	out := map[string]any{"ok": writes, "version": s.cfg.Version, "bank": s.BankStatus(), "writes": writes}
	if low {
		out["disk"] = "low"
	}
	if s.outbox != nil && s.outbox.Failing() {
		out["mail"] = "failing"
	}
	if !writes {
		writeJSON(w, http.StatusServiceUnavailable, out)
		return nil
	}
	return ok(w, out)
}

// probeEvery is how long a write probe's answer holds: monitors poll every minute or so, and each probe is a write. A
// failed one holds as long, so deploy.sh's health watch polls at least half of it apart (one slow write isn't read as
// three misses): change the two together.
const probeEvery = 30 * time.Second

// probe is what the last write probe found (health).
type probe struct {
	mu     sync.Mutex
	at     time.Time
	writes bool
	low    bool
}

// probeWrites writes a row, if the last probe is older than probeEvery, and says whether the database took it, and
// whether its disk is low (store.DiskLow).
func (s *Server) probeWrites(ctx context.Context) (writes, low bool) {
	p := &s.probe
	p.mu.Lock()
	defer p.mu.Unlock()
	now := time.Now()
	if now.Sub(p.at) < probeEvery {
		return p.writes, p.low
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second) // a probe, once begun, is finished
	defer cancel()
	_, err := s.db.Write.ExecContext(ctx, `INSERT INTO kv (key, value) VALUES ('health', ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`, strconv.FormatInt(now.UnixMilli(), 10))
	p.at, p.writes = now, err == nil
	if err != nil {
		slog.Error("health: the database took no write", "err", err)
		s.problems.add("health: the database takes no writes (a full disk? journalctl: health)")
	}
	if s.cfg.DBPath != "" {
		p.low, _ = store.DiskLow(s.cfg.DBPath)
	}
	return p.writes, p.low
}

// me is who the player is (nil: no one yet).
func (s *Server) me(w http.ResponseWriter, r *http.Request) error {
	u, err := s.user(r)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"user": u})
}

// How many guests a network may start in an hour, and a site (an IPv6 /48; address.go).
const (
	guestsNet  = 120
	guestsSite = 5 * guestsNet
)

// guest starts a player who has none: the first time they play.
func (s *Server) guest(w http.ResponseWriter, r *http.Request) error {
	if u, err := s.user(r); err != nil || u != nil {
		if err != nil {
			return err
		}
		return ok(w, map[string]any{"user": u})
	}
	// A school or a pub comes from one network (an IPv4 address, an IPv6 /64), and a mobile carrier puts many phones
	// behind one IPv4 address: a hundred and twenty new players an hour, and a site (an IPv6 /48: a
	// big school's, a company's; an IPv4 /24) five times that. A guest that never plays is cleared in a few days
	// (account.CleanUp).
	if !s.guardFrom(r, "guest", guestsNet, guestsSite, time.Hour) {
		return errTooMany
	}
	u, token, err := s.accounts.Guest(r.Context())
	if err != nil {
		return err
	}
	s.setSession(w, token)
	return ok(w, map[string]any{"user": u})
}

// How many codes may be asked for in an hour, from a network and from a site, and tried: a class saving its games at
// once, from its school's one address, and a carrier's address with many phones behind it, each asking again when the
// mail is slow (review 2026-11-18, S9), and a few tries each. What one network asks for can't flood anyone's inbox
// (account.CodesPerAddressHour) nor stop others' codes (account.SiteShare), so these only bound the mail a network
// makes the game send.
const (
	codesNet   = 60
	codesSite  = 5 * codesNet
	verifyNet  = 150
	verifySite = 5 * verifyNet
)

func (s *Server) sendCode(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email string `json:"email"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	email, err := account.NormalEmail(in.Email)
	if err != nil {
		return err
	}
	if !s.guardFrom(r, "code", codesNet, codesSite, time.Hour) {
		return errTooMany
	}
	// The site's share of the minute's codes (account.CodesAMinute), and how many go to the address from anywhere
	// (account.CodesPerAddressHour), are counted in SendCode.
	asked, err := s.accounts.SendCode(r.Context(), email, s.asked(r), s.clientSite(r))
	if soon := (account.TooSoon{}); errors.As(err, &soon) {
		return &apiError{http.StatusTooManyRequests, "too_soon",
			"Току-що ти пратихме код. Нов можеш да поискаш след " + secondsWords(seconds(soon.Wait)) + "."}
	}
	if errors.Is(err, account.ErrCodesBusy) {
		s.problems.add("sign-in codes: a site past its share of the minute (account.SiteShare, CodesAMinuteMost); a flood?")
	}
	if err != nil {
		return err
	}
	// The code works only in this browser, which keeps its token for as long as the code lives.
	http.SetCookie(w, &http.Cookie{
		Name: s.askCookie, Value: asked.Token, Path: "/", MaxAge: int(account.CodeTTL / time.Second),
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteStrictMode,
	})
	// Another code may go after CodeEvery: the client counts it down. The field takes the code's digits.
	return ok(w, map[string]any{"sent": true, "again": seconds(account.CodeEvery), "digits": asked.Digits})
}

// asked is the token this browser kept from the last code it asked for ("": none).
func (s *Server) asked(r *http.Request) string {
	if c, err := r.Cookie(s.askCookie); err == nil {
		return c.Value
	}
	return ""
}

// seconds is a wait in whole seconds, rounded up: never "0 с" while there's still a wait.
func seconds(d time.Duration) int { return int((d + time.Second - 1) / time.Second) }

// secondsWords is a number of seconds in words: „1 секунда“, „30 секунди“.
func secondsWords(n int) string {
	if n == 1 {
		return "1 секунда"
	}
	return strconv.Itoa(n) + " секунди"
}

// wrongCodeWords say a code was wrong and, once the tries left are few, how many.
func wrongCodeWords(left int) string {
	switch left {
	case 1:
		return "Грешен код. Остава ти още 1 опит."
	case 2:
		return "Грешен код. Остават ти още 2 опита."
	}
	return "Грешен код."
}

func (s *Server) verify(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email string `json:"email"`
		Code  string `json:"code"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !s.guardFrom(r, "verify", verifyNet, verifySite, time.Hour) {
		return errTooMany
	}
	// Only by the browser the code is for (its ask cookie). Its session is replaced by a new one (account.Verify),
	// its notifications brought along.
	proof := account.Proof{Email: in.Email, Code: in.Code, Asked: s.asked(r)}
	// A guest's games of the day, to say after which of them the account had played itself (play.DaysLeft).
	var guest *account.User
	var days []int64
	if g, err := s.user(r); err == nil && g != nil && g.Guest() {
		guest = g
		days, _ = s.game.DayRuns(r.Context(), g.ID)
	}
	u, token, err := s.accounts.Verify(r.Context(), proof, s.session(r))
	if wrong := (account.WrongCode{}); errors.As(err, &wrong) {
		return &apiError{http.StatusBadRequest, "bad_code", wrongCodeWords(wrong.Left)}
	}
	if err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{Name: s.askCookie, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, Secure: s.secure,
		SameSite: http.SameSiteStrictMode})
	s.setSession(w, token)
	left := 0
	if guest != nil && guest.ID != u.ID {
		left, _ = s.game.DaysLeft(r.Context(), u.ID, days)
	}
	return s.signedIn(w, r, u, left)
}

// signedIn answers a sign-in (verify, takeHandoff) with the player now signed in, their face with them (the page's
// corner had the one before's, a guest's or another profile's: web/src/state.ts, myFace); and how many of the guest's games of
// the day stayed out of it (`daysLeft`: the profile had played those days itself; web/src/lib/keep.ts, keptWords).
func (s *Server) signedIn(w http.ResponseWriter, r *http.Request, u account.User, daysLeft int) error {
	out := map[string]any{"user": u}
	if daysLeft > 0 {
		out["daysLeft"] = daysLeft
	}
	return ok(w, out)
}

// signOut ends this browser's session, and with it the notifications turned on here (account.SignOut): whatever the
// browser or the app did or didn't manage to say of them itself.
func (s *Server) signOut(w http.ResponseWriter, r *http.Request) error {
	if token := s.session(r); token != "" {
		if err := s.accounts.SignOut(r.Context(), token); err != nil {
			return err
		}
	}
	s.clearSession(w)
	return ok(w, map[string]any{"user": nil})
}

// signOutOthers ends the player's every other session, and the notifications of those browsers: a phone lost, a
// computer left signed in. This browser stays signed in.
func (s *Server) signOutOthers(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.mustUser(r); err != nil {
		return err
	}
	n, err := s.accounts.SignOutOthers(r.Context(), s.session(r))
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"ended": n})
}

func (s *Server) rename(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	// Either or both: a new name, a new tag.
	var in struct {
		Name *string `json:"name"`
		Tag  *string `json:"tag"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	// By player, and loosely by address: a whole school or office may name itself at once, from one network.
	if !s.limits.allow("rename:"+strconv.FormatInt(u.ID, 10), 20, time.Hour) ||
		!s.allowFrom(r, "rename-net", 200, 1000, time.Hour) {
		return errTooMany
	}
	// Each is checked only when it changes: a name or tag the player has (drawn, or taken before a check came in)
	// doesn't stop them saving the other. Both are saved, or (one refused) neither.
	if in.Name != nil && strings.Join(strings.Fields(*in.Name), " ") == u.Name {
		in.Name = nil
	}
	if in.Tag != nil && strings.ToLower(strings.TrimPrefix(strings.TrimSpace(*in.Tag), "@")) == u.Tag {
		in.Tag = nil
	}
	name, tag, err := s.accounts.Rename(r.Context(), u.ID, in.Name, in.Tag)
	if err != nil {
		return err
	}
	if in.Name != nil {
		u.Name = name
	}
	if in.Tag != nil {
		u.Tag = tag
	}
	return ok(w, map[string]any{"user": u})
}

// deleteAccount deletes the player and everything of theirs: runs, answers, sessions.
func (s *Server) deleteAccount(w http.ResponseWriter, r *http.Request) error {
	u, err := s.mustUser(r)
	if err != nil {
		return err
	}
	if err := s.accounts.Delete(r.Context(), u.ID); err != nil {
		return err
	}
	s.clearSession(w)
	return ok(w, map[string]any{"user": nil})
}
