package server

import (
	"bytes"
	"html/template"
	"net/http"
)

// /admin's pages, as they look: as wide as the game's pages, one column on a phone, the tables that scroll sideways
// fading at the edge they go on to. Its style is admin.css, loaded only here.

// adminSections are /admin's parts, as its menu names them: on /admin, but the questions, on a page of their own.
var adminSections = []struct{ ID, Name string }{
	{"days", "По дни"}, {"players", "Играчи"},
}

var adminFrame = template.Must(template.New("admin-page").Parse(frame + `<!doctype html>
<html lang="bg">
<head>
<meta charset="utf-8">
` + pageColours + `
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{.Title}} · АЛМАНАХ</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
{{if .CSS}}<link rel="stylesheet" href="/{{.CSS}}">{{end}}
{{if .AdminCSS}}<link rel="stylesheet" href="/{{.AdminCSS}}">{{end}}
</head>
<body>
<div id="app" class="admin-app">
{{template "header"}}
<main class="admin">
<h1>{{.Title}}</h1>
<nav class="admin-nav" aria-label="Части">{{range .Sections}}<a href="/admin#{{.ID}}">{{.Name}}</a>{{end}}<a href="/admin/questions"{{if eq $.Title "Въпроси"}} aria-current="page"{{end}}>Въпроси</a></nav>
{{.Body}}
</main>
</div>
</body>
</html>
`))

