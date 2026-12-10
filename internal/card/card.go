// Package card draws the pictures a link to the game shows where it's sent (Viber, Messenger, WhatsApp: its Open Graph
// image, 1200 × 630), in the v7 mockup's look (web/DESIGN.md, „The stage“; DECISIONS.md, „The redesign“), whatever the
// theme of whoever opens it:
//
//   - a shared question's card (DrawQuestion, question.go), the picture of a link that carries one of the day's ten
//     (every link of a day with something right): on the stage by night, the question's dial (how many in ten know
//     it), „АЛМАНАХ · 6 ДЕКЕМВРИ“, „САМО 41 % ЗНАЯТ“ big in gold, the question on paper and „✓ Мария го знаеше. А
//     ти?“; while too few have answered it to say, the sharer's day on the dial and their score in gold;
//   - a shared day's card (Draw), the picture of a link that carries no question (one made before they did, or of a
//     day with nothing right): on the stage by night, the day's dial as its result has it (each of the ten in its
//     heat with a ✓ if right, in pencil with a ✕ if not, близо too; one that counts for nobody faint) with the score
//     big in gold in its middle („8“, „ОТ 10“), and beside it the mark and „АЛМАНАХ · БРОЙ 9 · 20 НОЕМВРИ“ (on a
//     national day its name after it), „ЕДНИ И СЪЩИ 10 ВЪПРОСА ЗА ЦЯЛА БЪЛГАРИЯ“ (Same) and almanac.bg. Never an
//     answer, never a name. The score follows from the shape, so it adds no card to draw;
//   - the site's own picture (Site, /og.png): on Днес's blue stage with its light, the mark and „АЛМАНАХ“ big, Same,
//     almanac.bg, and an issue's dial before it's played: the ten in their heats, each its chapter's glyph, „ИГРАЙ“
//     on paper in its middle, as Днес's cover has it.
//
// It also draws the game's icons in web/public (icon.go: the mark light on its ink tile, its one version), which a test
// holds equal to the files.
//
// It's drawn here, in Go, with the game's own faces (fonts: static TrueType cuts of the client's families, made by
// web/src/fonts/subset.sh; the SIL Open Font License, fonts/OFL.txt), the display face slanted as a browser slants it
// (stage.go, italic), the mark drawn from web/public/favicon.svg's petal as shapes, and the chapters' glyphs from the
// client's art (glyph.go). Drawing one takes some milliseconds of CPU: the server keeps what it drew
// (server/share.go), and a card is the same for every result of one shape on one day, so there are only so many to
// draw.
package card

import (
	"bytes"
	"embed"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"strings"
	"sync"

	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
	"golang.org/x/image/vector"
)

// Width and Height are the card's size: what link previews take for a large picture.
const (
	Width  = 1200
	Height = 630
)

// Card is what a shared day's card shows.
type Card struct {
	// Issue is the day's issue, Date its day in words („21 ноември“), and National the name of the national day it is
	// or the name day (bank.DayName), if it is one.
	Issue    int
	Date     string
	National string
	// Chapters are the issue's ten chapters in the order they're asked (play.Game.IssueChapters).
	Chapters []string
	// Shape is how each of the issue's ten went, in its order (play.Share.Shape): '1' right, '2' близо, '3' one that
	// counts for nobody, anything else wrong.
	Shape string
}

// The mark's colours on its ink tile (icon.go, favicon.svg).
var (
	ink  = color.RGBA{0x16, 0x13, 0x2b, 0xff}
	gold = color.RGBA{0xe0, 0xa8, 0x1e, 0xff}
)

// vivid are the chapters' colours (app.css's --t-; card_test.go holds them equal).
var vivid = map[string]color.RGBA{
	"general": hex(0xffc21a), "science": hex(0x22ccc4), "history": hex(0xff6b4a), "geography": hex(0x4b90ff),
	"movies": hex(0xe863e6), "music": hex(0x9a82ff), "sports": hex(0xff9a2e), "technology": hex(0xa3db2e),
	"literature": hex(0xff77ae), "nature": hex(0x33cf7a), "mix": hex(0xc9c4de),
}

