package bank

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// bankOf makes a bank of questions in one category, for the rules over a bank, among 300 others that share no
// word with them: how much a shared word says depends on how few questions have it.
func bankOf(qs ...Question) *Bank {
	b := &Bank{Categories: []Category{{"gen", "Общи"}}, byID: map[string]Question{}}
	for i := range 1500 {
		qs = append(qs, &TrueFalse{Head: Head{ID: fmt.Sprintf("pad-%d", i), Type: "truefalse", Text: "Пълнеж."}})
	}
	for _, q := range qs {
		q.Base().Category = "gen"
		b.Questions = append(b.Questions, q)
		b.byID[q.Base().ID] = q
	}
	return b
}

// found is what the rules say of a bank: "rule id" for each finding, "!" before the rule for an error.
func found(b *Bank, waivers ...Waiver) []string {
	var out []string
	for _, p := range b.lint(waivers, map[string]Problem{}) {
		if strings.HasPrefix(p.ID, "pad-") {
			continue
		}
		mark := ""
		if !p.Warning {
			mark = "!"
		}
		out = append(out, mark+p.Rule+" "+p.ID)
	}
	return out
}

func choice(id, text, answer string, wrong ...string) *Choice {
	return &Choice{Head: Head{ID: id, Type: "choice", Difficulty: Medium, Text: text}, Answer: answer, Wrong: wrong,
		Tail: Tail{Fact: "Факт.", Added: "2026-11-01"}}
}

func number(id, text string, answer, tolerance float64, unit string) *Number {
	return &Number{Head: Head{ID: id, Type: "number", Difficulty: Medium, Text: text}, Answer: answer, Unit: unit,
		Step: 1, Scale: "linear", Tolerance: tolerance, Tail: Tail{Fact: "Факт.", Added: "2026-11-01"}}
}

// avoiding is a word language.json says not to use, of a kind ("Russian", "a loanword").
func avoiding(kind string) string {
	for w, a := range avoid {
		if a[0] == kind {
			return w
		}
	}
	return ""
}

