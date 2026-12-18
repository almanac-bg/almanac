package bank

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// sampleCopy copies the public sample to a scratch bank a test may change.
func sampleCopy(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS(sample)); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestAddPutsABatchIn(t *testing.T) {
	dir := sampleCopy(t)
	b := loadSample(t)
	_, next := b.NextID("general")
	old := b.Live("general", "choice")[0].Base().ID
	today := today()
	batch := t.TempDir()
	id := "gen-" + strconv.Itoa(next)
	write(t, filepath.Join(batch, "general.json"), `[
  {"id": "`+id+`", "type": "choice", "difficulty": "easy", "text": "В коя планина извира река Искър?", "answer": "Рила",
   "wrong": ["Пирин", "Витоша", "Странджа"], "fact": "Рила е най-старият национален парк в България, обявен през 1992 г.",
   "added": "`+today+`", "updated": "`+today+`", "bg": true, "theme": "other", "sources": ["https://bg.wikipedia.org/wiki/Рила"]}
]`)
	write(t, filepath.Join(batch, RetireFile), `[{"id": "`+old+`", "why": "twin", "by": "`+id+`"}]`)

	before, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json"))
	res, err := Add(dir, batch, "new-questions test", true)
	if err != nil || res.Added != 1 || res.Retired != 1 || res.Sizes[0] != (CategoryCount{"general", len(b.Live("general", ""))}) {
		t.Fatalf("a dry run: %+v, %v", res, err)
	}
	if after, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json")); string(after) != string(before) {
		t.Fatal("a dry run changed the bank")
	}
	if res, err := Add(dir, batch, "new-questions test", false); err != nil || res.Added != 1 || res.Retired != 1 {
		t.Fatalf("added: %+v, %v", res, err)
	}
	after, problems := Load(dir)
	if after == nil {
		t.Fatalf("the bank doesn't load after the batch: %v", problems)
	}
	if q, ok := after.Get(id); !ok || q.Base().Category != "general" {
		t.Errorf("%s isn't in general", id)
	}
	if q, _ := after.Get(old); !q.Extra().Retired || q.Extra().RetiredWhy != "twin" || q.Extra().ReplacedBy != id {
		t.Errorf("%s isn't retired as a twin replaced by %s: %+v", old, id, q.Extra())
	}
	if q, _ := after.Get(id); q.Extra().Checked != today || q.Extra().CheckedBy != "new-questions test" {
		t.Errorf("%s isn't marked checked: %+v", id, q.Extra())
	}
	data, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json"))
	if want, _ := Format(after.InCategory("general")); string(data) != string(want) {
		t.Error("general.json isn't in the bank's format after the batch")
	}
}

