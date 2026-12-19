package card

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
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
	pictures := map[string]func() ([]byte, error){"site": func() ([]byte, error) { return Site, nil }}
	for name, c := range map[string]Card{
		"seven": {Issue: 9, Date: "20 ноември", Chapters: day, Shape: "1102111013", Points: 675},
		"ten":   {Issue: 365, Date: "11 ноември", Chapters: day, Shape: "1111111111", Points: 1000},
		"none":  {Issue: 42, Date: "23 декември", Chapters: day, Shape: "0000000000"},
		"near":  {Issue: 10, Date: "21 ноември", Chapters: day, Shape: "2222222222", Points: 750},
		"wide":  {Issue: 10000, Date: "29 септември", Chapters: day, Shape: "1201201201", Points: 625},
		"national": {Issue: 194, Date: "24 май", National: "Денят на българската азбука и култура", Chapters: day,
			Shape: "1101110111", Points: 800},
		"unknown": {Issue: 3, Date: "14 ноември", Chapters: day[:7], Shape: "101101", Points: 400},
	} {
		pictures[name] = func() ([]byte, error) { return Draw(c) }
		pictures[name+"-story"] = func() ([]byte, error) {
			story := c
			story.Story = true
			return Draw(story)
		}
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
		want := image.Pt(Width, Height)
		if strings.HasSuffix(name, "-story") {
			want = image.Pt(StoryWidth, StoryHeight)
		}
		if s := img.Bounds().Size(); s != want {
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

// Right, близо and wrong part without colour (never by colour alone), in grey, for every chapter: right
// is filled to its edges on both sides; близо on its left side only, inside a whole edge; wrong on neither, inside a
// dashed edge, its glyph faded; and one that counts for nobody is dashed and empty.
func TestTilesPartInGrey(t *testing.T) {
	for chapter := range vivid {
		chapters := make([]string, 10)
		for i := range chapters {
			chapters[i] = chapter
		}
		b, err := Draw(Card{Issue: 1, Date: "12 ноември", Chapters: chapters, Shape: "1203000000"})
		if err != nil {
			t.Fatal(err)
		}
		img, _ := png.Decode(bytes.NewReader(b))
		const size, gap, x0, y0 = 112, 16, 516, 195
		// On the dark card a filled side is lighter. A close answer has a white lower right.
		grey := func(i, x, y int) uint8 {
			return color.GrayModel.Convert(img.At(x0+i*(size+gap)+x, y0+y)).(color.Gray).Y
		}
		for i, want := range []struct{ left, right, solid bool }{
			{true, true, true}, {true, false, true}, {false, false, false}, {false, false, false},
		} {
			left, right := grey(i, 9, 54), grey(i, 103, 54)
			solid := true
			for x := 32; x < 80; x++ {
				if grey(i, x, 3) < 40 {
					solid = false
				}
			}
			if (left > 40 && left < 250) != want.left || (right > 40 && right < 250) != want.right || solid != want.solid {
				t.Errorf("%s tile %d: grey %d/%d solid %v, want %v", chapter, i, left, right, solid, want)
			}
		}
		if grey(1, 103, 54) < 250 {
			t.Errorf("%s: close tile missing white half", chapter)
		}
		var brightest uint8
		for x := 16; x < 96; x++ {
			for y := 16; y < 96; y++ {
				if grey(3, x, y) > 40 {
					t.Fatalf("%s: void tile has a glyph", chapter)
				}
				brightest = max(brightest, grey(2, x, y))
			}
		}
		if brightest < 50 {
			t.Errorf("%s: a wrong one has no glyph", chapter)
		}
		// The dark vinyl beside the label used to be the same shade as the card.
		if chapter == "music" && grey(2, 42, 54) < 95 {
			t.Error("the record disappears into the background on a miss")
		}
	}
}

// The chapters have the same colours as in app.css, and every chapter has its glyph.
func TestChaptersAreTheClients(t *testing.T) {
	src, err := os.ReadFile("../../web/src/app.css")
	if err != nil {
		t.Fatal(err)
	}
	for name, colours := range map[string]map[string]color.RGBA{"t": vivid, "d": deep} {
		pairs := regexp.MustCompile(`--`+name+`-(\w+): #([0-9a-f]{6});`).FindAllStringSubmatch(string(src), -1)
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

func TestGlyphAccents(t *testing.T) {
	raw := `{"a":"<path fill=\"#ffbd23\" d=\"M0 0H32V64H0Z\"/><path class=\"k3\" d=\"M32 0H64V64H32Z\"/>"}`
	layers, err := readGlyphs([]byte(raw))
	if err != nil {
		t.Fatal(err)
	}
	// The lamp's glass follows the colour of the tile. The gold spark stays gold.
	for _, tone := range []color.RGBA{vivid["general"], deep["general"]} {
		img := image.NewRGBA(image.Rect(0, 0, 64, 64))
		paint(img, layers["a"], inks(tone, false), 0, 0, 64, 1)
		if img.RGBAAt(10, 32) != hex(0xffbd23) || img.RGBAAt(54, 32) != tone {
			t.Errorf("accent or chapter colour lost on %v", tone)
		}
	}
	for _, broken := range []string{"#f00", "ffbd23", "#ffbdzz", "#ffbd2300"} {
		if _, err := readGlyphs([]byte(strings.Replace(raw, "#ffbd23", broken, 1))); err == nil {
			t.Errorf("accepted invalid fill %q", broken)
		}
	}
	if _, err := readGlyphs([]byte(strings.Replace(raw, "k3", "k7", 1))); err == nil {
		t.Error("accepted an unknown ink")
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
	paint(img, line["line"], inks(vivid["mix"], false), 0, 0, 64, 1)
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
		"sofia-sans-900":                 Address + question + perfect + "точка точки",
		"sofia-sans-800":                 "Брой" + dates,
		"sofia-sans-extra-condensed-900": "0123456789",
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

func BenchmarkDraw(b *testing.B) {
	for b.Loop() {
		if _, err := Draw(Card{Issue: 9, Date: "20 ноември", Chapters: day, Shape: "1102111013"}); err != nil {
			b.Fatal(err)
		}
	}
}
