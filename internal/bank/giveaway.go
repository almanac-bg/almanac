package bank

import (
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Give-aways across the bank: games mix chapters, so one question's words can answer another's. Five rules look for
// it: a value asked (a number's answer, a year a choice asks, an order's values) that another question shows next to
// the same subject (ruleGiveaway); an order's item, a name alone, right beside its value in another question
// (ruleItemGiveaway); a choice's answer that another shows as true next to its subject
// (ruleAnswerGiveaway); both sides of a match's pair shown together by another question
// (rulePairGiveaway); two orders with items in common (ruleSharedItems).

// secret is a value a question asks, with the words that say what it is the value of.
type secret struct {
	q       Question
	value   float64
	unit    string // what it counts (кг), for a number or an order
	subject map[string]bool
	what    string // how a report names it: the text, or the order's item
}

// exposure is a value a question shows a player (before or with its answer), with the words around it.
type exposure struct {
	q       Question
	value   float64
	unit    string // the word it shows with („28 килограма“: килограма), or the question's unit
	context map[string]bool
	where   string // where it shows: "fact", "text", "item „…“", "answer"
}

// shownLine is a line a question shows a player as true, with the words around it and its words' places.
type shownLine struct {
	q       Question
	line    string
	where   string
	context map[string]bool
	at      map[string][]int
}

// numericAnswer is an answer that is a number and nothing more (1877, „1 600“), as a value.
func numericAnswer(a string) (float64, bool) {
	ns := numbersIn(a)
	if len(ns) != 1 || strings.TrimSpace(strings.Trim(a[:ns[0].start]+a[ns[0].end:], " г.")) != "" {
		return 0, false
	}
	return ns[0].value, true
}

func secretsOf(q Question) []secret {
	text := q.Base().Text
	switch q := q.(type) {
	case *Number:
		return []secret{{q, q.Answer, q.Unit, stemSet(text), "the answer"}}
	case *Choice:
		if v, ok := numericAnswer(q.Answer); ok {
			return []secret{{q, v, "", stemSet(text), "the answer"}}
		}
	case *Clues:
		if v, ok := numericAnswer(q.Answer); ok {
			return []secret{{q, v, "", stemSet(append(q.Clues, text)...), "the answer"}}
		}
	case *Order:
		var out []secret
		for _, it := range q.Items {
			out = append(out, secret{q, it.Value, q.Unit, stemSet(it.Text), "„" + strings.Trim(it.Text, "„“") + "“"})
		}
		return out
	}
	return nil
}

func exposuresOf(q Question) []exposure {
	text := q.Base().Text
	var out []exposure
	// in: every number a line shows, with its sentence and the question's text around it.
	in := func(line, where string) {
		for _, n := range numbersIn(line) {
			out = append(out, exposure{q, n.value, unitAfter(line, n.end), stemSet(sentenceAt(line, n.start), text), where})
		}
	}
	if tf, ok := q.(*TrueFalse); !ok || tf.Answer {
		in(text, "text") // a false statement's numbers are the wrong ones
	}
	in(q.Extra().Fact, "fact")
	in(q.Extra().Day, "day's line")
	switch q := q.(type) {
	case *Number:
		out = append(out, exposure{q, q.Answer, q.Unit, stemSet(text), "answer"})
	case *Choice:
		if v, ok := numericAnswer(q.Answer); ok {
			out = append(out, exposure{q, v, "", stemSet(text), "answer"})
		}
	case *Clues:
		for _, c := range q.Clues {
			in(c, "clue")
		}
		if v, ok := numericAnswer(q.Answer); ok {
			out = append(out, exposure{q, v, "", stemSet(append(q.Clues, text)...), "answer"})
		}
	case *Order:
		for _, it := range q.Items {
			out = append(out, exposure{q, it.Value, q.Unit, stemSet(it.Text, text), "item „" + strings.Trim(it.Text, "„“") + "“"})
		}
	case *Match:
		for _, p := range q.Pairs {
			in(p.Left+" "+p.Right, "pair")
		}
	case *Split:
		for _, it := range q.Items {
			in(it.Text, "item")
		}
	}
	return out
}

// GiveawayFrom is how much the words a value shows with must say of the asked value's subject (the summed weight of
// their shared stems) for it to give the value away: one rare name (Леонардо) or a few telling words (Втората
// световна война), not „година“ and „през“. Measured on the real bank (16 Nov 2026): 201 pairs, about three in four
// of them real; 10 of the 12 a review found by hand (the other two name the subject in other words: ГДР и ФРГ for
// Германия, „Зелената миля“ for „Зеленият път“). At 9 it misses real ones („Обединението на Италия“), at 7 the
// false ones grow (one shared first name).
const GiveawayFrom = 8.0

// PlainGiveawayFrom is GiveawayFrom for a small or round value (28, 2200: not distinctive), shown with its unit: such
// a value comes up for many subjects, so the words around it must say more. Measured on the real bank (18 Nov 2026):
// 49 pairs at GiveawayFrom; under 10 four in five were false (an ostrich's and a bison's 70 км/ч, two 2200 м), from 10
// most were real (Бейл's 28 кг, the 32 teams of a World Cup, Сати's 840 times).
const PlainGiveawayFrom = 10.0

// ruleGiveaway: a value one question asks shows in another next to its subject. A distinctive value (a year, 8848)
// says what it is by itself; a small or round one (28) only with its unit („28 килограма“ for an answer in кг), for
// numbers like it come up everywhere.
func ruleGiveaway(l *lintBank) []finding {
	found, _ := l.giveaways()
	return found
}

// givenValue is a value ruleGiveaway finds shown between two questions (pairOf).
type givenValue struct {
	pair  [2]string
	value float64
}

// giveaways is what ruleGiveaway finds, and every value it finds shown between two questions, waived or not (it says
// one a pair: the others are found all the same): found once for a lint, for ruleItemGiveaway leaves those to it.
func (l *lintBank) giveaways() ([]finding, map[givenValue]bool) {
	if l.given != nil {
		return l.giveaway, l.given
	}
	shows := map[float64][]exposure{}
	for _, q := range l.live {
		for _, e := range exposuresOf(q) {
			shows[e.value] = append(shows[e.value], e)
		}
	}
	done, given := map[[2]string]bool{}, map[givenValue]bool{}
	var out []finding
	for _, q := range l.live {
		for _, s := range secretsOf(q) {
			plain := !distinctive(s.value)
			if plain && s.unit == "" {
				continue
			}
			for _, e := range shows[s.value] {
				if e.q == q || (plain && !sameUnit(s.unit, e.unit)) {
					continue
				}
				shared, w := l.common(s.subject, e.context, kindStems)
				if w < GiveawayFrom || (plain && w < PlainGiveawayFrom) {
					continue
				}
				k := pairOf(q.Base().ID, e.q.Base().ID) // once a pair, whichever gives which away
				given[givenValue{k, s.value}] = true
				if done[k] {
					continue
				}
				done[k] = true
				slices.Sort(shared)
				ids := l.newer(q, e.q)
				out = append(out, finding{ids: ids, msg: fmt.Sprintf("%s of %s (%s) shows in %s's %s (shared: %s)",
					say(s.value), q.Base().ID, s.what, e.q.Base().ID, e.where, strings.Join(shared, ", "))})
			}
		}
	}
	l.giveaway, l.given = out, given
	return out, given
}

// pairOf is two questions as one pair, whichever is named first.
func pairOf(a, b string) [2]string { return [2]string{min(a, b), max(a, b)} }

// ItemWindow is how close an order's item stands to the value the order asks of it, in another question's line, to be
// told there: within this many words („…игрите в Сеул (1988)“, „Нептун е открит през 1846 г.“). Measured on the real
// bank (15 Dec 2026), 99 pairs of an item's name and its value in one question read by hand: within 2 words 16 real
// and 2 false, within 3 17 and 6, within 4 19 and 8. With whole words for stems (sameName) the rule finds 39 there:
// 21 real, 8 false (the city Чикаго for the film, Greece's Eurovision of 2001 for its euro), and the ten of one
// coincidence (a club's first cup in 1992, the year of its city's Olympics), which one waiver on the order lifts.
const ItemWindow = 3

// sameName is whether a word of a line is a form of an item's word: stems alone take „Световното“ for „Световъртеж“
// and „италианската“ for „Италия“, so the two agree in their first seven letters (or all of the shorter) and differ by
// an ending at most (three letters: Километър, километърът; not Футбол, футболисти).
func sameName(item, word string) bool {
	a, b := []rune(strings.ToLower(item)), []rune(strings.ToLower(word))
	n := min(7, len(a), len(b))
	return string(a[:n]) == string(b[:n]) && abs(len(a)-len(b)) <= 3
}

// ruleItemGiveaway: an order's item right beside the value the order asks of it, in a line of another question, or
// as the answer another question asks of it („През коя година е създаден НАТО?“ for the order's НАТО, 1949). An item
// is a name alone (Сеул, Плутон, НАТО), which says too little for ruleGiveaway to weigh (a name most questions of its
// kind share), so this looks at where it stands instead: the name and the value side by side tell the one of the
// other. A value ruleGiveaway finds shown between the two questions is left to it (giveaways): told once, and waived
// once. Only that, never a name for being rare enough for that rule to weigh: it reads a line a sentence at a time and
// a split's item without its group, so a rare name beside its value past a sentence's end („…от 1988. Щюрхенбург
// е…“), or under a group that is the value, is this rule's to find.
func ruleItemGiveaway(l *lintBank) []finding {
	type shown struct {
		q      Question
		line   string
		where  string
		words  []string
		at     map[string][]int
		before int // the words before the value; -1 for a question's own answer, which its whole text tells
	}
	shows := map[float64][]shown{}
	for _, q := range l.live {
		// Each line whole: a fact isn't cut into sentences (shownLines cuts one at „г. “, between a year and what it
		// is the year of); the few words around the value are all that is read of it.
		line := func(line, where string) {
			var words []string
			var at map[string][]int
			for _, n := range numbersIn(line) {
				if !distinctive(n.value) {
					continue
				}
				if at == nil {
					words, at = letterWords(line), wordPlaces(line)
				}
				shows[n.value] = append(shows[n.value], shown{q, line, where, words, at, len(letterWords(line[:n.start]))})
			}
		}
		if tf, ok := q.(*TrueFalse); !ok || tf.Answer {
			line(q.Base().Text, "text")
		}
		line(q.Extra().Fact, "fact")
		line(q.Extra().Day, "day's line")
		switch q := q.(type) {
		case *Clues:
			for _, c := range q.Clues {
				line(c, "clue")
			}
		case *Match:
			for _, p := range q.Pairs {
				line(p.Left+" — "+p.Right, "pair")
			}
		case *Split:
			for _, it := range q.Items {
				line(it.Text+" — "+q.Groups[it.Group], "item")
			}
		}
		var asked float64
		ok := false
		switch c := q.(type) {
		case *Number:
			asked, ok = c.Answer, true
		case *Choice:
			asked, ok = numericAnswer(c.Answer)
		}
		if text := q.Base().Text; ok && distinctive(asked) {
			shows[asked] = append(shows[asked], shown{q, text, "answer", letterWords(text), wordPlaces(text), -1})
		}
	}
	// beside: every word of the item's name stands, in some form, within ItemWindow words of the value.
	beside := func(e shown, name []string) bool {
		for _, w := range name {
			if !slices.ContainsFunc(e.at[nameStem(w)], func(p int) bool {
				near := e.before < 0 || (p < e.before && e.before-1-p <= ItemWindow) || (p >= e.before && p-e.before <= ItemWindow)
				return near && sameName(w, e.words[p])
			}) {
				return false
			}
		}
		return true
	}
	_, given := l.giveaways()
	var out []finding
	for _, q := range l.live {
		o, ok := q.(*Order)
		if !ok {
			continue
		}
		seen := map[string]bool{}
		for _, it := range o.Items {
			name := slices.DeleteFunc(letterWords(it.Text), func(w string) bool { return nameStem(w) == "" })
			if !distinctive(it.Value) || len(name) == 0 {
				continue
			}
			for _, e := range shows[it.Value] {
				id := e.q.Base().ID
				if e.q == q || seen[id] || given[givenValue{pairOf(o.ID, id), it.Value}] || !beside(e, name) {
					continue
				}
				seen[id] = true
				out = append(out, finding{ids: l.newer(q, e.q), msg: fmt.Sprintf("%s's item %s (%s) shows beside its value in %s's %s: %s",
					o.ID, strings.Trim(it.Text, "„“"), say(it.Value), id, e.where, e.line)})
			}
		}
	}
	return out
}

// unitAfter is the word a number at end of s shows with („28 килограма“: „килограма“; „5,5 м“: „м“), or "".
func unitAfter(s string, end int) string {
	rest := strings.TrimLeft(s[end:], " \u00a0")
	if i := strings.IndexFunc(rest, unicode.IsSpace); i >= 0 {
		rest = rest[:i]
	}
	return strings.TrimRight(rest, ".,;:!?)“\"")
}

// unitWords are the words a unit is written in, each with the unit's short form: a number's unit is „кг“, a fact
// says „килограма“.
var unitWords = []struct{ prefix, unit string }{
	{"килограм", "кг"}, {"километ", "км"}, {"сантимет", "см"}, {"милимет", "мм"}, {"метр", "м"}, {"метър", "м"},
	{"минут", "мин"}, {"секунд", "сек"}, {"час", "ч"}, {"тон", "т"}, {"грам", "г"}, {"литр", "л"}, {"литър", "л"},
	{"милилит", "мл"}, {"процент", "%"}, {"годин", "години"}, {"дни", "дни"}, {"ден", "дни"}, {"денонощ", "дни"},
	{"градус", "°"},
}

// sameUnit is whether two units are one: the same short form („кг“, „килограма“), or two forms of one word („точки“,
// „точка“; „пъти“, „път“: the first three letters).
func sameUnit(a, b string) bool {
	norm := func(u string) string {
		u = strings.ToLower(u)
		for _, w := range unitWords {
			if strings.HasPrefix(u, w.prefix) {
				return w.unit
			}
		}
		return u
	}
	a, b = norm(a), norm(b)
	if a == "" || b == "" {
		return false
	}
	if a == b {
		return true
	}
	ra, rb := []rune(a), []rune(b)
	letters := func(r []rune) bool { return !slices.ContainsFunc(r, func(c rune) bool { return !unicode.IsLetter(c) }) }
	return len(ra) >= 3 && len(rb) >= 3 && letters(ra) && letters(rb) && string(ra[:3]) == string(rb[:3])
}

// kindStems say what kind of value a question asks („През коя година излиза филмът…“, „Кога е роден…“), not whose:
// two questions about different films share them, so a give-away is never judged by them.
var kindStems = stemSet("през коя кой която който които колко кога тези подреди година годината излиза филмът филми " +
	"песента песни първия първата първото започва умира роден става основан печели открит провежда поред края един " +
	"една певец група сериал албум книга роман издаден публикуван създаден получава награда живее завършва")

// say is a value as a report writes it.
func say(v float64) string { return sayNumber(v, 0.01) }

// PairWindow is how close the two sides of a match's pair must stand in another question's line to give it away:
// within this many words („Кучето Лайка“, „Харон, спътникът на Плутон“), not merely somewhere in one long sentence.
const PairWindow = 4

// rulePairGiveaway: a match's pair is given away by another question that shows both sides close together, in one
// label or one sentence („Кучето Лайка“ for Лайка — Куче). A pair whose sides share a word (Германий — Германия) is
// left out: it shows itself wherever the word comes.
func rulePairGiveaway(l *lintBank) []finding {
	type line struct {
		q     Question
		at    map[string][]int // each stem's word places
		where string
	}
	places := wordPlaces
	var lines []line
	for _, q := range l.live {
		sentences, labels := asked(q)
		for _, s := range append(sentences, labels...) {
			lines = append(lines, line{q, places(s), "„" + s + "“"})
		}
		if f := q.Extra().Fact; f != "" {
			for _, s := range strings.SplitAfter(f, ". ") {
				lines = append(lines, line{q, places(s), "its fact: " + strings.TrimSpace(s)})
			}
		}
		if d := q.Extra().Day; d != "" {
			lines = append(lines, line{q, places(d), "its day's line: " + d})
		}
		// Another match's pair, a split's item with its group: joined, as their answers show them. (The same pair word
		// for word in two matches is shared-items': hasPair.)
		switch q := q.(type) {
		case *Match:
			for _, p := range q.Pairs {
				lines = append(lines, line{q, places(p.Left + " — " + p.Right), "its pair: " + p.Left + " — " + p.Right})
			}
		case *Split:
			for _, it := range q.Items {
				lines = append(lines, line{q, places(it.Text + " — " + q.Groups[it.Group]), "its item: " + it.Text + " — " + q.Groups[it.Group]})
			}
		}
	}
	byStem := map[string][]int{}
	for i, ln := range lines {
		for s := range ln.at {
			byStem[s] = append(byStem[s], i)
		}
	}
	var out []finding
	for _, q := range l.live {
		m, ok := q.(*Match)
		if !ok || m.Difficulty == Easy {
			continue // an easy pair is what everyone associates already: seeing it elsewhere tells nothing new
		}
		for _, p := range m.Pairs {
			left, right := stems(p.Left), stems(p.Right)
			if len(left) == 0 || len(right) == 0 || slices.ContainsFunc(left, func(s string) bool { return slices.Contains(right, s) }) {
				continue
			}
			both := append(left, right...)
			seen := map[string]bool{}
			for _, i := range byStem[left[0]] {
				ln := lines[i]
				id := ln.q.Base().ID
				if ln.q == q || seen[id] || !together(ln.at, both) {
					continue
				}
				if other, ok := ln.q.(*Match); ok && hasPair(other, p) {
					continue // the same pair in two matches: shared-items' business
				}
				seen[id] = true
				out = append(out, finding{ids: l.newer(q, ln.q), msg: fmt.Sprintf("%s's pair %s — %s shows together in %s: %s",
					m.ID, p.Left, p.Right, id, ln.where)})
			}
		}
	}
	return out
}

// shortName is a name of three letters (Рим, Нил, Хан: the first a capital), which stem drops with every short word;
// "" for any other word, for a word that frames a question (Кой, Как: nearStop), and for an abbreviation (ПЕТ, МОК:
// capitals only), which has a stem. It keeps its capital, the rest in lowercase, so that it is no stem's twin: ПЕТ
// is „пет“ and „Пет“ at a sentence's start „Пет“, two words that weigh each by its own count (lintBank.weight). The
// near rule keeps short names its own way (nearToken).
func shortName(w string) string {
	r, n := utf8.DecodeRuneInString(w)
	if utf8.RuneCountInString(w) != 3 || !unicode.IsUpper(r) || strings.ToUpper(w) == w || nearStop[strings.ToLower(w)] {
		return ""
	}
	return w[:n] + strings.ToLower(w[n:])
}

// nameStem is a word's stem, or a short name (shortName): what an answer is found shown by, and what says whose
// answer it is („Шир Хан“, „Тур дьо Франс“, „Ани Хол“ have no other).
func nameStem(w string) string {
	if st := stem(w); st != "" {
		return st
	}
	return shortName(w)
}

// nameStemSet is stemSet with the texts' short names.
func nameStemSet(texts ...string) map[string]bool {
	set := stemSet(texts...)
	for _, t := range texts {
		for _, w := range letterWords(t) {
			if n := shortName(w); n != "" {
				set[n] = true
			}
		}
	}
	return set
}

// nameStems are the nameStems of a text's words, each once, in the order they come.
func nameStems(s string) []string {
	var out []string
	for _, w := range letterWords(s) {
		if st := nameStem(w); st != "" && !slices.Contains(out, st) {
			out = append(out, st)
		}
	}
	return out
}

// surname is the last name of an answer that is a name of two words or more (Стефан Стамболов: Стамболов), when it is
// long enough to stand for the whole (five letters): a line says the surname alone as often as the name. A name is
// words with a capital each, but for the small ones between (фон, да, де); „Луната закрива Слънцето“ is a sentence.
// A place told from its namesake by a word before it has none (apart): without the word it is the other place.
func surname(answer string) string {
	var names []string
	for _, w := range letterWords(answer) {
		if r, _ := utf8.DecodeRuneInString(w); unicode.IsUpper(r) {
			names = append(names, w)
		} else if utf8.RuneCountInString(w) > 3 {
			return ""
		}
	}
	if len(names) < 2 || utf8.RuneCountInString(names[len(names)-1]) < stemLen || bynames[strings.ToLower(names[len(names)-1])] {
		return ""
	}
	for _, w := range names[:len(names)-1] {
		if apart[strings.ToLower(w)] {
			return ""
		}
	}
	return names[len(names)-1]
}

// apart are the words that tell a place from another of its name: where it lies, an age, a size (Южна Америка,
// Средна Азия, Нова Зеландия, Малко Търново, Ню Йорк). The name alone is then the other place (Америка, Азия,
// Зеландия, Търново, Йорк), never this one, so such an answer has no surname.
var apart = map[string]bool{
	"южен": true, "южна": true, "южно": true, "южни": true,
	"северен": true, "северна": true, "северно": true, "северни": true,
	"източен": true, "източна": true, "източно": true, "източни": true,
	"западен": true, "западна": true, "западно": true, "западни": true,
	"централен": true, "централна": true, "централно": true, "централни": true,
	"среден": true, "средна": true, "средно": true, "средни": true,
	"нов": true, "нова": true, "ново": true, "нови": true, "ню": true,
	"стар": true, "стара": true, "старо": true, "стари": true,
	"горен": true, "горна": true, "горно": true, "горни": true,
	"долен": true, "долна": true, "долно": true, "долни": true,
	"малък": true, "малка": true, "малко": true, "малки": true,
	"голям": true, "голяма": true, "голямо": true, "големи": true,
}

// bynames end a ruler's or a saint's name (Карл Велики, Иван Грозни, Петър Първи): no surname, and a word a line may
// have of anyone („Наричан е Велики…“ of Симеон).
var bynames = map[string]bool{"велики": true, "велика": true, "великолепни": true, "грозни": true, "храбри": true,
	"мъдри": true, "красиви": true, "справедливи": true, "благочестиви": true, "смели": true, "страшни": true,
	"блажени": true, "стари": true, "млади": true, "завоевателя": true, "кръстител": true, "покръстител": true,
	"богослов": true, "първи": true, "втори": true, "трети": true, "четвърти": true, "пети": true}

// namedAlone is whether a line names a person by the surname alone (last). The word is the surname itself, with its
// capital and at most an ending of its own forms (Ботев, Ботевата чета: surnameEndings): by the stem alone „стане“ is
// Станев, and Димитър and Димитровград are Димитров. And no name of another's stands right before it or after it:
// Винъс Уилямс isn't Серина, nor Михаил VIII Палеолог Константин XI, nor is „Александър Македонски“ Иван Александър
// or „Ботев Пловдив“ the poet (own: the answer's words, in lowercase). A title cut short isn't a name („Св. Никола“),
// nor is a sentence's first word that the bank writes small elsewhere („Поетът Вазов…“, „Според Вазов…“: its capital
// is its place's), nor a place after „в“ („В Одеса Вазов…“).
func (l *lintBank) namedAlone(line, last string, own map[string]bool) bool {
	capital := func(w string) bool {
		r, _ := utf8.DecodeRuneInString(w)
		return unicode.IsUpper(r)
	}
	// The line's words with where each begins and ends, to see what stands between two of them.
	var spans [][2]int
	from := -1
	for i, r := range line {
		if unicode.IsLetter(r) {
			if from < 0 {
				from = i
			}
		} else if from >= 0 {
			spans, from = append(spans, [2]int{from, i}), -1
		}
	}
	if from >= 0 {
		spans = append(spans, [2]int{from, len(line)})
	}
	word := func(j int) string { return line[spans[j][0]:spans[j][1]] }
	// gap is what stands between the word at j and the one before it.
	gap := func(j int) string { return line[spans[j-1][1]:spans[j][0]] }
	// named is whether the word at j, a space away from the surname (between), is a name that isn't the answer's own.
	named := func(j int, between string) bool {
		w := word(j)
		return (between == " " || between == "\u00a0") && capital(w) && utf8.RuneCountInString(w) >= 3 && !own[strings.ToLower(w)]
	}
	// before is whether the word at j, right before the surname, is another's name: not a word like any other with
	// a sentence's capital (the line's first, or after the end of a sentence), nor a place, of one name or more,
	// after „в“: where the person is, not who.
	before := func(j int) bool {
		if !named(j, line[spans[j][1]:spans[j+1][0]]) {
			return false
		}
		if (j == 0 || strings.ContainsAny(gap(j), ".!?…")) && l.small[strings.ToLower(word(j))] {
			return false
		}
		for ; j > 0 && capital(word(j)) && gap(j) == " "; j-- {
			if at := strings.ToLower(word(j - 1)); at == "в" || at == "във" {
				return false
			}
		}
		return true
	}
	name := strings.ToLower(last)
	for i, sp := range spans {
		w := line[sp[0]:sp[1]]
		if !capital(w) || !strings.HasPrefix(strings.ToLower(w), name) || !surnameEndings[strings.ToLower(w)[len(name):]] {
			continue
		}
		if i > 0 && before(i-1) {
			continue
		}
		if i+1 < len(spans) && named(i+1, line[sp[1]:spans[i+1][0]]) {
			continue
		}
		return true
	}
	return false
}

// surnameEndings are what a line's word may add to a surname and still name its bearer: nothing, or the ending of a
// form of it (Ботева, Ботевата чета, Вазовото стихотворение, Шекспирова, Левския). Not Ботевград, nor Американец for
// a name that is Америка.
var surnameEndings = map[string]bool{"": true, "а": true, "о": true, "и": true, "я": true, "ят": true, "ия": true,
	"ият": true, "ата": true, "ото": true, "ите": true, "ов": true, "ова": true, "ово": true, "ови": true, "ев": true,
	"ева": true, "ево": true, "еви": true}

// wordPlaces is each stem's word places in s (a short name's too: nameStem). It keeps a longer word under its first
// four letters too, so that a word of four (Куче) finds its longer forms (Кучето).
func wordPlaces(s string) map[string][]int {
	at := map[string][]int{}
	for i, w := range letterWords(s) {
		if st := nameStem(w); st != "" {
			at[st] = append(at[st], i)
			if r := []rune(st); len(r) == stemLen {
				at[string(r[:stemLen-1])] = append(at[string(r[:stemLen-1])], i)
			}
		}
	}
	return at
}

// shownLines are the lines a question shows a player as true, each with the words around it: its text (unless it
// is a false statement), its clues, its fact's sentences, its day's line, an order's items, a match's pairs, a split's
// items. Not a choice's options: a name among four says nothing. The words around a line are its question's text and,
// for a choice or clues, its answer: answered, the question says its text of its answer, so that a question asked the
// other way round („Коя песен е по музика на Кирил Маричков?“ → „Вчера“, for „Кой композира музиката към „Вчера“?“)
// shows the one answer beside the other.
func shownLines(q Question) []shownLine {
	text := q.Base().Text
	own := ""
	switch c := q.(type) {
	case *Choice:
		own = c.Answer
	case *Clues:
		own = c.Answer
	}
	var out []shownLine
	add := func(line, where string) {
		out = append(out, shownLine{q: q, line: line, where: where, context: nameStemSet(line, text, own), at: wordPlaces(line)})
	}
	if tf, ok := q.(*TrueFalse); !ok || tf.Answer {
		add(text, "text")
	}
	for _, s := range strings.SplitAfter(q.Extra().Fact, ". ") {
		if s = strings.TrimSpace(s); s != "" {
			add(s, "fact")
		}
	}
	if d := q.Extra().Day; d != "" {
		add(d, "day's line")
	}
	switch q := q.(type) {
	case *Clues:
		for _, c := range q.Clues {
			add(c, "clue")
		}
	case *Order:
		for _, it := range q.Items {
			add(it.Text, "item")
		}
	case *Match:
		for _, p := range q.Pairs {
			add(p.Left+" — "+p.Right, "pair")
		}
	case *Split:
		for _, it := range q.Items {
			add(it.Text+" — "+q.Groups[it.Group], "item")
		}
	}
	return out
}

// AnswerGiveawayFrom and AnswerGiveawayRare are how much the words around an answer shown elsewhere must say of the
// asking question's subject: more than a value needs (GiveawayFrom), because a name stands in many lines that aren't
// about the same thing (Варна, Турция, Норвегия); and at least one shared word must be rare (a name, a title:
// Вестерплате, „Вчера“), not only common ones (държава, голям, българия). Measured on the real bank (16 Nov 2026):
// 549 pairs, about four in five real (Ариел in „бащата на русалката Ариел“, Тезей beside Ариадна and the Минотавър);
// at 10 and 5 it finds 1172, half of them a common name among common words; at 14 and 6, 291, losing real ones.
var (
	AnswerGiveawayFrom = 12.0
	AnswerGiveawayRare = 5.5
)

// rarest is the weight of the rarest of the stems.
func (l *lintBank) rarest(stems []string) float64 {
	best := 0.0
	for _, s := range stems {
		best = max(best, l.weight(s))
	}
	return best
}

// ruleAnswerGiveaway: a choice's or clues' answer that another question shows, as true, next to the asked answer's
// subject: „Кой композира музиката към филма „Вчера“?“ → Кирил Маричков, given away by a fact that says „…песента от
// филма „Вчера“, по музика на Кирил Маричков“. The answer's words stand together in one line of the other question
// (a short name counts for a word: Рим, Нил; of a person's name the surname alone is enough: „…Стамболов е посечен…“),
// and that line, its question's text and its question's answer share with the asking question's text what
// GiveawayFrom asks of a value's subject. A number answer is ruleGiveaway's.
//
// Measured on the real bank (15 Dec 2026): the showing question's answer among the words around a line, short names
// and surnames find 31 of the 63 real give-aways a hand count of the 185 likeliest pairs had found the rule missing,
// for 86 findings more than the 234 before. Read one by one: 44 real, 20 real in part (one clue of three, one of two
// names), 22 false. Eleven of the false ones were a surname that wasn't the person: another's (Винъс for Серина
// Уилямс, Александър Македонски for Иван Александър), a byname (Карл Велики), another word of the stem („стане“ for
// Станев): namedAlone and bynames leave those out, for 75 more than before; what stays false is a word of the answer
// in another sense.
func ruleAnswerGiveaway(l *lintBank) []finding {
	byStem := map[string][]shownLine{}
	for _, q := range l.live {
		for _, e := range shownLines(q) {
			for s := range e.at {
				byStem[s] = append(byStem[s], e)
			}
		}
	}
	type pair struct{ a, b string }
	done := map[pair]bool{}
	var out []finding
	for _, q := range l.live {
		var answer string
		var subject map[string]bool
		switch c := q.(type) {
		case *Choice:
			if len(c.Pictures) > 0 {
				continue // the options are pictures: a name shown elsewhere doesn't pick one
			}
			answer, subject = c.Answer, nameStemSet(c.Text)
		case *Clues:
			answer, subject = c.Answer, nameStemSet(append(c.Clues, c.Text)...)
		default:
			continue
		}
		if strings.ContainsAny(answer, "0123456789") {
			continue // a number, an amount, a share: ruleGiveaway's
		}
		// The answer's words; of one with none long enough to have a stem (Рим, Шир Хан), its short names, if they are
		// all of it (of Хо Ши Мин they'd be Мин alone, which is many people).
		words := stems(answer)
		if names := nameStems(answer); len(words) == 0 && len(names) == len(letterWords(answer)) {
			words = names
		}
		if len(words) == 0 {
			continue
		}
		for _, w := range nameStems(answer) {
			delete(subject, w)
		}
		// The answer whole, then its surname alone.
		shows := [][]string{words}
		last := surname(answer)
		if st := stem(last); st != "" && len(words) > 1 {
			shows = append(shows, []string{st})
		}
		own := map[string]bool{}
		for _, w := range letterWords(answer) {
			own[strings.ToLower(w)] = true
		}
		for i, words := range shows {
			for _, e := range byStem[words[0]] {
				k := pair{min(q.Base().ID, e.q.Base().ID), max(q.Base().ID, e.q.Base().ID)}
				if e.q == q || done[k] || !together(e.at, words) {
					continue
				}
				if i > 0 && !l.namedAlone(e.line, last, own) {
					continue // the surname's stem, but not the person: another word, or another of the name
				}
				shared, w := l.common(subject, e.context, kindStems)
				if w < AnswerGiveawayFrom || l.rarest(shared) < AnswerGiveawayRare {
					continue
				}
				done[k] = true
				slices.Sort(shared)
				out = append(out, finding{ids: l.newer(q, e.q), msg: fmt.Sprintf("%s's answer %s shows in %s's %s (shared: %s): %s",
					q.Base().ID, answer, e.q.Base().ID, e.where, strings.Join(shared, ", "), e.line)})
			}
		}
	}
	return out
}

// together is whether every one of the stems has a place in at, all within PairWindow words of each other.
func together(at map[string][]int, all []string) bool {
	for _, a := range at[all[0]] {
		lo, hi := a, a
		for _, s := range all[1:] {
			best, found := 0, false
			for _, p := range at[s] {
				if !found || abs(p-a) < abs(best-a) {
					best, found = p, true
				}
			}
			if !found {
				return false
			}
			lo, hi = min(lo, best), max(hi, best)
		}
		if hi-lo <= PairWindow {
			return true
		}
	}
	return false
}

func hasPair(m *Match, p MatchPair) bool {
	return slices.ContainsFunc(m.Pairs, func(o MatchPair) bool { return fold(o.Left) == fold(p.Left) && fold(o.Right) == fold(p.Right) })
}

// Two orders give each other away when one's reveal (every value shown) orders the other's items: when they share
// SharedValues items with the same values (a pair already put in order), or SharedOrder items in the same order,
// whatever they measure (Cessna 172 → Boeing 747 → Ан-225 by wingspan, then by weight).
const (
	SharedValues = 2
	SharedOrder  = 3
)

// itemKey is how two orders' items are the same item: the stems of its words and its numbers (Boeing 747 isn't
// Boeing 737); "" for one without words („1 кг“).
func itemKey(text string) string {
	key := stems(text)
	if len(key) == 0 {
		return ""
	}
	for _, n := range numbersIn(text) {
		key = append(key, text[n.start:n.end])
	}
	return strings.Join(key, " ")
}

// ruleSharedItems: two orders that share items (shared values, or the same order), and two matches that share a pair.
func ruleSharedItems(l *lintBank) []finding {
	type place struct {
		rank  int
		value float64
	}
	var orders []*Order
	ranks := map[*Order]map[string]place{}
	byItem := map[string][]*Order{}
	pairs := map[string][]*Match{}
	for _, q := range l.live {
		switch q := q.(type) {
		case *Order:
			at := map[string]place{}
			for rank, i := range q.right() {
				if k := itemKey(q.Items[i].Text); k != "" {
					at[k] = place{rank, q.Items[i].Value}
					byItem[k] = append(byItem[k], q)
				}
			}
			orders, ranks[q] = append(orders, q), at
		case *Match:
			for _, p := range q.Pairs {
				k := fold(p.Left) + " — " + fold(p.Right)
				pairs[k] = append(pairs[k], q)
			}
		}
	}
	var out []finding
	for _, a := range orders {
		done := map[*Order]bool{}
		for k := range ranks[a] {
			for _, b := range byItem[k] {
				if b == a || done[b] || slices.Index(orders, b) < slices.Index(orders, a) {
					continue
				}
				done[b] = true
				var same, items []string
				var ra, rb []int
				for k, pa := range ranks[a] {
					if pb, ok := ranks[b][k]; ok {
						items = append(items, k)
						ra, rb = append(ra, pa.rank), append(rb, pb.rank)
						if pa.value == pb.value {
							same = append(same, k)
						}
					}
				}
				slices.Sort(same)
				slices.Sort(items)
				switch {
				case len(same) >= SharedValues:
					out = append(out, finding{ids: l.newer(a, b), msg: fmt.Sprintf("%s and %s share %d items with their values: %s",
						a.ID, b.ID, len(same), strings.Join(same, "; "))})
				case len(items) >= SharedOrder && sameOrder(ra, rb):
					out = append(out, finding{ids: l.newer(a, b), msg: fmt.Sprintf("%s and %s share %d items in the same order: %s",
						a.ID, b.ID, len(items), strings.Join(items, "; "))})
				}
			}
		}
	}
	both := map[[2]Question][]string{}
	for k, qs := range pairs {
		for _, b := range qs[1:] {
			if b != qs[0] {
				both[[2]Question{qs[0], b}] = append(both[[2]Question{qs[0], b}], k)
			}
		}
	}
	for ab, ps := range both {
		slices.Sort(ps)
		out = append(out, finding{ids: l.newer(ab[0], ab[1]), msg: fmt.Sprintf("%s and %s share %d pairs: %s",
			ab[0].Base().ID, ab[1].Base().ID, len(ps), strings.Join(ps, "; "))})
	}
	slices.SortFunc(out, func(a, b finding) int { return strings.Compare(a.ids[0]+a.ids[1], b.ids[0]+b.ids[1]) })
	return out
}

// sameOrder is whether two rankings of the same items put every pair of them the same way round.
func sameOrder(a, b []int) bool {
	for i := range a {
		for j := i + 1; j < len(a); j++ {
			if (a[i] < a[j]) != (b[i] < b[j]) {
				return false
			}
		}
	}
	return true
}

// ruleSameIdentity: two "who or what is this" questions with one answer ask the same thing.
func ruleSameIdentity(l *lintBank) []finding {
	ids := map[string][]Question{}
	var keys []string
	for _, q := range l.live {
		if identity(q) {
			k := subjectKey(answerOf(q))
			if _, ok := ids[k]; !ok {
				keys = append(keys, k)
			}
			ids[k] = append(ids[k], q)
		}
	}
	var out []finding
	for _, k := range keys {
		qs := ids[k]
		for _, q := range qs[1:] {
			out = append(out, finding{ids: l.newer(qs[0], q), msg: fmt.Sprintf("%s and %s both ask who or what is %s: keep the better one",
				qs[0].Base().ID, q.Base().ID, answerOf(q))})
		}
	}
	return out
}

// TwinShared is how many options two choices (or clues) share, of their four, to be twins (ruleTwin), each of them
// offered by TwinRare questions at most: options many questions offer (the countries, the planets, the
// continents) are a kind's whole list, and two questions over them ask different things.
const (
	TwinShared = 3
	TwinRare   = 4
)

// ruleTwin: two choices (or clues) over one set of options ask one thing twice, whichever way round: the same answer
// (one reworded), or each one's answer among the other's wrong options (Карлоф or Лугоши, asked twice nine days
// apart: whoever met one has the other half answered). The same-identity rule holds "who is this" answers asked
// twice whatever their options.
func ruleTwin(l *lintBank) []finding {
	type asking struct {
		q       Question
		answer  string
		options map[string]bool
	}
	var qs []asking
	by := map[string][]int{} // an option's key: the questions that offer it
	for _, q := range l.live {
		var opts []string
		switch q := q.(type) {
		case *Choice:
			opts = q.options()
		case *Clues:
			opts = q.options()
		default:
			continue
		}
		a := asking{q: q, answer: subjectKey(opts[0]), options: map[string]bool{}}
		for _, o := range opts {
			k := subjectKey(o)
			if !a.options[k] {
				a.options[k] = true
				by[k] = append(by[k], len(qs))
			}
		}
		qs = append(qs, a)
	}
	var out []finding
	for i, a := range qs {
		shared := map[int]int{}
		for k := range a.options {
			if len(by[k]) > TwinRare {
				continue // an option offered everywhere (a country, a planet) makes no twin
			}
			for _, j := range by[k] {
				if j > i {
					shared[j]++
				}
			}
		}
		for j, n := range shared {
			b := qs[j]
			if n < TwinShared || !b.options[a.answer] || !a.options[b.answer] {
				continue
			}
			how := "mirrored: each one's answer is a wrong option of the other"
			if a.answer == b.answer {
				how = "the same answer"
			}
			out = append(out, finding{ids: l.newer(a.q, b.q), msg: fmt.Sprintf("%s and %s share %d options, %s: give one other options, or keep the better one",
				a.q.Base().ID, b.q.Base().ID, n, how)})
		}
	}
	slices.SortFunc(out, func(a, b finding) int { return strings.Compare(a.ids[0]+a.ids[1], b.ids[0]+b.ids[1]) })
	return out
}