// Each rule of a question, broken and kept.
func TestRulesOfAQuestion(t *testing.T) {
	plain := func(id string) *Choice {
		return choice(id, "Коя е столицата на Франция?", "Париж", "Лион", "Марсилия", "Ница")
	}
	for _, c := range []struct {
		rule string
		q    Question
		bad  bool
	}{
		{"ending", plain("a"), false},
		{"ending", choice("a", "Довърши поговорката: „Рано пиле…“", "рано пее", "късно", "рано", "пее"), true},
		{"ending", &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Китът е бозайник"}}, true},
		{"address", choice("a", "Довършете поговорката: „Рано пиле…“?", "рано пее", "късно", "рано", "пее"), true},
		{"fact", func() Question { q := plain("a"); q.Fact = "Без точка"; return q }(), true},
		{"fact", func() Question { q := plain("a"); q.Fact = "Едно. Две. Три изречения."; return q }(), true},
		{"fact", func() Question {
			q := plain("a")
			q.Fact = "През 1804 г. е едно. А това е второ."
			return q
		}(), false},
		{"typography", choice("a", "Кой пее „...Baby One More Time“?", "Бритни Спиърс", "Мадона", "Шер", "Пинк"), true},
		{"typography", choice("a", "Какво става през 1878 г.?", "Освобождението", "Съединението", "Независимостта", "Войната"), true},
		{"typography", choice("a", "Какво става през 1878 г.?", "Освобождението", "Съединението", "Независимостта", "Войната"), false},
		{"typography", choice("a", "Кой е \"Бащата\"?", "Ботев", "Вазов", "Яворов", "Смирненски"), true},
		// The words to avoid come from language.json: written here, the client's language test would find them.
		{"language", choice("a", "Как се казва връзката към страница?", avoiding("a loanword"), "Пост", "Адрес", "Блог"), true},
		{"language", choice("a", "Коя дума е руска?", strings.ToUpper(avoiding("Russian")), "Въпрос", "Играч", "Ниво"), true},
		{"language", choice("a", "Какво е блог?", "Дневник в мрежата", "Сайт", "Книга", "Писмо"), false},
		{"spelling", choice("a", "Коя империя основава Чингиз хан?", "Монголската", "Римската", "Персийската", "Китайската"), true},
		{"spelling", choice("a", "Олимпийските игри са в Атина. Кой град е след тях?", "Пекин", "Лондон", "Рим", "Токио"), false},
		{"spelling", choice("a", "Кой град има летните Олимпийски игри през 2024 г.?", "Париж", "Лондон", "Рим", "Токио"), true},
		{"spelling", choice("a", "Кой провинции са Северна Холандия и Южна Холандия?", "Нидерландия", "Белгия", "Дания", "Франция"), false},
		{"spelling", choice("a", "Коя игра е „FIFA 23“?", "Футболна", "Тенис", "Шах", "Бокс"), false},
		{"stale", choice("a", "Коя държава е последната приета в ЕС към 2026 г.?", "Хърватия", "Румъния", "България", "Кипър"), true},
		{"stale", func() Question {
			q := choice("a", "Коя държава е последната приета в ЕС към 2026 г.?", "Хърватия", "Румъния", "България", "Кипър")
			q.ReviewBy = "2027-06-01"
			return q
		}(), false},
		{"stale", choice("a", "Кой атлет държи световния рекорд на 100 м?", "Болт", "Луис", "Блейк", "Гей"), true},
		{"stale", choice("a", "Какво се случва в момента на удара?", "Искра", "Звук", "Вълна", "Нищо"), false},
		{"estimate", number("a", "Колко са евангелията в Новия завет?", 4, 2, "евангелия"), true},
		{"estimate", number("a", "Кой е номерът за спешни случаи в ЕС?", 112, 20, ""), true},
		{"estimate", number("a", "Колко метра е висок Мусала?", 2925, 880, "м"), false},
		{"estimate", number("a", "През коя година е Освобождението?", 1878, 15, ""), false},
		{"tolerance", number("a", "Колко метра е висок Мусала?", 2925, 880, "м"), false},
		{"rounding", number("a", "Колко метра е висок Мусала, закръглено до сто метра?", 2900, 880, "м"), true},
		{"rounding", number("a", "Колко километра е полумаратонът (с точност до десети)?", 21.1, 6, "км"), true},
		{"tolerance", number("a", "Колко метра е висок Мусала?", 2925, 100, "м"), true},
		{"tolerance", number("a", "През коя година е Освобождението?", 1878, 2, ""), true},
		{"order-gap", &Order{Head: Head{ID: "a", Type: "order", Text: "Подреди върховете по височина:"}, Unit: "м", Direction: "desc",
			Items: []OrderItem{{"Мусала", 2925}, {"Вихрен", 2914}, {"Ботев", 2376}, {"Черни връх", 1800}}}, true},
		{"order-gap", &Order{Head: Head{ID: "a", Type: "order", Text: "Подреди събитията от най-ранното:"}, Direction: "asc",
			Items: []OrderItem{{"Освобождението", 1878}, {"Съединението", 1885}, {"Независимостта", 1908}, {"Войната", 1912}}}, false},
		{"chronology", &Order{Head: Head{ID: "a", Type: "order", Text: "Кога са родени тези поетеси? Подреди от най-късно родената към най-рано родената:"}, Direction: "desc",
			Items: []OrderItem{{"Белчева", 1868}, {"Багряна", 1893}, {"Димитрова", 1922}, {"Дубарова", 1962}}}, true},
		{"chronology", &Order{Head: Head{ID: "a", Type: "order", Text: "Кога са родени тези поетеси? Подреди от най-рано родената към най-късно родената:"}, Direction: "asc",
			Items: []OrderItem{{"Белчева", 1868}, {"Багряна", 1893}, {"Димитрова", 1922}, {"Дубарова", 1962}}}, false},
		{"chronology", &Order{Head: Head{ID: "a", Type: "order", Text: "Подреди държавите по броя на провинциите им, от най-много:"}, Direction: "desc",
			Items: []OrderItem{{"Мексико", 31}, {"Швейцария", 26}, {"Германия", 16}, {"Австрия", 9}}}, false},
		{"own-item", &Order{Head: Head{ID: "a", Type: "order", Text: "Подреди фазите на Луната в реда, в който се сменят, като започнеш от новолунието:"}, Direction: "asc",
			Items: []OrderItem{{"Новолуние", 1}, {"Първа четвърт", 2}, {"Пълнолуние", 3}, {"Последна четвърт", 4}}}, true},
		{"own-item", &Order{Head: Head{ID: "a", Type: "order", Text: "Подреди фазите на Луната в реда, в който идват след новолунието:"}, Direction: "asc",
			Items: []OrderItem{{"Първа четвърт", 1}, {"Пълнолуние", 2}, {"Последна четвърт", 3}, {"Намаляващ сърп", 4}}}, false},
		{"own-item", &Order{Head: Head{ID: "a", Type: "order", Text: "Подреди тези риби по обичайната дължина на възрастната риба, от най-дългата:"}, Unit: "м", Direction: "desc",
			Items: []OrderItem{{"Риба меч", 3}, {"Синя риба тон", 2}, {"Сьомга", 0.75}, {"Сардина", 0.2}}}, false},
		{"own-item", &Order{Head: Head{ID: "a", Type: "order", Text: "Кога излиза всяка от тези версии на Windows? Подреди от най-ранната:"}, Direction: "asc",
			Items: []OrderItem{{"Windows 1.0", 1985}, {"Windows 95", 1995}, {"Windows 7", 2009}, {"Windows 10", 2015}}}, false},
		{"own-item", &Order{Head: Head{ID: "a", Type: "order", Text: "Подреди планинските вериги по височината на най-високия им връх, от най-високата:"}, Unit: "м", Direction: "desc",
			Items: []OrderItem{{"Тян Шан", 7439}, {"Скалистите планини", 4401}, {"Карпатите", 2655}, {"Урал", 1895}}}, false},
		{"options", choice("a", "Кой е строителят на Преслав?", "Симеон I", "Борис", "Петър", "Самуил"), true},
		{"options", choice("a", "Коя е телевизията на Нова?", "bTV", "БНТ", "Нова", "Евроком"), true},
		{"options", choice("a", "Коя е катедралата в Париж?", "„Нотр Дам“", "Кьолнската", "Миланската", "Реймската"), true},
		{"options", choice("a", "Кой цар е от Второто царство?", "Иван Асен II", "Петър IV", "Калоян I", "Борил II"), false},
		{"long-answer", choice("a", "Кой е ООН?", "Организацията на обединените нации", "НАТО", "ЕС", "ОССЕ"), true},
		{"answer-word", choice("a", "Кой е този водопад?", "Ниагарският водопад", "Виктория", "Игуасу", "Анхел"), true},
		{"answer-word", choice("a", "Кой е този водопад?", "Ниагарският водопад", "Водопадът Виктория", "Игуасу", "Анхел"), false},
		{"answer-word", &Clues{Head: Head{ID: "a", Type: "clues", Text: "Коя е тази организация?"}, Answer: "Лекари без граници",
			Wrong: []string{"Червеният кръст", "УНИЦЕФ", "Амнести"}, Clues: []string{"Основават я френски лекари.", "Втора.", "Трета."}}, true},
		{"clue-option", &Clues{Head: Head{ID: "a", Type: "clues", Text: "Кой е този град?"}, Answer: "Ямбол",
			Wrong: []string{"Сливен", "Хасково", "Стара Загора"}, Clues: []string{"Край него е Кабиле.", "Има безистен.", "Областен град е между Сливен и Елхово."}}, true},
		{"clue-option", &Clues{Head: Head{ID: "a", Type: "clues", Text: "Кой е този град?"}, Answer: "Ямбол",
			Wrong: []string{"Сливен", "Хасково", "Стара Загора"}, Clues: []string{"Край него е Кабиле.", "Има безистен.", "Стои на Тунджа, южно от Стара планина."}}, false},
		{"own-pair", &Match{Head: Head{ID: "a", Type: "match", Text: "Свържи елемента с името му:"}, Decoy: "Испания",
			Pairs: []MatchPair{{"Германий", "Германия"}, {"Полоний", "Полша"}, {"Хелий", "Слънцето"}, {"Европий", "Европа"}}}, true},
		{"own-pair", &Match{Head: Head{ID: "a", Type: "match", Text: "Свържи държавата със столицата ѝ:"}, Decoy: "Сидни",
			Pairs: []MatchPair{{"Австралия", "Канбера"}, {"Канада", "Отава"}, {"Бразилия", "Бразилия"}, {"Турция", "Анкара"}}}, true},
		{"own-pair", &Match{Head: Head{ID: "a", Type: "match", Text: "Свържи държавата със столицата ѝ:"}, Decoy: "Сидни",
			Pairs: []MatchPair{{"Австралия", "Канбера"}, {"Канада", "Отава"}, {"Египет", "Кайро"}, {"Турция", "Анкара"}}}, false},
		{"own-pair", &Split{Head: Head{ID: "a", Type: "split", Text: "Вампири или зомбита?"}, Groups: [2]string{"Вампири", "Зомбита"},
			Items: []SplitItem{{"„Интервю с вампир“", 0}, {"„Дракула“", 0}, {"„28 дни по-късно“", 1}, {"„Нощта на живите мъртви“", 1}}}, true},
		{"own-pair", &Split{Head: Head{ID: "a", Type: "split", Text: "Коя война?"}, Groups: [2]string{"Студената война", "Първата световна война"},
			Items: []SplitItem{{"Корейската война", 0}, {"Берлинската стена", 0}, {"Вердюн", 1}, {"Галиполи", 1}}}, false},
		{"clue-option", &Clues{Head: Head{ID: "a", Type: "clues", Text: "Кое е това животно?"}, Answer: "Тюлен",
			Wrong: []string{"Морски лъв", "Морж", "Делфин"}, Clues: []string{"Ловува край морска гъба.", "Втора.", "Трета."}}, false},
		{"dated", plain("a"), false},
		{"dated", func() Question {
			q := plain("a")
			q.On = []string{"03-03"}
			q.Day = "На 3 март 1878 г. е подписан Санстефанският мирен договор."
			q.Fact = "Мирът е подписан в Сан Стефано."
			return q
		}(), false},
		// The fact saying the date is no longer enough: the day's line says it.
		{"dated", func() Question {
			q := plain("a")
			q.On = []string{"03-03"}
			q.Fact = "На 3 март 1878 г. е подписан мирът."
			return q
		}(), true},
		{"dated", func() Question {
			q := plain("a")
			q.On = []string{"03-03"}
			q.Day = "На този ден е подписан Санстефанският мирен договор."
			return q
		}(), true},
		{"dated", func() Question {
			q := plain("a")
			q.On = []string{"03-03"}
			q.Day = "На 3 март 1878 г. е подписан Санстефанският мирен договор"
			return q
		}(), true},
		{"dated", func() Question {
			q := plain("a")
			q.On = []string{"07-15", "07-16", "07-17"}
			q.Day = "От 15 до 17 юли са Горещниците."
			return q
		}(), false},
		{"dated", func() Question {
			q := plain("a")
			q.On = []string{"2027-05-02"}
			q.Day = "Днес е Великден."
			return q
		}(), false},
		{"dated", func() Question {
			q := plain("a")
			q.On = []string{"2027-05-02"}
			return q
		}(), true},
		// A question whose text names its date may go without the day's line; one that doesn't, may not.
		{"dated", func() Question {
			q := choice("a", "Коя държава празнува националния си ден на 1 юли?", "Канада", "САЩ", "Мексико", "Куба")
			q.On = []string{"07-01"}
			return q
		}(), false},
		{"dated", func() Question {
			q := choice("a", "Коя държава празнува националния си ден на 4 юли?", "САЩ", "Канада", "Мексико", "Куба")
			q.On = []string{"07-01"}
			return q
		}(), true},
		{"own-date", func() Question {
			q := &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "3 юни е Световният ден на велосипеда."}, Answer: true}
			q.On = []string{"06-03"}
			return q
		}(), true},
		{"own-date", func() Question {
			q := &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Световният ден на велосипеда е обявен от ЮНЕСКО."}}
			q.On = []string{"06-03"}
			return q
		}(), false},
		// Not dated: a date in a true-or-not is just a fact to know.
		{"own-date", &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "3 юни е Световният ден на велосипеда."}, Answer: true}, false},
		// The mirror: dealt on 25 December, another date says it's false.
		{"own-date", func() Question {
			q := &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Българската православна църква празнува Коледа на 7 януари."}}
			q.On = []string{"12-25"}
			return q
		}(), true},
		{"own-date", func() Question {
			q := &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Денят на труда се празнува на 1-ви май в повечето държави."}, Answer: true}
			q.On = []string{"05-01"}
			return q
		}(), true},
		// About the day itself: dealt on 12 February, both were born on it.
		{"own-date", func() Question {
			q := &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Чарлз Дарвин и Ейбрахам Линкълн са родени в един и същи ден."}, Answer: true}
			q.On = []string{"02-12"}
			return q
		}(), true},
		// A year, a number, or a weekday's name isn't a date.
		{"own-date", func() Question {
			q := &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Българската православна църква празнува Коледа по юлианския календар от 1968 г. насам."}}
			q.On = []string{"12-25"}
			return q
		}(), false},
		{"own-date", func() Question {
			q := &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Чарлз Дарвин е роден в същата година като Ейбрахам Линкълн."}, Answer: true}
			q.On = []string{"02-12"}
			return q
		}(), false},
		// A choice may name its date: the date isn't its answer.
		{"own-date", func() Question {
			q := choice("a", "Кое число празнуват математиците на 14 март?", "π", "e", "φ", "i")
			q.On = []string{"03-14"}
			return q
		}(), false},
		{"own-date", func() Question {
			q := choice("a", "На коя дата е обявено извънредното положение?", "13 март", "8 март", "16 март", "20 март")
			q.On = []string{"03-13"}
			return q
		}(), true},
		{"anchor", number("a", "Колко епизода има сериалът „Стъклен дом“?", 64, 19, "епизода"), true},
		{"anchor", number("a", "Колко места има зала 1 на НДК?", 3380, 1000, "места"), true},
		{"anchor", number("a", "Колко населени места в България нямат жители?", 192, 58, ""), false},
		{"anchor", number("a", "Колко минути продължава филмът „Отнесени от вихъра“?", 238, 71, "минути"), false},
		{"anchor", number("a", "През коя година излиза първият епизод на „Стъклен дом“?", 2010, 8, ""), false},
		{"countable", number("a", "Колко опери пише Джоакино Росини?", 39, 12, "опери"), true},
		{"countable", number("a", "На колко клаузи се дели Магна харта?", 63, 19, "клаузи"), true},
		{"countable", number("a", "Колко хиляди зрители гледат филма „11А“?", 98, 29, "хиляди"), true},
		{"countable", number("a", "Колко пъти бие сърцето за минута?", 70, 21, "пъти"), true},
		{"countable", number("a", "Около колко пъти Земята е по-тежка от Луната?", 81, 24, "пъти"), false},
		{"countable", number("a", "Колко метра е висок Мусала?", 2925, 880, "м"), false},
		{"countable", number("a", "Какъв е най-високият рейтинг „Ело“ на Веселин Топалов?", 2816, 80, "точки"), false},
		{"countable", number("a", "Колко точки вкарва Янис Адетокунбо в шестия мач?", 50, 15, "точки"), true},
		{"countable", number("a", "Колко хиляди души живеят в Гренландия?", 57, 17, "хил."), false},
		{"countable", number("a", "Колко населени места в България нямат жители?", 192, 58, ""), false},
		{"countable", number("a", "През коя година излиза първият епизод на „Стъклен дом“?", 2010, 8, ""), false},
		{"offset-scale", number("a", "Какъв е най-високият рейтинг „Ело“ на Веселин Топалов?", 2816, 840, "точки"), true},
		{"offset-scale", number("a", "Какъв е най-високият рейтинг „Ело“ на Веселин Топалов?", 2816, 80, "точки"), false},
		{"offset-scale", number("a", "При колко градуса по Целзий се топи готварската сол?", 801, 250, "°C"), true},
		{"offset-scale", number("a", "При колко градуса по Целзий се топи готварската сол?", 801, 80, "°C"), false},
		{"offset-scale", number("a", "Около колко градуса е един радиан?", 57.3, 17, "°"), true},
		{"offset-scale", number("a", "Колко метра е висок Мусала?", 2925, 880, "м"), false},
		{"own-number", number("a", "Колко дни продължават „Стоте дни“ на Наполеон?", 110, 33, "дни"), true},
		{"own-number", number("a", "Колко дни трае обсадата, започнала 90 дни след войната?", 110, 33, "дни"), true},
		{"own-number", number("a", "Колко метра е дълъг тунелът, открит през 2024 г.?", 2000, 500, "м"), false},
		{"own-number", number("a", "Колко са прелюдиите в цикъла оп. 28 на Шопен?", 24, 8, "прелюдии"), false},
		{"own-number", number("a", "Колко милиона души живеят в Германия, закръглено до сто хиляди?", 82.7, 20, "млн. души"), false},
		{"own-number", number("a", "Колко процента от хората на 16–74 години ползват интернет?", 22, 7, "%"), false},
		{"present", &Clues{Head: Head{ID: "a", Type: "clues", Text: "Кой е този боец?"}, Answer: "Багата", Wrong: []string{"А", "Б", "В"},
			Clues: []string{"Роден е в София.", "Бие се в тежка категория на UFC.", "Трета."}}, true},
		{"present", func() Question {
			q := choice("a", "В коя сграда се записва шоуто?", "НДК", "БНТ", "Дворецът", "Арена")
			q.Fact = "Студиото е в зала 12, а шоуто се записва всяка делнична вечер."
			return q
		}(), true},
		{"present", func() Question {
			q := choice("a", "В коя сграда се записва шоуто?", "НДК", "БНТ", "Дворецът", "Арена")
			q.Fact = "От 2000 до 2019 г. шоуто се записва всяка делнична вечер."
			return q
		}(), false},
		{"present", func() Question {
			q := choice("a", "Кой е президент на Франция?", "Макрон", "Оланд", "Саркози", "Ширак")
			q.ReviewBy = "2027-05-01"
			return q
		}(), false},
		{"present", choice("a", "Кой е президент на Франция?", "Макрон", "Оланд", "Саркози", "Ширак"), true},
		{"present", choice("a", "Колко години Роналд Рейгън е президент на САЩ?", "8", "4", "6", "12"), false},
		{"present", choice("a", "Кой е първият президент на САЩ?", "Вашингтон", "Адамс", "Джеферсън", "Линкълн"), false},
		{"present", &TrueFalse{Head: Head{ID: "a", Type: "truefalse", Text: "Серина Уилямс се състезава за Великобритания."}}, false},
		{"present", func() Question {
			q := choice("a", "За кой клуб играе Джордж Бест?", "Манчестър Юнайтед", "Ливърпул", "Челси", "Арсенал")
			q.Fact = "Бест умира през 2005 г. в Лондон."
			return q
		}(), false},
		{"decoy", &Match{Head: Head{ID: "a", Type: "match", Text: "Свържи:"}, Pairs: []MatchPair{{"А", "Б"}}, Tail: Tail{Added: "2026-11-01"}}, true},
	} {
		rule, _ := RuleNamed(c.rule)
		got := rule.one(c.q)
		if (len(got) > 0) != c.bad {
			t.Errorf("%s on %q: %v", c.rule, c.q.Base().Text, got)
		}
	}
}

