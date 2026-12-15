package bank

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Order is „Подреди“: four things put in order by a number each has (a year, a height), the numbers shown with the
// answer.
type Order struct {
	Head
	Items []OrderItem `json:"items"`
	// Direction is "asc" (smallest first) or "desc".
	Direction string `json:"direction"`
	// Unit is what the values count ("м", "км²"); none for years.
	Unit string `json:"unit,omitempty"`
	Tail
}

type OrderItem struct {
	Text  string  `json:"text"`
	Value float64 `json:"value"`
}

// OrderItems is how many items an order question has.
const OrderItems = 4

func init() { register("order", func() Question { return &Order{} }) }

func (q *Order) Base() *Head  { return &q.Head }
func (q *Order) Extra() *Tail { return &q.Tail }

func (q *Order) check() []string {
	var p []string
	if len(q.Items) != OrderItems {
		p = append(p, "an order needs exactly 4 items")
	}
	texts, values := map[string]bool{}, map[float64]bool{}
	for _, it := range q.Items {
		p = append(p, checkLine("item", it.Text, itemMax)...)
		if texts[fold(it.Text)] {
			p = append(p, "two items are the same: "+it.Text)
		}
		if values[it.Value] {
			p = append(p, "two items share a value: "+it.Text)
		}
		texts[fold(it.Text)], values[it.Value] = true, true
	}
	if q.Direction != "asc" && q.Direction != "desc" {
		p = append(p, `direction must be "asc" or "desc"`)
	}
	return append(p, checkUnit(q.Unit)...)
}

// Measured values (a length, an area, a population, a weight) come out differently by source and by year, so
// neighbours in an order stand at least OrderGap apart (the bigger one at least 10% above the smaller): then every
// source puts them the same way round. Exact values (years, dates, counts, places on a map) only need to differ.
const OrderGap = 0.10

// measured are the units of measured values: the ones OrderGap holds for.
var measured = map[string]bool{
	"м": true, "км": true, "см": true, "мм": true, "нм": true, "км²": true, "м²": true, "см²": true, "млн. км²": true,
	"кг": true, "т": true, "г": true, "мг": true, "л": true, "мл": true, "км/ч": true, "м/с": true, "ч": true, "мин": true,
	"с": true, "дни": true, "години": true, "млн. години": true, "млрд. години": true, "св. години": true,
	"земни маси": true, "Hz": true, "kHz": true, "MHz": true, "ккал": true, "%": true, "жители": true,
	"млн. жители": true, "души": true, "млн. души": true, "млн.": true, "млрд.": true, "млн. долара": true,
	"млрд. долара": true, "долара": true, "€": true, "цента": true, "г/см³": true, "г/л": true, "мм живак": true,
}

func ruleOrderGap(q Question) []string {
	o, ok := q.(*Order)
	if !ok || !measured[o.Unit] {
		return nil
	}
	values := make([]float64, 0, len(o.Items))
	for _, it := range o.Items {
		values = append(values, it.Value)
	}
	slices.Sort(values)
	var out []string
	for i := 1; i < len(values); i++ {
		a, b := values[i-1], values[i]
		if a > 0 && b < a*(1+OrderGap) {
			out = append(out, fmt.Sprintf("%s and %s %s are under %.0f%% apart: sources may order them either way",
				sayNumber(a, 0.01), sayNumber(b, 0.01), o.Unit, 100*OrderGap))
		}
	}
	return out
}

// ChronologySince is when the chronology rule became an error for new questions.
const ChronologySince = "2026-12-13"

// timeWords are the words of an order that asks when things happened: its text asks „Кога…“, or names its ends by
// time (най-ранния, най-новия, най-младия…).
var timeWords = []string{"кога", "най-ранн", "най-рано", "най-късн", "най-нов", "най-млад", "най-възрастн"}

