package play

import (
	"cmp"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

// How a player plays, as one of the game's animals: „Играеш като бухал“, for most of their issues are begun at night.
// Each animal is a habit with a number behind it, and the page says the number: it's a fact of their games, never a
// guess at who they are. Of the habits a player has, the one furthest past its mark is theirs; with none past it,
// there's one that's true of anyone who has played (Таралежът: fact after fact). It's of the period looked at, so it
// may be another animal in another month.

// Animal is the animal a player plays like (one of Animals) and the number that says so, of its habit's own kind (a
// share in percent, a count, days).
type Animal struct {
	ID string
	N  int
	Of int
}

// animalWords are an animal's name after „играеш като“, and what says so: to the player, and by them (on a card they
// share), each with the number's place (%d; %s with its „с“ or „със“), and the second's where it has one.
var animalWords = map[string][3]string{
	"owl": {"бухал", "Започваш %d%% от броевете между 22 и\u00a04\u00a0часа.", "Започвам %d%% от броевете между 22 и\u00a04\u00a0часа."},
	"rooster": {"петел", "Започваш %d%% от броевете между 4 и\u00a09\u00a0сутринта.",
		"Започвам %d%% от броевете между 4 и\u00a09\u00a0сутринта."},
	"hare": {"заек", "Отговаряш %s по-бързо от средното за същите въпроси.",
		"Отговарям %s по-бързо от средното за същите въпроси."},
	"turtle": {"костенурка", "Не бързаш: мислиш %s по-дълго от средното.", "Не бързам: мисля %s по-дълго от средното."},
	"lynx":   {"рис", "Средно си пред %d от 100 играчи.", "Средно съм пред %d от 100 играчи."},
	"fox": {"лисица", "Знаеш %d от %d въпроса, на които повечето играчи грешат.",
		"Знам %d от %d въпроса, на които повечето играчи грешат."},
	"wolf":     {"вълк", "Зад гърба ти са %d дуела.", "Зад гърба ми са %d дуела."},
	"stork":    {"щъркел", "Връщаш се и след %d дни почивка.", "Връщам се и след %d дни почивка."},
	"squirrel": {"катерица", "Събираш почти всеки брой: %d от %d.", "Събирам почти всеки брой: %d от %d."},
	"dolphin": {"делфин", "Чувстваш се у дома в %d от %d теми: поне 6 от 10\u00a0верни във всяка.",
		"Чувствам се у дома в %d от %d теми: поне 6 от 10\u00a0верни във всяка."},
	"hedgehog": {"таралеж", "Трупаш факт след факт. Верните отговори вече са %d.",
		"Трупам факт след факт. Верните отговори вече са %d."},
}

// Name is the animal after „играеш като“.
func (a Animal) Name() string { return animalWords[a.ID][0] }

// Says is what makes the player that animal: said to them, or by them (mine).
func (a Animal) Says(mine bool) string {
	words := animalWords[a.ID][1]
	if mine {
		words = animalWords[a.ID][2]
	}
	switch {
	case (a.ID == "owl" || a.ID == "rooster") && a.N == 100:
		words = strings.Replace(words, "%d%% от броевете", "всеки брой", 1)
		return words
	case a.ID == "squirrel" && a.N == a.Of:
		words = strings.Replace(words, "почти ", "", 1)
	}
	if strings.Contains(words, "%s") {
		return fmt.Sprintf(words, WithWord(fmt.Sprintf("%d%%", a.N)))
	}
	if strings.Count(words, "%d") == 2 {
		return fmt.Sprintf(words, a.N, a.Of)
	}
	return fmt.Sprintf(words, a.N)
}

// MarshalJSON gives the client the animal in words.
func (a Animal) MarshalJSON() ([]byte, error) {
	return json.Marshal(map[string]string{"id": a.ID, "name": a.Name(), "says": a.Says(false)})
}

// Animals are those a player may play like: each drawn on a shared card too (card.Animal).
var Animals = []string{"owl", "rooster", "hare", "turtle", "lynx", "fox", "wolf", "stork", "squirrel", "dolphin",
	"hedgehog"}

const (
	// animalFrom is how many issues it takes to tell how someone plays.
	animalFrom = 7
	// tempoFrom is how many answers it takes to tell a pace.
	tempoFrom = 30
	// foxUnder is the share of everyone under which a question is one few know, and foxFrom how many of them it takes.
	foxUnder = 0.4
	foxFrom  = 8
)

// habit is an animal's habit in the games counted: how far past its mark they are (1: at it), and its number.
type habit struct {
	Animal
	past float64
}

// animal is what the games counted say, or how many more issues it takes.
func (c *counting) animal() (*Animal, int) {
	out := c.out
	if out.Issues < animalFrom {
		return nil, animalFrom - out.Issues
	}
	issues := float64(out.Issues)
	night, dawn := 0, 0
	for h, n := range out.Hours {
		if h >= 22 || h < 4 {
			night += n
		}
		if h >= 4 && h < 9 {
			dawn += n
		}
	}
	percent := func(part, of float64) int { return int(part/of*100 + 0.5) }
	// Each at least at its mark: half of the issues at night, a quarter quicker than everyone…
	habits := []habit{
		{Animal{ID: "owl", N: hundredths(float64(night) / issues)}, float64(night) / issues / 0.5},
		{Animal{ID: "rooster", N: hundredths(float64(dawn) / issues)}, float64(dawn) / issues / 0.5},
	}
	if v := out.Versus; v != nil {
		if v.Tempo > 0 {
			habits = append(habits,
				habit{Animal{ID: "hare", N: percent(1-v.Tempo, 1)}, (1 - v.Tempo) / 0.25},
				habit{Animal{ID: "turtle", N: percent(v.Tempo-1, 1)}, (v.Tempo - 1) / 0.3})
		}
		if v.Issues >= animalFrom {
			habits = append(habits, habit{Animal{ID: "lynx", N: v.Ahead}, float64(v.Ahead) / 75})
		}
	}
	if h := c.hard; h.Compared >= foxFrom {
		more := float64(h.Mine)/float64(h.Compared) - h.All
		habits = append(habits, habit{Animal{ID: "fox", N: h.Mine, Of: h.Compared}, more / 0.2})
	}
	if d := out.Duels; d != nil {
		if n := d.Won + d.Lost + d.Drawn; n >= 5 {
			habits = append(habits, habit{Animal{ID: "wolf", N: n}, min(float64(n)/issues/0.5, 1.8)})
		}
	}
	if away := c.away(); away > 0 {
		habits = append(habits, habit{Animal{ID: "stork", N: away}, min(float64(away)/14, 1.15)})
	}
	if out.Possible >= 2*animalFrom {
		habits = append(habits, habit{Animal{ID: "squirrel", N: out.Issues, Of: out.Possible},
			issues / float64(out.Possible) / 0.9})
	}
	known := 0
	for _, ch := range out.Chapters {
		if ch.Asked >= 5 && float64(ch.Right) >= 0.6*float64(ch.Asked) {
			known++
		}
	}
	habits = append(habits, habit{Animal{ID: "dolphin", N: known, Of: len(out.Chapters)}, float64(known) / 8})
	best := slices.MaxFunc(habits, func(a, b habit) int { return cmp.Compare(a.past, b.past) })
	if best.past < 1 {
		return &Animal{ID: "hedgehog", N: out.Right}, 0
	}
	return &best.Animal, 0
}

// away is the longest a player was away between two issues and then came back for three more, in days (0: never).
func (c *counting) away() int {
	most, days := 0, c.out.Days
	for i := 1; i+2 < len(days); i++ {
		a, _ := time.Parse(time.DateOnly, days[i-1].Day)
		b, _ := time.Parse(time.DateOnly, days[i].Day)
		most = max(most, int(b.Sub(a)/(24*time.Hour))-1)
	}
	return most
}