func hex(v uint32) color.RGBA { return color.RGBA{uint8(v >> 16), uint8(v >> 8), uint8(v), 0xff} }

//go:embed fonts/*.ttf
var faces embed.FS

// fonts are the faces the pictures are set in, read once.
var fonts = sync.OnceValues(func() (map[string]*opentype.Font, error) {
	out := map[string]*opentype.Font{}
	for _, name := range []string{"sofia-sans-800", "sofia-sans-900", display} {
		b, err := faces.ReadFile("fonts/" + name + ".ttf")
		if err != nil {
			return nil, err
		}
		if out[name], err = opentype.Parse(b); err != nil {
			return nil, fmt.Errorf("card: %s: %w", name, err)
		}
	}
	return out, nil
})

// Words are what the pictures say besides a day's issue: Днес's cover's line under its dial (Same).
const (
	Name    = "АЛМАНАХ"
	Address = "almanac.bg"
	Same    = "Едни и същи 10 въпроса за цяла България"
)

// dayRing draws a played day's dial (its `shape`: play.Share.Shape) on d: each of the ten in its heat if right (the
// tenth white), in pencil if not (близо too: not right), faint pencil one that counts for nobody; with `marks`, a ✓ or
// ✕ on each but those (web/src/game/dial.ts, as the result has it).
func dayRing(img *image.RGBA, d ring, shape string, marks bool) {
	of := max(len(shape), 1)
	for i := range of {
		mark := byte('0')
		if i < len(shape) {
			mark = shape[i]
		}
		heat := heatOf(i, of)
		switch mark {
		case '1':
			c := heats[heat]
			if heat == "h4" {
				c = white
			}
			d.paint(img, i, of, c)
		case '3':
			d.pencil(img, i, of, 0.5)
		default:
			d.pencil(img, i, of, 1)
		}
		d.edge(img, i, of, night)
		if !marks || mark == '3' {
			continue
		}
		x, y := d.at(i, of)
		size := 17.3 * d.k
		switch {
		case mark == '1' && heat == "h4":
			check(img, x, y, size, onPaper)
		case mark == '1':
			check(img, x, y+d.k*0.8, size, color.RGBA{0, 0, 0, 0x66}) // its shadow, a little under it
			check(img, x, y, size, white)
		default:
			cross(img, x, y, size, onPaper, 0.7)
		}
	}
}

// The shared day's card's place: its dial's middle and scale (its ring 430 across), and where its words begin.
var (
	dayDial = ring{x: 300, y: 315, k: 2.15}
	dayBody = 590.0
)