// A hard number closes the day only as an estimate, asked of Bank.Estimate itself: a small answer, a count of a list or
// a quantity without a unit is flagged; a height, a temperature below zero, a year or a medium number isn't.
func TestClosing(t *testing.T) {
	hard := func(id string, q *Number) *Number {
		q.ID, q.Difficulty = id, Hard
		return q
	}
	small := hard("gen-1", number("", "Колко милиона души живеят в България?", 6.4, 1.9, "млн. души"))
	small.Step = 0.1
	qs := []Question{
		small,
		hard("gen-2", number("", "Колко опери пише Джоакино Росини?", 39, 12, "опери")),
		hard("gen-3", number("", "Колко са държавите в ООН?", 193, 58, "")),
		hard("gen-4", number("", "Колко метра е висок Мусала?", 2925, 880, "м")),
		hard("gen-5", number("", "До колко градуса по Целзий пада температурата в Антарктида?", -89, 15, "°C")),
		hard("gen-6", number("", "През коя година е Освобождението?", 1878, 15, "")),
		number("gen-7", "Колко милиона души живеят в Германия?", 83, 25, "млн. души"),
	}
	var got []string
	for _, f := range ruleClosing(&lintBank{bank: bankOf(qs...), live: qs}) {
		got = append(got, f.ids[0])
	}
	if want := []string{"gen-1", "gen-2", "gen-3"}; !slices.Equal(got, want) {
		t.Errorf("flagged %v, want %v", got, want)
	}
}

// A value one question asks, shown by another next to its subject, is a give-away; the same value about something
// else isn't.
func TestGiveaway(t *testing.T) {
	asks := number("his-1", "През коя година започва Втората световна война?", 1939, 13, "")
	shows := choice("geo-1", "В коя държава е Гданск?", "Полша", "Германия", "Литва", "Латвия")
	shows.Fact = "Обстрелът на Вестерплате на 1 септември 1939\u00a0г. се смята за началото на Втората световна война."
	other := choice("mus-1", "Кой пее „Over the Rainbow“?", "Джуди Гарланд", "Мадона", "Шер", "Пинк")
	other.Fact = "Песента е от филма „Магьосникът от Оз“ от 1939\u00a0г."
	b := bankOf(asks, shows, other)
	if got := found(b); !slices.Equal(got, []string{"giveaway his-1"}) && !slices.Equal(got, []string{"giveaway geo-1"}) {
		t.Errorf("found %v", got)
	}
	// An order's item shows its value in the reveal.
	order := &Order{Head: Head{ID: "his-2", Type: "order", Text: "Подреди по годината на смъртта:"}, Direction: "asc",
		Items: []OrderItem{{"Пророк Мохамед", 632}, {"Леонардо да Винчи", 1519}, {"Карл Маркс", 1883}, {"Уинстън Чърчил", 1965}},
		Tail:  Tail{Added: "2026-11-01"}}
	died := number("lit-1", "През коя година умира Леонардо да Винчи?", 1519, 24, "")
	if got := found(bankOf(order, died)); len(got) != 1 || !strings.HasPrefix(got[0], "giveaway") {
		t.Errorf("found %v", got)
	}
}

// A small number (28) gives a value away too, shown with its unit in another word („килограма“ for „кг“) next to the
// same subject; with another unit, or about something else, it doesn't.
func TestGiveawayOfASmallNumber(t *testing.T) {
	asks := number("mov-1", "С около колко килограма отслабва Кристиан Бейл за ролята си в „Механикът“?", 28, 8, "кг")
	var qs []Question
	for i := range 1500 {
		qs = append(qs, choice(fmt.Sprintf("gen-%d", i+10), fmt.Sprintf("Въпрос номер %d за нещо?", i), "Едно", "Друго", "Трето", "Четвърто"))
	}
	shows := func(fact string) Question {
		q := choice("mov-2", "Кой играе Батман в „Черният рицар“?", "Кристиан Бейл", "Джордж Клуни", "Вал Килмър", "Бен Афлек")
		q.Fact = fact
		return q
	}
	for fact, want := range map[string]bool{
		"За ролята си в „Механикът“ Кристиан Бейл отслабва с около 28 килограма.": true,
		"За ролята си в „Механикът“ Кристиан Бейл отслабва с около 28 кг.":        true,
		"На 28 години Кристиан Бейл отслабва за ролята си в „Механикът“.":         false,
		"Кристиан Бейл е роден в Уелс, а Батман играе в три филма.":               false,
	} {
		// The fact tells what mov-1 asks: the retold rule's too, which this test doesn't judge.
		got := slices.DeleteFunc(found(bankOf(append([]Question{asks, shows(fact)}, qs...)...)), func(s string) bool { return strings.HasPrefix(s, "retold ") })
		if (len(got) == 1 && strings.HasPrefix(got[0], "giveaway ")) != want || len(got) > 1 {
			t.Errorf("%q: found %v", fact, got)
		}
	}
	for _, c := range []struct {
		a, b string
		same bool
	}{{"кг", "килограма", true}, {"км", "километра", true}, {"км", "килограма", false}, {"м", "метра", true},
		{"точки", "точка", true}, {"пъти", "път", true}, {"°C", "°C", true}, {"%", "процента", true}, {"години", "дни", false},
		{"", "", false}} {
		if sameUnit(c.a, c.b) != c.same {
			t.Errorf("sameUnit(%q, %q) = %v", c.a, c.b, !c.same)
		}
	}
}

// An order's item right beside the value the order asks of it, in another question's line, or asked of it by another
// question, is told there, however well known the name; far from the value, or another word that begins alike, isn't.
func TestItemGiveaway(t *testing.T) {
	hosts := &Order{Head: Head{ID: "spo-1", Type: "order", Text: "Кога тези градове са домакини на игрите? Подреди от най-ранните:"}, Direction: "asc",
		Items: []OrderItem{{"Москва", 1980}, {"Сеул", 1988}, {"Атланта", 1996}, {"Пекин", 2008}}, Tail: Tail{Added: "2026-11-01"}}
	shows := func(fact string) Question {
		q := choice("spo-2", "В кой спорт е шампионката?", "Кану-каяк", "Гребане", "Плуване", "Ветроходство")
		q.Fact = fact
		return q
	}
	item := func(qs ...Question) []string {
		var out []string
		for _, f := range found(bankOf(qs...)) {
			if strings.HasPrefix(f, "item-giveaway") {
				out = append(out, f)
			}
		}
		return out
	}
	for fact, want := range map[string]bool{
		"Олимпийска шампионка е от игрите в Сеул (1988).":                           true,
		"През 1988 г. в Сеул печели злато на 500 метра.":                            true,
		"Сеул е град, в който тя се състезава много години преди успеха от 1988 г.": false, // far from the value
		"През 1988 г. печели злато, а после живее в Сеулската област.":              false, // another word
		"Олимпийска шампионка е от игрите в Сеул.":                                  false,
	} {
		if got := item(hosts, shows(fact)); (len(got) == 1) != want {
			t.Errorf("%q: found %v", fact, got)
		}
	}
	// Another question asks the value of the item: its whole text tells it, and the order's answer tells its.
	if got := item(hosts, number("spo-3", "През коя година Пекин приема летните олимпийски игри?", 2008, 8, "")); len(got) != 1 {
		t.Errorf("a number that asks the item's value: found %v", got)
	}
	if got := item(hosts, number("spo-3", "През коя година Пекин приема зимните олимпийски игри?", 2022, 5, "")); len(got) != 0 {
		t.Errorf("a number that asks another value of the item: found %v", got)
	}
	if got := found(bankOf(hosts, shows("Олимпийска шампионка е от игрите в Сеул (1988).")), Waiver{ID: "spo-1", Rule: "item-giveaway", With: []string{"spo-2"}, Why: "the year is what the fact is about"}); len(got) != 0 {
		t.Errorf("waived: found %v", got)
	}
	// A name rare enough for ruleGiveaway to weigh is that rule's only where it finds the value: it reads a split's
	// item without its group, and a line a sentence at a time, so a name under a group that is its value, or beside
	// its value past a sentence's end, is found here; a value it does find is told once, by it; and another item of
	// the order beside its value in the same question is still found here.
	rare := &Order{Head: Head{ID: "his-1", Type: "order", Text: "Кога са завършени тези сгради? Подреди от най-ранната:"}, Direction: "asc",
		Items: []OrderItem{{"Долен Щюрхенбург", 1988}, {"Кулата", 1890}, {"Операта", 1973}, {"Гарата", 1902}}, Tail: Tail{Added: "2026-11-01"}}
	sorts := &Split{Head: Head{ID: "his-2", Type: "split", Text: "Кога е завършена сградата?"}, Groups: [2]string{"1988 г.", "1992 г."},
		Items: []SplitItem{{"Долен Щюрхенбург", 0}, {"Първата", 0}, {"Втората", 0}, {"Третата", 1}, {"Четвъртата", 1}, {"Петата", 1}},
		Tail:  Tail{Added: "2026-11-01"}}
	either := func(qs ...Question) []string {
		var out []string
		for _, f := range found(bankOf(qs...)) {
			if strings.HasPrefix(f, "item-giveaway") || strings.HasPrefix(f, "giveaway") {
				out = append(out, f)
			}
		}
		return out
	}
	shows = func(fact string) Question {
		q := choice("his-3", "Кой е архитектът?", "Първият", "Вторият", "Третият", "Четвъртият")
		q.Fact = fact
		return q
	}
	if got := either(rare, sorts); !slices.Equal(got, []string{"item-giveaway his-2"}) {
		t.Errorf("a rare name under a split's group that is its value: found %v", got)
	}
	if got := either(rare, shows("Пожарът е от 1988. Долен Щюрхенбург е възстановен после.")); !slices.Equal(got, []string{"item-giveaway his-3"}) {
		t.Errorf("a rare name beside its value past a sentence's end: found %v", got)
	}
	if got := either(rare, shows("Долен Щюрхенбург е завършен през 1988 г. от местни майстори.")); !slices.Equal(got, []string{"giveaway his-3"}) {
		t.Errorf("a value ruleGiveaway finds: found %v", got)
	}
	if got := either(rare, shows("Долен Щюрхенбург е завършен през 1988 г. от майстори. Кулата (1890) е по-стара.")); !slices.Equal(got, []string{"giveaway his-3", "item-giveaway his-3"}) {
		t.Errorf("a value ruleGiveaway finds, and another item beside its value: found %v", got)
	}
	for _, c := range []struct {
		item, word string
		same       bool
	}{{"Сеул", "Сеул", true}, {"Километър", "километърът", true}, {"Освобождението", "освобождението", true},
		{"Световъртеж", "Световното", false}, {"Италия", "италианската", false}, {"Футбол", "футболисти", false},
		{"Великобритания", "Великденския", false}, {"Марс", "Марсилия", false}} {
		if sameName(c.item, c.word) != c.same {
			t.Errorf("sameName(%q, %q) = %v", c.item, c.word, !c.same)
		}
	}
}

