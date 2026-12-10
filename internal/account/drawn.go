package account

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"math/big"
	"strings"
)

// A new player has a name and a tag drawn for them until they choose their own (createUser, ResetName). The name reads
// as a nickname a person might pick, never as a bot's: two Bulgarian words, a likeness and a thing of the land or the
// sky, in the sentence's case („Тиха река“, „Мъдро перо“, „Северен вятър“), the likeness agreeing with the thing; a
// number after it only once the pairs are hard to find free (names are each one player's: NameKey). Animals with a
// number („Лисица 439“) were drawn before (owner, 2026-12-10: in the month's capitals they read as bots); Redraw draws
// those again. The tag is no word in any language, „n“ and eight digits (an English „fox6878“ was one), and stays as it
// was for a player drawn before: a tag is an address someone may have written down, a name only how a player is shown.
// A drawn name's second word is in small letters, so a short line keeps it whole (play.FirstName).

// likeness is a drawn name's first word, in the three genders of the thing it goes with.
type likeness struct{ m, f, n string }

var likenesses = []likeness{
	{"тих", "тиха", "тихо"}, {"ясен", "ясна", "ясно"}, {"светъл", "светла", "светло"}, {"бистър", "бистра", "бистро"},
	{"бял", "бяла", "бяло"}, {"златен", "златна", "златно"}, {"сребърен", "сребърна", "сребърно"},
	{"зелен", "зелена", "зелено"}, {"син", "синя", "синьо"}, {"вечерен", "вечерна", "вечерно"},
	{"летен", "лятна", "лятно"}, {"зимен", "зимна", "зимно"}, {"пролетен", "пролетна", "пролетно"},
	{"есенен", "есенна", "есенно"}, {"горски", "горска", "горско"}, {"морски", "морска", "морско"},
	{"слънчев", "слънчева", "слънчево"}, {"весел", "весела", "весело"}, {"смел", "смела", "смело"},
	{"бърз", "бърза", "бързо"}, {"лек", "лека", "леко"}, {"топъл", "топла", "топло"}, {"свеж", "свежа", "свежо"},
	{"далечен", "далечна", "далечно"}, {"висок", "висока", "високо"}, {"древен", "древна", "древно"},
	{"мъдър", "мъдра", "мъдро"}, {"любопитен", "любопитна", "любопитно"}, {"буден", "будна", "будно"},
	{"пъстър", "пъстра", "пъстро"}, {"звънък", "звънка", "звънко"}, {"кротък", "кротка", "кротко"},
	{"щедър", "щедра", "щедро"}, {"ведър", "ведра", "ведро"}, {"лъчист", "лъчиста", "лъчисто"},
	{"нежен", "нежна", "нежно"}, {"южен", "южна", "южно"}, {"северен", "северна", "северно"},
}

// things are a drawn name's second word, by gender: of the land, the sky, the book; never an animal, never a person.
var things = map[byte][]string{
	'm': {"връх", "вятър", "камък", "облак", "бор", "дъб", "извор", "лъч", "ручей", "кестен", "явор", "бряг", "хълм",
		"остров", "фенер", "компас", "атлас", "кристал", "залез", "изгрев"},
	'f': {"река", "звезда", "луна", "искра", "вълна", "планина", "поляна", "роса", "липа", "бреза", "дъга", "зора",
		"нота", "песен", "пътека", "ливада", "комета", "капка", "мечта", "сянка", "ябълка", "череша", "шипка",
		"детелина", "мента"},
	'n': {"езеро", "поле", "перо", "небе", "зърно", "цвете", "листо", "мастило", "ехо", "огледало", "било", "сърце"},
}

// DrawnNames is every name drawn without a number, in no order.
func DrawnNames() []string {
	var out []string
	for _, l := range likenesses {
		for g, words := range things {
			for _, w := range words {
				out = append(out, l.of(g)+" "+w)
			}
		}
	}
	return out
}

func (l likeness) of(gender byte) string {
	switch gender {
	case 'm':
		return l.m
	case 'f':
		return l.f
	}
	return l.n
}

// drawnPair is whether a name is a drawn one: a likeness and a thing it agrees with, the likeness capitalised, and
// a number after them or not.
func drawnPair(name string) bool {
	words := strings.Split(name, " ")
	if len(words) == 3 {
		if n := words[2]; n == "" || n[0] == '0' || strings.Trim(n, "0123456789") != "" {
			return false
		}
		words = words[:2]
	}
	if len(words) != 2 {
		return false
	}
	for _, l := range likenesses {
		for g, list := range things {
			if words[0] == capital(l.of(g)) {
				for _, w := range list {
					if words[1] == w {
						return true
					}
				}
			}
		}
	}
	return false
}

// capital is a word with its first letter capitalised.
func capital(w string) string {
	r := []rune(w)
	return strings.ToUpper(string(r[:1])) + string(r[1:])
}