// Draw draws a shared day's card as a PNG.
func Draw(c Card) ([]byte, error) {
	p, err := newPicture()
	if err != nil {
		return nil, err
	}
	nightGround(p.img)
	dayRing(p.img, dayDial, c.Shape, true)
	// The score in the dial's middle, as the result has it: the number right big in gold, „ОТ 10“ under it.
	rights, of := strings.Count(c.Shape, "1"), len(c.Shape)-strings.Count(c.Shape, "3")
	big, small := p.face(display, 94*dayDial.k), p.face(display, 14*dayDial.k)
	n, rest := fmt.Sprint(rights), fmt.Sprintf("ОТ %d", of)
	c1, c2, gap := capHeight(big), capHeight(small), 16.0
	top := dayDial.y - (c1+gap+c2)/2
	centre := func(face font.Face, s string, track, cap float64) float64 {
		return dayDial.x - (p.measure(face, s, track)+slant*cap)/2
	}
	p.italic(big, lamp, centre(big, n, 0, c1), top+c1, n, 0)
	p.italic(small, white, centre(small, rest, 14*dayDial.k*0.08, c2), top+c1+gap+c2, rest, 14*dayDial.k*0.08)

	width := Width - 70 - dayBody
	head := strings.ToUpper(fmt.Sprintf("%s · Брой %d · %s", Name, c.Issue, c.Date))
	if c.National != "" {
		head += " · " + strings.ToUpper(c.National)
	}
	hs := 25.0
	for hs > 14 && p.measure(p.face(display, hs), head, hs*0.08)+48 > width {
		hs--
	}
	headFace := p.face(display, hs)
	line := p.face(display, 66)
	lines := balanced(p, line, strings.ToUpper(Same), width-66*slant)
	address := p.face("sofia-sans-800", 27)
	const headH, gap2 = 35.0, 26.0
	lh := 66 * 0.95
	total := headH + gap2 + float64(len(lines))*lh + gap2 + 27
	y := math.Round((Height - total) / 2)
	rosetteIn(p.img, dayBody, y, headH, white, lamp)
	p.italic(headFace, white, dayBody+48, y+headH/2+capHeight(headFace)/2, head, hs*0.08)
	y += headH + gap2
	for _, l := range lines {
		p.italic(line, white, dayBody, y+lh/2+capHeight(line)/2, l, 0)
		y += lh
	}
	y += gap2
	p.write(address, alpha(white, 0.75), dayBody, y+capHeight(address), Address, 0)
	return p.png()
}

// The site's picture: an issue's ten chapters, in a dial before it's played.
var (
	siteChapters = []string{"general", "science", "history", "geography", "movies", "music", "sports", "technology",
		"literature", "nature"}
	siteDial = ring{x: 900, y: 315, k: 2.2}
)

// Site draws the site's own picture as a PNG: Днес's cover on its blue stage, the mark and the name big.
func Site() ([]byte, error) {
	p, err := newPicture()
	if err != nil {
		return nil, err
	}
	blueGround(p.img)
	d := siteDial
	for i, chapter := range siteChapters {
		heat := heatOf(i, len(siteChapters))
		d.paint(p.img, i, len(siteChapters), heats[heat])
		edge := blue
		if heat == "h4" {
			edge = alpha(white, 0.4) // the tenth's black, edged in white (app.css, .seg.h4)
		}
		d.edge(p.img, i, len(siteChapters), edge)
		x, y := d.at(i, len(siteChapters))
		r := 13.2 * d.k
		circle(p.img, x, y, r+2, color.RGBA{0, 0, 0, 0x1f})
		circle(p.img, x, y, r, white)
		g := 2 * r * 0.74
		if err := grounded(p.img, chapter, vivid[chapter], x-g/2, y-g/2, g); err != nil {
			return nil, err
		}
	}
	// „Играй“ on paper in the middle, on a hard shadow of the stage's deep.
	mid := 61.6 * d.k
	circle(p.img, d.x, d.y+5.1*d.k, mid, deepBlu)
	circle(p.img, d.x, d.y, mid, paper)
	play := p.face(display, 32.3*d.k)
	word := strings.ToUpper("Играй")
	cp := capHeight(play)
	p.italic(play, onPaper, d.x-(p.measure(play, word, 0)+slant*cp)/2, d.y+cp/2, word, 0)

	// At the left: the mark and the name big, on their hard shadow; what the game is; its address.
	const left, width = 70.0, 560.0
	name := p.face(display, 132)
	cn := capHeight(name)
	sameFace := p.face(display, 44)
	lines := balanced(p, sameFace, strings.ToUpper(Same), width)
	address := p.face("sofia-sans-800", 30)
	lh := 44 * 1.05
	total := cn + 40 + float64(len(lines))*lh + 30 + capHeight(address)
	y := math.Round((Height-total)/2) - 6
	mark := cn * 1.05
	rosetteIn(p.img, left, y+cn/2-mark/2, mark, white, lamp)
	at := left + mark + 26
	p.italic(name, deepBlu, at, y+cn+6, Name, 0)
	p.italic(name, white, at, y+cn, Name, 0)
	y += cn + 40
	for _, l := range lines {
		p.italic(sameFace, white, left, y+lh/2+capHeight(sameFace)/2, l, 44*0.04)
		y += lh
	}
	y += 30
	p.write(address, alpha(white, 0.8), left, y+capHeight(address), Address, 0)
	return p.png()
}