// A question is retired by its replacement, one the batch brings or one live in the bank already; never by a question
// that isn't there, is retired, or leaves with it.
func TestAddRetiresByALiveReplacement(t *testing.T) {
	dir := sampleCopy(t)
	retire := func(body string, changed ...string) error {
		batch := t.TempDir()
		write(t, filepath.Join(batch, RetireFile), body)
		if len(changed) > 0 {
			write(t, filepath.Join(batch, "general.json"), "["+strings.Join(changed, ",")+"]")
		}
		_, err := Add(dir, batch, "", false)
		return err
	}
	if err := retire(`[{"id": "gen-002", "why": "weak", "by": "gen-003"}]`); err != nil {
		t.Fatalf("retiring by a live question: %v", err)
	}
	after, problems := Load(dir)
	if after == nil {
		t.Fatalf("the bank doesn't load after the retirement: %v", problems)
	}
	if q, _ := after.Get("gen-002"); !q.Extra().Retired || q.Extra().RetiredWhy != "weak" || q.Extra().ReplacedBy != "gen-003" {
		t.Errorf("gen-002 isn't retired as weak, replaced by gen-003: %+v", q.Extra())
	}

	before, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json"))
	// gen-005 as the bank has it, for a batch that changes it.
	var five string
	for _, q := range after.InCategory("general") {
		if q.Base().ID == "gen-005" {
			data, _ := json.Marshal(q)
			five = string(data)
		}
	}
	const gone, retired = "neither in the batch nor live in the bank", "which the batch retires too"
	for name, c := range map[string]struct {
		body, want string
		changed    []string
	}{
		"by a question the bank hasn't": {`[{"id": "gen-004", "why": "weak", "by": "gen-99999"}]`, gone, nil},
		"by a retired question":         {`[{"id": "gen-004", "why": "weak", "by": "gen-002"}]`, gone, nil},
		"by a question retired with it": {`[{"id": "gen-004", "why": "weak", "by": "gen-005"}, {"id": "gen-005", "why": "weak"}]`, retired, nil},
		"by one the batch has and retires": {`[{"id": "gen-004", "why": "weak", "by": "gen-005"}, {"id": "gen-005", "why": "weak"}]`,
			retired, []string{five}},
		"by itself": {`[{"id": "gen-004", "why": "weak", "by": "gen-004"}]`, retired, nil},
	} {
		t.Run(name, func(t *testing.T) {
			if err := retire(c.body, c.changed...); err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("want a refusal (%s), got %v", c.want, err)
			}
			if after, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json")); string(after) != string(before) {
				t.Error("a refused batch changed the bank")
			}
		})
	}
}

func TestAddWritesNothingUnlessAllOfItHolds(t *testing.T) {
	b := loadSample(t)
	_, next := b.NextID("general")
	today := today()
	question := func(id, wrong string) string {
		return `{"id": "` + id + `", "type": "choice", "difficulty": "easy", "text": "Кое?", "answer": "А",
		"wrong": [` + wrong + `], "fact": "Факт.", "added": "` + today + `", "updated": "` + today + `"}`
	}
	good := `"Б", "В", "Г"`
	for name, c := range map[string]struct {
		files map[string]string
		want  string
	}{
		"another category's id":               {map[string]string{"general.json": "[" + question("his-"+strconv.Itoa(next), good) + "]"}, "not an id of general"},
		"a broken question":                   {map[string]string{"general.json": "[" + question("gen-"+strconv.Itoa(next), `"Б", "В"`) + "]"}, "exactly 3 wrong"},
		"an unknown field":                    {map[string]string{"general.json": "[" + strings.Replace(question("gen-"+strconv.Itoa(next), good), "{", `{"typo": 1, `, 1) + "]"}, "unknown field"},
		"retiring a question the bank hasn't": {map[string]string{RetireFile: `[{"id": "gen-99999", "why": "wrong"}]`}, "no such question"},
		"retiring without a reason":           {map[string]string{RetireFile: `[{"id": "gen-001", "why": "old"}]`}, "why is one of"},
		"a stray file":                        {map[string]string{"notes.json": `[]`}, "not a category's file"},
		"a rule a new question breaks":        {map[string]string{"general.json": "[" + strings.NewReplacer("Кое?", "Кое", `"added": "`+today, `"sources": ["https://bg.wikipedia.org"], "checked": "`+today+`", "checkedBy": "t", "added": "`+today).Replace(question("gen-"+strconv.Itoa(next), good)) + "]"}, "[ending]"},
	} {
		t.Run(name, func(t *testing.T) {
			dir := sampleCopy(t)
			before, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json"))
			batch := t.TempDir()
			for f, body := range c.files {
				write(t, filepath.Join(batch, f), body)
			}
			if _, err := Add(dir, batch, "", false); err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("want an error with %q, got %v", c.want, err)
			}
			if after, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json")); string(after) != string(before) {
				t.Error("a failed batch changed the bank")
			}
		})
	}
}

