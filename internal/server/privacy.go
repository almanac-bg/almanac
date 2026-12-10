package server

import (
	"bytes"
	"fmt"
	"html/template"
	"net/http"
	"time"
)

// frame is the bar the server's own pages share (plainPage, /admin's: adminFrame), as the app draws it: the mark, and
// the three places ("places", again at the foot of a plain page).
const frame = `{{define "header"}}<header class="frame"><div class="bar"><a class="brand" href="/"><svg class="rosette" viewBox="4 5 56 54" aria-hidden="true"><path class="petal gold" d="M32 30.2C24.5 24.7 21.5 14.7 26 9.9c3.2-3.4 8.8-3.4 12 0 4.5 4.8 1.5 14.8-6 20.3z" transform="translate(2.4 0) rotate(45 32 32) translate(0 -2) translate(32 32) scale(1.14) translate(-32 -32)"/><path class="petal" d="M32 30.2C24.5 24.7 21.5 14.7 26 9.9c3.2-3.4 8.8-3.4 12 0 4.5 4.8 1.5 14.8-6 20.3z" transform="translate(-2.4 0) rotate(135 32 32) translate(0 -2) translate(32 32) scale(1.14) translate(-32 -32)"/><path class="petal" d="M32 30.2C24.5 24.7 21.5 14.7 26 9.9c3.2-3.4 8.8-3.4 12 0 4.5 4.8 1.5 14.8-6 20.3z" transform="translate(-2.4 0) rotate(225 32 32) translate(0 -2) translate(32 32) scale(1.14) translate(-32 -32)"/><path class="petal" d="M32 30.2C24.5 24.7 21.5 14.7 26 9.9c3.2-3.4 8.8-3.4 12 0 4.5 4.8 1.5 14.8-6 20.3z" transform="translate(2.4 0) rotate(315 32 32) translate(0 -2) translate(32 32) scale(1.14) translate(-32 -32)"/></svg>АЛМАНАХ</a><nav class="places" aria-label="Основна навигация">{{template "places"}}</nav></div></header>{{end}}
{{- define "places"}}<a href="/">Днес</a><a href="/almanac">Алманах</a><a href="/friends">Приятели</a>{{end}}`

// The server's own pages: plain HTML in the app's style, no script, on the book's night blue (web/src/lib/heat.ts:
// the stage's „book“), the way back and the title on the stage, the page itself one sheet of paper.
var plainPage = template.Must(template.New("page").Parse(frame + `<!doctype html>
<html lang="bg" data-heat="book">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#101634">
<title>{{.Title}} · АЛМАНАХ</title>
{{with .Description}}<meta name="description" content="{{.}}">
{{end}}{{with .Canonical}}<link rel="canonical" href="{{.}}">
{{end}}<link rel="icon" href="/favicon.svg" type="image/svg+xml">
{{if .CSS}}<link rel="stylesheet" href="/{{.CSS}}">{{end}}
</head>
<body>
<div id="app">
{{template "header"}}
<main id="main" class="screen plain-page">
{{with .Back}}<a class="back" href="{{.Href}}"><span class="i i-left back-i" aria-hidden="true"></span>{{.Label}}</a>{{end}}<h1 class="page-h">{{.Title}}</h1>
<article class="paper prose">
{{.Body}}
</article>
</main>
<nav class="places-foot" aria-label="Основна навигация">{{template "places"}}</nav>
</div>
</body>
</html>
`))

// back is the way back a page of the server's own shows over its title: to where it's reached from in the game. On
// a phone with the game put on its screen there is no browser's own back (the manifest's standalone).
type back struct{ Href, Label string }