// balanced breaks s into as few lines as wrap does at w, as even as they go (text-wrap: balance, as the stage's
// headings are set).
func balanced(p *picture, face font.Face, s string, w float64) []string {
	lines := wrap(p, face, s, w)
	lo, hi := w/float64(len(lines)), w
	for hi-lo > 1 {
		if mid := (lo + hi) / 2; len(wrap(p, face, s, mid)) > len(lines) {
			lo = mid
		} else {
			hi = mid
		}
	}
	return wrap(p, face, s, hi)
}

// wrap breaks s into lines no wider than w.
func wrap(p *picture, face font.Face, s string, w float64) []string {
	var lines []string
	line := ""
	for _, word := range strings.Fields(s) {
		if line != "" && p.measure(face, line+" "+word, 0) > w {
			lines = append(lines, line)
			line = word
			continue
		}
		line = strings.TrimSpace(line + " " + word)
	}
	return append(lines, line)
}

// picture is one being drawn, with the faces it's set in.
type picture struct {
	img   *image.RGBA
	fonts map[string]*opentype.Font
}

func newPicture() (*picture, error) {
	all, err := fonts()
	if err != nil {
		return nil, err
	}
	return &picture{img: image.NewRGBA(image.Rect(0, 0, Width, Height)), fonts: all}, nil
}

// face is one of the faces at a size. A face keeps buffers of its own: one for each drawing, never shared between
// two at once.
func (p *picture) face(name string, size float64) font.Face {
	f, _ := opentype.NewFace(p.fonts[name], &opentype.FaceOptions{Size: size, DPI: 72, Hinting: font.HintingNone})
	return f
}

