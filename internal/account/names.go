package account

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Names are shown to strangers: on the boards, in the Арена, on a player's page. So a name
// is plain letters of the two scripts players here write in, Cyrillic and Latin, each word in one of them (a Latin
// „A“ inside „АЛМАНАХ“ is how a fake looks real), with no dot between letters (a name isn't a web address), and
// nothing that reads as the game or its people (reservedRoots): checked over two skeletons of the name, one by how
// it looks (a Latin „H“ for „Н“, a „0“ for „О“) and one by how it sounds („almanakh“), with spaces, dots and doubled
// letters gone, so that „А Л М А Н А Х“ and „Allmanac“ are caught as well. Whoever keeps the game (an admin) may
// take such a name; and can put any player's name and tag back to the drawn ones (ResetName).
//
// Nor is a name or tag rude (Rude): the swear words and slurs a board would show, in Cyrillic,
// in Latin letters and in the digits chat writes some letters with („pi4ka“; a number on its own is only a number),
// heard by how they sound, so that „kurva“ and „курва“ are one, or seen by how they look, where the sound is also an
// ordinary name's („Газ“ isn't „гъз“). The list is a floor, not a wall: what gets past it, whoever keeps the game resets
// (ResetName).

var (
	ErrBadName = errors.New("bad name")
	// ErrNameScripts is a word of a name in two scripts at once: Cyrillic and Latin letters mixed.
	ErrNameScripts = errors.New("a word in two scripts")
	// ErrNameLink is a name with a dot between letters: a web address.
	ErrNameLink = errors.New("a name like a web address")
	// ErrNameReserved is a name or tag that reads as the game's own, or its people's.
	ErrNameReserved = errors.New("a reserved name")
	// ErrNameRude is a name or tag that swears or insults (Rude).
	ErrNameRude = errors.New("a rude name")
	ErrBadTag   = errors.New("bad tag")
	ErrTagTaken = errors.New("tag taken")
	// ErrNameTaken is a name another player has (NameKey).
	ErrNameTaken = errors.New("name taken")
)

const (
	NameMin = 2
	NameMax = 30
	TagMin  = 3
	TagMax  = 20
)

// Rename gives a player a new name, a new tag, or both (nil: that one as it is): all of it, or nothing if any of it is
// refused (a name or tag taken, a name rude), so that no answer of no leaves half saved. A name only if no other
// player has it (NameKey: the owner, 9 Dec 2026), a tag only if it's free. It gives the name and tag as kept ("": not
// given).
func (a *Accounts) Rename(ctx context.Context, userID int64, name, tag *string) (string, string, error) {
	if name == nil && tag == nil {
		return "", "", nil
	}
	var newName, newTag string
	var err error
	if name != nil {
		newName, err = normalName(*name)
		if err == nil && Reserved(newName) {
			err = a.unlessAdmin(ctx, userID)
		}
		if err != nil {
			return "", "", err
		}
	}
	if tag != nil {
		newTag, err = NormalTag(*tag)
		if err == nil && Rude(newTag) {
			err = ErrNameRude
		}
		if err == nil && Reserved(newTag) {
			err = a.unlessAdmin(ctx, userID)
		}
		if err != nil {
			return "", "", err
		}
	}
	err = a.DB.Tx(ctx, func(tx *sql.Tx) error {
		if name != nil {
			_, err := tx.Exec(`UPDATE users SET name = ?, name_key = ? WHERE id = ?`, newName, NameKey(newName), userID)
			if taken(err, "name_key") {
				return ErrNameTaken
			}
			if err != nil {
				return err
			}
		}
		if tag != nil {
			_, err := tx.Exec(`UPDATE users SET tag = ? WHERE id = ?`, newTag, userID)
			if taken(err, "tag") {
				return ErrTagTaken
			}
			return err
		}
		return nil
	})
	if err != nil {
		return "", "", err
	}
	return newName, newTag, nil
}

// taken is whether err is a write refused for a value of users' column another player has.
func taken(err error, column string) bool {
	return err != nil && strings.Contains(err.Error(), "UNIQUE") && strings.Contains(err.Error(), "users."+column)
}