// edited is a bank's question as a batch's file has it (a JSON array of one), with edit made to its fields.
func edited(t *testing.T, b *Bank, id string, edit func(m map[string]any)) string {
	t.Helper()
	q, ok := b.Get(id)
	if !ok {
		t.Fatalf("no %s", id)
	}
	data, _ := Format([]Question{q})
	var qs []map[string]any
	if err := json.Unmarshal(data, &qs); err != nil {
		t.Fatal(err)
	}
	edit(qs[0])
	out, _ := json.Marshal(qs)
	return string(out)
}

// A batch changes a question whose id the bank has, whole and in its place: updated today, changed today only if what
// it asks changed, added as it was; a new one takes the next number, as ever.
func TestAddChangesQuestions(t *testing.T) {
	dir := sampleCopy(t)
	b := loadSample(t)
	today := today()
	_, next := b.NextID("general")
	added := "gen-" + strconv.Itoa(next)
	first, second := edited(t, b, "gen-001", func(m map[string]any) {
		m["text"], m["changed"], m["updated"] = "На коя дата си връзваме мартеници?", today, today
		m["sources"] = []string{"https://bg.wikipedia.org/wiki/Мартеница"} // a change has its sources (TouchedFrom)
	}), edited(t, b, "gen-002", func(m map[string]any) {
		m["fact"], m["updated"], m["difficulty"] = "Празникът е официален от 1990 г.", today, "medium"
		m["sources"] = []string{"https://bg.wikipedia.org/wiki/Мартеница"}
	})
	batch := t.TempDir()
	write(t, filepath.Join(batch, "general.json"), "["+strings.Trim(first, "[]")+", "+strings.Trim(second, "[]")+`,
  {"id": "`+added+`", "type": "choice", "difficulty": "easy", "text": "В коя планина извира река Искър?", "answer": "Рила",
   "wrong": ["Пирин", "Витоша", "Странджа"], "fact": "Рила е най-старият национален парк в България, обявен през 1992 г.",
   "added": "`+today+`", "updated": "`+today+`", "bg": true, "theme": "other", "sources": ["https://bg.wikipedia.org/wiki/Рила"]}]`)

	before, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json"))
	if res, err := Add(dir, batch, "content-pass test", true); err != nil || res.Added != 1 || res.Changed != 2 || res.Retired != 0 {
		t.Fatalf("a dry run: %+v, %v", res, err)
	}
	if after, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json")); string(after) != string(before) {
		t.Fatal("a dry run changed the bank")
	}
	if res, err := Add(dir, batch, "content-pass test", false); err != nil || res.Added != 1 || res.Changed != 2 {
		t.Fatalf("changed: %+v, %v", res, err)
	}
	after, problems := Load(dir)
	if after == nil {
		t.Fatalf("the bank doesn't load after the batch: %v", problems)
	}
	gen := after.InCategory("general")
	if gen[0].Base().ID != "gen-001" || gen[1].Base().ID != "gen-002" || gen[len(gen)-1].Base().ID != added {
		t.Error("a changed question moved from its place, or a new one isn't at the end")
	}
	if len(gen) != len(b.InCategory("general"))+1 {
		t.Errorf("general has %d questions, want %d", len(gen), len(b.InCategory("general"))+1)
	}
	q1, _ := after.Get("gen-001")
	if q1.Base().Text != "На коя дата си връзваме мартеници?" || q1.Extra().Changed != today || q1.Extra().Updated != today {
		t.Errorf("gen-001: %q %+v", q1.Base().Text, q1.Extra())
	}
	q2, _ := after.Get("gen-002")
	was, _ := b.Get("gen-002")
	if q2.Extra().Fact == "" || q2.Base().Difficulty != Medium || q2.Extra().Changed != was.Extra().Changed || q2.Extra().Added != was.Extra().Added {
		t.Errorf("gen-002: %+v", q2.Extra())
	}
	for _, q := range []Question{q1, q2} {
		if q.Extra().Checked != today || q.Extra().CheckedBy != "content-pass test" {
			t.Errorf("%s isn't marked checked: %+v", q.Base().ID, q.Extra())
		}
	}
}

