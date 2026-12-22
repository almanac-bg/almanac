package card

import (
	"image/color"
	"image/draw"

	"golang.org/x/image/vector"
)

// The wordmark on a 732 × 100 grid. Its last Х is also the game's icon.
// TestIconsSVG writes the same outlines into the client's SVGs.
const (
	letterA = "M0 100L32 0H67L99 100H70L65 81H34L29 100ZM40 59H59L49.5 24Z"
	petal   = "M0 0H21Q34 0 40 14L47 46H36Q24 46 16 31Z"
)

var letters = []struct {
	x int
	d string
}{
	{0, letterA},
	{104, "M0 100L32 0H67L99 100H69L49.5 26L30 100Z"},
	{214, "M0 100V0H30L51 41L72 0H102V100H75V45L56 80H45L27 45V100Z"},
	{324, letterA},
	{432, "M0 0H28V38H61V0H89V100H61V62H28V100H0Z"},
	{529, letterA},
}

// outlineOf reads the fixed artwork once, using the same SVG paths as chapter glyphs.
func outlineOf(d string, m matrix) [][]pt {
	lines, _, err := flatten(d, m)
	if err != nil {
		panic(err)
	}
	return lines
}

var letterLines = func() [][]pt {
	var all [][]pt
	for _, l := range letters {
		all = append(all, outlineOf(l.d, matrix{1, 0, 0, 1, float64(l.x), 0})...)
	}
	return all
}()

var leafLines = outlineOf(petal, identity)

func fillLines(dst draw.Image, x, y, w, h float64, c color.Color, lines [][]pt, m matrix) {
	shape(dst, x, y, x+w, y+h, c, func(z *vector.Rasterizer, ox, oy float64) {
		place := func(p pt) (float32, float32) {
			q := m.apply(p)
			return float32(x + q.x - ox), float32(y + q.y - oy)
		}
		for _, l := range lines {
			z.MoveTo(place(l[0]))
			for _, p := range l[1:] {
				z.LineTo(place(p))
			}
			z.ClosePath()
		}
	})
}

func wordmark(dst draw.Image, x, y, width float64) { wordmarkIn(dst, x, y, width, light, gold) }

// wordmarkIn is the wordmark in a colour, its rosette's one petal in another.
func wordmarkIn(dst draw.Image, x, y, width float64, c, first color.Color) {
	k := width / 732
	fillLines(dst, x, y, 632*k, 100*k, c, letterLines, matrix{k, 0, 0, k, 0, 0})
	rosette(dst, x+632*k, y, 100*k, c, first)
}

func rosette(dst draw.Image, x, y, size float64, petals, first color.Color) {
	k := size / 100
	for i := range 4 {
		m := matrix{k, 0, 0, k, 0, 0}
		if i&1 != 0 {
			m[0], m[4] = -k, size
		}
		if i&2 != 0 {
			m[3], m[5] = -k, size
		}
		c := petals
		if i == 0 {
			c = first
		}
		fillLines(dst, x, y, size, size, c, leafLines, m)
	}
}