func TestAnswerGiveaway(t *testing.T) {
	asks := choice("mov-1", "Как се казва малката русалка в анимацията на „Дисни“?", "Ариел", "Жасмин", "Бел", "Аврора")
	shows := choice("mov-2", "Как се казва бащата на русалката Ариел в анимацията на „Дисни“?", "Тритон", "Посейдон", "Нептун", "Атлас")
	// Rare words are rare only in a bank of some size: the rest of it, questions that share no words with these.
	var qs []Question
	for i := range 1500 {
		qs = append(qs, choice(fmt.Sprintf("gen-%d", i+10), fmt.Sprintf("Въпрос номер %d за нещо?", i), "Едно", "Друго", "Трето", "Четвърто"))
	}
	with := func(more ...Question) []string {
		var out []string
		for _, f := range found(bankOf(append(slices.Clone(qs), more...)...)) {
			if strings.HasPrefix(f, "answer-giveaway") {
				out = append(out, f)
			}
		}
		return out
	}
	if got := with(asks, shows); len(got) != 1 {
		t.Errorf("found %v", got)
	}
	// A wrong option names it without telling: no give-away.
	shows.Text, shows.Answer, shows.Wrong = "Коя е героинята на „Дисни“ с вълшебна лампа?", "Жасмин", []string{"Ариел", "Бел", "Аврора"}
	if got := with(asks, shows); len(got) != 0 {
		t.Errorf("found %v", got)
	}

	fact := func(q *Choice, fact string) *Choice {
		q.Fact = fact
		return q
	}
	for name, c := range map[string]struct {
		asks, shows Question
		want        bool
	}{
		// Asked the other way round: answered, the second says its text of its answer, the first one's subject.
		"the question the other way round": {
			choice("spo-1", "С кой спорт е свързано името на Тайгър Уудс?", "Голф", "Тенис", "Снукър", "Крикет"),
			choice("spo-2", "Кой е този голфър с 15 големи титли?", "Тайгър Уудс", "Джак Никлаус", "Фил Микелсън", "Рори Макилрой"), true},
		// An answer of one short name, which has no stem, is looked for by the name.
		"a short name for an answer": {
			choice("geo-1", "Коя столица на Италия наричат Вечния град?", "Рим", "Атина", "Мадрид", "Виена"),
			fact(choice("his-1", "Кой амфитеатър побира 50 000 зрители?", "Колизеумът", "Арената", "Одеонът", "Форумът"),
				"Вечния град наричат Рим, столица на Италия от 1871 г."), true},
		"a short name that is a part of the answer": {
			choice("his-2", "Кой обявява в Ханой независимостта на Виетнам?", "Хо Ши Мин", "Пол Пот", "Мао Дзедун", "Ким Ир Сен"),
			fact(choice("geo-2", "На коя река е столицата Ханой?", "Червената река", "Меконг", "Яндзъ", "Ганг"),
				"Името Ханой дава през 1831 г. император Мин Манг, много преди независимостта на Виетнам."), false},
		// A subject that is short names only („Шир Хан“) is a subject all the same.
		"short names for a subject": {
			choice("nat-1", "Какво животно е Шир Хан?", "Тигър", "Лъв", "Леопард", "Вълк"),
			&TrueFalse{Head: Head{ID: "lit-1", Type: "truefalse", Text: "Шир Хан е тигър."}, Answer: true, Tail: Tail{Fact: "Факт.", Added: "2026-11-01"}}, true},
		// Of a person's name the surname alone shows the answer; of a sentence its last word doesn't.
		"a surname alone": {
			choice("his-3", "Кой бивш премиер е посечен в центъра на София?", "Стефан Стамболов", "Драган Цанков", "Петко Каравелов", "Васил Радославов"),
			fact(choice("his-4", "Кое събитие от 1895 г. разтърсва княжеството?", "Едно убийство", "Един бунт", "Една война", "Един пожар"),
				"Стамболов е посечен в центъра на София и умира три дни по-късно."), true},
		"the last word of a sentence": {
			choice("sci-1", "Какво се случва при пълно слънчево затъмнение?", "Луната закрива Слънцето", "Земята закрива Луната", "Слънцето угасва", "Звездите изчезват"),
			choice("sci-2", "Каква част от Слънцето се вижда при пълно слънчево затъмнение?", "Короната", "Ядрото", "Петната", "Вятърът"), false},
		// The surname names the person only as a name of its own: not another's of the family, not another word of its
		// stem, not a byname anyone may have; a title cut short before it is no other's name.
		"the surname with another's name": {
			choice("spo-3", "Коя тенисистка отстранява Цветана Пиронкова на четвъртфинал в Лондон?", "Серина Уилямс", "Мария Шарапова", "Ким Клайстерс", "Жюстин Енен"),
			fact(choice("spo-4", "До кой кръг в Лондон стига Цветана Пиронкова?", "Полуфинал", "Финал", "Осминафинал", "Втори кръг"),
				"На четвъртфинала Пиронкова отстранява Винъс Уилямс, петкратна шампионка в Лондон."), false},
		"another word of the surname's stem": {
			choice("lit-2", "Кой писател от Търново пише за крадеца на праскови?", "Емилиян Станев", "Йордан Радичков", "Димитър Талев", "Павел Вежинов"),
			fact(choice("mov-3", "Кой снима филма за крадеца на праскови?", "Въло Радев", "Рангел Вълчанов", "Бинка Желязкова", "Христо Христов"),
				"Преди да стане режисьор в Търново, той е оператор; за крадеца на праскови печели награда."), false},
		"a byname": {
			choice("his-5", "Кой франкски владетел воюва с аварите и е коронясан за император в Рим?", "Карл Велики", "Пипин Къси", "Хлодвиг", "Карл Мартел"),
			fact(choice("his-6", "Кой български владетел иска императорска корона?", "Симеон", "Борис", "Крум", "Омуртаг"),
				"Наричан е Велики, воюва с аварите и маджарите и е коронясан за император на българите."), false},
		"a title cut short before the name": {
			choice("gen-1", "Кой светец е покровител на рибарите и моряците у нас?", "Свети Никола", "Свети Георги", "Свети Димитър", "Свети Иван"),
			fact(choice("gen-2", "Кога е празникът на рибарите у нас?", "На 6 декември", "На 6 май", "На 26 октомври", "На 24 юни"),
				"Св. Никола е покровител на рибарите и моряците, и на трапезата му има риба."), true},
		// The word is the surname itself, in a form of its own at most: not a first name or a town of its stem.
		"a form of the surname": {
			choice("lit-3", "Кой поет води чета, която слиза от кораба „Радецки“ край Козлодуй?", "Христо Ботев", "Иван Вазов", "Любен Каравелов", "Георги Раковски"),
			fact(choice("his-7", "Кой кораб акостира насила край Козлодуй през 1876 г.?", "„Радецки“", "„Виена“", "„Германия“", "„София“"),
				"Ботевата чета слиза от кораба „Радецки“ край Козлодуй и поема към Балкана."), true},
		"a first name of the surname's stem": {
			choice("his-8", "Кой български политик е съден на Лайпцигския процес за подпалването на Райхстага?", "Георги Димитров", "Васил Коларов", "Трайчо Костов", "Антон Югов"),
			fact(choice("his-9", "Кой основава социалистическата партия у нас?", "Един учител", "Един офицер", "Един лекар", "Един печатар"),
				"Димитър Благоев не доживява Лайпцигския процес за подпалването на Райхстага."), false},
		"a town of the surname's stem": {
			choice("his-8", "Кой български политик е съден на Лайпцигския процес за подпалването на Райхстага?", "Георги Димитров", "Васил Коларов", "Трайчо Костов", "Антон Югов"),
			fact(choice("geo-3", "Кой град е построен от бригадири?", "Един нов град", "Едно село", "Един квартал", "Едно пристанище"),
				"Димитровград е основан 14 години след Лайпцигския процес за подпалването на Райхстага."), false},
		// Nor is it the person with another's name right after it.
		"the surname as another's first name": {
			choice("his-10", "Кой български цар поръчва Лондонското четвероевангелие?", "Иван Александър", "Иван Шишман", "Иван Асен", "Иван Срацимир"),
			fact(choice("his-11", "Кой завоевател стига до Индия?", "Един македонец", "Един римлянин", "Един перс", "Един грък"),
				"Александър Македонски не е български цар и не е виждал Лондонското четвероевангелие."), false},
		// A sentence's first word has its capital from its place: it is another's name only if the bank never writes it
		// small. A place after „в“ is where the person is, not who.
		"the surname after a sentence's first word": {
			choice("lit-4", "Кой е поетът, написал в Одеса първия български роман?", "Иван Вазов", "Алеко Константинов", "Захари Стоянов", "Любен Каравелов"),
			fact(choice("geo-6", "В кой черноморски град е писан първият български роман?", "В един руски град", "В Истанбул", "В Солун", "В Атина"),
				"Първият български роман излиза след завръщането. Поетът Вазов го пише в Одеса за две години."), true},
		"another's first name at a sentence's start": {
			choice("spo-3", "Коя тенисистка отстранява Цветана Пиронкова на четвъртфинал в Лондон?", "Серина Уилямс", "Мария Шарапова", "Ким Клайстерс", "Жюстин Енен"),
			fact(choice("spo-4", "До кой кръг в Лондон стига Цветана Пиронкова?", "Полуфинал", "Финал", "Осминафинал", "Втори кръг"),
				"Винъс Уилямс губи от Цветана Пиронкова на четвъртфинал в Лондон през 2010 г."), false},
		"the surname after a place": {
			choice("lit-4", "Кой е поетът, написал в Одеса първия български роман?", "Иван Вазов", "Алеко Константинов", "Захари Стоянов", "Любен Каравелов"),
			fact(choice("geo-6", "В кой черноморски град е писан първият български роман?", "В един руски град", "В Истанбул", "В Солун", "В Атина"),
				"В Одеса Вазов пише първия български роман за две години, далеч от родината."), true},
		"a club of the surname's name after „в“": {
			choice("lit-3", "Кой поет води чета, която слиза от кораба „Радецки“ край Козлодуй?", "Христо Ботев", "Иван Вазов", "Любен Каравелов", "Георги Раковски"),
			fact(choice("spo-5", "Кой отбор носи името на кораба „Радецки“?", "Един дунавски отбор", "Един морски отбор", "Един столичен отбор", "Един планински отбор"),
				"Нападателят играе в Ботев Пловдив, преди да премине в отбора от Козлодуй, кръстен на кораба „Радецки“."), false},
		// A place told apart by a word before it has no surname: without the word it is another place, or no place.
		"a place with a word that tells it apart": {
			choice("geo-4", "На кой континент е пустинята Атакама, най-сухата на Земята?", "Южна Америка", "Африка", "Азия", "Австралия"),
			fact(choice("sci-3", "Къде изпитват марсоходи?", "В пустиня", "В гора", "В тундра", "В степ"),
				"В Америка смятат пустинята Атакама, най-сухата на Земята, за най-близка до Марс."), false},
		"an adjective of a place's name": {
			choice("geo-5", "В кой регион е пустинята Атакама, най-сухата на Земята?", "Латинска Америка", "Близкият изток", "Средна Азия", "Южна Африка"),
			fact(choice("sci-3", "Къде изпитват марсоходи?", "В пустиня", "В гора", "В тундра", "В степ"),
				"Американски учени изпитват марсоходи в пустинята Атакама, най-сухата на Земята."), false},
	} {
		if got := with(c.asks, c.shows); (len(got) == 1) != c.want {
			t.Errorf("%s: found %v", name, got)
		}
	}

	// A short word at a sentence's start weighs by the questions that have the word: letters that one question
	// writes as an abbreviation (ПЕТ, the plastic) don't make „Пет“ a rare name. Without it these two share only
	// common words, in a bank where знаме and стадион are common.
	var common, five []Question
	for i := range 20 {
		common = append(common, choice(fmt.Sprintf("geo-%d", i+10), fmt.Sprintf("Въпрос номер %d за знаме над стадион?", i), "Едно", "Друго", "Трето", "Четвърто"))
	}
	for i := range 200 {
		five = append(five, choice(fmt.Sprintf("sci-%d", i+10), fmt.Sprintf("Въпрос номер %d за пет неща?", i), "Едно", "Друго", "Трето", "Четвърто"))
	}
	common = append(common,
		choice("spo-6", "Пет кръга на знамето над стадиона: на кои игри са символ?", "Олимпийските", "Балканските", "Азиатските", "Африканските"),
		fact(choice("his-12", "Пет знамена висят над кой стадион?", "„Панатинаико“", "„Уембли“", "„Маракана“", "„Камп Ноу“"),
			"На този стадион през 1896 г. са първите съвременни Олимпийски състезания."),
		choice("tec-9", "Коя пластмаса означават със съкращението ПЕТ?", "Полиетилентерефталат", "Полипропилен", "Полистирен", "Поливинилхлорид"))
	if got := with(append(five, common...)...); len(got) != 0 {
		t.Errorf("a short word that is an abbreviation elsewhere: found %v", got)
	}
	// Where the word is rare (no two hundred questions with „пет“), it is the name it looks like, and tells.
	if got := with(common...); len(got) != 1 {
		t.Errorf("a short name the bank seldom has: found %v", got)
	}
}