// NameKey is a name as two names are told apart: two with the same key are one name, which only one player may have.
// Case, what isn't a letter or digit (spaces, dashes, dots), and Latin letters drawn as Cyrillic ones are (twins: a
// Latin „H“ and „Н“) are set aside, so that „Ицо Иванов“, „ицо иванов“ and „Ицо-Иванов“ are one; letters that only
// resemble each other stay apart („Цвета“ and „Ивета“ are two names: looks, for the checks of words, folds far more).
func NameKey(name string) string {
	var b strings.Builder
	for _, r := range name {
		if c, ok := twins[r]; ok {
			r = c
		}
		if r = unicode.ToLower(r); unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// twins are the Latin letters drawn as Cyrillic ones are, each to its Cyrillic twin.
var twins = map[rune]rune{
	'A': 'А', 'B': 'В', 'C': 'С', 'E': 'Е', 'H': 'Н', 'K': 'К', 'M': 'М', 'O': 'О', 'P': 'Р', 'T': 'Т', 'X': 'Х', 'Y': 'У',
	'a': 'а', 'c': 'с', 'e': 'е', 'o': 'о', 'p': 'р', 'x': 'х', 'y': 'у',
}

// KeyNames keys the names kept from before names were each one player's (name_key NULL), as the server starts. First
// every name that is still free, the chosen ones before the drawn, the oldest player first, so that a name stays the
// one's who chose it; then the rest: drawn again, if drawn, or given the lowest number after it that's free („Ицо
// Иванов 2“).
func (a *Accounts) KeyNames(ctx context.Context) error {
	return a.DB.Tx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.Query(`SELECT id, name FROM users WHERE name_key IS NULL AND name <> '' ORDER BY id`)
		if err != nil {
			return err
		}
		var all []User
		for rows.Next() {
			var u User
			if err := rows.Scan(&u.ID, &u.Name); err != nil {
				rows.Close()
				return err
			}
			all = append(all, u)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		slices.SortStableFunc(all, func(x, y User) int {
			if x.Drawn() == y.Drawn() {
				return 0
			}
			if x.Drawn() {
				return 1
			}
			return -1
		})
		var clash []User
		for _, u := range all {
			_, err := tx.Exec(`UPDATE users SET name_key = ? WHERE id = ?`, NameKey(u.Name), u.ID)
			if taken(err, "name_key") {
				clash = append(clash, u)
			} else if err != nil {
				return err
			}
		}
		for _, u := range clash {
			if u.Drawn() {
				if _, err := drawName(tx, u.ID); err != nil {
					return err
				}
				continue
			}
			for n := 2; ; n++ {
				end := " " + strconv.Itoa(n)
				base := []rune(u.Name)
				if len(base)+len(end) > NameMax {
					base = []rune(strings.TrimSpace(string(base[:NameMax-len(end)])))
				}
				name := string(base) + end
				_, err := tx.Exec(`UPDATE users SET name = ?, name_key = ? WHERE id = ?`, name, NameKey(name), u.ID)
				if !taken(err, "name_key") {
					if err != nil {
						return err
					}
					break
				}
			}
		}
		return nil
	})
}

// unlessAdmin is ErrNameReserved, unless the player keeps the game.
func (a *Accounts) unlessAdmin(ctx context.Context, userID int64) error {
	var admin bool
	if err := a.DB.Read.QueryRowContext(ctx, `SELECT admin FROM users WHERE id = ?`, userID).Scan(&admin); err != nil {
		return err
	}
	if admin {
		return nil
	}
	return ErrNameReserved
}

// ResetName puts a player's name and tag back to ones drawn for them, as a new player's (whoever keeps the game does,
// for a name that pretends or offends): the name and tag it gave.
func (a *Accounts) ResetName(ctx context.Context, userID int64) (name, tag string, err error) {
	err = a.DB.Tx(ctx, func(tx *sql.Tx) error {
		var exists bool
		if err := tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM users WHERE id = ?)`, userID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return sql.ErrNoRows
		}
		name, tag, err = draw(tx, userID)
		return err
	})
	return name, tag, err
}

// NormalTag is a tag as it's kept — 3 to 20 latin letters, digits, underscores and dots, starting with a letter, a
// dot never last nor two in a row („ivan.petrov“; never „ivan.“ or „ivan..petrov“), lowercase, without the @ it's
// written with — or ErrBadTag. A dot is kept as written, as an underscore is: „ivan.petrov“, „ivan_petrov“ and
// „ivanpetrov“ are three tags, each looked up only as itself. (Whether a new one is free to take is Rename's: a tag
// is looked up by this too.)
func NormalTag(s string) (string, error) {
	s = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(s), "@"))
	if len(s) < TagMin || len(s) > TagMax || s[0] < 'a' || s[0] > 'z' || s[len(s)-1] == '.' ||
		strings.Contains(s, "..") {
		return "", ErrBadTag
	}
	for _, r := range s {
		if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '_' && r != '.' {
			return "", ErrBadTag
		}
	}
	return s, nil
}

// normalName is a name as players see it — 2 to 30 Cyrillic or Latin letters, digits, single spaces, dots, dashes
// and underscores, at least one letter — or ErrBadName; ErrNameScripts for a word in both scripts, ErrNameLink for a
// dot between letters, ErrNameRude for one that swears or insults (Rude). Whether it's free to take is Rename's
// (Reserved).
func normalName(s string) (string, error) {
	s = strings.Join(strings.Fields(s), " ")
	n := utf8.RuneCountInString(s)
	if n < NameMin || n > NameMax {
		return "", ErrBadName
	}
	letters := 0
	word := 0 // the scripts of the word so far: cyrillic, latin, or both
	prev := ' '
	for _, r := range s {
		switch {
		case scriptOf(r) != 0:
			letters++
			if word |= scriptOf(r); word == cyrillic|latin {
				return "", ErrNameScripts
			}
			if prev == '.' {
				return "", ErrNameLink
			}
		case r >= '0' && r <= '9':
			if prev == '.' {
				return "", ErrNameLink
			}
		case r == ' ', r == '.', r == '-', r == '_':
			word = 0
		default:
			return "", ErrBadName
		}
		prev = r
	}
	if letters == 0 {
		return "", ErrBadName
	}
	if Rude(s) {
		return "", ErrNameRude
	}
	return s, nil
}

const (
	cyrillic = 1 << iota
	latin
)

// scriptOf is the script of a letter a name may have (cyrillic or latin), or 0: Cyrillic as Bulgarian and its
// neighbours write it (not the old letters past U+04FF, which only look odd), Latin with its accents (to U+024F).
func scriptOf(r rune) int {
	switch {
	case !unicode.IsLetter(r):
		return 0
	case r >= 0x0400 && r <= 0x04FF:
		return cyrillic
	case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= 0x00C0 && r <= 0x024F:
		return latin
	}
	return 0
}

// reservedRoots read as the game or its people: a name or tag with one of them anywhere in it (by either skeleton)
// is reserved.
var reservedRoots = []string{
	"алманах", "almanac", "almanakh",
	"админ", "admin",
	"модератор", "moderator",
	"поддръжка", "support",
}

// reservedWhole are reserved as a whole name or tag only (inside a longer one they say nothing).
var reservedWhole = []string{"помощ", "help", "root", "system", "система", "служител", "staff", "official"}

// skeletons of the reserved roots and whole words, made once.
var rootSkeletons, wholeSkeletons = skeletonsOf(reservedRoots), skeletonsOf(reservedWhole)

func skeletonsOf(words []string) map[string]bool {
	out := map[string]bool{}
	for _, w := range words {
		for _, s := range skeletons(w) {
			out[s] = true
		}
	}
	return out
}

// Reserved is whether a name or tag reads as the game's own, or its people's (reservedRoots).
func Reserved(name string) bool {
	for _, s := range skeletons(name) {
		if wholeSkeletons[s] {
			return true
		}
		for root := range rootSkeletons {
			if strings.Contains(s, root) {
				return true
			}
		}
	}
	return false
}

// skeletons are a name as it looks and as it sounds: each letter folded to one that looks the same (looks), or to
// its sound in Latin letters (sounds); with what isn't a letter or digit gone, and doubled letters made single.
func skeletons(name string) [2]string {
	var look, sound strings.Builder
	for _, r := range strings.ToLower(name) {
		if l, ok := looks[r]; ok {
			look.WriteString(l)
		} else if unicode.IsLetter(r) || unicode.IsDigit(r) {
			look.WriteRune(r)
		}
		if s, ok := sounds[r]; ok {
			sound.WriteString(s)
		} else if unicode.IsLetter(r) || unicode.IsDigit(r) {
			sound.WriteRune(r)
		}
	}
	heard := strings.NewReplacer("kh", "h", "ck", "k", "x", "h", "c", "k", "q", "k", "w", "v").Replace(sound.String())
	return [2]string{single(look.String()), single(heard)}
}

// single makes each run of one letter a single one.
func single(s string) string {
	var b strings.Builder
	var last rune = -1
	for _, r := range s {
		if r != last {
			b.WriteRune(r)
		}
		last = r
	}
	return b.String()
}

// looks folds a letter or digit to the one it can pass for: Cyrillic to the Latin it looks like, digits to letters,
// accented Latin to plain.
var looks = foldMap(map[string]string{
	"аàáâãäåā": "a", "в8ъь": "b", "сçć": "c", "е\u0451èéêëēє": "e", "нh": "h", "іїi1ìíîïl|": "l", "ј": "j", "к": "k",
	"л": "l", "м": "m", "пñń": "n", "оòóôõöø0": "o", "р": "p", "гr": "r", "ѕ5": "s", "т7": "t", "иùúûüц": "u",
	"у": "y", "х": "x", "з3": "3", "б6": "6", "ч4": "4", "шщ": "w",
})

// sounds folds a letter or digit to its sound in Latin letters (Bulgarian's own way of writing it so).
var sounds = foldMap(map[string]string{
	"а4àáâãäåā": "a", "б8": "b", "в": "v", "г": "g", "д": "d", "е\u044dєèéêëē3": "e", "ж": "zh", "з": "z",
	"иіїìíîï1": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о0òóôõöø": "o", "п": "p", "р": "r",
	"с5ѕ": "s", "т7": "t", "уўùúûü": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sht",
	"ъ": "a", "ь\u044b": "y", "ю": "yu", "я": "ya", "\u0451": "yo", "ј": "j", "ç": "c", "ñ": "n",
})

func foldMap(m map[string]string) map[rune]string {
	out := map[rune]string{}
	for from, to := range m {
		for _, r := range from {
			out[r] = to
		}
	}
	return out
}

// The rude words, by how each is matched against a name: anywhere in it, at a word's start, or as a whole word; and
// heard (the sound skeleton: „kurva“ and „курва“ are one) or seen (the look skeleton, for a root whose sound is an
// ordinary name's in the other script: „Газ“ and „Gaz“ sound as „гъз“, „Huy“ as „хуй“, „Kunt“ as „cunt“, „Ebbe“ as
// „ебе“). A short root that sits inside ordinary names is matched whole or at a start only („кур“ is in „Куртев“,
// „еба“ in „Хлебарка“, „шиб“ in „Шибил“, „fuk“ in „Fukuoka“); anywhere is for roots no name has. Each word of a name
// is matched, and all its words run together as well: for anywhere roots heard, so that „Мамка ти“ is caught; for the
// rest only when every word is one letter („П у т к а“), since across words a short root is in many names („Hu Yang“).
// Two words together swear where each alone is innocent („Мамка им“, but „Мамка има“, „Мамка и татко“): rudePairs.
var (
	rudeAnywhere = []string{
		"путк", "пизд", "курв", "бляд", "педераст", "мамкати", "мамкаму", "мамицата", "сукинсин", "пачавр", "духач",
		"хитлер", "нацист", "порн", "asshole", "pussy",
		// and their kin (review 2026-12-10: „Мамка ви“, „Путьовци“ passed): the swearing's other forms, none in a name
		"путьо", "мамкави", "майнат", "кучисин", "хуесос", "мръсниц", "заеба", "наеба", "разеба", "изеба", "доеба",
	}
	rudeStart = []string{
		"шибан", "шибал", "ебал", "ебат", "ебах", "ебеш", "ебем", "ебач", "ебло", "ебам", "ебав", "ебит", "педал",
		"лайна", "лайно", "fucke", "fucki",
		"fuckyou", "fuckoff", "motherfuck", "shithead",
	}
	// A whole word with its forms: Bulgarian's plural and article (-и, -ът, -та), English plural (-s, -es).
	rudeWhole = []string{
		"сука", "суки", "суката", "кучка", "кучки", "кучката", "пичка", "пички", "пичката", "пишка", "пишки",
		"пишката", "задник", "задника", "задникът", "задници", "курец", "курецът", "копеле", "копелета", "копелето",
		"фак", "fuck", "shit", "shits", "bitch", "bitches",
		"whore", "whores", "slut", "sluts", "nigger", "niggers", "nigga", "niggas", "nazi", "nazis",
	}
	seenAnywhere = []string{"хуй"}
	seenStart    = []string{"ебан", "fucks"}
	seenWhole    = []string{
		"кур", "курът", "курове", "гъз", "гъза", "гъзът", "гъзове", "еба", "ебе", "еби", "cunt", "cunts", "huj",
	}
	// ordinary are names that start with a rude root, heard: a word of a name that is one of them is no rude word.
	ordinary = []string{"шибанов", "шибанова"}
	// rudePairs are two words that swear one after the other (heard), the first of each pair, then any of the second.
	rudePairs = [][2][]string{
		{{"мамка", "майната"}, {"ти", "му", "ви", "им", "ѝ", "й"}},
	}
)

// The rude words as heard or seen (their skeletons), made once.
var (
	rudeAnywhereHeard, rudeStartHeard, rudeWholeHeard = skeletonAll(rudeAnywhere, 1), skeletonAll(rudeStart, 1),
		skeletonAll(rudeWhole, 1)
	rudeAnywhereSeen, rudeStartSeen, rudeWholeSeen = skeletonAll(seenAnywhere, 0), skeletonAll(seenStart, 0),
		skeletonAll(seenWhole, 0)
	ordinaryHeard  = skeletonAll(ordinary, 1)
	rudePairsHeard = func() [][2][]string {
		out := make([][2][]string, len(rudePairs))
		for i, p := range rudePairs {
			out[i] = [2][]string{skeletonAll(p[0], 1), skeletonAll(p[1], 1)}
		}
		return out
	}()
)

// skeletonAll is each word's skeleton: 0 as it looks, 1 as it sounds.
func skeletonAll(words []string, kind int) []string {
	out := make([]string, 0, len(words))
	for _, w := range words {
		out = append(out, skeletons(w)[kind])
	}
	return out
}

// chat writes some Bulgarian letters with the digits that look like them („pi4ka“, „6iban“): a word is heard both as
// it's written and so.
var chat = strings.NewReplacer("4", "ч", "6", "ш")

// Rude is whether a name or tag swears or insults: one of the rude words heard or seen in it. A number on its own is
// a number, not letters written with digits: „Лисица 381“ doesn't say „еби“, nor „Котка 617“ „shit“ (digits stand for
// letters only inside a word with letters, „pi4ka“).
func Rude(name string) bool {
	words := strings.FieldsFunc(name, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
	spaced := true // every word one letter: „П у т к а“
	for _, w := range words {
		spaced = spaced && utf8.RuneCountInString(w) == 1
	}
	for _, chatty := range []bool{false, true} {
		var heardAll, seenAll strings.Builder
		for _, w := range words {
			if !strings.ContainsFunc(w, unicode.IsLetter) {
				heardAll.WriteString(w)
				seenAll.WriteString(w)
				continue
			}
			if chatty {
				w = chat.Replace(w)
			}
			sk := skeletons(w)
			heardAll.WriteString(sk[1])
			seenAll.WriteString(sk[0])
			if slices.Contains(ordinaryHeard, sk[1]) {
				continue
			}
			if rudeWord(sk) {
				return true
			}
		}
		all := [2]string{single(seenAll.String()), single(heardAll.String())}
		if spaced && rudeWord(all) || containsAny(all[1], rudeAnywhereHeard) {
			return true
		}
	}
	return rudePair(words)
}

// rudePair is whether two words of a name, one after the other, swear together (rudePairs).
func rudePair(words []string) bool {
	for i := 0; i+1 < len(words); i++ {
		a, b := skeletons(words[i])[1], skeletons(words[i+1])[1]
		for _, p := range rudePairsHeard {
			if slices.Contains(p[0], a) && slices.Contains(p[1], b) {
				return true
			}
		}
	}
	return false
}

// rudeWord is whether a word, by its skeletons, is or holds a rude word.
func rudeWord(sk [2]string) bool {
	seen, heard := sk[0], sk[1]
	return containsAny(heard, rudeAnywhereHeard) || containsAny(seen, rudeAnywhereSeen) ||
		slices.Contains(rudeWholeHeard, heard) || slices.Contains(rudeWholeSeen, seen) ||
		hasAnyPrefix(heard, rudeStartHeard) || hasAnyPrefix(seen, rudeStartSeen)
}

func containsAny(s string, roots []string) bool {
	return slices.ContainsFunc(roots, func(root string) bool { return strings.Contains(s, root) })
}

func hasAnyPrefix(s string, roots []string) bool {
	return slices.ContainsFunc(roots, func(root string) bool { return strings.HasPrefix(s, root) })
}

// What a group's name can't be (GroupName).
var (
	ErrGroupEmpty  = errors.New("a group with no name")
	ErrGroupLong   = errors.New("a group's name too long")
	ErrGroupChars  = errors.New("a group's name with what a name can't have")
	ErrGroupEmoji  = errors.New("a group's name with more than one emoji")
	ErrGroupLetter = errors.New("a group's name with no letter")
)

// GroupNameMax is how long a group's name is at most, in characters.
const GroupNameMax = 24

// groupMarks are the punctuation and quotes a group's name may have, besides letters, digits and spaces: what chats
// are called („Хор „Св. Никола““, „Приятели!“, „Ф-ка Ел.Мрежа“).
const groupMarks = ".,-–—!?'\"„“”«»()&+:;/№#*"

// GroupName is a group's name (play/groups.go) as its members and whoever has its link see it, the way chats are
// named: letters (Cyrillic or Latin), digits, spaces, punctuation and quotes (groupMarks), and one emoji at most, up to
// GroupNameMax characters, with a letter in it; no web address (a dot before a Latin letter: ErrNameLink), nothing rude
// (ErrNameRude), and never the game's own or its people's (ErrNameReserved). Each refusal says what's wrong.
func GroupName(s string) (string, error) {
	s = strings.Join(strings.Fields(s), " ")
	switch {
	case s == "":
		return "", ErrGroupEmpty
	case utf8.RuneCountInString(s) > GroupNameMax:
		return "", ErrGroupLong
	}
	letters, emoji := 0, 0
	word := 0 // the scripts of the word so far: a word in both is a look-alike's („пиkка“)
	prev := ' '
	for _, r := range s {
		switch {
		case scriptOf(r) != 0:
			letters++
			if word |= scriptOf(r); word == cyrillic|latin {
				return "", ErrNameScripts
			}
			if prev == '.' && scriptOf(r) == latin {
				return "", ErrNameLink
			}
		case r == ' ', strings.ContainsRune(groupMarks, r):
			word = 0
		case r >= '0' && r <= '9':
		// what an emoji is drawn with besides its picture: a variation, a skin's tone, a join to the next
		case r == 0xFE0F, r == 0x200D, r >= 0x1F3FB && r <= 0x1F3FF:
		case unicode.Is(unicode.So, r):
			if prev != 0x200D {
				emoji++
			}
		default:
			return "", ErrGroupChars
		}
		prev = r
	}
	switch {
	case emoji > 1:
		return "", ErrGroupEmoji
	case letters == 0:
		return "", ErrGroupLetter
	case rudeGroup(s):
		return "", ErrNameRude
	case Reserved(s):
		return "", ErrNameReserved
	}
	return s, nil
}

// rudeGroup is whether a group's name is rude (Rude) as it's written, or with its punctuation taken out, the way a
// word hides in one: „Е.Б.А.Х“, „е-б-и“, „пиш-ка“, „Е!Б!И“; a star for a letter („п*тка“) read as each vowel.
func rudeGroup(s string) bool {
	if Rude(s) {
		return true
	}
	bare := func(s string) string {
		return strings.Map(func(r rune) rune {
			if strings.ContainsRune(groupMarks, r) {
				return -1
			}
			return r
		}, s)
	}
	if Rude(bare(s)) {
		return true
	}
	if strings.Contains(s, "*") {
		for _, v := range "аеиоуъюяaeiou" {
			if Rude(bare(strings.ReplaceAll(s, "*", string(v)))) {
				return true
			}
		}
	}
	return false
}
