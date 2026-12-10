package card

import (
	"image"
	"image/color"
	"image/draw"
	"math"

	"golang.org/x/image/font"
	"golang.org/x/image/math/fixed"
	"golang.org/x/image/vector"
)

// The stage's pieces as the pictures draw them (web/DESIGN.md, „The stage“; the v7 mockup's v5.css): its grounds, the
// display face slanted as a browser slants it, the issue's dial and its pencil.

// The stage's colours (app.css, :root[data-heat]; the mockup's v5.css).
var (
	night   = color.RGBA{0x0c, 0x0c, 0x0f, 0xff} // the tenth's black, the shared pictures' ground
	blue    = color.RGBA{0x23, 0x40, 0xe6, 0xff} // Днес's stage
	deepBlu = color.RGBA{0x0f, 0x1f, 0x8a, 0xff} // its deep, under a slab and a heading
	paper   = color.RGBA{0xfb, 0xf7, 0xee, 0xff}
	onPaper = color.RGBA{0x17, 0x14, 0x1f, 0xff} // paper's ink
	lime    = color.RGBA{0xc6, 0xff, 0x3d, 0xff}
	lamp    = color.RGBA{0xff, 0xc4, 0x00, 0xff} // the stage's gold
	white   = color.RGBA{0xff, 0xff, 0xff, 0xff}
	black   = color.RGBA{0, 0, 0, 0xff}
	// The pencil's hatch: its paper and its strokes (the mockup's pattern #pen).
	pencilPaper  = color.RGBA{0xd9, 0xd4, 0xca, 0xff}
	pencilStroke = color.RGBA{0xbd, 0xb6, 0xaa, 0xff}
)

// The heats of the issue's climb, as the dial has them (app.css, .seg.h1–.seg.h4): three blue, three pink, three
// fire, the tenth black.
var heats = map[string]color.RGBA{
	"h1": {0x6f, 0x8b, 0xff, 0xff},
	"h2": {0xff, 0x3d, 0x9a, 0xff},
	"h3": {0xff, 0x7a, 0x2e, 0xff},
	"h4": night,
}

// heatOf is the heat of the issue's question n of total (web/src/lib/heat.ts, heatOf).
func heatOf(n, total int) string {
	if n >= total-1 {
		return "h4"
	}
	switch step := n * 9 / max(total-1, 1) / 3; {
	case step >= 2:
		return "h3"
	case step == 1:
		return "h2"
	}
	return "h1"
}

// slant is how far across a letter of the display face leans for each of its height: a browser slants a face
// without an italic of its own by a quarter (14°), and the game's display face has none.
const slant = 0.25

// italic sets s as write does, slanted as the browser slants the display face (about its baseline), and says where
// its baseline ended.
func (p *picture) italic(face font.Face, c color.RGBA, x, y float64, s string, track float64) float64 {
	m := face.Metrics()
	asc, desc := float64(m.Ascent)/64, float64(m.Descent)/64
	w := p.measure(face, s, track)
	left := math.Ceil(desc*slant) + 4 // room for what leans left under the baseline
	ox, oy := math.Floor(x)-left, math.Floor(y-asc)-4
	mask := image.NewAlpha(image.Rect(0, 0, int(w+left+asc*slant)+12, int(asc+desc)+10))
	dot := fixed.Point26_6{X: fixed.Int26_6(math.Round((x - ox) * 64)), Y: fixed.Int26_6(math.Round((y - oy) * 64))}
	prev := rune(-1)
	for _, r := range s {
		if prev >= 0 {
			dot.X += face.Kern(prev, r)
		}
		dr, gm, gp, advance, ok := face.Glyph(dot, r)
		if ok {
			draw.DrawMask(mask, dr, image.Opaque, image.Point{}, gm, gp, draw.Over)
		}
		dot.X += advance + fixed.Int26_6(math.Round(track*64))
		prev = r
	}
	base := y - oy
	b := mask.Bounds()
	for row := range b.Dy() {
		shift := slant * (base - (float64(row) + 0.5))
		for col := -int(math.Ceil(math.Abs(shift))) - 1; col < b.Dx()+int(math.Abs(shift))+1; col++ {
			src := float64(col) - shift
			i := int(math.Floor(src))
			f := src - float64(i)
			a := (1-f)*float64(mask.AlphaAt(i, row).A) + f*float64(mask.AlphaAt(i+1, row).A)
			if a > 0 {
				blend(p.img, int(ox)+col, int(oy)+row, c, a/255)
			}
		}
	}
	return x + w
}

// blend lays c over the pixel at (x, y) at opacity a.
func blend(img *image.RGBA, x, y int, c color.RGBA, a float64) {
	if !(image.Point{x, y}.In(img.Rect)) {
		return
	}
	i := img.PixOffset(x, y)
	px := img.Pix[i : i+4 : i+4]
	m := func(bg, fg uint8) uint8 { return uint8(math.Round(float64(bg)*(1-a) + float64(fg)*a)) }
	px[0], px[1], px[2], px[3] = m(px[0], c.R), m(px[1], c.G), m(px[2], c.B), m(px[3], 0xff)
}