func TestPairsAndSharedItems(t *testing.T) {
	match := &Match{Head: Head{ID: "nat-1", Type: "match", Difficulty: Hard, Text: "Свържи животното с вида му:"},
		Pairs: []MatchPair{{"Лайка", "Куче"}, {"Хам", "Шимпанзе"}, {"Кейко", "Косатка"}, {"Джордж", "Костенурка"}}, Decoy: "Горила",
		Tail: Tail{Added: "2026-11-01"}}
	order := &Order{Head: Head{ID: "nat-2", Type: "order", Text: "Подреди по годината на полета:"}, Direction: "asc",
		Items: []OrderItem{{"Кучето Лайка", 1957}, {"Белка и Стрелка", 1960}, {"Мечето Бруно", 1961}, {"Котката Фелисет", 1963}},
		Tail:  Tail{Added: "2026-11-01"}}
	if got := found(bankOf(match, order)); !slices.Equal(got, []string{"pair-giveaway nat-2"}) && !slices.Equal(got, []string{"pair-giveaway nat-1"}) {
		t.Errorf("found %v", got)
	}
	// Another match shows the pair in other words, a split as an item under its group: joined, they tell it. The same
	// pair word for word in two matches is shared-items' to say, once.
	cities := func(id string, d Difficulty, miami string) *Match {
		return &Match{Head: Head{ID: id, Type: "match", Difficulty: d, Text: "Свържи града с щата му:"}, Decoy: "Невада",
			Pairs: []MatchPair{{"Маями", miami}, {"Хюстън", "Тексас"}, {"Чикаго", "Илинойс"}, {"Сиатъл", "Вашингтон"}},
			Tail:  Tail{Added: "2026-11-01"}}
	}
	other := cities("geo-2", Easy, "Полуостров Флорида")
	other.Pairs = other.Pairs[:1]
	if got := found(bankOf(cities("geo-1", Medium, "Флорида"), other)); !slices.Equal(got, []string{"pair-giveaway geo-2"}) {
		t.Errorf("a pair in another match's words: found %v", got)
	}
	split := &Split{Head: Head{ID: "geo-3", Type: "split", Text: "В кой щат е градът?"}, Groups: [2]string{"Флорида", "Тексас"},
		Items: []SplitItem{{"Маями", 0}, {"Орландо", 0}, {"Тампа", 0}, {"Далас", 1}, {"Остин", 1}, {"Ел Пасо", 1}},
		Tail:  Tail{Added: "2026-11-01"}}
	if got := found(bankOf(cities("geo-1", Medium, "Флорида"), split)); !slices.Equal(got, []string{"pair-giveaway geo-3"}) {
		t.Errorf("a pair as a split's item and group: found %v", got)
	}
	same := cities("geo-2", Medium, "Флорида")
	same.Pairs = same.Pairs[:1]
	if got := found(bankOf(cities("geo-1", Medium, "Флорида"), same)); len(got) != 1 || !strings.HasPrefix(got[0], "shared-items") {
		t.Errorf("the same pair in two matches: found %v", got)
	}
	planes := func(id, text, fourth string, values ...float64) *Order {
		return &Order{Head: Head{ID: id, Type: "order", Text: text}, Direction: "asc", Unit: "т", Tail: Tail{Added: "2026-11-01"},
			Items: []OrderItem{{"Cessna 172", values[0]}, {"Boeing 747", values[1]}, {"Ан-225 „Мрия“", values[2]}, {fourth, values[3]}}}
	}
	a := planes("tec-1", "Подреди по маса:", "Airbus A380", 1, 400, 640, 575)
	b := planes("tec-2", "Подреди по размах:", "Stratolaunch", 11, 64, 88, 117)
	if got := found(bankOf(a, b)); len(got) != 1 || !strings.HasPrefix(got[0], "shared-items") {
		t.Errorf("found %v", got)
	}
}

// How strict: an error for a question added since StrictFrom (or a pair with one), a warning for older ones and for
// hints; a waiver keeps a finding out, and one that waives nothing is told.
func TestStrictness(t *testing.T) {
	old := choice("gen-1", "Довърши поговорката: „Рано пиле…“", "рано пее", "късно", "рано", "пее")
	fresh := choice("gen-2", "Довърши поговорката: „Гладна мечка…“", "хоро не играе", "мед не яде", "не спи", "не пее")
	fresh.Added = StrictFrom
	long := choice("gen-3", "Кой е ООН?", "Организацията на обединените нации", "НАТО", "ЕС", "ОССЕ")
	long.Added = StrictFrom
	b := bankOf(old, fresh, long)
	if got := found(b); !slices.Equal(got, []string{"ending gen-1", "!ending gen-2", "long-answer gen-3"}) {
		t.Errorf("found %v", got)
	}
	got := found(b, Waiver{ID: "gen-2", Rule: "ending", Why: "поговорка"}, Waiver{ID: "gen-1", Rule: "stale", Why: "без причина"})
	if !slices.Equal(got, []string{"ending gen-1", "long-answer gen-3", "waiver gen-1"}) {
		t.Errorf("with waivers: %v", got)
	}
	got = found(b, Waiver{ID: "gen-9", Rule: "ending", Why: "няма го"}, Waiver{ID: "gen-1", Rule: "nosuch", Why: "?"}, Waiver{ID: "gen-1", Rule: "ending", Why: ""})
	if n := len(slices.DeleteFunc(got, func(s string) bool { return !strings.HasPrefix(s, "! ") })); n != 3 {
		t.Errorf("bad waivers make %d errors: %v", n, found(b, Waiver{ID: "gen-9", Rule: "ending", Why: "няма го"}))
	}
}