func TestAddChangesOnlyByTheRules(t *testing.T) {
	b := loadSample(t)
	today := today()
	dated := func(m map[string]any) { m["updated"] = today }
	for name, c := range map[string]struct {
		files map[string]string
		want  string
	}{
		"updated not today": {map[string]string{"general.json": edited(t, b, "gen-001", func(m map[string]any) {
			m["fact"], m["updated"] = "Факт.", "2026-11-01"
		})}, "a change sets updated to today"},
		"asked changed, not changed today": {map[string]string{"general.json": edited(t, b, "gen-001", func(m map[string]any) {
			dated(m)
			m["answer"] = "1 март (Баба Марта)"
		})}, "what it asks changed (answer): changed is today"},
		"only the fact changed, changed moved": {map[string]string{"general.json": edited(t, b, "gen-001", func(m map[string]any) {
			dated(m)
			m["fact"], m["changed"] = "Факт.", today
		})}, "changed stays as the bank has it"},
		"added moved": {map[string]string{"general.json": edited(t, b, "gen-001", func(m map[string]any) {
			dated(m)
			m["fact"], m["added"] = "Факт.", today
		})}, "added stays as the bank has it"},
		"a fact written anew, too long": {map[string]string{"general.json": edited(t, b, "gen-001", func(m map[string]any) {
			dated(m)
			m["fact"] = strings.Repeat("Дълъг факт за празника. ", 6) + "Край."
		})}, "a fact written anew is at most 140 characters"},
		"the same as the bank's": {map[string]string{"general.json": edited(t, b, "gen-001", dated)}, "the same as the bank's"},
		"another category's question": {map[string]string{"general.json": edited(t, b, "his-001", func(m map[string]any) {
			dated(m)
			m["fact"] = "Факт."
		})}, "a question of history"},
		"twice in a batch": {map[string]string{"general.json": func() string {
			one := strings.Trim(edited(t, b, "gen-001", func(m map[string]any) {
				dated(m)
				m["fact"] = "Факт."
			}), "[]")
			return "[" + one + ", " + one + "]"
		}()}, "twice in the batch"},
		"changed and retired": {map[string]string{
			"general.json": edited(t, b, "gen-001", func(m map[string]any) {
				dated(m)
				m["fact"] = "Факт."
			}),
			RetireFile: `[{"id": "gen-001", "why": "weak"}]`,
		}, "changed and retired in one batch"},
	} {
		t.Run(name, func(t *testing.T) {
			dir := sampleCopy(t)
			before, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json"))
			batch := t.TempDir()
			for f, body := range c.files {
				write(t, filepath.Join(batch, f), body)
			}
			if _, err := Add(dir, batch, "", false); err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("want an error with %q, got %v", c.want, err)
			}
			if after, _ := os.ReadFile(filepath.Join(dir, QuestionsDir, "general.json")); string(after) != string(before) {
				t.Error("a failed batch changed the bank")
			}
		})
	}

	// A retired question stays as it left play.
	dir := sampleCopy(t)
	batch := t.TempDir()
	write(t, filepath.Join(batch, RetireFile), `[{"id": "gen-002", "why": "weak"}]`)
	if _, err := Add(dir, batch, "", false); err != nil {
		t.Fatal(err)
	}
	batch = t.TempDir()
	write(t, filepath.Join(batch, "general.json"), edited(t, b, "gen-002", func(m map[string]any) {
		dated(m)
		m["fact"] = "Факт."
	}))
	if _, err := Add(dir, batch, "", false); err == nil || !strings.Contains(err.Error(), "a retired question isn't changed") {
		t.Fatalf("changed a retired question: %v", err)
	}
}

