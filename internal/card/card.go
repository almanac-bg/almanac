// Package card draws the pictures a link to the game shows where it's sent (Viber, Messenger, WhatsApp: its Open Graph
// image, 1200 × 630), in the game's look, „a bright almanac“ (DECISIONS.md), always by day, whatever the theme of
// whoever opens it:
//
//   - a shared day's card (Draw), the picture a shared day's link shows and the browser shares as the day is shared
//     (web/src/game/share.ts, cardFile): the mark and the name, „Брой 9 · 20 ноември“ small (on a national day its
//     name after it: „3 март · Освобождението“), the score big („6 от 9“: DECISIONS.md, sharing is the score and its
//     tiles), the game in a line (Line) for whoever sees the card alone (a picture shared on its own, a preview
//     without its title, a thumbnail), almanac.bg, and the ten tiles two rows of five, each its chapter's colour with
//     its glyph, filled right (the glyph on a white tile), the upper left half filled близо (◩), dashed and hollow
//     wrong (so that they part in grey too), dashed and empty one that counts for nobody. Never an answer, never a
//     name. The score follows from the shape, so it adds no card to draw. It's a link's that carries no question
//     (one made before they did, or of a day with nothing right);
//   - a shared question's card (DrawQuestion, question.go), the picture of a link that carries one of the day's ten:
//     the question, how many know it, and whose first name knew it, on the stage by night;
//   - the site's own picture (Site, /og.png): the mark and the name, „Десет въпроса на ден, едни и същи за цяла
//     България.“, a day's ten tiles and almanac.bg.
//
// It also draws the game's icons in web/public (icon.go: the mark light on its ink tile, its one version), which a test
// holds equal to the files.
//
// It's drawn here, in Go, with the game's own faces (fonts: static TrueType cuts of the client's families, made by
// web/src/fonts/subset.sh; the SIL Open Font License, fonts/OFL.txt), the mark drawn from web/public/favicon.svg's
// petal as shapes, and the chapters' glyphs from the client's art (glyph.go). Drawing one takes some milliseconds of
// CPU: the server keeps what it drew (server/share.go), and a card is the same for every result of one shape on one
// day, so there are only so many to draw.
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

// The day's colours (web/DESIGN.md).
var (
	page = color.RGBA{0xf3, 0xf4, 0xfa, 0xff}
	ink  = color.RGBA{0x16, 0x13, 0x2b, 0xff}
	ink3 = color.RGBA{0x5d, 0x5a, 0x77, 0xff}
	gold = color.RGBA{0xe0, 0xa8, 0x1e, 0xff}
	surf = color.RGBA{0xff, 0xff, 0xff, 0xff}
)

// vivid and deep are the chapters' colours by day (app.css's --t- and --d-; card_test.go holds them equal).
var (
	vivid = map[string]color.RGBA{
		"general": hex(0xffc21a), "science": hex(0x22ccc4), "history": hex(0xff6b4a), "geography": hex(0x4b90ff),
		"movies": hex(0xe863e6), "music": hex(0x9a82ff), "sports": hex(0xff9a2e), "technology": hex(0xa3db2e),
		"literature": hex(0xff77ae), "nature": hex(0x33cf7a), "mix": hex(0xc9c4de),
	}
	deep = map[string]color.RGBA{
		"general": hex(0x8a5d00), "science": hex(0x00777a), "history": hex(0xc33a1c), "geography": hex(0x1f5fd6),
		"movies": hex(0xa52ba6), "music": hex(0x5a43e0), "sports": hex(0xad5300), "technology": hex(0x4c7700),
		"literature": hex(0xc42d6c), "nature": hex(0x0f8148), "mix": hex(0x4a4766),
	}
)

func hex(v uint32) color.RGBA { return color.RGBA{uint8(v >> 16), uint8(v >> 8), uint8(v), 0xff} }

//go:embed fonts/*.ttf
var faces embed.FS