// fill paints a path traced within (x0, y0)–(x1, y1) (as shape does) with a colour a pixel (`at`), at opacity a: the
// pencil's hatch, a gradient.
func fill(dst *image.RGBA, x0, y0, x1, y1 float64, a float64, at func(x, y int) color.RGBA,
	trace func(z *vector.Rasterizer, x, y float64)) {
	r := image.Rect(int(math.Floor(x0)), int(math.Floor(y0)), int(math.Ceil(x1)), int(math.Ceil(y1)))
	z := vector.NewRasterizer(r.Dx(), r.Dy())
	trace(z, float64(r.Min.X), float64(r.Min.Y))
	mask := image.NewAlpha(image.Rect(0, 0, r.Dx(), r.Dy()))
	z.Draw(mask, mask.Bounds(), image.Opaque, image.Point{})
	for y := range r.Dy() {
		for x := range r.Dx() {
			if m := mask.AlphaAt(x, y).A; m > 0 {
				blend(dst, r.Min.X+x, r.Min.Y+y, at(r.Min.X+x, r.Min.Y+y), a*float64(m)/255)
			}
		}
	}
}

// ground fills the picture with a stage colour and its light: `glow` from above, as the stage's body::before has it.
func ground(img *image.RGBA, bg color.RGBA, glow func(x, y float64) (color.RGBA, float64)) {
	for y := range Height {
		for x := range Width {
			c := bg
			if g, a := glow(float64(x), float64(y)); a > 0 {
				c = mix(g, c, a)
			}
			img.SetRGBA(x, y, c)
		}
	}
}

// radial is how much of a radial gradient (its middle at cx, cy, its radii rx, ry, gone at `end` of them) is at
// (x, y), from `from` at its middle.
func radial(x, y, cx, cy, rx, ry, from, end float64) float64 {
	t := math.Hypot((x-cx)/rx, (y-cy)/ry) / end
	if t >= 1 {
		return 0
	}
	return from * (1 - t)
}

// nightGround is the shared pictures' ground: the stage by night with a gold light from the upper left (the mockup's
// share card: radial-gradient(60% 70% at 15% 0%, rgba(255, 196, 0, 0.26), transparent 70%)).
func nightGround(img *image.RGBA) {
	ground(img, night, func(x, y float64) (color.RGBA, float64) {
		return lamp, radial(x, y, Width*0.15, 0, Width*0.6, Height*0.7, 0.26, 0.7)
	})
}

// blueGround is Днес's stage: its blue, the white light from above (radial-gradient(70% 50% at 50% -10%, white at
// 24 %, gone at 70%)), the dark of its foot (to black at 22 % from half-way down) and its three beams.
func blueGround(img *image.RGBA) {
	beams := []struct{ x, turn float64 }{{0.18, -0.16}, {0.5, 0.05}, {0.82, 0.2}}
	ground(img, blue, func(x, y float64) (color.RGBA, float64) {
		c := blue
		if a := radial(x, y, Width/2, -0.1*Height, 0.7*Width, 0.5*Height, 0.24, 0.7); a > 0 {
			c = mix(white, c, a)
		}
		for _, b := range beams {
			// A beam from above the top, widening as it goes down, soft at its sides, fading to nothing by 75 %.
			bx := b.x*Width + math.Tan(b.turn)*(y+0.2*Height)
			half := 0.04*Width + 0.22*(y+0.2*Height)
			d := math.Abs(x-bx) / half
			fade := 1 - (y+0.2*Height)/(1.4*Height*0.75)
			if d < 1 && fade > 0 {
				c = mix(white, c, 0.2*0.55*fade*(1-d*d))
			}
		}
		if t := y / Height; t > 0.45 {
			c = mix(black, c, 0.22*(t-0.45)/0.55)
		}
		return c, 1
	})
}

// ring is a dial's place in a picture: its middle, and how many of the picture's pixels one of the dial's 220 is.
type ring struct{ x, y, k float64 }

// segment traces the dial's segment i of `of` (from its outer edge, 100 from the middle, to its inner, 66, a little
// gap on either side: web/src/game/dial.ts), clockwise from the top.
func (d ring) segment(i, of int) func(z *vector.Rasterizer, ox, oy float64) {
	const gap = 0.035
	a0 := float64(i)/float64(of)*2*math.Pi + gap
	a1 := float64(i+1)/float64(of)*2*math.Pi - gap
	return func(z *vector.Rasterizer, ox, oy float64) {
		at := func(r, a float64) (float32, float32) {
			return float32(d.x + r*d.k*math.Sin(a) - ox), float32(d.y - r*d.k*math.Cos(a) - oy)
		}
		const steps = 32
		z.MoveTo(at(100, a0))
		for s := 1; s <= steps; s++ {
			z.LineTo(at(100, a0+(a1-a0)*float64(s)/steps))
		}
		for s := steps; s >= 0; s-- {
			z.LineTo(at(66, a0+(a1-a0)*float64(s)/steps))
		}
		z.ClosePath()
	}
}