// What a question asks is its text, answer, options, pictures, a number's terms…; its fact, labels and a picture's
// credit aren't.
func TestAskedChanges(t *testing.T) {
	b := loadSample(t)
	for _, c := range []struct {
		id   string
		edit func(q Question)
		want string
	}{
		{"gen-001", func(q Question) { q.Extra().Fact = "Факт." }, ""},
		{"gen-001", func(q Question) { q.Base().Difficulty = Hard; q.Extra().BG = false; q.Extra().On = []string{"03-01"} }, ""},
		{"gen-001", func(q Question) { q.(*Choice).Wrong[0] = "2 март" }, "wrong"},
		{"gen-001", func(q Question) { q.Base().Text = "Кога?" }, "text"},
		{"geo-901", func(q Question) { q.Extra().Image.Credit = "Някой" }, ""},
		{"geo-901", func(q Question) { q.Extra().Image.File = "0123456789abcdef.webp" }, "image"},
	} {
		old, _ := b.Get(c.id)
		data, _ := Format([]Question{old})
		qs, err := decodeFile(data, old.Base().Category, func(int, string, string) {})
		if err != nil {
			t.Fatal(err)
		}
		q := qs[0].q
		c.edit(q)
		if got := strings.Join(askedChanges(old, q), ", "); got != c.want {
			t.Errorf("%s: asked changes %q, want %q", c.id, got, c.want)
		}
	}
	// A number's terms, an order's items.
	for _, typ := range []string{"number", "order"} {
		old := b.Live("", typ)[0]
		data, _ := Format([]Question{old})
		qs, _ := decodeFile(data, old.Base().Category, func(int, string, string) {})
		switch q := qs[0].q.(type) {
		case *Number:
			q.Tolerance++
		case *Order:
			q.Items[0].Value++
		}
		if got := askedChanges(old, qs[0].q); len(got) != 1 {
			t.Errorf("%s: asked changes %v", typ, got)
		}
	}
}