// ruleChronology holds an order of when things happened (years: no unit) to the earliest first, as nearly all of them
// are and as a player expects a timeline to read: the few asked from the latest („от най-късно родената към най-рано
// родената“) were put in order the other way round by players who knew every year.
func ruleChronology(q Question) []string {
	o, ok := q.(*Order)
	if !ok || o.Direction != "desc" || o.Unit != "" {
		return nil
	}
	for _, it := range o.Items {
		if it.Value != float64(int(it.Value)) || it.Value < -5000 || it.Value > 2100 {
			return nil
		}
	}
	text := fold(o.Text)
	for _, w := range timeWords {
		if strings.Contains(text, w) {
			return []string{"an order of when things happened goes from the earliest („Подреди от най-ранния към най-новия:“), direction asc"}
		}
	}
	return nil
}

// key: order questions often share a text („Подреди от най-ранното…“), so their items tell them apart.
func (q *Order) key() string {
	items := make([]string, len(q.Items))
	for i, it := range q.Items {
		items[i] = fold(it.Text)
	}
	slices.Sort(items)
	return fold(q.Text) + "|" + q.Image.file() + "|" + strings.Join(items, "|")
}

func (q *Order) asked() map[string]any {
	type item struct {
		Text  string  `json:"text"`
		Value float64 `json:"value"`
	}
	var items []item // null for none, [] for an empty list, as the type writes them
	if q.Items != nil {
		items = make([]item, 0, len(q.Items))
	}
	for _, it := range q.Items {
		items = append(items, item{it.Text, it.Value})
	}
	form := map[string]any{"items": items, "direction": q.Direction}
	if q.Unit != "" {
		form["unit"] = q.Unit
	}
	return form
}

func (q *Order) words() []string {
	w := []string{q.Text}
	for _, it := range q.Items {
		w = append(w, it.Text)
	}
	return w
}

// right is the bank's items in their right order.
func (q *Order) right() []int {
	order := make([]int, len(q.Items))
	for i := range order {
		order[i] = i
	}
	slices.SortStableFunc(order, func(a, b int) int {
		va, vb := q.Items[a].Value, q.Items[b].Value
		if q.Direction == "desc" {
			va, vb = vb, va
		}
		switch {
		case va < vb:
			return -1
		case va > vb:
			return 1
		}
		return 0
	})
	return order
}

// Deal shows the items in an order the seed decides (as a choice's options are dealt), all four, but never in their right order already: „Готово“ untouched is
// never right. An order is right or not („близо“ is the number's alone): one arrangement of 24. A seed whose deal is in
// order takes the next that isn't, still from the seed alone, so the day's deal is the same for everyone.
//
// It's dealt with one item in its place at most, never in order: an order sent as dealt is worth nothing (pieces
// counts two in place). A seed whose first shuffle did that deals as it always did; one that put two in place
// (6 of the 24) deals anew, so a game gone over since shows its answer by the bank's items (Reshow).
func (q *Order) Deal(seed uint64) Dealt {
	right := q.right()
	for try := uint64(0); ; try++ {
		order := shuffle(seed+try*0x9e3779b97f4a7c15, len(q.Items))
		in := 0
		for i, b := range order {
			if b == right[i] {
				in++
			}
		}
		if len(order) < 2 || in < 2 {
			return &dealtOrder{q: q, order: order}
		}
	}
}

// dealtOrder shows the bank's item order[i] as item i.
type dealtOrder struct {
	q     *Order
	order []int
}

func (d *dealtOrder) Question() Question { return d.q }

func (d *dealtOrder) View() any {
	items := make([]string, len(d.order))
	for i, b := range d.order {
		items[i] = d.q.Items[b].Text
	}
	return struct {
		view
		Items     []string `json:"items"`
		Direction string   `json:"direction"`
		Unit      string   `json:"unit,omitempty"`
	}{viewOf(&d.q.Head, &d.q.Tail), items, d.q.Direction, d.q.Unit}
}

// OrderAnswer is an order: the items, first to last, by their place as shown (as given) or in the bank (as logged).
type OrderAnswer struct {
	Order []int `json:"order"`
}