// pick is one of n, at random.
func pick(n int) int {
	d, _ := rand.Int(rand.Reader, big.NewInt(int64(n)))
	return int(d.Int64())
}

// aName is a drawn name at random, with a number of n digits after it (none: 0).
func aName(n int) string {
	g := []byte{'m', 'f', 'n'}[pick(3)]
	list := things[g]
	name := capital(likenesses[pick(len(likenesses))].of(g)) + " " + list[pick(len(list))]
	if n > 0 {
		name += " " + digits(n)
	}
	return name
}

// Drawn is whether the player still has the name drawn for them (createUser): a drawn pair (drawnPair), or the
// animal and three digits drawn before (Redraw draws those again).
func (u User) Drawn() bool {
	if drawnPair(u.Name) {
		return true
	}
	rest, ok := strings.CutPrefix(u.Name, oldAnimalOf(u.ID).name+" ")
	if !ok || len(rest) != 3 && len(rest) != 5 {
		return false
	}
	return strings.Trim(rest, "0123456789") == ""
}

// TagDrawn is whether the player still has the tag drawn for them (draw): „n“ and eight digits, or one drawn before
// (an animal's and four digits, or "new" and nine). Name and tag are chosen apart (Rename), so each is drawn or not on
// its own.
func (u User) TagDrawn() bool {
	number := func(prefix string, n int) bool {
		rest, ok := strings.CutPrefix(u.Tag, prefix)
		return ok && len(rest) == n && strings.Trim(rest, "0123456789") == ""
	}
	return number("n", 8) || number(oldAnimalOf(u.ID).tag, 4) || number("new", 9)
}

// draw gives a player the name and tag drawn for them (drawName; „n“ and eight digits), each free.
func draw(tx *sql.Tx, id int64) (name, tag string, err error) {
	if name, err = drawName(tx, id); err != nil {
		return "", "", err
	}
	for range 50 {
		tag = "n" + digits(8)
		res, err := tx.Exec(`UPDATE OR IGNORE users SET tag = ? WHERE id = ?`, tag, id)
		if err != nil {
			return "", "", err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return name, tag, nil
		}
	}
	return "", "", errors.New("no free tag")
}

// drawName gives a player the name drawn for them, one no other player has: a pair, or, with the pairs hard to find
// free, a pair and two digits, then four (drawDigits).
func drawName(tx *sql.Tx, id int64) (string, error) {
	for i := range drawTries {
		name := aName(drawDigits(i))
		res, err := tx.Exec(`UPDATE OR IGNORE users SET name = ?, name_key = ? WHERE id = ?`, name, NameKey(name), id)
		if err != nil {
			return "", err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return name, nil
		}
	}
	return "", errors.New("no free name")
}

// drawTries is how many names drawName tries before it gives up; drawDigits, how many digits its `i`th try's name
// ends with: a pair alone only a few times (a pool nearly full mustn't cost every new guest dozens of failed writes),
// then a pair and two digits, then four.
const drawTries = 63

func drawDigits(i int) int {
	switch {
	case i < 3:
		return 0
	case i < 33:
		return 2
	default:
		return 4
	}
}

// Redraw draws a name again for every player who still has an animal's drawn before (Drawn), as the server starts:
// the name was never chosen, so nobody loses one; the face, which friends know a player by, stays.
func (a *Accounts) Redraw(ctx context.Context) error {
	return a.DB.Tx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.Query(`SELECT id, name FROM users WHERE name GLOB '* [1-9][0-9][0-9]' OR name GLOB '* [1-9][0-9][0-9][0-9][0-9]'`)
		if err != nil {
			return err
		}
		var old []int64
		for rows.Next() {
			var u User
			if err := rows.Scan(&u.ID, &u.Name); err != nil {
				rows.Close()
				return err
			}
			if u.Drawn() && !drawnPair(u.Name) {
				old = append(old, u.ID)
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, id := range old {
			if _, err := drawName(tx, id); err != nil {
				return err
			}
		}
		return nil
	})
}

// oldAnimal is what players were named after before (Redraw): a name, with a number, and a tag, with digits.
type oldAnimal struct{ name, tag string }

var oldAnimals = []oldAnimal{
	{"Лисица", "fox"}, {"Мечка", "bear"}, {"Котка", "cat"}, {"Заек", "hare"}, {"Таралеж", "hedgehog"}, {"Куче", "dog"},
	{"Елен", "deer"}, {"Щъркел", "stork"}, {"Жаба", "frog"},
}

// oldAnimalOf is the animal a player was named after before, by their id.
func oldAnimalOf(userID int64) oldAnimal { return oldAnimals[max(userID, 0)%int64(len(oldAnimals))] }

// digits are n random digits, the first not a zero.
func digits(n int) string {
	lo := int64(1)
	for range n - 1 {
		lo *= 10
	}
	d, _ := rand.Int(rand.Reader, big.NewInt(9*lo))
	return fmt.Sprint(lo + d.Int64())
}