func write(t *testing.T, path, body string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

// A batch brings its waivers: a new question that breaks a rule for a reason goes in with the waiver that says it,
// which neither goes in alone (the question is refused without the waiver, the waiver errs without the question).
func TestAddTakesABatchsWaivers(t *testing.T) {
	b := loadSample(t)
	_, next := b.NextID("general")
	id := "gen-" + strconv.Itoa(next)
	today := today()
	// A proverb to finish: no „?“ at its end, by design.
	question := `[{"id": "` + id + `", "type": "choice", "difficulty": "easy", "text": "Довърши поговорката: „Капка по капка…“",
  "answer": "вир става", "wrong": ["море става", "река става", "дъжд става"], "fact": "Поговорката учи на търпение и пестеливост.",
  "added": "` + today + `", "updated": "` + today + `", "bg": true, "theme": "other", "sources": ["https://bg.wikipedia.org/wiki/Поговорка"],
  "checked": "` + today + `", "checkedBy": "t"}]`
	waiver := `[{"id": "` + id + `", "rule": "ending", "why": "a proverb to finish: <the player> ends it & the text doesn't"}]`

	dir := sampleCopy(t)
	batch := t.TempDir()
	write(t, filepath.Join(batch, "general.json"), question)
	if _, err := Add(dir, batch, "", false); err == nil || !strings.Contains(err.Error(), "[ending]") {
		t.Fatalf("without its waiver the question is refused by the ending rule: %v", err)
	}
	write(t, filepath.Join(batch, WaiversFile), waiver)
	res, err := Add(dir, batch, "", true)
	if err != nil || res.Added != 1 || res.Waived != 1 {
		t.Fatalf("a dry run: %+v, %v", res, err)
	}
	if _, err := os.Stat(filepath.Join(dir, WaiversFile)); err == nil {
		t.Fatal("a dry run wrote the bank's waivers")
	}
	if res, err := Add(dir, batch, "", false); err != nil || res.Added != 1 || res.Waived != 1 || len(res.Warnings) != 0 {
		t.Fatalf("added: %+v, %v", res, err)
	}
	after, problems := Check(dir)
	if after == nil {
		t.Fatalf("the bank doesn't check after the batch: %v", problems)
	}
	if len(after.waivers) != 1 || after.waivers[0].ID != id || after.waivers[0].Rule != "ending" {
		t.Errorf("the bank's waivers: %+v", after.waivers)
	}
	// As the bank's file keeps them: a space a level, its signs as written, a newline at its end.
	data, _ := os.ReadFile(filepath.Join(dir, WaiversFile))
	if want := "[\n {\n  \"id\": \"" + id + "\",\n  \"rule\": \"ending\",\n  \"why\": \"a proverb to finish: <the player> ends it & the text doesn't\"\n }\n]\n"; string(data) != want {
		t.Errorf("the waivers' file:\n%s\nwant:\n%s", data, want)
	}

	// A second batch's waiver joins the first, which stays as it was; one that waives nothing is warned of.
	other := b.Live("general", "choice")[0].Base().ID
	batch = t.TempDir()
	write(t, filepath.Join(batch, WaiversFile), `[{"id": "`+other+`", "rule": "ending", "why": "nothing to waive here"}]`)
	res, err = Add(dir, batch, "", false)
	if err != nil || res.Waived != 1 || len(res.Warnings) != 1 || res.Warnings[0].Rule != RuleWaiver {
		t.Fatalf("a waiver that waives nothing is warned of: %+v, %v", res, err)
	}
	if ws, _ := readWaivers(dir); len(ws) != 2 || ws[0].ID != id || ws[1].ID != other {
		t.Errorf("the bank's waivers after the second batch: %+v", ws)
	}
}

// A batch's waivers are held to what the bank's own are, and to the batch: none the bank has, none twice, none for a
// question the batch retires, each for a question and a rule there are, with its reason; and one of a rule over two
// questions names the other one, as none of a rule about one question does.
func TestAddRefusesWaiversThatDontHold(t *testing.T) {
	b := loadSample(t)
	live := b.Live("general", "choice")
	one, two := live[0].Base().ID, live[1].Base().ID
	w := func(id, rule, why string) string {
		return `{"id": "` + id + `", "rule": "` + rule + `", "why": "` + why + `"}`
	}
	with := func(id, rule, other string) string {
		return `{"id": "` + id + `", "rule": "` + rule + `", "with": ["` + other + `"], "why": "two things"}`
	}
	for name, c := range map[string]struct {
		bank  string // the bank's waivers before the batch
		files map[string]string
		want  string
	}{
		"one the bank has":                            {"[" + w(one, "ending", "said") + "]", map[string]string{WaiversFile: "[" + w(one, "ending", "said again") + "]"}, "the bank has a waiver of ending for it already"},
		"one twice":                                   {"", map[string]string{WaiversFile: "[" + w(one, "ending", "a") + "," + w(one, "ending", "b") + "]"}, "ending twice in the batch"},
		"for a question it retires":                   {"", map[string]string{WaiversFile: "[" + w(one, "ending", "a") + "]", RetireFile: `[{"id": "` + one + `", "why": "weak"}]`}, "the batch retires it"},
		"for a question there isn't":                  {"", map[string]string{WaiversFile: "[" + w("gen-99999", "ending", "a") + "]"}, "gen-99999: no such question"},
		"for a rule there isn't":                      {"", map[string]string{WaiversFile: "[" + w(two, "endings", "a") + "]"}, "no such rule: endings"},
		"without a reason":                            {"", map[string]string{WaiversFile: "[" + w(two, "ending", "") + "]"}, "a waiver says why"},
		"with a field it doesn't have":                {"", map[string]string{WaiversFile: `[{"id": "` + two + `", "rule": "ending", "why": "a", "note": "x"}]`}, "unknown field"},
		"with a question the bank's is with":          {"[" + with(one, "near", two) + "]", map[string]string{WaiversFile: "[" + with(one, "near", two) + "]"}, "the bank has a waiver of near for it with " + two + " already"},
		"of all, of a rule over two questions":        {"", map[string]string{WaiversFile: "[" + w(one, "twin", "a") + "]"}, "twin is a rule over two questions: its waiver names the other one (with)"},
		"of all, where the bank's names whom":         {"[" + with(one, "near", two) + "]", map[string]string{WaiversFile: "[" + w(one, "near", "a") + "]"}, "near is a rule over two questions: its waiver names the other one (with)"},
		"with a question, of a rule about one":        {"", map[string]string{WaiversFile: "[" + with(one, "ending", two) + "]"}, "ending is a rule about one question: its waiver names no other (with)"},
		"with a question, where the bank's is of all": {"[" + w(one, "near", "said") + "]", map[string]string{WaiversFile: "[" + with(one, "near", two) + "]"}, "the bank has a waiver of near for it already"},
		"with one question twice":                     {"", map[string]string{WaiversFile: "[" + with(one, "near", two) + "," + with(one, "near", two) + "]"}, "near twice in the batch"},
		"with a question there isn't":                 {"", map[string]string{WaiversFile: "[" + with(two, "near", "gen-99999") + "]"}, "with: no such question: gen-99999"},
		"with its own question":                       {"", map[string]string{WaiversFile: "[" + with(two, "near", two) + "]"}, "names the other question, not its own"},
	} {
		t.Run(name, func(t *testing.T) {
			dir := sampleCopy(t)
			if c.bank != "" {
				write(t, filepath.Join(dir, WaiversFile), c.bank)
			}
			before, _ := os.ReadFile(filepath.Join(dir, WaiversFile))
			batch := t.TempDir()
			for f, body := range c.files {
				write(t, filepath.Join(batch, f), body)
			}
			if _, err := Add(dir, batch, "", false); err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("want an error with %q, got %v", c.want, err)
			}
			if after, _ := os.ReadFile(filepath.Join(dir, WaiversFile)); string(after) != string(before) {
				t.Error("a failed batch changed the bank's waivers")
			}
		})
	}
}