var privacyBody = template.Must(template.New("privacy").Parse(`
<p>АЛМАНАХ е безплатна игра. Пазим само каквото е нужно, за да работи, и нищо не продаваме: няма реклами, проследяване
и чужди скриптове.</p>

<h2>Кой стои зад играта</h2>
<p>Играта се поддържа от {{.Operator}}. Пиши на <a href="mailto:{{.Contact}}">{{range $i, $p := .ContactParts}}{{if $i}}<wbr>{{end}}{{$p}}{{end}}</a> за всичко, което засяга данните ти.</p>

<h2>Данните, които пазим</h2>
<ul>
<li><strong>Профилът ти</strong>: името, потребителското име и лицето, а имейла, ако го добавиш: за кода за вход и
за писмата на играта, които спираш с връзката във всяко от тях.</li>
<li><strong>Игрите ти</strong>: въпросите, отговорите и времето за тях, серията, споделените дни, Алманахът,
Вечерта (кога влезе в залата, отговорите ти и мястото ти) и Арената. За резултатите и класациите, и за да виждаме кои въпроси са лесни, трудни или сгрешени, колко играчи се
връщат и колко идват по споделена връзка. Игра на деня, започната по споделена връзка, помни коя е тя: за да научи този, който я сподели, че приятел е отговорил на въпроса му, и за да виждаш на резултата си кой ти я прати, докато нямаш приятели.</li>
<li><strong>Приятелите ти</strong> и поканите за приятелство, които пращаш (по потребителско име или имейл), и <strong>групите</strong>, в които влизаш по връзка, с името, което им дава този, който ги направи.</li>
<li><strong>Известията</strong>, ако ги включиш: адресът, на който браузърът ти ги получава. Минават шифровани през
услугата за известия на браузъра (на Google, Apple, Mozilla или Microsoft).</li>
<li><strong>Съобщенията ти за сгрешени въпроси</strong>: каквото напишеш в тях.</li>
<li><strong>Технически записи</strong>: заявките към сървъра и грешките в браузъра, за да пазим играта от
злоупотреби и да оправяме грешки. IP адресът ти се записва само към заявка, която не е минала.</li>
<li><strong>Бисквитки</strong>: само нужните за играта (за профила и входа). Няма бисквитки за проследяване.</li>
</ul>
<p>Основанието е, че без тези данни играта не работи (чл. 6, ал. 1, б. „б“ от Общия регламент относно защитата на
данните). За техническите записи и писмото при прекъсната серия това е законният ни интерес да пазим играта и да ти
напомним за серията (б. „е“), а за напомнянията по имейл, твоето съгласие, което оттегляш, като ги спреш (б. „а“).</p>

<h2>Какво виждат другите</h2>
<p>Всеки може да отвори Алманаха ти: името, потребителското име, лицето, серията и оценките в него. Името и резултатите ти се
виждат в класациите, а приятелите ти виждат и резултата ти за деня и месеца ви един срещу друг. Който има връзката към група, вижда името ѝ, колко души са в нея и кой води месеца; влезлите в нея виждат и верните отговори на всеки през месеца. Връзката, с която споделяш деня си, показва първото ти име в играта, лицето ти и един от въпросите, на които отговори вярно, без отговора. Приятел, който ти е пратил въпрос по връзка, вижда дали го знаеше. Във Вечерта
всеки вижда лицето ти в залата, а приятелите ти — и името ти; ако стигнеш до финала, името ти виждат всички, които са
изиграли деня. Имейла ти не вижда никой.</p>

<h2>Докога ги пазим</h2>
<p>Докато имаш профил. Профил на гост без имейл изчезва, щом с него играта не бъде отворена 400 дни. Покана по имейл
чака до 60 дни. Съобщение за грешка пазим, докато го прегледаме, и 30 дни след това. Техническите записи пазим до 14 дни, а
резервните копия на базата данни до месец.</p>

<h2>Кой още има достъп</h2>
<ul>
<li>Hetzner (Германия): сървърът на играта.</li>
<li>Cloudflare (САЩ): мрежата, през която минава всяка заявка, писмата до нас и резервните копия (пазени в ЕС).</li>
<li>Scaleway (Франция): изпраща писмата. Пази адреса, темата и кога е пратено всяко.</li>
<li>Google (САЩ): пощата, в която четем писмата ти.</li>
</ul>
<p>Cloudflare и Google пренасят данни в САЩ по Рамката за защита на данните между ЕС и САЩ.</p>

<h2 id="delete">Изтриване на профила</h2>
<p><a href="/settings">Алманах → Настройки → Изтрий профила</a>. Всичко изчезва веднага, а от резервните копия до месец.
Остават само дните с игра в бройките ни и съобщенията ти за грешки, без име и имейл, а при Scaleway адресът ти и кога
сме ти писали. Ако не
можеш да влезеш, пиши ни от имейла на профила.</p>

<h2>Правата ти</h2>
<p>Можеш да поискаш копие от данните си, да ги поправиш, изтриеш или ограничиш, да ги получиш във вид за друга услуга и
да възразиш срещу обработването им: пиши ни. Ако си под 14 години, добави имейл само със съгласието на родител. Можеш
да подадеш жалба до Комисията за защита на личните данни (<a href="https://www.cpdp.bg">cpdp.bg</a>).</p>

<p class="muted">Последна промяна: 10 декември 2026 г.</p>
`))