// fonts are the faces the pictures are set in, read once.
var fonts = sync.OnceValues(func() (map[string]*opentype.Font, error) {
	out := map[string]*opentype.Font{}
	for _, name := range []string{"sofia-sans-800", "sofia-sans-900", "sofia-sans-extra-condensed-900"} {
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

// Words are what the pictures say besides a day's issue.
const (
	Name    = "АЛМАНАХ"
	Address = "almanac.bg"
	Line    = "Десет въпроса на ден, едни и същи за цяла България."
)

// column is how wide the card's words are at its left, beside the tiles.
const column = 372.0

// Draw draws a shared day's card as a PNG.
func Draw(c Card) ([]byte, error) {
	p, err := newPicture()
	if err != nil {
		return nil, err
	}
	// The issue and its date, small, over the tiles' top (a national day's name after it: smaller should it ever be
	// wider than the card).
	head := fmt.Sprintf("Брой %d · %s", c.Issue, c.Date)
	if c.National != "" {
		head += " · " + c.National
	}
	size := 36.0
	if w := p.measure(p.face("sofia-sans-800", size), head, 0); w > Width-2*64 {
		size *= (Width - 2*64) / w
	}
	p.write(p.face("sofia-sans-800", size), ink, 64, 158, head, 0)
	// The score, the card's hero as it's the result's: its number of right set big, „от 10“ after it on its baseline,
	// both smaller should they ever be wider than the column. A thumbnail of the card says it at a glance.
	rights, of := strings.Count(c.Shape, "1"), len(c.Shape)-strings.Count(c.Shape, "3")
	n, rest := fmt.Sprint(rights), fmt.Sprintf("от %d", of)
	big, small := 270.0, 66.0
	if w := p.measure(p.face("sofia-sans-extra-condensed-900", big), n, 0) + 18 +
		p.measure(p.face("sofia-sans-900", small), rest, 0); w > column {
		big, small = big*column/w, small*column/w
	}
	end := p.write(p.face("sofia-sans-extra-condensed-900", big), ink, 58, 400, n, 0)
	p.write(p.face("sofia-sans-900", small), ink, end+18, 400, rest, 0)
	// What the game is, for whoever sees the card alone (a picture shared on its own, a preview with no title).
	line := p.face("sofia-sans-900", 30)
	y := 462.0
	for _, l := range wrap(p, line, Line, column) {
		p.write(line, ink, 64, y, l, 0)
		y += 36
	}
	if err := p.tiles(c.Chapters, c.Shape); err != nil {
		return nil, err
	}
	return p.png()
}

// The site's picture: the ten chapters of the game as a day's tiles, mostly right, one близо, two not.
var (
	siteChapters = []string{"general", "science", "history", "geography", "movies", "music", "sports", "technology",
		"literature", "nature"}
	siteShape = "1120111101"
)

// Site draws the site's own picture as a PNG: the mark and the name, the game in a line, a day's tiles.
func Site() ([]byte, error) {
	p, err := newPicture()
	if err != nil {
		return nil, err
	}
	line := p.face("sofia-sans-900", 50)
	y := 240.0 // its four lines about the tiles' middle
	for _, l := range wrap(p, line, Line, 372) {
		p.write(line, ink, 64, y, l, 0)
		y += 58
	}
	if err := p.tiles(siteChapters, siteShape); err != nil {
		return nil, err
	}
	return p.png()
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

// picture is one being drawn: its page with the mark, the name and the address on it.
type picture struct {
	img   *image.RGBA
	fonts map[string]*opentype.Font
}

func newPicture() (*picture, error) {
	all, err := fonts()
	if err != nil {
		return nil, err
	}
	p := &picture{img: image.NewRGBA(image.Rect(0, 0, Width, Height)), fonts: all}
	draw.Draw(p.img, p.img.Bounds(), image.NewUniform(page), image.Point{}, draw.Src)
	rosette(p.img, 64, 58, 52, ink)
	name := p.face("sofia-sans-900", 34)
	m := name.Metrics()
	// Set on its middle at 86: half-way between the face's ascent and its descent.
	p.write(name, ink, 134, 86+float64(m.Ascent-m.Descent)/64/2, Name, 7)
	p.write(p.face("sofia-sans-800", 34), ink3, 64, 590, Address, 0)
	return p, nil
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

// tiles draws the ten tiles, two rows of five at the right, as the screen's are: chapters are their colours and glyphs,
// shape how each went (Card.Shape).
func (p *picture) tiles(chapters []string, shape string) error {
	const size, gap = 120.0, 18.0
	const x0, y0 = Width - 64 - 5*size - 4*gap, (Height - 2*size - gap) / 2
	const r = size * 0.24
	for i := range 10 {
		chapter := "mix"
		if i < len(chapters) {
			chapter = chapters[i]
		}
		mark := byte('0')
		if i < len(shape) {
			mark = shape[i]
		}
		tone, ok := vivid[chapter]
		if !ok {
			tone = vivid["mix"]
		}
		edge, ok := deep[chapter]
		if !ok {
			edge = ink
		}
		x := x0 + float64(i%5)*(size+gap)
		y := y0 + float64(i/5)*(size+gap)
		right, near, void := mark == '1', mark == '2', mark == '3'
		box(p.img, x, y, x+size, y+size, r, surf)
		switch {
		case right:
			box(p.img, x, y, x+size, y+size, r, tone)
			// The glyph on a white tile of its own, rounded as the client's (app.css, .tile-pic: 74%, 28% corners).
			in := size * 0.37
			box(p.img, x+size/2-in, y+size/2-in, x+size/2+in, y+size/2+in, 2*in*0.28, surf)
		case near:
			// The upper left half in the chapter's colour (◩): the tile's shape, cut on its diagonal, so that it
			// parts from a full one at a glance, in grey too.
			half := image.NewRGBA(image.Rect(0, 0, int(size), int(size)))
			box(half, 0, 0, size, size, r, tone)
			cut := image.NewAlpha(half.Bounds())
			z := vector.NewRasterizer(int(size), int(size))
			z.MoveTo(0, 0)
			z.LineTo(float32(size), 0)
			z.LineTo(0, float32(size))
			z.ClosePath()
			z.Draw(cut, cut.Bounds(), image.Opaque, image.Point{})
			draw.DrawMask(p.img, image.Rect(int(x), int(y), int(x+size), int(y+size)), half, image.Point{}, cut,
				image.Point{}, draw.Over)
		}
		if !right {
			// A void one's dashes in the page's grey: it counts for nobody, nothing of its chapter.
			c := edge
			if void {
				c = ink3
			}
			outline(p.img, x+3, y+3, x+size-3, y+size-3, r-3, 6, c, !near)
		}
		if void {
			continue
		}
		g, a := size*0.6, 0.45
		if right {
			g = size * 0.64
		}
		if right || near {
			a = 1
		}
		if err := glyph(p.img, chapter, tone, x+(size-g)/2, y+(size-g)/2, g, a); err != nil {
			return err
		}
	}
	return nil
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

// outline strokes a rounded rectangle's edge, w wide on its line, dashed (14 on, 9 off) or whole.
func outline(dst draw.Image, x0, y0, x1, y1, r, w float64, c color.Color, dashed bool) {
	shape(dst, x0-w, y0-w, x1+w, y1+w, c, func(z *vector.Rasterizer, ox, oy float64) {
		line := rounded(x0-ox, y0-oy, x1-ox, y1-oy, r)
		if !dashed {
			band(z, line[:len(line)-1], true, w, true)
			return
		}
		const on, off = 14.0, 9.0
		var dash []pt
		drawing, left := true, on // whether it's a dash now, and how much of it (or of the gap) is left
		flush := func() {
			if len(dash) > 1 {
				band(z, dash, false, w, false)
				for _, p := range dash[1 : len(dash)-1] { // round joins inside a dash; its ends butt
					disc(z, p, w/2)
				}
			}
			dash = nil
		}
		for i := 0; i+1 < len(line); i++ {
			a, b := line[i], line[i+1]
			l := math.Hypot(b.x-a.x, b.y-a.y)
			at := 0.0
			for at < l {
				step := math.Min(left, l-at)
				from := pt{a.x + (b.x-a.x)*at/l, a.y + (b.y-a.y)*at/l}
				to := pt{a.x + (b.x-a.x)*(at+step)/l, a.y + (b.y-a.y)*(at+step)/l}
				if drawing {
					if len(dash) == 0 {
						dash = append(dash, from)
					}
					dash = append(dash, to)
				}
				at += step
				left -= step
				if left <= 1e-9 {
					if drawing {
						flush()
						left = off
					} else {
						left = on
					}
					drawing = !drawing
				}
			}
		}
		flush()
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
	scale := size / 56
	top := y + (size-54*scale)/2
	for _, turn := range []float64{135, 225, 315, 45} {
		sin, cos := math.Sincos(turn * math.Pi / 180)
		c, shift := petals, -2.4
		if turn == 45 || turn == 315 {
			shift = 2.4
		}
		if turn == 45 {
			c = gold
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