func (p *picture) png() ([]byte, error) {
	var out bytes.Buffer
	if err := png.Encode(&out, p.img); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// write sets s in face from x on the baseline y, with track more between the letters, and says where it ended.
func (p *picture) write(face font.Face, c color.Color, x, y float64, s string, track float64) float64 {
	src := image.NewUniform(c)
	dot := fixed.Point26_6{X: fixed.Int26_6(math.Round(x * 64)), Y: fixed.Int26_6(math.Round(y * 64))}
	prev := rune(-1)
	for _, r := range s {
		if prev >= 0 {
			dot.X += face.Kern(prev, r)
		}
		dr, mask, maskp, advance, ok := face.Glyph(dot, r)
		if ok {
			draw.DrawMask(p.img, dr, src, image.Point{}, mask, maskp, draw.Over)
		}
		dot.X += advance + fixed.Int26_6(math.Round(track*64))
		prev = r
	}
	return float64(dot.X)/64 - track
}

// measure is how wide write sets s.
func (p *picture) measure(face font.Face, s string, track float64) float64 {
	w := fixed.Int26_6(0)
	prev := rune(-1)
	for _, r := range s {
		if prev >= 0 {
			w += face.Kern(prev, r)
		}
		a, _ := face.GlyphAdvance(r)
		w += a + fixed.Int26_6(math.Round(track*64))
		prev = r
	}
	return float64(w)/64 - track
}

// shape fills a path drawn within the box (x0, y0)–(x1, y1): a rasterizer only that big, the path drawn on it
// (trace) with the box's corner at its origin.
func shape(dst draw.Image, x0, y0, x1, y1 float64, c color.Color, trace func(z *vector.Rasterizer, x, y float64)) {
	r := image.Rect(int(math.Floor(x0)), int(math.Floor(y0)), int(math.Ceil(x1)), int(math.Ceil(y1)))
	z := vector.NewRasterizer(r.Dx(), r.Dy())
	trace(z, float64(r.Min.X), float64(r.Min.Y))
	z.Draw(dst, r, image.NewUniform(c), image.Point{})
}

// rounded is a rectangle with corners rounded by r as points, clockwise from the top edge's left end (where its dashes
// begin).
func rounded(x0, y0, x1, y1, r float64) []pt {
	out := []pt{{x0 + r, y0}}
	corner := func(cx, cy, from float64) {
		for i := 0; i <= 8; i++ {
			s, c := math.Sincos((from + 90*float64(i)/8) * math.Pi / 180)
			out = append(out, pt{cx + r*c, cy + r*s})
		}
	}
	corner(x1-r, y0+r, -90)
	corner(x1-r, y1-r, 0)
	corner(x0+r, y1-r, 90)
	corner(x0+r, y0+r, 180) // which ends where it began
	return out
}

// box fills a rectangle with corners rounded by r.
func box(dst draw.Image, x0, y0, x1, y1, r float64, c color.Color) {
	shape(dst, x0, y0, x1, y1, c, func(z *vector.Rasterizer, ox, oy float64) {
		line := rounded(x0, y0, x1, y1, r)
		z.MoveTo(float32(line[0].x-ox), float32(line[0].y-oy))
		for _, p := range line[1:] {
			z.LineTo(float32(p.x-ox), float32(p.y-oy))
		}
		z.ClosePath()
	})
}

// petal is the mark's petal (web/public/favicon.svg: „M32 30.2C24.5 24.7 21.5 14.7 26 9.9c3.2-3.4 8.8-3.4 12
// 0 4.5 4.8 1.5 14.8-6 20.3z“) as absolute points on the mark's 64 × 64: where it starts, then three cubic curves.
var petal = [10][2]float64{
	{32, 30.2},
	{24.5, 24.7}, {21.5, 14.7}, {26, 9.9},
	{29.2, 6.5}, {34.8, 6.5}, {38, 9.9},
	{42.5, 14.7}, {39.5, 24.7}, {32, 30.2},
}

// rosette draws the mark, size across from (x, y): four petals about its centre, leaning as the wordmark's letters do,
// three in `petals` (ink on paper, light on ink: Icon) and the gold one up to the right, as favicon.svg has them,
// without its tile. Each petal is grown 1.14 times about the centre, moved 2 out along its own axis, turned, and the
// top two shifted 2.4 right, the bottom two 2.4 left (web/src/ui.ts, markPetals). Its box is the part of the 64 × 64
// the petals fill: 4 to 60 across, 5 to 59 down, set in the middle of the square drawn.
func rosette(dst draw.Image, x, y, size float64, petals color.Color) {
	rosetteIn(dst, x, y, size, petals, gold)
}

// rosetteIn is rosette with its gold petal in `lead` (the stage's gold, on the pictures a link shows).
func rosetteIn(dst draw.Image, x, y, size float64, petals, lead color.Color) {
	scale := size / 56
	top := y + (size-54*scale)/2
	for _, turn := range []float64{135, 225, 315, 45} {
		sin, cos := math.Sincos(turn * math.Pi / 180)
		c, shift := petals, -2.4
		if turn == 45 || turn == 315 {
			shift = 2.4
		}
		if turn == 45 {
			c = lead
		}
		shape(dst, x, y, x+size, y+size, c, func(z *vector.Rasterizer, ox, oy float64) {
			at := func(i int) (float32, float32) {
				px, py := (petal[i][0]-32)*1.14, (petal[i][1]-32)*1.14-2
				rx, ry := px*cos-py*sin+32+shift, px*sin+py*cos+32
				return float32(x + (rx-4)*scale - ox), float32(top + (ry-5)*scale - oy)
			}
			z.MoveTo(at(0))
			for i := 1; i < len(petal); i += 3 {
				bx, by := at(i)
				cx, cy := at(i + 1)
				dx, dy := at(i + 2)
				z.CubeTo(bx, by, cx, cy, dx, dy)
			}
			z.ClosePath()
		})
	}
}