// A waiver with another question lifts what its rule finds between the two, and nothing else the rule finds on its
// question: the next pair is still found. From either side, by both at once; a question it names for nothing is told.
func TestWaiverWithAnotherQuestion(t *testing.T) {
	asks := number("his-1", "През коя година започва Втората световна война?", 1939, 13, "")
	shows := choice("geo-1", "В коя държава е Гданск?", "Полша", "Германия", "Литва", "Латвия")
	shows.Fact = "Обстрелът на Вестерплате на 1 септември 1939\u00a0г. се смята за началото на Втората световна война."
	too := choice("spo-1", "Кои олимпийски игри са отменени заради война?", "Токио 1940", "Берлин 1936", "Лондон 1948", "Рим 1960")
	too.Fact = "Японската столица се отказва от домакинството още преди избухването на Втората световна война през 1939\u00a0г. в Европа."
	other := choice("mus-1", "Кой пее „Over the Rainbow“?", "Джуди Гарланд", "Мадона", "Шер", "Пинк")
	b := bankOf(asks, shows, too, other)
	sorted := func(ws ...Waiver) []string {
		got := found(b, ws...)
		slices.Sort(got)
		return got
	}
	if got := sorted(); !slices.Equal(got, []string{"giveaway his-1", "giveaway spo-1"}) {
		t.Fatalf("the two pairs: %v", got)
	}
	with := func(id string, others ...string) Waiver {
		return Waiver{ID: id, Rule: "giveaway", With: others, Why: "the year is what the fact is about"}
	}
	for name, c := range map[string]struct {
		waivers []Waiver
		want    []string
	}{
		"of all the rule finds on the question":   {[]Waiver{with("his-1")}, []string{"waiver his-1"}},
		"with one: the other pair stays":          {[]Waiver{with("his-1", "geo-1")}, []string{"giveaway spo-1"}},
		"from the other side":                     {[]Waiver{with("geo-1", "his-1")}, []string{"giveaway spo-1"}},
		"from both sides, neither for nothing":    {[]Waiver{with("his-1", "geo-1"), with("geo-1", "his-1")}, []string{"giveaway spo-1"}},
		"with both":                               {[]Waiver{with("his-1", "geo-1", "spo-1")}, nil},
		"two waivers, one for each":               {[]Waiver{with("his-1", "geo-1"), with("his-1", "spo-1")}, nil},
		"with one more, which it finds none with": {[]Waiver{with("his-1", "geo-1", "mus-1")}, []string{"giveaway spo-1", "waiver his-1"}},
		"with one it finds none with":             {[]Waiver{with("his-1", "mus-1")}, []string{"giveaway his-1", "giveaway spo-1", "waiver his-1"}},
		"with a question there isn't":             {[]Waiver{with("his-1", "geo-9")}, []string{"! his-1", "giveaway his-1", "giveaway spo-1", "waiver his-1"}},
		"with itself":                             {[]Waiver{with("his-1", "his-1")}, []string{"! his-1", "giveaway his-1", "giveaway spo-1", "waiver his-1"}},
	} {
		if got := sorted(c.waivers...); !slices.Equal(got, c.want) {
			t.Errorf("%s: found %v, want %v", name, got, c.want)
		}
	}
	// What it says of a question named for nothing: which, and whether the waiver goes or only that question.
	said := func(ws ...Waiver) string {
		for _, p := range b.lint(ws, map[string]Problem{}) {
			if p.Rule == RuleWaiver {
				return p.Msg
			}
		}
		return ""
	}
	if got := said(with("his-1", "geo-1", "mus-1")); got != "the giveaway rule finds nothing with mus-1 to waive: it can go from the waiver's with" {
		t.Errorf("one of two named for nothing: %q", got)
	}
	if got := said(with("his-1", "mus-1")); got != "the giveaway rule finds nothing with mus-1 to waive: the waiver can go" {
		t.Errorf("the one named for nothing: %q", got)
	}
	// One that names nobody lifts both pairs, and the next one too: it is told to name whom it is with.
	if got := said(with("his-1")); !strings.Contains(got, "the giveaway rule is over two questions: the waiver names the other one (with)") {
		t.Errorf("of all a rule over two questions finds: %q", got)
	}
	if got := said(Waiver{ID: "mus-1", Rule: "giveaway", Why: "nothing"}); got != "the giveaway rule finds nothing to waive: the waiver can go" {
		t.Errorf("of all, for nothing: %q", got)
	}
	// A rule about one question isn't lifted by a waiver with another, which is an error: a count stays a count
	// (Bank.Estimate).
	operas := number("gen-1", "Колко опери пише Джоакино Росини?", 39, 12, "опери")
	counts := bankOf(operas, other)
	one := Waiver{ID: "gen-1", Rule: "countable", With: []string{"mus-1"}, Why: "известен сбор"}
	got := found(counts, one)
	if !slices.Equal(got, []string{"! gen-1", "countable gen-1"}) || counts.Estimate(operas) {
		t.Errorf("a waiver with another question lifted a rule about one: %v, an estimate: %v", got, counts.Estimate(operas))
	}
	if p := counts.lint([]Waiver{one}, map[string]Problem{})[0]; p.Msg != "countable is a rule about one question: its waiver names no other (with)" {
		t.Errorf("what it says of it: %q", p.Msg)
	}
}

// A rule added later is an error only for the questions added from its own day (Rule.From): one added between
// StrictFrom and then is warned of, so that the bank that loaded yesterday loads today.
func TestRuleStrictFromItsDay(t *testing.T) {
	between := number("gen-1", "Колко опери пише Джоакино Росини?", 39, 12, "опери")
	between.Added = StrictFrom
	after := number("gen-2", "Колко симфонии пише Хайдн?", 104, 31, "симфонии")
	after.Added = AuditFrom
	if got := found(bankOf(between, after)); !slices.Equal(got, []string{"countable gen-1", "!countable gen-2"}) {
		t.Errorf("found %v", got)
	}
}

// A count of a list is no estimate for the day's hard number either (Bank.Estimate), unless the bank waives it for its
// anchor.
func TestEstimateOfACount(t *testing.T) {
	operas := number("gen-1", "Колко опери пише Джоакино Росини?", 39, 12, "опери")
	books := number("gen-2", "Колко книги има Библията в протестантския канон?", 66, 20, "книги")
	height := number("gen-3", "Колко метра е висок Мусала?", 2925, 880, "м")
	year := number("gen-4", "През коя година е Освобождението?", 1878, 16, "")
	b := bankOf(operas, books, height, year)
	got := found(b, Waiver{ID: "gen-2", Rule: "countable", Why: "известен сбор: 39 книги в Стария и 27 в Новия завет"})
	if !slices.Equal(got, []string{"countable gen-1"}) {
		t.Errorf("found %v", got)
	}
	for q, want := range map[Question]bool{operas: false, books: true, height: true, year: false} {
		if b.Estimate(q) != want {
			t.Errorf("%s: estimate %v", q.Base().ID, !want)
		}
	}
}

// A temperature below zero is an estimate as far from zero as one above it: the coldest ever measured closes a day,
// a winter's night of −5 °C doesn't.
func TestEstimateBelowZero(t *testing.T) {
	coldest := number("gen-1", "До колко градуса по Целзий пада температурата в Антарктида?", -89, 15, "°C")
	night := number("gen-2", "Колко градуса по Целзий е зимна нощ в София?", -5, 3, "°C")
	b := bankOf(coldest, night)
	for q, want := range map[Question]bool{coldest: true, night: false} {
		if b.Estimate(q) != want {
			t.Errorf("%s: estimate %v", q.Base().ID, !want)
		}
	}
}

// Two choices over one set of rare options ask one thing twice: mirrored (each one's answer the other's wrong
// option), or the same answer; over the options of a whole kind (the countries), or sharing two, they don't.
func TestTwin(t *testing.T) {
	karloff := choice("mov-1", "Кой играе чудовището във „Франкенщайн“ (1931)?", "Борис Карлоф", "Бела Лугоши", "Лон Чейни", "Питър Лоре")
	lugosi := choice("mov-2", "Кой играе граф Дракула във филма от 1931 г.?", "Бела Лугоши", "Борис Карлоф", "Лон Чейни", "Питър Лоре")
	same := choice("mov-3", "Кой актьор е чудовището на Франкенщайн в киното от 1931 г.?", "Борис Карлоф", "Бела Лугоши", "Лон Чейни", "Клод Рейнс")
	other := choice("mov-4", "Кой играе Невидимия човек (1933)?", "Клод Рейнс", "Бела Лугоши", "Конрад Фейт", "Фредрик Марч")
	twins := func(qs ...Question) []string {
		return slices.DeleteFunc(found(bankOf(qs...)), func(s string) bool { return !strings.HasPrefix(s, "twin") })
	}
	if got := twins(karloff, lugosi); len(got) != 1 {
		t.Errorf("mirrored: %v", got)
	}
	if got := twins(karloff, same); len(got) != 1 {
		t.Errorf("the same answer: %v", got)
	}
	if got := twins(karloff, other); len(got) != 0 {
		t.Errorf("two options shared: %v", got)
	}
	// Countries every geography question offers: a kind's list, no twins.
	var qs []Question
	for i, c := range []string{"Франция", "Германия", "Италия", "Испания", "Франция", "Германия"} {
		rest := slices.DeleteFunc([]string{"Франция", "Германия", "Италия", "Испания"}, func(s string) bool { return s == c })
		qs = append(qs, choice(fmt.Sprintf("geo-%d", i), fmt.Sprintf("Въпрос %d за държава?", i), c, rest...))
	}
	if got := twins(qs...); len(got) != 0 {
		t.Errorf("a kind's list: %v", got)
	}
}

