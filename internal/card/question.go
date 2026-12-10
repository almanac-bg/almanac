package card

import (
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"math"
	"strings"

	"golang.org/x/image/vector"
)

// A shared link is a question (the owner, 2026-12-09, v7): its card is that question, on the stage by night as the
// Арена's look has it (web/DESIGN.md, „The stage“), with a gold light from the upper left. At its left the question's
// dial: ten segments, as many in the chapter's colour as people in ten know it, the chapter's glyph on paper in its
// middle; at its right the mark and „АЛМАНАХ · 6 декември“, „Само 41 % знаят“ big in gold, the question on paper, and
// „✓ Мария го знаеше. А ти?“. Never its answer, nor its options. Under the dial, almanac.bg.

// Question is what a shared question's card shows (play.Share, play.Asked).
type Question struct {
	// Date is the day in words („6 декември“), National the day's name, a national day's or a name day's (bank.DayName).
	Date     string
	National string
	// Chapter is the question's chapter, Text what it asks.
	Chapter string
	Text    string
	// Known is how many in a hundred of the day's players know it (play.Asked.Known): -1 for too few to say, and
	// then the card says no number, and its dial has none of its segments lit.
	Known int
	// Name is whoever shared it, by first name: "" for „Някой“.
	Name string
}

// KnownWords is how a card and the link's page say how many know a question: „Само 41 % знаят“ under half, „81 %
// знаят“ from half; "" for too few to say (Known −1). The number and its sign never part (a no-break space).
func KnownWords(known int) string {
	switch {
	case known < 0:
		return ""
	case known < 50:
		return fmt.Sprintf("Само %d\u00a0%% знаят", known)
	}
	return fmt.Sprintf("%d\u00a0%% знаят", known)
}

// DareWords is the line under the question: „Мария го знаеше. А ти?“, „Някой“ for no name.
func DareWords(name string) string {
	if name == "" {
		name = "Някой"
	}
	return name + " го знаеше. А\u00a0ти?"
}

// The stage's colours by night (app.css, :root[data-heat="h4"]).
var (
	night   = color.RGBA{0x0c, 0x0c, 0x0f, 0xff}
	paper   = color.RGBA{0xfb, 0xf7, 0xee, 0xff}
	onPaper = color.RGBA{0x17, 0x14, 0x1f, 0xff} // paper's ink
	lime    = color.RGBA{0xc6, 0xff, 0x3d, 0xff}
	lamp    = color.RGBA{0xff, 0xc4, 0x00, 0xff} // the stage's gold
	white   = color.RGBA{0xff, 0xff, 0xff, 0xff}
)

// The dial's place: its middle and its outer and inner radii.
const (
	dialX, dialY = 236.0, 300.0
	dialOut      = 172.0
	dialIn       = dialOut * 0.66
	body         = 456.0 // where the words begin
	bodyEnd      = Width - 64.0
)

// DrawQuestion draws a shared question's card as a PNG.
func DrawQuestion(q Question) ([]byte, error) {
	all, err := fonts()
	if err != nil {
		return nil, err
	}
	p := &picture{img: image.NewRGBA(image.Rect(0, 0, Width, Height)), fonts: all}
	stage(p.img)
	if err := knowDial(p.img, q.Chapter, q.Known); err != nil {
		return nil, err
	}
	address := p.face("sofia-sans-800", 28)
	p.write(address, alpha(white, 0.7), dialX-p.measure(address, Address, 0)/2, 560, Address, 0)

	width := bodyEnd - body
	// The head: the mark and the name with the day, small, spaced.
	head := strings.ToUpper(Name + " · " + q.Date)
	if q.National != "" {
		head += " · " + strings.ToUpper(q.National)
	}
	hs := 28.0
	for hs > 16 && p.measure(p.face("sofia-sans-900", hs), head, 2.5)+52 > width {
		hs--
	}
	headFace := p.face("sofia-sans-900", hs)
	// How many know it, big in gold, as wide as the words have room for at most.
	few := strings.ToUpper(KnownWords(q.Known))
	fs := 112.0
	if few != "" {
		if w := p.measure(p.face("sofia-sans-extra-condensed-900", fs), few, 0); w > width {
			fs *= width / w
		}
	}
	// The question on paper: as big as lets it fit in five lines at most.
	const pad = 26.0
	qs, lines := questionLines(p, q.Text, width-2*pad)
	lh := qs * 1.2
	boxH := float64(len(lines))*lh + 2*pad - (lh - qs) // the last line's leading isn't the box's
	meFace := p.face("sofia-sans-800", 34)

	// Set in the middle of the card's height, the blocks one under another.
	headH, fewH, meH, gap := hs*0.72, 0.0, 36.0, 26.0
	if few != "" {
		fewH = fs * 0.72
	}
	total := headH + gap + boxH + gap + meH
	if few != "" {
		total += fewH + gap
	}
	y := math.Max(48, (Height-total)/2)
	rosette(p.img, body, y+headH/2-20, 40, white)
	p.write(headFace, white, body+52, y+headH, head, 2.5)
	y += headH + gap
	if few != "" {
		p.write(p.face("sofia-sans-extra-condensed-900", fs), lamp, body-4, y+fewH, few, 0)
		y += fewH + gap
	}
	box(p.img, body, y+6, bodyEnd, y+boxH+6, 6, color.RGBA{0, 0, 0, 0xff})
	box(p.img, body, y, bodyEnd, y+boxH, 6, paper)
	qf := p.face("sofia-sans-800", qs)
	for i, l := range lines {
		p.write(qf, onPaper, body+pad, y+pad+qs*0.8+float64(i)*lh, l, 0)
	}
	y += boxH + gap
	// ✓ on lime, then whose it was.
	tick(p.img, body, y, 36)
	p.write(meFace, white, body+50, y+30, DareWords(q.Name), 0)
	return p.png()
}