// emailParts is an email address cut where a narrow line may break it, after its @ and before a dot, never inside a
// word (the page puts a <wbr> between them, as the client's emailWords does: web/src/ui.ts).
func emailParts(email string) []string {
	var parts []string
	from := 0
	for i, r := range email {
		if r == '.' && i > from || i > 0 && email[i-1] == '@' {
			parts, from = append(parts, email[from:i]), i
		}
	}
	return append(parts, email[from:])
}

// privacy is the privacy notice. It says what the code does: every number it quotes is held to the constant it
// quotes by TestPrivacyQuotesTheCode, and the push services it names to push.Services. It's opened from
// Настройки, and from the sign-in page (?from=signin), where an email is asked for: its way back is to where it came
// from.
func (s *Server) privacy(w http.ResponseWriter, r *http.Request) {
	var body bytes.Buffer
	_ = privacyBody.Execute(&body, map[string]any{
		"Operator": s.cfg.Operator, "Contact": s.cfg.Contact, "ContactParts": emailParts(s.cfg.Contact),
	})
	way := &back{"/settings", "Настройки"}
	if r.URL.Query().Get("from") == "signin" {
		way = &back{"/signin", "Вход"}
	}
	s.plain(w, "Какво пазим и защо", way, template.HTML(body.String()), plainMeta{
		description: "Какво пази АЛМАНАХ за играчите си, защо и докога, кой стои зад играта и как да изтриеш профила си.",
		canonical:   s.cfg.PublicURL + "/privacy",
	})
}

// plainMeta is what a page of the server's own says of itself to a search: its description and its one address (none
// for a page that isn't for a search, as a mail's „no more of these“).
type plainMeta struct{ description, canonical string }

// plain draws a page of the server's own in the game's frame: the mark, the three places (in the bar on a big screen,
// at the foot on a phone) and the way back, if it has one.
func (s *Server) plain(w http.ResponseWriter, title string, way *back, body template.HTML, m plainMeta) {
	var out bytes.Buffer
	if err := plainPage.Execute(&out, map[string]any{
		"Title": title, "Back": way, "Body": body, "CSS": s.files()["app.css"],
		"Description": m.description, "Canonical": m.canonical,
	}); err != nil {
		http.Error(w, "Нещо се обърка при нас. Опитай пак след малко.", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", private) // /admin and a mail's „no more of these“ are one person's
	w.Header().Set("Vary", "Cookie")
	_, _ = w.Write(out.Bytes())
}

// securityTxt says where to report a vulnerability (RFC 9116). Its expiry moves with each day, so it never lapses.
func (s *Server) securityTxt(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	fmt.Fprintf(w, "Contact: https://github.com/almanac-bg/almanac/security/advisories/new\nContact: mailto:%s\n"+
		"Expires: %s\nPreferred-Languages: bg, en\nCanonical: %s/.well-known/security.txt\n",
		s.cfg.Contact, time.Now().AddDate(1, 0, 0).UTC().Format(time.RFC3339), s.cfg.PublicURL)
}