// Two questions that ask one fact in other words are found, warned of and waived; one frame with two facts, and one
// subject with two facts, aren't.
func TestNear(t *testing.T) {
	statement := func(id, text string, truth bool) *TrueFalse {
		return &TrueFalse{Head: Head{ID: id, Type: "truefalse", Text: text}, Answer: truth}
	}
	near := func(waivers []Waiver, qs ...Question) []string {
		return slices.DeleteFunc(found(bankOf(qs...), waivers...), func(s string) bool { return !strings.Contains(s, "near ") })
	}
	for _, c := range []struct {
		name string
		a, b Question
		want bool
	}{
		{"one answers the other", choice("spo-1", "Кое от тези е плувен стил?", "Бруст", "Слалом", "Спринт", "Сабя"),
			choice("spo-2", "В кой плувен стил Таня Богомилова става олимпийска шампионка в Сеул?", "Бруст", "Кроул", "Бътерфлай", "Гръб"), true},
		{"one says it all", statement("geo-1", "Хавайските острови са щат на САЩ.", true),
			statement("his-1", "Хавайските острови са самостоятелно кралство, преди да станат част от САЩ.", true), true},
		{"a statement and its opposite", statement("nat-1", "Гъбите са растения.", false),
			statement("nat-2", "Гъбите са по-близки роднини на животните, отколкото на растенията.", true), true},
		{"a number and a statement of it", number("geo-2", "Колко метра е висок връх Мусала?", 2925, 10, "м"),
			statement("geo-3", "Връх Мусала е висок 2925 метра.", true), true},
		{"one subject, two numbers", number("mus-1", "През коя година е застрелян Джон Ленън?", 1980, 2, ""),
			number("mus-2", "На колко години е Джон Ленън, когато е застрелян?", 40, 10, "години"), false},
		{"one frame, two names", statement("geo-4", "Норвегия и Русия имат обща сухопътна граница.", true),
			statement("geo-5", "Норвегия и Германия имат обща сухопътна граница.", false), false},
		{"one subject, two facts", statement("mus-3", "Китаристът Джими Хендрикс е левичар.", true),
			statement("mus-4", "Джими Хендрикс е британски китарист.", false), false},
	} {
		got := near(nil, c.a, c.b)
		if (len(got) == 1) != c.want || len(got) > 1 {
			t.Errorf("%s: %v", c.name, got)
		}
	}
	a := choice("spo-1", "Кое от тези е плувен стил?", "Бруст", "Слалом", "Спринт", "Сабя")
	b := choice("spo-2", "В кой плувен стил Таня Богомилова става олимпийска шампионка в Сеул?", "Бруст", "Кроул", "Бътерфлай", "Гръб")
	b.Added = "2026-11-23" // a hint: a warning even for a new question, and the newer one first
	if got := near(nil, a, b); !slices.Equal(got, []string{"near spo-2"}) {
		t.Errorf("a new question: %v", got)
	}
	if got := near([]Waiver{{ID: "spo-2", Rule: "near", With: []string{"spo-1"}, Why: "пита друго"}}, a, b); len(got) != 0 {
		t.Errorf("waived: %v", got)
	}
}

// The answers of choices of numbers sit evenly across the four ranks, or the rule says which to move.
func TestNumberRank(t *testing.T) {
	for opts, want := range map[[4]string]int{
		{"15%", "10%", "18%", "25%"}:                   2,
		{"1 600 км", "900 км", "1 200 км", "2 000 км"}: 3,
		{"1 млн.", "500 000", "2 млн.", "3 млн."}:      0, // not one shape
		{"Около 7", "7", "9", "12"}:                    0,
		{"Париж", "Рим", "Мадрид", "Берлин"}:           0,
	} {
		if got := numberRank(choice("gen-1", "Колко?", opts[0], opts[1:]...)); got != want {
			t.Errorf("numberRank(%v) = %d, want %d", opts, got, want)
		}
	}
	ranked := func(ranks ...int) []string {
		var qs []Question
		for i, r := range ranks {
			opts := []string{"10", "20", "30", "40"}
			q := choice(fmt.Sprintf("gen-%d", i), fmt.Sprintf("Колко %d?", i), opts[r-1], slices.Delete(slices.Clone(opts), r-1, r)...)
			q.Added = fmt.Sprintf("2026-10-%02d", 1+i*30/len(ranks))
			qs = append(qs, q)
		}
		return slices.DeleteFunc(found(bankOf(qs...)), func(s string) bool { return !strings.HasPrefix(s, "number-rank") })
	}
	var even, middle []int
	for i := range 80 {
		even, middle = append(even, i%4+1), append(middle, i%2+2)
	}
	if got := ranked(even...); len(got) != 0 {
		t.Errorf("even: %v", got)
	}
	// The bank and its one category, both skewed: a warning each, at the newest question of the most common rank.
	if got := ranked(middle...); len(got) != 2 || got[0] != "number-rank gen-78" {
		t.Errorf("all in the middle: %v", got)
	}
	if got := ranked(middle[:NumberRankAt-1]...); len(got) != 0 {
		t.Errorf("too few to judge: %v", got)
	}
}

// A rule that counts questions together (number-rank, split-sizes) names many in one finding: a waiver takes its
// question out of the count, and the finding stays for the others it names.
func TestWaiverOfACountingRule(t *testing.T) {
	var qs []Question
	for i := range 2 * SplitSizesAt {
		q := &Split{Head: Head{ID: fmt.Sprintf("gen-%d", i), Type: "split", Difficulty: Medium, Text: fmt.Sprintf("Кое е %d?", i)},
			Groups: [2]string{"Едно", "Друго"}, Tail: Tail{Added: fmt.Sprintf("2026-10-%02d", 1+i/3)}}
		for k := range SplitItems {
			q.Items = append(q.Items, SplitItem{Text: fmt.Sprintf("нещо %d от %d", k, i), Group: b2i(k >= 3)})
		}
		qs = append(qs, q)
	}
	for i := range 2 * NumberRankAt {
		q := choice(fmt.Sprintf("gen-%d", 1000+i), fmt.Sprintf("Колко %d?", i), "20", "10", "30", "40")
		q.Added = fmt.Sprintf("2026-10-%02d", 1+i/4)
		qs = append(qs, q)
	}
	other := choice("gen-5000", "Кой пее „Over the Rainbow“?", "Джуди Гарланд", "Мадона", "Шер", "Пинк")
	b := bankOf(append(qs, other)...)
	of := func(rule string, ws ...Waiver) (at []string, msg string) {
		for _, p := range b.lint(ws, map[string]Problem{}) {
			if p.Rule == rule || p.File == WaiversFile {
				mark := ""
				if !p.Warning {
					mark = "!"
				}
				at = append(at, mark+p.Rule+" "+p.ID)
				if p.Rule == rule {
					msg = p.Msg
				}
			}
		}
		return at, msg
	}
	for _, c := range []struct {
		rule, newest, next, counted string
		all                         int
	}{
		{"split-sizes", fmt.Sprintf("gen-%d", 2*SplitSizesAt-1), fmt.Sprintf("gen-%d", 2*SplitSizesAt-2), "%d of the %d splits", 2 * SplitSizesAt},
		{"number-rank", fmt.Sprintf("gen-%d", 1000+2*NumberRankAt-1), fmt.Sprintf("gen-%d", 1000+2*NumberRankAt-2), "give some of the %[1]d at the second", 2 * NumberRankAt},
	} {
		// The bank and its one category, both skewed: a warning each, at the newest question.
		at, msg := of(c.rule)
		if want := []string{c.rule + " " + c.newest, c.rule + " " + c.newest}; !slices.Equal(at, want) || !strings.Contains(msg, fmt.Sprintf(c.counted, c.all, c.all)) {
			t.Fatalf("%s, none waived: %v %q", c.rule, at, msg)
		}
		// The newest waived: the finding stays, at the next one, of one question fewer; the waiver holds (not idle).
		waived := Waiver{ID: c.newest, Rule: c.rule, Why: "темата дава само толкова"}
		at, msg = of(c.rule, waived)
		if want := []string{c.rule + " " + c.next, c.rule + " " + c.next}; !slices.Equal(at, want) || !strings.Contains(msg, fmt.Sprintf(c.counted, c.all-1, c.all-1)) {
			t.Errorf("%s, the newest waived: %v %q", c.rule, at, msg)
		}
		// A waiver on a question the rule doesn't count waives nothing; one with another question is no waiver of it.
		if at, _ := of(c.rule, Waiver{ID: "gen-5000", Rule: c.rule, Why: "нищо"}); !slices.Contains(at, "waiver gen-5000") || len(at) != 3 {
			t.Errorf("%s, a waiver on a question it doesn't count: %v", c.rule, at)
		}
		pair := Waiver{ID: c.newest, Rule: c.rule, With: []string{c.next}, Why: "двата заедно"}
		if at, _ := of(c.rule, pair); !slices.Equal(at, []string{"! " + c.newest, c.rule + " " + c.newest, c.rule + " " + c.newest}) {
			t.Errorf("%s, a waiver with another question: %v", c.rule, at)
		}
	}
	// Waived down to fewer than the rule judges, it says nothing, and each waiver still holds.
	var most []Waiver
	for i := SplitSizesAt - 1; i < 2*SplitSizesAt; i++ {
		most = append(most, Waiver{ID: fmt.Sprintf("gen-%d", i), Rule: "split-sizes", Why: "темата дава само три и три"})
	}
	if at, _ := of("split-sizes", most...); len(at) != 0 {
		t.Errorf("waived down to too few to judge: %v", at)
	}
}

// The splits' groups aren't mostly three and three, nor the uneven ones mostly larger on one side, or the rule says
// which to change.
func TestSplitSizes(t *testing.T) {
	sized := func(lefts ...int) []string {
		var qs []Question
		for i, left := range lefts {
			q := &Split{Head: Head{ID: fmt.Sprintf("gen-%d", i), Type: "split", Difficulty: Medium, Text: fmt.Sprintf("Кое е %d?", i)},
				Groups: [2]string{"Едно", "Друго"}}
			for k := range SplitItems {
				q.Items = append(q.Items, SplitItem{Text: fmt.Sprintf("нещо %d от %d", k, i), Group: b2i(k >= left)})
			}
			q.Added = fmt.Sprintf("2026-10-%02d", 1+i*30/len(lefts))
			if splitSizes(q) != left {
				t.Fatalf("a split of %d on the left counts %d", left, splitSizes(q))
			}
			qs = append(qs, q)
		}
		return slices.DeleteFunc(found(bankOf(qs...)), func(s string) bool { return !strings.HasPrefix(s, "split-sizes") })
	}
	var mixed, even, lopsided []int
	for i := range 90 {
		mixed, even = append(mixed, 2+i%3), append(even, 3)
		lopsided = append(lopsided, 3+b2i(i%2 == 0)) // half three and three, the others all larger on the left
	}
	if got := sized(mixed...); len(got) != 0 {
		t.Errorf("a third each way: %v", got)
	}
	// The bank and its one category, both skewed: a warning each, at the newest of the three-and-three ones.
	if got := sized(even...); len(got) != 2 || got[0] != "split-sizes gen-89" {
		t.Errorf("all three and three: %v", got)
	}
	if got := sized(even[:SplitSizesAt-1]...); len(got) != 0 {
		t.Errorf("too few to judge: %v", got)
	}
	// Half three and three passes; the other half all larger on the left doesn't: at the newest of those.
	if got := sized(lopsided...); len(got) != 2 || got[0] != "split-sizes gen-88" {
		t.Errorf("every uneven one larger on the left: %v", got)
	}
}