// A change to a question that a waiver of the bank joins with another is told to read that one again: the waiver
// lifts whatever its rule finds between the two, what the change brings too. From either side of the pair; never for
// a label's change, which says nothing new, nor for a waiver of a rule about one question.
func TestAddNamesTheWaivedPairsAChangeTouches(t *testing.T) {
	b := loadSample(t)
	today := today()
	fact := func(m map[string]any) { m["fact"] = "Празникът е официален от 1990 г." }
	label := func(m map[string]any) { m["difficulty"] = "hard" }
	near := func(with string) string {
		return `[{"id": "gen-001", "rule": "near", "with": [` + with + `], "why": "two things"}]`
	}
	for name, c := range map[string]struct {
		waivers string
		id      string
		edit    func(m map[string]any)
		want    []string
	}{
		"its own waiver":                   {near(`"gen-002"`), "gen-001", fact, []string{"gen-001: near is waived between it and gen-002 for"}},
		"the other question's waiver":      {near(`"gen-002"`), "gen-002", fact, []string{"gen-002: near is waived between it and gen-001 for"}},
		"with several":                     {near(`"gen-002", "gen-003"`), "gen-001", fact, []string{"gen-001: near is waived between it and gen-002, gen-003 for"}},
		"one of several":                   {near(`"gen-002", "gen-003"`), "gen-003", fact, []string{"gen-003: near is waived between it and gen-001 for"}},
		"a question no waiver names":       {near(`"gen-002"`), "gen-003", fact, nil},
		"a label's change":                 {near(`"gen-002"`), "gen-001", label, nil},
		"a waiver of a rule about one":     {`[{"id": "gen-001", "rule": "ending", "why": "a proverb"}]`, "gen-001", fact, nil},
		"a waiver that names no other one": {`[{"id": "gen-001", "rule": "near", "why": "two things"}]`, "gen-001", fact, nil},
	} {
		t.Run(name, func(t *testing.T) {
			dir := sampleCopy(t)
			write(t, filepath.Join(dir, WaiversFile), c.waivers)
			batch := t.TempDir()
			write(t, filepath.Join(batch, "general.json"), edited(t, b, c.id, func(m map[string]any) {
				m["updated"], m["sources"] = today, []string{"https://bg.wikipedia.org/wiki/Мартеница"}
				c.edit(m)
			}))
			res, err := Add(dir, batch, "a test", true) // a change says who checked it (TouchedFrom)
			if err != nil {
				t.Fatal(err)
			}
			var got []string
			for _, p := range res.Warnings {
				if before, _, ok := strings.Cut(p.Msg, " what they said before this change"); ok && p.Rule == RuleWaiver && p.File == WaiversFile {
					got = append(got, p.ID+": "+before)
				}
			}
			if !slices.Equal(got, c.want) {
				t.Errorf("told %q, want %q (all of it: %v)", got, c.want, res.Warnings)
			}
		})
	}
}