// Grade: an order is right with every item in its place; two of them in place are worth half (pieces).
func (d *dealtOrder) Grade(answer json.RawMessage) (Graded, error) {
	var a OrderAnswer
	if err := strictJSON(answer, &a); err != nil {
		return Graded{}, err
	}
	n := len(d.order)
	if len(a.Order) != n {
		return Graded{}, errors.New("an order lists every item once")
	}
	seen := make([]bool, n)
	bank := make([]int, n)
	for i, shown := range a.Order {
		if shown < 0 || shown >= n || seen[shown] {
			return Graded{}, errors.New("an order lists every item once")
		}
		seen[shown] = true
		bank[i] = d.order[shown]
	}
	// Each item in its place is its share, from two of them (pieces): with four, three in place can't be, so 0, 50 or
	// 100.
	right := 0
	for i, b := range d.q.right() {
		if bank[i] == b {
			right++
		}
	}
	g := Graded{Given: mustJSON(OrderAnswer{Order: bank}), Shown: mustJSON(OrderAnswer{Order: a.Order})}
	g.Score, g.Right = pieces(right, n)
	return g, nil
}

// Reshow is an answer logged in the bank's terms (Graded.Given) as this deal shows it: a game's answer gone over
// after its deal changed lines up with the items as they're shown now.
func (d *dealtOrder) Reshow(given json.RawMessage) (json.RawMessage, error) {
	var a OrderAnswer
	if err := strictJSON(given, &a); err != nil {
		return nil, err
	}
	shownAt := make(map[int]int, len(d.order))
	for i, b := range d.order {
		shownAt[b] = i
	}
	shown := make([]int, len(a.Order))
	for i, b := range a.Order {
		at, ok := shownAt[b]
		if !ok {
			return nil, errors.New("an order lists every item once")
		}
		shown[i] = at
	}
	return mustJSON(OrderAnswer{Order: shown}), nil
}

func (d *dealtOrder) Reveal(c *Crowd) any {
	shownAt := make(map[int]int, len(d.order))
	for i, b := range d.order {
		shownAt[b] = i
	}
	right := d.q.right()
	order := make([]int, len(right))
	for i, b := range right {
		order[i] = shownAt[b]
	}
	values := make([]float64, len(d.order))
	for i, b := range d.order {
		values[i] = d.q.Items[b].Value
	}
	return &struct {
		Order  []int     `json:"order"`
		Values []float64 `json:"values"`
		Unit   string    `json:"unit,omitempty"`
		reveal
	}{order, values, d.q.Unit, revealOf(&d.q.Head, &d.q.Tail, c.view(nil))}
}

// OwnItemSince is when the own-item rule became an error for new questions.
const OwnItemSince = "2026-12-15"

// ruleOwnItem: an order's text names none of its items. A text that names one („…като започнеш от новолунието:“ with
// Новолуние an item) gives that item its place, first or last, for nothing: the player orders three, and the reveal
// shows a given item as if it were found. Anchor the order on what isn't among its items („…след новолунието:“ with
// the four phases after it), or ask it plainly. An item is named when every word of it is in the text (a long word by
// its stem, as answer-word matches it; a short one, a number, whole): a word of the theme an item shares with the text
// („Подреди планинските вериги…“ with Скалистите планини, „…тези риби…“ with Риба меч) names none of them. A text that
// names two or more items names the series they belong to („Кога излизат тези филми за Роки Балбоа?“ with „Роки 2“ and
// „Роки Балбоа“), not one of them: it gives none a place.
func ruleOwnItem(q Question) []string {
	o, ok := q.(*Order)
	if !ok {
		return nil
	}
	text := map[string]bool{}
	for _, t := range itemWords(o.Text) {
		text[t] = true
	}
	var named []string
	for _, it := range o.Items {
		words := itemWords(it.Text)
		if len(words) > 0 && !slices.ContainsFunc(words, func(w string) bool { return !text[w] }) {
			named = append(named, it.Text)
		}
	}
	if len(named) != 1 {
		return nil
	}
	return []string{fmt.Sprintf("the text names the item %s: it gives that item its place", named[0])}
}

// itemWords are the words own-item matches: a word's stem, or a short word or a number whole; a word of one or two
// small letters (в, на, и) is left out, as a text's grammar rather than its subject.
func itemWords(s string) []string {
	var out []string
	for _, w := range strings.FieldsFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }) {
		if st := stem(w); st != "" {
			out = append(out, st)
		} else if utf8.RuneCountInString(w) >= 3 || strings.ToLower(w) != w || unicode.IsDigit([]rune(w)[0]) {
			out = append(out, strings.ToLower(w))
		}
	}
	return out
}