// A bank's waivers file is read with it.
func TestWaiversFile(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, WaiversFile), []byte(`[{"id": "gen-001", "rule": "ending", "why": "поговорка"}]`), 0o644); err != nil {
		t.Fatal(err)
	}
	ws, err := readWaivers(dir)
	if err != nil || len(ws) != 1 || ws[0].Why != "поговорка" {
		t.Fatalf("%v %v", ws, err)
	}
	if err := os.WriteFile(filepath.Join(dir, WaiversFile), []byte(`[{"id": "gen-001", "rules": "ending"}]`), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := readWaivers(dir); err == nil {
		t.Error("a misspelled field was read")
	}
	// The other question of a pair is a list (With), written between the rule and the reason, and left out of a waiver
	// without one.
	pair := []Waiver{{ID: "gen-001", Rule: "near", With: []string{"his-002"}, Why: "две различни неща"}, {ID: "gen-003", Rule: "ending", Why: "поговорка"}}
	if err := writeWaivers(dir, pair); err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(filepath.Join(dir, WaiversFile))
	want := "[\n {\n  \"id\": \"gen-001\",\n  \"rule\": \"near\",\n  \"with\": [\n   \"his-002\"\n  ],\n  \"why\": \"две различни неща\"\n },\n" +
		" {\n  \"id\": \"gen-003\",\n  \"rule\": \"ending\",\n  \"why\": \"поговорка\"\n }\n]\n"
	if string(data) != want {
		t.Errorf("the waivers' file:\n%s\nwant:\n%s", data, want)
	}
	if ws, err := readWaivers(dir); err != nil || len(ws) != 2 || !slices.Equal(ws[0].With, []string{"his-002"}) || ws[1].With != nil {
		t.Errorf("read back: %+v, %v", ws, err)
	}
}

func TestTidy(t *testing.T) {
	for in, want := range map[string]string{
		"„...Baby One More Time“":           "„…Baby One More Time“",
		"ЕС - Китай и ЕС – Индия":           "ЕС — Китай и ЕС — Индия",
		"През 1878 г. и 1885 г.":            "През 1878 г. и 1885 г.",
		"https://en.wikipedia.org/wiki/...": "https://en.wikipedia.org/wiki/...",
		"Около 2% от тях, после 15 %":       "Около 2 % от тях, после 15 %",
		"Романът „18% сиво“ — 18% от":       "Романът „18% сиво“ — 18 % от",
		"На 90 ° с.ш., при 25 °C":           "На 90° с.ш., при 25 °C",
		"При 25 °С и 77 °Ф, на 45 ° ъгъл":   "При 25 °С и 77 °Ф, на 45° ъгъл",
		"Със 100%-ов успех, 5%":             "Със 100%-ов успех, 5 %",
		"https://x.org/wiki/Ch%C3%A2teau":   "https://x.org/wiki/Ch%C3%A2teau",
		"1877–1878 г.":                      "1877–1878 г.",
	} {
		if got := tidy(in); got != want {
			t.Errorf("tidy(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestToleranceFormula(t *testing.T) {
	for _, c := range []struct {
		q    *Number
		want float64
	}{
		{number("a", "Колко метра е висок Мусала?", 2925, 0, "м"), 880},
		{number("a", "Колко са държавите в ООН?", 193, 0, ""), 58},
		{&Number{Head: Head{Text: "Колко души?"}, Answer: 1e6, Scale: "log", Unit: "души"}, 3},
		{&Number{Head: Head{Text: "Колко градуса?"}, Answer: -89, Scale: "linear", Unit: "°C"}, 0},
	} {
		if got := Tolerance(c.q); got != c.want {
			t.Errorf("%s %v: %v, want %v", c.q.Text, c.q.Answer, got, c.want)
		}
	}
	// A year: the further back, the wider.
	recent, old := number("a", "През коя година?", 1990, 0, ""), number("a", "През коя година?", 681, 0, "")
	if r, o := Tolerance(recent), Tolerance(old); r < 9 || r > 11 || o < 31 || o > 35 {
		t.Errorf("1990: %v, 681: %v", r, o)
	}
}

// The language list is the client's too: it loads, and has both kinds.
func TestLanguageList(t *testing.T) {
	kinds := map[string]bool{}
	for _, a := range avoid {
		kinds[a[0]] = true
	}
	if !kinds["Russian"] || !kinds["a loanword"] {
		t.Errorf("language.json gives %v", kinds)
	}
}

// A share glued to its number, or an angle apart from its degree, is a typography finding (bank fmt sets both).
func TestTypographyOfShares(t *testing.T) {
	q := choice("gen-1", "Колко?", "15 %", "10 %", "20 %", "25 %")
	if got := ruleTypography(q); len(got) != 0 {
		t.Errorf("as the game writes it: %v", got)
	}
	q.Fact = "Около 2% от тях."
	if got := ruleTypography(q); len(got) != 1 {
		t.Errorf("a glued share: %v", got)
	}
	q.Fact = "Романът „18% сиво“ е за един фотограф."
	if got := ruleTypography(q); len(got) != 0 {
		t.Errorf("a quoted title keeps its spelling: %v", got)
	}
}

// One fact told twice, or a fact that tells what another question asks, is found; one frame with two facts isn't.
func TestRetold(t *testing.T) {
	statement := func(id, text string, truth bool, fact string) *TrueFalse {
		return &TrueFalse{Head: Head{ID: id, Type: "truefalse", Text: text}, Answer: truth, Tail: Tail{Fact: fact, Added: "2026-11-01"}}
	}
	withFact := func(q *Choice, fact string) *Choice { q.Fact = fact; return q }
	retold := func(qs ...Question) []string {
		return slices.DeleteFunc(found(bankOf(qs...)), func(s string) bool { return !strings.Contains(s, "retold ") })
	}
	for _, c := range []struct {
		name string
		a, b Question
		want bool
	}{
		{"one fact twice",
			withFact(choice("geo-1", "Коя е столицата на Азербайджан?", "Баку", "Ереван", "Тбилиси", "Ашхабад"),
				"Баку е на около 28 м под морското равнище — най-ниско разположената столица в света."),
			withFact(choice("geo-2", "Край кое море е Баку?", "Каспийско", "Черно", "Азовско", "Аралско"),
				"Баку е на около 28 м под морското равнище: най-ниско разположената столица в света."), true},
		{"a fact that answers a true-or-not",
			withFact(choice("lit-1", "Къде е роден Димчо Дебелянов?", "Копривщица", "Пловдив", "Сопот", "Карлово"),
				"На гроба на Дебелянов в Копривщица стои скулптурата „Майка“ на Иван Лазаров — жена, която чака сина си."),
			statement("lit-2", "Над гроба на Димчо Дебелянов стои скулптура на майка, която чака сина си.", true,
				"Скулптурата е дело на Иван Лазаров."), true},
		{"one subject, two facts",
			withFact(choice("geo-3", "Коя е столицата на Азербайджан?", "Баку", "Ереван", "Тбилиси", "Ашхабад"),
				"Баку е на около 28 м под морското равнище — най-ниско разположената столица в света."),
			withFact(choice("geo-4", "Край кое море е Баку?", "Каспийско", "Черно", "Азовско", "Аралско"),
				"Каспийско море е всъщност езеро — най-голямото на Земята."), false},
	} {
		got := retold(c.a, c.b)
		if (len(got) == 1) != c.want || len(got) > 1 {
			t.Errorf("%s: %v", c.name, got)
		}
	}
	a := withFact(choice("geo-1", "Коя е столицата на Азербайджан?", "Баку", "Ереван", "Тбилиси", "Ашхабад"),
		"Баку е на около 28 м под морското равнище — най-ниско разположената столица в света.")
	b := withFact(choice("geo-2", "Край кое море е Баку?", "Каспийско", "Черно", "Азовско", "Аралско"),
		"Баку е на около 28 м под морското равнище: най-ниско разположената столица в света.")
	b.Added = RetoldSince // new: an error, and the new one first
	if got := retold(a, b); !slices.Equal(got, []string{"!retold geo-2"}) {
		t.Errorf("a new question: %v", got)
	}
}

// A question's most related questions are those that share its rare words, the most first; a batch's questions are
// read as if added.
func TestRelated(t *testing.T) {
	b := bankOf(
		withFactQ(choice("his-1", "Коя е първата жена, полетяла в космоса?", "Валентина Терешкова", "Светлана Савицка", "Сали Райд", "Елена Кондакова"), "Позивната ѝ е „Чайка“."),
		withFactQ(number("sci-1", "През коя година Валентина Терешкова става първата жена, полетяла в космоса?", 1963, 6, ""), "Полетът трае почти три дни."),
		withFactQ(choice("geo-1", "Коя е столицата на Франция?", "Париж", "Лион", "Марсилия", "Ница"), "Париж е на Сена."),
	)
	got, err := b.Related([]string{"his-1"}, 2)
	if err != nil || len(got["his-1"]) == 0 || got["his-1"][0].ID != "sci-1" {
		t.Fatalf("Related = %v, %v", got, err)
	}
	if _, err := b.Related([]string{"his-9"}, 2); err == nil {
		t.Error("an unknown id: no error")
	}
}

func withFactQ[Q interface{ Extra() *Tail }](q Q, fact string) Question {
	q.Extra().Fact = fact
	return any(q).(Question)
}

// An easy number that asks a year is flagged, an error for a new question; a medium one, or an easy quantity, isn't.
func TestEasyYear(t *testing.T) {
	year := number("mus-1", "През коя година умира Франк Синатра?", 1998, 8, "")
	year.Difficulty = Easy
	qty := number("geo-1", "Колко метра е висок връх Мусала?", 2925, 878, "м")
	qty.Difficulty = Easy
	medium := number("mus-2", "През коя година умира Джони Кеш?", 2003, 8, "")
	easyYear := func(qs ...Question) []string {
		return slices.DeleteFunc(found(bankOf(qs...)), func(s string) bool { return !strings.Contains(s, "easy-year ") })
	}
	if got := easyYear(year, qty, medium); !slices.Equal(got, []string{"easy-year mus-1"}) {
		t.Errorf("found %v", got)
	}
	year.Added = EasyYearSince
	if got := easyYear(year); !slices.Equal(got, []string{"!easy-year mus-1"}) {
		t.Errorf("a new question: %v", got)
	}
	if got := found(bankOf(year), Waiver{ID: "mus-1", Rule: "easy-year", Why: "дата от учебниците"}); slices.ContainsFunc(got, func(s string) bool { return strings.Contains(s, "easy-year") }) {
		t.Errorf("waived: %v", got)
	}
}