// A batch that holds nothing is refused, not reported as done: a directory mistyped, or empty, or with pictures only.
func TestAddRefusesABatchOfNothing(t *testing.T) {
	dir := sampleCopy(t)
	if _, err := Add(dir, filepath.Join(t.TempDir(), "no-such-batch"), "", false); err == nil || !strings.Contains(err.Error(), "no such batch") {
		t.Errorf("a directory that isn't there: %v", err)
	}
	file := filepath.Join(t.TempDir(), "general.json")
	write(t, file, "[]")
	if _, err := Add(dir, file, "", false); err == nil || !strings.Contains(err.Error(), "a batch is a directory") {
		t.Errorf("a file for a batch: %v", err)
	}
	empty := t.TempDir()
	if _, err := Add(dir, empty, "", true); err == nil || !strings.Contains(err.Error(), "holds no batch") {
		t.Errorf("an empty directory: %v", err)
	}
	write(t, filepath.Join(empty, "general.json"), "[]")
	if _, err := Add(dir, empty, "", true); err == nil || !strings.Contains(err.Error(), "holds no batch") {
		t.Errorf("a category's file with no question: %v", err)
	}
}

// A bank that doesn't check says what is wrong with it, not only that something is.
func TestAddSaysWhatABankHasWrongAlready(t *testing.T) {
	dir := sampleCopy(t)
	write(t, filepath.Join(dir, WaiversFile), `[{"id": "gen-99999", "rule": "ending", "why": "a"}]`)
	batch := t.TempDir()
	write(t, filepath.Join(batch, RetireFile), `[{"id": "gen-001", "why": "weak"}]`)
	_, err := Add(dir, batch, "", true)
	if err == nil || !strings.Contains(err.Error(), "the bank has errors already") || !strings.Contains(err.Error(), "gen-99999: no such question") {
		t.Fatalf("want the bank's own error named, got %v", err)
	}
}

// What isn't a picture in a batch's pictures never reaches the bank's: a keeper's file (.DS_Store) is passed over, a
// folder refused before anything is written.
func TestAddTakesOnlyPicturesFromABatchsPictures(t *testing.T) {
	b := loadSample(t)
	old := b.Live("general", "choice")[0].Base().ID
	dir := sampleCopy(t)
	batch := t.TempDir()
	write(t, filepath.Join(batch, RetireFile), `[{"id": "`+old+`", "why": "weak"}]`)
	if err := os.MkdirAll(filepath.Join(batch, ImagesDir, "stray"), 0o755); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(batch, ImagesDir, ".DS_Store"), "x")
	if _, err := Add(dir, batch, "", false); err == nil || !strings.Contains(err.Error(), "images/stray: not a picture's file") {
		t.Fatalf("a folder among the pictures: %v", err)
	}
	if err := os.Remove(filepath.Join(batch, ImagesDir, "stray")); err != nil {
		t.Fatal(err)
	}
	if res, err := Add(dir, batch, "", false); err != nil || res.Retired != 1 {
		t.Fatalf("with a keeper's file only: %+v, %v", res, err)
	}
	if _, err := os.Stat(filepath.Join(dir, ImagesDir, ".DS_Store")); err == nil {
		t.Error("the keeper's file went into the bank's pictures")
	}
}
