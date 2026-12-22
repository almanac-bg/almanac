// Package card draws an anonymous result for link previews and vertical stories.
// Both show the same score, issue and chapter tiles, never a name or an answer.
// It draws a player's statistics too, one thing to a card (stat.go), with their name if they ask for it.
// The type is Sofia Sans (fonts/OFL.txt), the chapter glyphs the client's (glyph.go).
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
	"sync"

	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
	"golang.org/x/image/vector"
)

// Width and Height are the card's size: what link previews take for a large picture.
const (
	Width       = 1200
	Height      = 630
	StoryWidth  = 1080
	StoryHeight = 1920
)

// Card is what a shared day's card shows.
type Card struct {
	// Issue is the day's issue, Date its day in words („21 ноември“), and National the name of the national day it is
	// (bank.NationalName), if it is one.
	Issue    int
	Date     string
	National string
	// Chapters are the issue's ten chapters in the order they're asked (play.Game.IssueChapters).
	Chapters []string
	// Shape is how each of the issue's ten went, in its order (play.Share.Shape): '1' right, '2' близо, '3' one that
	// counts for nobody, anything else wrong.
	Shape string
	// Points is the day's score (play.Share.Points).
	Points int
	// Story selects the vertical layout instead of the link preview.
	Story bool
}

// The day's colours.
var (
	ink  = hex(0x16132b)
	gold = hex(0xffc21a)
	surf = color.RGBA{0xff, 0xff, 0xff, 0xff}
)

// vivid and deep are the chapters' colours (app.css's --t- and --d-; card_test.go holds them equal).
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

// The cover never depends on a day's result. Serve the finished illustration as is.
//
//go:embed site.png
var Site []byte

const (
	Address  = "almanac.bg"
	question = "Колко ще събереш ти?"
	perfect  = "Ще направиш ли и ти 10 от 10?"
)

type picture struct {
	img   *image.RGBA
	fonts map[string]*opentype.Font
}

// Draw draws a shared day's card as a PNG.
func Draw(c Card) ([]byte, error) {
	all, err := fonts()
	if err != nil {
		return nil, err
	}
	w, h := Width, Height
	if c.Story {
		w, h = StoryWidth, StoryHeight
	}
	p := &picture{img: image.NewRGBA(image.Rect(0, 0, w, h)), fonts: all}
	draw.Draw(p.img, p.img.Bounds(), image.NewUniform(ink), image.Point{}, draw.Src)
	head := fmt.Sprintf("Брой %d  ·  %s", c.Issue, c.Date)
	unit, call := "точки", question
	if c.Points == 1 {
		unit = "точка"
	}
	if c.Points == 1000 {
		call = perfect
	}
	if c.Story {
		// Leave room above and below for the story viewer's controls.
		wordmark(p.img, 321, 244, 438)
		if c.National != "" {
			p.label(head, bold, 59, light, 540, 392, 940, .5, 0)
			p.label(c.National, bold, 46, light, 540, 450, 940, .5, 0)
		} else {
			p.label(head, bold, 59, light, 540, 437, 940, .5, 0)
		}
		p.label(fmt.Sprint(c.Points), number, 539, gold, 540, 833, 920, .5, -12)
		p.label(unit, heavy, 99, light, 540, 927, 930, .5, -2)
		p.label(call, heavy, 80, light, 540, 1490, 930, .5, -1.6)
		p.label(Address, heavy, 66, gold, 540, 1601, 930, .5, -1.2)
		err = p.tiles(c.Chapters, c.Shape, 127, 1019, 146, 24)
	} else {
		wordmark(p.img, 60, 52, 322)
		for _, y := range []int{138, 495} {
			draw.Draw(p.img, image.Rect(60, y, 1140, y+2), image.NewUniform(hex(0x514c64)), image.Point{}, draw.Src)
		}
		if c.National != "" {
			p.label(head, bold, 41, light, 1140, 65, 700, 1, 0)
			p.label(c.National, bold, 36, light, 1140, 110, 700, 1, 0)
		} else {
			p.label(head, bold, 42, light, 1140, 93, 700, 1, 0)
		}
		p.label(fmt.Sprint(c.Points), number, 296, gold, 52, 377, 423, 0, -3)
		p.label(unit, heavy, 76, light, 62, 454, 423, 0, -1.5)
		p.label(call, heavy, 51, light, 60, 578, 790, 0, -.6)
		p.label(Address, heavy, 46, gold, 1140, 578, 260, 1, -.8)
		err = p.tiles(c.Chapters, c.Shape, 516, 195, 112, 16)
	}
	if err != nil {
		return nil, err
	}
	return p.png()
}

// label fits a single line to its column. Anchor 0 starts at x, .5 centres on x and 1 ends at x.
func (p *picture) label(text, name string, size float64, c color.Color, x, y, width, anchor, track float64) {
	face := p.face(name, size)
	w := p.measure(face, text, track)
	if w > width {
		scale := width / w
		face = p.face(name, size*scale)
		track *= scale
		w = p.measure(face, text, track)
	}
	p.write(face, c, x-anchor*w, y, text, track)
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

// tiles draws two rows of five. A miss shows the dark ground through a dashed edge.
func (p *picture) tiles(chapters []string, shape string, x0, y0, size, gap float64) error {
	r := size * 0.24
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
		switch {
		case right:
			box(p.img, x, y, x+size, y+size, r, tone)
			// The glyph on a white tile of its own, rounded as the client's (app.css, .tile-pic: 74%, 28% corners).
			in := size * 0.37
			box(p.img, x+size/2-in, y+size/2-in, x+size/2+in, y+size/2+in, 2*in*0.28, surf)
		case near:
			box(p.img, x, y, x+size, y+size, r, surf)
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
			// Lighten the dashed edge against the ink. A void tile has no chapter.
			c := mix(tone, surf, .73)
			if near {
				c = edge
			}
			if void {
				c = hex(0x88869c)
			}
			outline(p.img, x+3, y+3, x+size-3, y+size-3, r-3, 6, c, !near)
		}
		if void {
			continue
		}
		g := size * 0.6
		if right {
			g = size * 0.64
		} else if near {
			// As on the client (picture.ts, tileSticker), a white edge parts the picture from its own colour.
			g = size * 0.68
			if err := cutOut(p.img, chapter, x+(size-g)/2, y+(size-g)/2, g); err != nil {
				return err
			}
		}
		if err := glyph(p.img, chapter, tone, x+(size-g)/2, y+(size-g)/2, g, !right && !near); err != nil {
			return err
		}
	}
	return nil
}

// write sets s in face from x on the baseline y, with track more between the letters.
func (p *picture) write(face font.Face, c color.Color, x, y float64, s string, track float64) {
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
