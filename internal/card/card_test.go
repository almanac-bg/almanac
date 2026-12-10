package card

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"

	"github.com/almanac-bg/almanac/internal/bank"
)

var day = []string{"movies", "technology", "history", "nature", "geography", "literature", "music", "general",
	"science", "sports"}

// A card is a PNG of the size link previews take, drawn the same each time for the same result; CARD_OUT names a
// folder to keep the pictures drawn, to look at.
func TestDraw(t *testing.T) {
	pictures := map[string]func() ([]byte, error){"site": Site}
	for name, c := range map[string]Card{
		"seven": {Issue: 9, Date: "20 ноември", Chapters: day, Shape: "1102111013"},
		"ten":   {Issue: 365, Date: "11 ноември", Chapters: day, Shape: "1111111111"},
		"eight": {Issue: 29, Date: "10 декември", Chapters: day, Shape: "1101110111"},
		"none":  {Issue: 42, Date: "23 декември", Chapters: day, Shape: "0000000000"},
		"near":  {Issue: 10, Date: "21 ноември", Chapters: day, Shape: "2222222222"},
		"wide":  {Issue: 10000, Date: "29 септември", Chapters: day, Shape: "1201201201"},
		"national": {Issue: 194, Date: "24 май", National: "Денят на българската азбука и култура", Chapters: day,
			Shape: "1101110111"},
		"unknown": {Issue: 3, Date: "14 ноември", Chapters: day[:7], Shape: "101101"},
	} {
		pictures[name] = func() ([]byte, error) { return Draw(c) }
	}
	for name, draw := range pictures {
		b, err := draw()
		if err != nil {
			t.Fatal(err)
		}
		img, err := png.Decode(bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		if s := img.Bounds().Size(); s.X != Width || s.Y != Height {
			t.Errorf("%s: %v", name, s)
		}
		again, _ := draw()
		if !bytes.Equal(b, again) {
			t.Errorf("%s: drawn differently the second time", name)
		}
		if dir := os.Getenv("CARD_OUT"); dir != "" {
			if err := os.WriteFile(filepath.Join(dir, name+".png"), b, 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// Right, wrong and one that counts for nobody part without colour (DECISIONS.md: never by colour alone), in grey: a
// right one is filled whole with a light ✓ on it (the tenth, white, a dark one); a wrong one, and близо, in the
// pencil's stripes with a dark ✕; one that counts for nobody in faint stripes with nothing on it.
func TestDialPartsInGrey(t *testing.T) {
	b, err := Draw(Card{Issue: 1, Date: "12 ноември", Chapters: day, Shape: "1203000001"})
	if err != nil {
		t.Fatal(err)
	}
	img, _ := png.Decode(bytes.NewReader(b))
	grey := func(x, y float64) int {
		return int(color.GrayModel.Convert(img.At(int(x), int(y))).(color.Gray).Y)
	}
	d := dayDial
	// striped: whether the segment's outer band (at 95 of 100) has the pencil's two greys in it.
	striped := func(i int) bool {
		a := (float64(i) + 0.5) / 10 * 2 * math.Pi
		lo, hi := 255, 0
		for s := -6; s <= 6; s++ {
			x, y := d.x+95*d.k*math.Sin(a)+float64(s), d.y-95*d.k*math.Cos(a)
			g := grey(x, y)
			lo, hi = min(lo, g), max(hi, g)
		}
		return hi-lo > 12
	}
	// mark: the lightest and the darkest grey about the segment's mark.
	mark := func(i int) (lightest, darkest int) {
		x, y := d.at(i, 10)
		darkest = 255
		for dy := -6.0; dy <= 6; dy++ {
			for dx := -6.0; dx <= 6; dx++ {
				g := grey(x+dx, y+dy)
				lightest, darkest = max(lightest, g), min(darkest, g)
			}
		}
		return lightest, darkest
	}
	for i, want := range []struct {
		name    string
		striped bool
	}{{"right", false}, {"близо", true}, {"wrong", true}, {"void", true}, {"wrong", true}} {
		if striped(i) != want.striped {
			t.Errorf("%d, %s: striped %v", i, want.name, !want.striped)
		}
	}
	if light, _ := mark(0); light < 240 {
		t.Errorf("a right one has no light ✓: %d", light)
	}
	for _, i := range []int{1, 2, 4} {
		if _, dark := mark(i); dark > 120 {
			t.Errorf("%d: a wrong one has no dark ✕: %d", i, dark)
		}
	}
	if light, dark := mark(3); light-dark > 40 {
		t.Errorf("one that counts for nobody has a mark: %d–%d", dark, light)
	}
	if _, dark := mark(9); dark > 120 {
		t.Errorf("the tenth right, white, has no dark ✓: %d", dark)
	}
}

// The chapters' colours are app.css's by day (its first :root, before the dark theme), every one of them, and every
// chapter has its glyph.
func TestChaptersAreTheClients(t *testing.T) {
	src, err := os.ReadFile("../../web/src/app.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(src)
	start := strings.Index(css, ":root {")
	end := strings.Index(css, "@media (prefers-color-scheme: dark)")
	if start < 0 || end < start {
		t.Fatal("app.css has no day's :root before its dark theme")
	}
	for name, colours := range map[string]map[string]color.RGBA{"t": vivid} {
		pairs := regexp.MustCompile(`--`+name+`-(\w+): #([0-9a-f]{6});`).FindAllStringSubmatch(css[start:end], -1)
		if len(pairs) != len(colours) {
			t.Errorf("--%s-: app.css has %d, here %d", name, len(pairs), len(colours))
		}
		for _, p := range pairs {
			c, ok := colours[p[1]]
			if got := fmt.Sprintf("%02x%02x%02x", c.R, c.G, c.B); !ok || got != p[2] {
				t.Errorf("--%s-%s: %s here, app.css %s", name, p[1], got, p[2])
			}
		}
	}
	all, err := glyphs()
	if err != nil {
		t.Fatal(err)
	}
	for chapter := range vivid {
		if len(all[chapter]) == 0 {
			t.Errorf("no glyph for %s", chapter)
		}
	}
}

// A glyph is drawn as the browser draws its SVG: a circle's arcs come round to a circle, a rotation turns about its
// centre, a stroke is as wide as it says.
func TestGlyphPaths(t *testing.T) {
	lines, closed, err := flatten("M2 32a30 30 0 1 0 60 0a30 30 0 1 0 -60 0Z", identity)
	if err != nil || len(lines) != 1 || !closed[0] {
		t.Fatal(lines, closed, err)
	}
	for _, p := range lines[0] {
		if d := (p.x-32)*(p.x-32) + (p.y-32)*(p.y-32); d < 29.9*29.9 || d > 30.1*30.1 {
			t.Fatalf("a point of the circle off it: %v", p)
		}
	}
	m, err := transform("rotate(90 32 32)")
	if err != nil {
		t.Fatal(err)
	}
	if p := m.apply(pt{32, 2}); abs(p.x-62) > 1e-9 || abs(p.y-32) > 1e-9 {
		t.Errorf("rotate(90 32 32) takes (32, 2) to %v", p)
	}
	lines, _, err = flatten("M10 10h5v5H10l1 1c1 1 2 2 3 3s1 1 2 2q1 1 2 2t2 2z", identity)
	if err != nil || len(lines) != 1 {
		t.Fatal(lines, err)
	}
	if p := lines[0][4]; p != (pt{11, 16}) {
		t.Errorf("a relative line from (10, 15) ends at %v", p)
	}
	if _, _, err := flatten("M10 10L5", identity); err == nil {
		t.Error("a path that ends early")
	}
	// A stroke 2 wide at the glyph's 64 is that much of the picture: a line across a 64px glyph is 2px wide.
	img := image.NewRGBA(image.Rect(0, 0, 64, 64))
	line, err := readGlyphs([]byte(`{"line": "<path class=\"l0\" d=\"M8 32H56\" stroke-width=\"2\"/>"}`))
	if err != nil {
		t.Fatal(err)
	}
	paint(img, line["line"], vivid["mix"], 0, 0, 64, 1)
	for y := 28; y < 36; y++ {
		_, _, _, a := img.At(32, y).RGBA()
		if want := y == 31 || y == 32; (a > 0xf000) != want {
			t.Errorf("the line's row %d: alpha %x", y, a)
		}
	}
}

func abs(x float64) float64 {
	if x < 0 {
		return -x
	}
	return x
}

// Every letter a picture can show is in the face it's set in: a face cut too small (web/src/fonts/subset.sh) would
// leave a gap where the letter goes.
func TestFacesHaveTheLetters(t *testing.T) {
	all, err := fonts()
	if err != nil {
		t.Fatal(err)
	}
	// The date says its month, and a national day's name after it (bank.NationalName).
	dates := "0123456789 · януари февруари март април май юни юли август септември октомври ноември декември"
	for _, d := range bank.NationalDays {
		dates += d.Name
	}
	for name, text := range map[string]string{
		"sofia-sans-800": Address + "Брой" + dates + DareWords("Мария"),
		display: strings.ToUpper(Name+Same+"Брой Играй Само % знаят позна от"+dates) +
			"0123456789",
	} {
		f, err := opentype.NewFace(all[name], &opentype.FaceOptions{Size: 20, DPI: 72, Hinting: font.HintingNone})
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range strings.ReplaceAll(text, " ", "") {
			if _, ok := f.GlyphAdvance(r); !ok {
				t.Errorf("%s has no %q", name, r)
			}
		}
	}
}

// A shared question's card is a PNG of the size link previews take, drawn the same each time; it says how many know
// it only from play.KnownFrom, and till then lights its dial from the sharer's day (Known −1: never a dial in pencil
// alone), and fits a long question; CARD_OUT keeps them to look at.
func TestDrawQuestion(t *testing.T) {
	long := strings.Repeat("Кой от тези автори е написал най-дългия роман, издаден на български език през XX век? ", 4)
	for name, q := range map[string]Question{
		"q-few": {Date: "6 декември", Chapter: "movies", Text: "Кой режисира филма „Козият рог“ (1972)?", Known: 41,
			Name: "Ралица"},
		"q-many": {Date: "6 декември", Chapter: "geography", Text: "Кой е най-високият връх в България?", Known: 81,
			Name: "Ралица"},
		"q-unknown": {Date: "6 декември", Chapter: "history", Text: "В коя година е Съединението на България?",
			Known: -1, Name: "Мария", Shape: "1101112101"},
		"q-none": {Date: "6 декември", Chapter: "history", Text: "В коя година е Съединението на България?", Known: -1},
		"q-long": {Date: "24 май", National: "Денят на българската азбука и култура", Chapter: "literature", Known: 7,
			Name: "Лисица 936", Text: long, Shape: "1111111111"},
		"q-signs": {Date: "1 януари", Chapter: "science", Text: "Колко е 2² × π при 100 °C… и „’“ – № 5?", Known: 100,
			Name: "Éva"},
	} {
		b, err := DrawQuestion(q)
		if err != nil {
			t.Fatal(err)
		}
		img, err := png.Decode(bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		if s := img.Bounds().Size(); s.X != Width || s.Y != Height {
			t.Errorf("%s: %v", name, s)
		}
		if again, _ := DrawQuestion(q); !bytes.Equal(b, again) {
			t.Errorf("%s: drawn differently the second time", name)
		}
		// The dial's segments, in the middle of their band: as many in the chapter's colour as in ten know it; too
		// few to say, the sharer's right ones in their heats (no day either: the whole ring in the chapter's colour).
		day := q.Known < 0 && q.Shape != ""
		lit, want := 0, max(0, int(math.Round(float64(q.Known)/10)))
		switch {
		case day:
			want = strings.Count(q.Shape, "1")
		case q.Known < 0:
			want = 10
		}
		for i := range 10 {
			x, y := qDial.at(i, 10)
			c := color.RGBAModel.Convert(img.At(int(x), int(y))).(color.RGBA)
			heat := heats[heatOf(i, 10)]
			if heatOf(i, 10) == "h4" {
				heat = white
			}
			if day && c == heat || !day && c == vivid[q.Chapter] {
				lit++
			}
		}
		if lit != want {
			t.Errorf("%s: %d segments lit, want %d", name, lit, want)
		}
		if dir := os.Getenv("CARD_OUT"); dir != "" {
			if err := os.WriteFile(filepath.Join(dir, name+".png"), b, 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
	if ScoreWords("", "1101112101") != "Някой позна 7 от 10" {
		t.Error(ScoreWords("", "1101112101"))
	}
	if KnownWords(-1) != "" || KnownWords(49) != "Само 49 % знаят" || KnownWords(50) != "50 % знаят" {
		t.Error(KnownWords(49), KnownWords(50))
	}
	if DareWords("") != "Някой го знаеше. А ти?" {
		t.Error(DareWords(""))
	}
}

// Every letter of the sample bank's questions is in the face a shared question's card sets them in
// (web/src/fonts/subset.sh, card=).
// A question's words on the card's paper are five lines at most, however long: the fifth cut short with „…“.
func TestQuestionLinesFive(t *testing.T) {
	p, err := newPicture()
	if err != nil {
		t.Fatal(err)
	}
	for _, words := range []int{3, 30, 60, 200} {
		text := strings.TrimSpace(strings.Repeat("Кой написа романа „Под игото“? ", words/4+1))
		qs, lines := questionLines(p, text, bodyEnd-body-52)
		if len(lines) > 5 || qs < 24 || qs > 47 {
			t.Errorf("%d words: %d lines at %v", words, len(lines), qs)
		}
		if words == 200 && !strings.HasSuffix(lines[len(lines)-1], "…") {
			t.Errorf("cut without „…“: %q", lines[len(lines)-1])
		}
	}
}

func TestFacesHaveTheQuestions(t *testing.T) {
	b, problems := bank.Load("../../bank/sample")
	if len(problems) > 0 {
		t.Fatal(problems)
	}
	all, err := fonts()
	if err != nil {
		t.Fatal(err)
	}
	f, err := opentype.NewFace(all["sofia-sans-800"], &opentype.FaceOptions{Size: 20, DPI: 72, Hinting: font.HintingNone})
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range b.Questions {
		for _, r := range q.Base().Text {
			if _, ok := f.GlyphAdvance(r); !ok {
				t.Errorf("%s: sofia-sans-800 has no %q", q.Base().ID, r)
			}
		}
	}
}

func BenchmarkDraw(b *testing.B) {
	for b.Loop() {
		if _, err := Draw(Card{Issue: 9, Date: "20 ноември", Chapters: day, Shape: "1102111013"}); err != nil {
			b.Fatal(err)
		}
	}
}