// stage fills the card with the stage by night and its gold light from the upper left (the prototype's
// radial-gradient(60% 70% at 15% 0%, gold at 26%, gone at 70%)).
func stage(img *image.RGBA) {
	const cx, cy, rx, ry = Width * 0.15, 0.0, Width * 0.6, Height * 0.7
	for y := range Height {
		for x := range Width {
			dx, dy := (float64(x)-cx)/rx, (float64(y)-cy)/ry
			t := math.Hypot(dx, dy) / 0.7
			a := 0.0
			if t < 1 {
				a = 0.26 * (1 - t)
			}
			m := func(bg, fg uint8) uint8 { return uint8(math.Round(float64(bg)*(1-a) + float64(fg)*a)) }
			img.SetRGBA(x, y, color.RGBA{m(night.R, lamp.R), m(night.G, lamp.G), m(night.B, lamp.B), 0xff})
		}
	}
}

// knowDial draws the question's dial: ten segments clockwise from the top, as many of them in the chapter's colour
// as people in ten know it (none for -1), the rest faint; in its middle the chapter's glyph on a disc of paper.
func knowDial(img *image.RGBA, chapter string, known int) error {
	tone, ok := vivid[chapter]
	if !ok {
		tone = vivid["mix"]
	}
	lit := 0
	if known >= 0 {
		lit = int(math.Round(float64(known) / 10))
	}
	const gap = 0.035
	for i := range 10 {
		a0 := float64(i)/10*2*math.Pi + gap
		a1 := float64(i+1)/10*2*math.Pi - gap
		c := alpha(white, 0.18)
		if i < lit {
			c = tone
		}
		shape(img, dialX-dialOut, dialY-dialOut, dialX+dialOut, dialY+dialOut, c,
			func(z *vector.Rasterizer, ox, oy float64) {
				at := func(r, a float64) (float32, float32) {
					return float32(dialX + r*math.Sin(a) - ox), float32(dialY - r*math.Cos(a) - oy)
				}
				const steps = 24
				z.MoveTo(at(dialOut, a0))
				for s := 1; s <= steps; s++ {
					z.LineTo(at(dialOut, a0+(a1-a0)*float64(s)/steps))
				}
				for s := steps; s >= 0; s-- {
					z.LineTo(at(dialIn, a0+(a1-a0)*float64(s)/steps))
				}
				z.ClosePath()
			})
	}
	mid := dialOut * 0.484
	shape(img, dialX-mid, dialY-mid, dialX+mid, dialY+mid, paper, func(z *vector.Rasterizer, ox, oy float64) {
		const steps = 96
		for s := 0; s <= steps; s++ {
			sin, cos := math.Sincos(2 * math.Pi * float64(s) / steps)
			x, y := float32(dialX+mid*cos-ox), float32(dialY+mid*sin-oy)
			if s == 0 {
				z.MoveTo(x, y)
			} else {
				z.LineTo(x, y)
			}
		}
		z.ClosePath()
	})
	g := mid * 1.5
	return glyph(img, chapter, tone, dialX-g/2, dialY-g/2, g, 1)
}

// tick draws ✓ in ink on a lime tile, size across, at (x, y): right, as the game marks it.
func tick(dst draw.Image, x, y, size float64) {
	box(dst, x, y, x+size, y+size, size*0.18, lime)
	shape(dst, x, y, x+size, y+size, onPaper, func(z *vector.Rasterizer, ox, oy float64) {
		at := func(px, py float64) pt { return pt{x + px*size - ox, y + py*size - oy} }
		band(z, []pt{at(0.24, 0.52), at(0.42, 0.7), at(0.76, 0.3)}, false, size*0.13, true)
	})
}

// questionLines are a question's words on the card's paper (`width` wide): as big as lets them fit in five lines
// (44 down to 24), at most five, the fifth cut a word short with „…“ past that (longer than any the bank keeps).
func questionLines(p *picture, text string, width float64) (float64, []string) {
	qs, lines := 44.0, []string(nil)
	for ; qs >= 24; qs -= 2 {
		lines = wrap(p, p.face("sofia-sans-800", qs), text, width)
		if len(lines) <= 5 && float64(len(lines))*qs*1.2 <= 236 {
			return qs, lines
		}
	}
	qs = 24
	lines = wrap(p, p.face("sofia-sans-800", qs), text, width)
	if len(lines) > 5 {
		last := lines[4]
		if i := strings.LastIndexByte(last, ' '); i > 0 {
			last = last[:i]
		}
		lines = append(lines[:4], strings.TrimRight(last, ",.;:—–-")+"…")
	}
	return qs, lines
}