// edge strokes segment i's edge, 2 of the dial's 220 wide (as the dial's segments are stroked in the stage's colour).
func (d ring) edge(img *image.RGBA, i, of int, c color.RGBA) {
	const gap = 0.035
	a0 := float64(i)/float64(of)*2*math.Pi + gap
	a1 := float64(i+1)/float64(of)*2*math.Pi - gap
	var line []pt
	const steps = 32
	for s := 0; s <= steps; s++ {
		a := a0 + (a1-a0)*float64(s)/steps
		line = append(line, pt{d.x + 100*d.k*math.Sin(a), d.y - 100*d.k*math.Cos(a)})
	}
	for s := steps; s >= 0; s-- {
		a := a0 + (a1-a0)*float64(s)/steps
		line = append(line, pt{d.x + 66*d.k*math.Sin(a), d.y - 66*d.k*math.Cos(a)})
	}
	r := 104 * d.k
	shape(img, d.x-r, d.y-r, d.x+r, d.y+r, c, func(z *vector.Rasterizer, ox, oy float64) {
		moved := make([]pt, len(line))
		for j, p := range line {
			moved[j] = pt{p.x - ox, p.y - oy}
		}
		band(z, moved, true, 2*d.k, true)
	})
}

// paint fills segment i of `of` in c.
func (d ring) paint(img *image.RGBA, i, of int, c color.RGBA) {
	r := 101 * d.k
	shape(img, d.x-r, d.y-r, d.x+r, d.y+r, c, d.segment(i, of))
}

// pencil fills segment i in the pencil's hatch (stripes 2 of every 6 of the dial's 220, turned 35°), at opacity a.
func (d ring) pencil(img *image.RGBA, i, of int, a float64) {
	r := 101 * d.k
	sin, cos := math.Sincos(35 * math.Pi / 180)
	left, top := d.x-110*d.k, d.y-110*d.k
	fill(img, d.x-r, d.y-r, d.x+r, d.y+r, a, func(x, y int) color.RGBA {
		ux, uy := (float64(x)+0.5-left)/d.k, (float64(y)+0.5-top)/d.k
		u := math.Mod(ux*cos+uy*sin, 6)
		if u < 0 {
			u += 6
		}
		// The stripe's edges a pixel soft.
		in := math.Min(math.Max(math.Min(u, 2-u)*d.k+0.5, 0), 1)
		return mix(pencilStroke, pencilPaper, in)
	}, d.segment(i, of))
}

// at is the middle of segment i's band (83 of the dial's 220 from its middle), where its mark goes.
func (d ring) at(i, of int) (float64, float64) {
	a := (float64(i) + 0.5) / float64(of) * 2 * math.Pi
	return d.x + 83*d.k*math.Sin(a), d.y - 83*d.k*math.Cos(a)
}

// circle fills a circle of radius r about (x, y).
func circle(img *image.RGBA, x, y, r float64, c color.RGBA) {
	shape(img, x-r, y-r, x+r, y+r, c, func(z *vector.Rasterizer, ox, oy float64) {
		disc(z, pt{x - ox, y - oy}, r)
	})
}

// check draws ✓ size across about (x, y) in c, a stroke as the game's mark is (its path M5 12.5l4.5 4.5L19 7.5 on 24).
func check(img *image.RGBA, x, y, size float64, c color.RGBA) {
	k := size / 24
	at := func(px, py float64) pt { return pt{x + (px-12)*k, y + (py-12)*k} }
	line := []pt{at(5, 12.5), at(9.5, 17), at(19, 7.5)}
	shape(img, x-size, y-size, x+size, y+size, c, func(z *vector.Rasterizer, ox, oy float64) {
		moved := make([]pt, len(line))
		for i, p := range line {
			moved[i] = pt{p.x - ox, p.y - oy}
		}
		band(z, moved, false, 3.4*k, true)
	})
}

// cross draws ✕ size across about (x, y) in c at opacity a (M6.5 6.5l11 11M17.5 6.5l-11 11 on 24).
func cross(img *image.RGBA, x, y, size float64, c color.RGBA, a float64) {
	k := size / 24
	at := func(px, py float64) pt { return pt{x + (px-12)*k, y + (py-12)*k} }
	fill(img, x-size, y-size, x+size, y+size, a, func(int, int) color.RGBA { return c },
		func(z *vector.Rasterizer, ox, oy float64) {
			for _, l := range [][]pt{{at(6.5, 6.5), at(17.5, 17.5)}, {at(17.5, 6.5), at(6.5, 17.5)}} {
				band(z, []pt{{l[0].x - ox, l[0].y - oy}, {l[1].x - ox, l[1].y - oy}}, false, 3*k, true)
			}
		})
}