// adminPage sends one of /admin's pages.
func (s *Server) adminPage(w http.ResponseWriter, title string, body template.HTML) {
	var out bytes.Buffer
	m := s.files()
	if err := adminFrame.Execute(&out, map[string]any{
		"Title": title, "Body": body, "CSS": m["app.css"], "AdminCSS": m["admin.css"], "Sections": adminSections,
	}); err != nil {
		http.Error(w, "Нещо се обърка при нас. Опитай пак след малко.", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", private)
	w.Header().Set("Vary", "Cookie")
	_, _ = w.Write(out.Bytes())
}

var adminBody = template.Must(template.New("admin").Funcs(template.FuncMap{"n": sayInt}).Parse(`
<p>{{n .Players}} {{if eq .Players 1}}играч{{else}}играчи{{end}} ({{n .WithEmail}} с имейл). Завършили днешния брой — {{n .DayToday}}.{{if .DayScripted}}
Скрити резултати от игри, завършени по-бързо, отколкото е възможно за човек — {{n .DayScripted}}.{{end}}
В банката има {{n .Questions}} {{if eq .Questions 1}}въпрос{{else}}въпроса{{end}}, от които {{n .Live}} в игра.</p>

<section class="admin-section" id="days">
<h2>По дни</h2>
<details class="admin-help">
<summary>Как се изчисляват показателите</summary>
<p class="muted">В „Играли“ броим всеки, стигнал до поне един въпрос в която и да е игра през деня, дори без да отговори.
Изключваме екипа на играта и игрите с неестествено бързи отговори. „Нови“ са играчите, които играят за първи път през този ден.
„След 1 ден“, „След 7 дни“ и „След 30 дни“ показват колко от тях са играли пак точно тогава.</p>
<p class="muted">„Споделени“ показва за колко резултата от съответния брой е създадена връзка за споделяне.
„Нови по връзка“ са играчите, започнали първата си игра от споделена връзка към броя на деня.
Отчитаме само дали са дошли по връзка, без да пазим чия е тя. Ако после влязат в по-стар профил, отпадат от броя на новите.</p>
<p class="muted">Редът „Общо“ обединява данните за всички показани дни. За всеки срок броим само новите играчи,
за които този срок вече е изтекъл.</p>
</details>
<div class="table-scroll" tabindex="0" role="region" aria-label="Статистика по дни"><table class="admin-table"><thead><tr><th>Ден</th><th class="num">Играли</th><th class="num">Нови</th><th class="num">Споделени</th><th class="num">Нови по връзка</th><th class="num">След 1 ден</th><th class="num">След 7 дни</th><th class="num">След 30 дни</th></tr></thead><tbody>
{{with .Pooled}}<tr><td><strong>{{.Day}}</strong></td><td class="num">—</td><td class="num"><strong>{{n .New}}</strong></td><td class="num"><strong>{{n .Shared}}</strong></td><td class="num"><strong>{{n .ByLink}}</strong></td>{{range .Back}}<td class="num"><strong>{{.}}</strong></td>{{end}}</tr>{{end}}
{{range .Days}}<tr><td>{{.Day}}</td><td class="num">{{n .Played}}</td><td class="num">{{n .New}}</td><td class="num">{{n .Shared}}</td><td class="num">{{n .ByLink}}</td>{{range .Back}}<td class="num">{{.}}</td>{{end}}</tr>{{end}}
</tbody></table></div>
</section>
`))

var adminQuestionsBody = template.Must(template.New("admin-questions").Funcs(template.FuncMap{"withWord": withWord, "n": sayInt}).Parse(`
<section class="admin-section" id="reports">
<h2>Доклади ({{.ReportsOpen}} за {{.QuestionsReported}} {{if eq .QuestionsReported 1}}въпрос{{else}}въпроса{{end}})</h2>
{{if gt .QuestionsReported (len .Reported)}}<p class="muted">Тук са последно докладваните {{len .Reported}}. Другите се
показват, щом тези бъдат прегледани.</p>{{end}}
<div class="reports">
{{range .Reported}}
<section class="reviewed">
<p class="muted">{{.ID}} · {{.Category}}</p>
<h3>{{.Text}}</h3>
<p>Отговор: <strong>{{.Answer}}</strong></p>
<ul>{{range .Reports}}<li>{{.Line}}{{if .Player}} <form method="post"
action="/admin/players/{{.Player}}/reports/resolve"><button class="link">Отбележи всички доклади от този играч като прегледани</button></form>{{end}}</li>{{end}}</ul>
{{if gt .More 0}}<p class="muted">И още {{.More}}.</p>{{end}}
<form method="post" action="/admin/reports/{{.ID}}/resolve"><button class="link">Отбележи като прегледано</button></form>
</section>
{{else}}<p class="muted">Няма нови.</p>{{end}}
</div>
</section>

<section class="admin-section" id="suspects">
<h2>Под съмнение ({{n .SuspectsAll}})</h2>
<p class="muted">Свери посочения отговор с надежден източник. Тук попадат въпроси, при които
играчите по-често избират един и същ грешен отговор, повечето оценяват твърдението по обратния начин или дават числа
извън допустимите граници в една и съща посока.{{if gt .SuspectsAll (len .Suspects)}} Показани са {{len .Suspects}} с най-много отговори.{{end}}</p>
<div class="table-scroll" tabindex="0" role="region" aria-label="Под съмнение"><table class="admin-table"><thead><tr><th>Въпрос</th><th class="num">Отговори</th></tr></thead><tbody>
{{range .Suspects}}<tr><td>{{.ID}} · {{.Text}}<br><span class="muted">{{.Answer}} · {{.Says}}</span></td><td class="num">{{n .Answers}}</td></tr>
{{else}}<tr><td colspan="2" class="muted">Няма.</td></tr>{{end}}
</tbody></table></div>
</section>

<div class="admin-pair">
<section class="admin-section" id="hardest">
<h2>Най-трудните</h2>
<p class="muted">Въпроси с поне 10 отговора, подредени по дял на верните отговори.</p>
<div class="table-scroll" tabindex="0" role="region" aria-label="Най-трудните въпроси"><table class="admin-table"><thead><tr><th>Въпрос</th><th class="num">Отговори</th><th class="num">Верни</th></tr></thead><tbody>
{{range .Hardest}}<tr><td>{{.ID}} · {{.Text}}<br><span class="muted">{{.Answer}}{{if .Lure}} · грешат най-често {{withWord .Lure}}{{end}}</span></td>
<td class="num">{{n .Answers}}</td><td class="num">{{.Share}}&nbsp;%</td></tr>{{else}}<tr><td colspan="3" class="muted">Още няма достатъчно отговори.</td></tr>{{end}}
</tbody></table></div>
</section>

<section class="admin-section" id="easiest">
<h2>Най-лесните</h2>
<p class="muted">Въпроси с поне 10 отговора, подредени по дял на верните отговори.</p>
<div class="table-scroll" tabindex="0" role="region" aria-label="Най-лесните въпроси"><table class="admin-table"><thead><tr><th>Въпрос</th><th class="num">Отговори</th><th class="num">Верни</th></tr></thead><tbody>
{{range .Easiest}}<tr><td>{{.ID}} · {{.Text}}<br><span class="muted">{{.Answer}}</span></td><td class="num">{{n .Answers}}</td><td class="num">{{.Share}}&nbsp;%</td></tr>
{{else}}<tr><td colspan="3" class="muted">Още няма достатъчно отговори.</td></tr>{{end}}
</tbody></table></div>
</section>
</div>

{{if .TimedOut}}<section class="admin-section" id="clock">
<h2>Изтекло време</h2>
<p class="muted">Дял на въпросите с изтекло време за отговор през последните 28 дни по вид въпрос. Целта е под 2 %.</p>
<div class="table-scroll" tabindex="0" role="region" aria-label="Изтекло време"><table class="admin-table"><thead><tr><th>Вид въпрос</th><th class="num">Изтекло време</th></tr></thead><tbody>
{{range .TimedOut}}<tr><td>{{.Name}}</td><td class="num">{{.Share}}</td></tr>{{end}}
</tbody></table></div>
</section>{{end}}
`))
