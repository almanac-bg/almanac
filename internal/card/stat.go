package card

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"math"
	"strings"
	"sync"
	"time"

	"golang.org/x/image/font"
	"golang.org/x/image/vector"
)

// A player's statistics as pictures to share (server/statistics.go): one thing each, large. The knowledge rose, the
// animal they play like, a fact few knew (its topic and its share, never the answer), the points beside everyone's,
// and the issues they played. A square for a post, a portrait for a story. Whose it is shows only if they say so.

// SquareSide is a square card's side.
const SquareSide = 1080

// StatKinds are the cards there are.
var StatKinds = []string{"rose", "animal", "rare", "points", "days"}

// Stat is what a statistics card shows: Kind, and that kind's own.
type Stat struct {
	Kind  string
	Story bool
	// Period is what it's of, in words („2027“, „юни 2027“, „от началото“).
	Period string
	// Name and Avatar are whose it is: none shown without a name.
	Name, Avatar string

	// Petals are the rose's, clockwise from the top, and Right of Asked its middle.
	Petals       []Petal
	Right, Asked int
	// Animal is a shape, Like its name after „като“, and Says what makes them it.
	Animal, Like, Says string
	// Chapter and Topic are the rare fact's, Knew how many of a hundred knew it (0: under 1%), and Issue where it was asked.
	Chapter, Topic string
	Knew, Issue    int
	// Ahead is how many of a hundred players they're ahead of, and Mine and All the points on average.
	Ahead, Mine, All int
	// Days are the issues finished with their points (YYYY-MM-DD, the first first), Possible how many came out, and
	// From and To the days it's of.
	Days     []StatDay
	Possible int
	From, To string
}

// Petal is a topic's share in the rose: how many of how many (none asked: an empty petal).
type Petal struct {
	Chapter      string
	Right, Asked int
}

// StatDay is an issue finished, its points, and everyone's on average when the issue compares.
type StatDay struct {
	Day    string
	Issue  int
	Points int
	All    *int
}

//go:embed animals.json
var animalsJSON []byte

// beast is an animal's portrait: its tile's colour, its layers and its inks.
type beast struct {
	tone   color.RGBA
	inks   map[string]color.Color
	layers []layer
}

var beasts = sync.OnceValues(func() (map[string]beast, error) {
	var raw map[string]struct {
		Tone string            `json:"tone"`
		Inks map[string]string `json:"inks"`
		Art  string            `json:"art"`
	}
	if err := json.Unmarshal(animalsJSON, &raw); err != nil {
		return nil, err
	}
	out := map[string]beast{}
	rgb := func(s string) (color.RGBA, error) {
		var v uint32
		_, err := fmt.Sscanf(s, "#%06x", &v)
		return hex(v), err
	}
	for id, a := range raw {
		b := beast{}
		var err error
		if b.tone, err = rgb(a.Tone); err != nil {
			return nil, fmt.Errorf("card: %s: %w", id, err)
		}
		b.inks = inks(b.tone, false)
		for k, v := range a.Inks {
			c, err := rgb(v)
			if err != nil {
				return nil, fmt.Errorf("card: %s: %w", id, err)
			}
			b.inks[k], b.inks["l"+k[1:]] = c, c
		}
		// An animal without accents of its own takes the inks beside them (app.css, .ka and .kb).
		for k, as := range map[string]string{"ka": "k3", "kb": "k4"} {
			if b.inks[k] == nil {
				b.inks[k] = b.inks[as]
			}
		}
		if b.layers, err = readArt(a.Art, b.inks); err != nil {
			return nil, fmt.Errorf("card: %s: %w", id, err)
		}
		out[id] = b
	}
	return out, nil
})

const (
	bold   = "sofia-sans-800"
	heavy  = "sofia-sans-900"
	number = "sofia-sans-extra-condensed-900"
)

// sheet is a card being drawn: its picture, and the colours it's set in on its ground.
type sheet struct {
	*picture
	w, h          float64
	text, quiet   color.RGBA // the words, and those beside them
	pill, on      color.RGBA // a marked word's ground, and the word on it
	track, accent color.RGBA // a chart's empty part, and its full one
	story         bool
	dry           bool // measuring only: headline and paragraph draw nothing
}

// tall is how much height something set by s takes, from a y to the one it ends at, drawing none of it.
func (s *sheet) tall(set func() float64) float64 {
	s.dry = true
	defer func() { s.dry = false }()
	return set()
}

// onDark and onLight set the colours on an ink ground, and on a vivid one.
func (s *sheet) onDark(pill color.RGBA) {
	s.text, s.quiet, s.pill, s.on = light, hex(0xb9b5d3), pill, ink
	s.track, s.accent = hex(0x332f4c), pill
}

func (s *sheet) onLight(ground color.RGBA) {
	s.text, s.quiet, s.pill, s.on = ink, mix(ink, ground, 0.78), ink, surf
	if contrast(s.quiet, ground) < 4.5 {
		s.quiet = ink
	}
	s.track, s.accent = mix(ink, ground, 0.16), ink
}

// DrawStat draws a statistics card as a PNG.
func DrawStat(c Stat) ([]byte, error) {
	all, err := fonts()
	if err != nil {
		return nil, err
	}
	s := &sheet{w: SquareSide, h: SquareSide, story: c.Story}
	if c.Story {
		s.w, s.h = StoryWidth, StoryHeight
	}
	s.picture = &picture{img: image.NewRGBA(image.Rect(0, 0, int(s.w), int(s.h))), fonts: all}
	ground := ink
	s.onDark(gold)
	switch c.Kind {
	case "animal":
		zoo, err := beasts()
		if err != nil {
			return nil, err
		}
		b, ok := zoo[c.Animal]
		if !ok {
			return nil, fmt.Errorf("card: no animal %q", c.Animal)
		}
		// The owl and wolf are on dark grounds. The words follow the ground.
		if ground = b.tone; contrast(ink, ground) >= 4.5 {
			s.onLight(ground)
		} else {
			s.onDark(gold)
			s.quiet = light
		}
	case "rare":
		ground = vivid[c.Chapter]
		if ground.A == 0 {
			ground = vivid["mix"]
		}
		s.onLight(ground)
	case "points":
		s.onDark(vivid["science"])
	case "days":
		s.onDark(vivid["nature"])
	}
	draw.Draw(s.img, s.img.Bounds(), image.NewUniform(ground), image.Point{}, draw.Src)

	// The mark and what it's of at the top; whose it is and the address at the foot. A story leaves room above and
	// below for its viewer's controls.
	top, foot := 64.0, s.h-64
	if s.story {
		top, foot = 236, s.h-250
	}
	mark := 330.0
	petal := gold
	if s.text == ink {
		petal = surf
	}
	wordmarkIn(s.img, 72, top, mark, s.text, petal)
	s.label(c.Period, bold, 40, s.quiet, s.w-72, top+mark*100/732-3, 460, 1, 0)
	s.foot(c, foot)
	box := image.Rect(72, int(top)+110, int(s.w)-72, int(foot)-126)
	switch c.Kind {
	case "rose":
		err = s.rose(c, box)
	case "animal":
		err = s.beastCard(c, box)
	case "rare":
		err = s.rare(c, box)
	case "points":
		s.points(c, box)
	case "days":
		s.days(c, box)
	default:
		err = fmt.Errorf("card: no statistics card %q", c.Kind)
	}
	if err != nil {
		return nil, err
	}
	return s.png()
}

// foot is what a stranger is told: „А ти?“, after whose it is (their animal and their name) if that's shown, and what
// the game is and where.
func (s *sheet) foot(c Stat, y float64) {
	const face = 84.0
	name := strings.TrimSpace(c.Name)
	ask := "А ти?"
	if c.Kind == "rose" {
		ask = "Ето какво знам. А ти?"
	}
	if !CanSign(name) {
		s.label(ask, heavy, 50, s.text, 72, y-8, 520, 0, -.6)
	} else {
		x := 72.0
		if zoo, err := beasts(); err == nil {
			if b, ok := zoo[c.Avatar]; ok {
				portrait(s.img, b, x, y-face, face)
				x += face + 22
			}
		}
		s.label(name, heavy, 42, s.text, x, y-46, 640-x, 0, -.4)
		s.label(ask, bold, 34, s.quiet, x, y-4, 640-x, 0, 0)
	}
	s.label("Десет въпроса на ден", bold, 32, s.quiet, s.w-72, y-56, 340, 1, 0)
	s.label(Address, heavy, 48, s.text, s.w-72, y-8, 340, 1, -.8)
}

// CanSign says whether the share card can show the requested name. A missing letter would appear as a box.
func CanSign(name string) bool {
	all, err := fonts()
	if err != nil || strings.TrimSpace(name) == "" {
		return false
	}
	for _, r := range name {
		if i, err := all[heavy].GlyphIndex(nil, r); err != nil || i == 0 {
			return false
		}
	}
	return true
}

// span is some words of a headline, marked or not.
type span struct {
	words string
	hl    bool
}

// headline sets words large from the left at (x, y: the top of the first line), the marked on a pill, as large as
// `size` allows in at most `rows` lines; and says where it ended.
func (s *sheet) headline(spans []span, size, x, y, width float64, rows int) float64 {
	type word struct {
		text string
		hl   bool
		w    float64
	}
	var lines [][]word
	var face font.Face
	var space float64
	pad := func() float64 { return size * 0.2 }
	for ; size > 20; size *= 0.95 {
		face = s.face(heavy, size)
		space = s.measure(face, "а а", 0) - s.measure(face, "аа", 0)
		lines = [][]word{nil}
		at, fits := 0.0, true
		for _, sp := range spans {
			words := strings.Split(sp.words, " ") // a non-breaking space holds
			if sp.hl {                            // a pill never breaks
				words = []string{sp.words}
			}
			for _, t := range words {
				w := word{t, sp.hl, s.measure(face, t, -size*.012)}
				room := w.w
				if w.hl {
					room += 2 * pad()
				}
				stop := !w.hl && (t == "." || t == ",")
				fits = fits && room <= width
				last := len(lines) - 1
				if stop {
					// Keep a stop on the same line as the preceding pill, even at the right edge.
					fits = fits && at+room <= width
				} else if at > 0 && at+space+room > width {
					lines, last, at = append(lines, nil), last+1, 0
				}
				if at > 0 && !stop {
					at += space
				}
				lines[last] = append(lines[last], w)
				at += room
			}
		}
		if fits && len(lines) <= rows {
			break
		}
	}
	leading := size * 1.2
	if s.dry {
		return y + leading*float64(len(lines))
	}
	for i, line := range lines {
		base := y + leading*float64(i) + size*0.86
		at := x
		for j := 0; j < len(line); {
			k := j
			run := line[j].w
			for k+1 < len(line) && line[k+1].hl == line[j].hl {
				k++
				run += space + line[k].w
			}
			c := s.text
			if line[j].hl {
				box(s.img, at, base-size*0.86, at+run+2*pad(), base+size*0.24, size*0.2, s.pill)
				at += pad()
				c = s.on
			}
			for n, w := range line[j : k+1] {
				if n > 0 {
					at += space
				}
				s.write(face, c, at, base, w.text, -size*.012)
				at += w.w
			}
			if line[j].hl {
				at += pad()
			}
			at += space
			// A stop after a pill sits by it.
			if k+1 < len(line) && len([]rune(line[k+1].text)) == 1 && strings.ContainsAny(line[k+1].text, ".,") {
				at -= space
			}
			j = k + 1
		}
	}
	return y + leading*float64(len(lines))
}

// paragraph sets words in lines from (x, y: the first line's top), and says where it ended.
func (s *sheet) paragraph(text, name string, size float64, c color.Color, x, y, width float64) float64 {
	face := s.face(name, size)
	line := ""
	base := y + size*0.86
	for _, w := range strings.Split(text, " ") {
		next := strings.TrimSpace(line + " " + w)
		if line != "" && s.measure(face, next, 0) > width {
			if !s.dry {
				s.write(face, c, x, base, line, 0)
			}
			base += size * 1.32
			next = w
		}
		line = next
	}
	if !s.dry {
		s.write(face, c, x, base, line, 0)
	}
	return base + size*0.46
}

// rose is the ten petals, each as long as its topic's share, and the whole in the middle.
func (s *sheet) rose(c Stat, in image.Rectangle) error {
	// The stickers stand past the petals: room for them all round.
	const past = 1.24
	cx, y0, y1 := s.w/2, float64(in.Min.Y), float64(in.Max.Y)
	if s.story {
		y0 = s.headline([]span{{"Моята", false}, {"роза на знанията", true}}, 100, 72, y0+40, s.w-144, 1) + 30
	}
	cy := (y0 + y1) / 2
	R := math.Min(float64(in.Dx())/2+10, (y1-y0)/2) / past
	hole := R * 0.27
	step := 2 * math.Pi / float64(len(c.Petals))
	for i, p := range c.Petals {
		mid := -math.Pi/2 + float64(i)*step
		sector(s.img, cx, cy, hole, R, mid-step/2, mid+step/2, 7, 16, s.track)
		if p.Asked == 0 {
			continue
		}
		share := float64(p.Right) / float64(p.Asked)
		tone := vivid[p.Chapter]
		if p.Right > 0 {
			sector(s.img, cx, cy, hole, hole+(R-hole)*math.Max(share, 0.08), mid-step/2, mid+step/2, 7, 16, tone)
		}
		// Its number at its foot, all ten in one ring; past its end where it's too short for one.
		at, c := hole+(R-hole)*0.2, ink
		if share < 0.35 {
			at, c = hole+(R-hole)*math.Max(share, 0.08)+R*0.09, light
		}
		sin, cos := math.Sincos(mid)
		s.label(fmt.Sprint(hundred(p.Right, p.Asked)), number, R*0.135, c, cx+cos*at, cy+sin*at+R*0.045, 200, .5, 0)
	}
	for i, p := range c.Petals {
		sin, cos := math.Sincos(-math.Pi/2 + float64(i)*step)
		g := R * 0.25
		x, y := cx+cos*(R+g*0.5)-g/2, cy+sin*(R+g*0.5)-g/2
		if err := cutOut(s.img, p.Chapter, x, y, g); err != nil {
			return err
		}
		if err := glyph(s.img, p.Chapter, vivid[p.Chapter], x, y, g, false); err != nil {
			return err
		}
	}
	s.label(fmt.Sprintf("%d%%", hundred(c.Right, c.Asked)), number, hole*0.86, light, cx, cy+hole*0.16, hole*1.7, .5, 0)
	s.label("верни", bold, hole*0.32, light, cx, cy+hole*0.52, hole*1.5, .5, 0)
	return nil
}

// hundred is a share in percent, as the page says it (statwords.ts, percent): 100 only for all, 0 only for none.
func hundred(right, asked int) int {
	switch {
	case right <= 0 || asked <= 0:
		return 0
	case right >= asked:
		return 100
	}
	return min(99, max(1, int(math.Round(100*float64(right)/float64(asked)))))
}

// beastCard is the animal a player plays like, and what makes them it.
func (s *sheet) beastCard(c Stat, in image.Rectangle) error {
	zoo, err := beasts()
	if err != nil {
		return err
	}
	words := func(y float64) float64 {
		size := 100.0
		if s.story {
			size = 132
		}
		y = s.headline([]span{{"Играя като", false}, {c.Like, true}}, size, 72, y, float64(in.Dx()), 2)
		return s.paragraph(c.Says, bold, size*0.41, s.quiet, 72, y+size*0.2, float64(in.Dx()))
	}
	y0, y1 := float64(in.Min.Y), float64(in.Max.Y)
	side := s.over(words, y0, y1, 820)
	portrait(s.img, zoo[c.Animal], s.w/2-side/2, y0, side)
	return nil
}

// over sets words at the foot of what's between y0 and y1, and says how large the picture over them may be, a square
// of at most `most`: both together stand in the middle of a story, the words a little under the picture.
func (s *sheet) over(words func(y float64) float64, y0, y1, most float64) float64 {
	tall := s.tall(func() float64 { return words(0) })
	gap := 44.0
	side := math.Min(most, y1-y0-tall-gap)
	words(y0 + side + gap)
	return side
}

// rare is a fact few knew: how few, and on what; never the fact.
func (s *sheet) rare(c Stat, in image.Rectangle) error {
	words := func(y float64) float64 {
		size := 104.0
		if s.story {
			size = 132
		}
		lead := "Само"
		if c.Knew == 0 {
			lead = "Под"
		}
		y = s.headline([]span{{lead, false}, {fmt.Sprintf("%d%%", max(1, c.Knew)), true},
			{"отговориха вярно. Аз съм сред тях.", false}}, size, 72, y, float64(in.Dx()), 4)
		return s.paragraph(fmt.Sprintf("Брой %d · %s", c.Issue, c.Topic), bold, size*0.41, s.quiet, 72,
			y+size*0.2, float64(in.Dx()))
	}
	y0, y1 := float64(in.Min.Y), float64(in.Max.Y)
	g := s.over(words, y0+14, y1, 560) - 14
	x := 84.0
	if s.story {
		x = (s.w - g) / 2
	}
	if err := cutOut(s.img, c.Chapter, x, y0+14, g); err != nil {
		return err
	}
	return glyph(s.img, c.Chapter, vivid[c.Chapter], x, y0+14, g, false)
}

// points are the last issues beside everyone's, and how many of a hundred players they're ahead of.
func (s *sheet) points(c Stat, in image.Rectangle) {
	width, y := float64(in.Dx()), float64(in.Min.Y)
	size := 118.0
	if s.story {
		size = 150
		y += 40
	}
	// Ahead of most is said first; else the points are.
	mine := []span{{"Печеля средно по", false}, {pointsWord(c.Mine), true}, {".", false}}
	if len(c.Days) == 1 && c.Days[0].Issue > 0 {
		mine = []span{{fmt.Sprintf("В брой %d имам", c.Days[0].Issue), false}, {pointsWord(c.Mine), true}, {".", false}}
	} else if c.Ahead >= 50 {
		mine = []span{{"Средно съм пред", false}, {fmt.Sprintf("%d от 100", c.Ahead), true}, {"играчи.", false}}
	}
	y = s.headline(mine, size, 72, y, width, 2)
	days := c.Days[max(0, len(c.Days)-30):]
	if len(days) == 0 {
		return
	}
	// Match each number to its mark, in the same colour as on the graph.
	y += size * 0.72
	own := "Моите точки"
	if len(c.Days) > 1 {
		own = "Средно за мен"
	}
	box(s.img, 72, y-29, 86, y, 4, s.accent)
	box(s.img, 92, y-42, 106, y, 4, s.accent)
	s.label(fmt.Sprintf("%s  %d", own, c.Mine), bold, 46, s.accent, 124, y, 360, 0, 0)
	s.stroke([]pt{{524, y - 16}, {570, y - 16}}, 7, light)
	s.label(fmt.Sprintf("Средно за всички  %d", c.All), bold, 46, light, 588, y, 420, 0, 0)
	x0, y0, y1 := 72.0, y+size*0.45, float64(in.Max.Y)-10
	if len(days) < len(c.Days) {
		s.label(fmt.Sprintf("Последните %d броя от сравнението", len(days)), bold, 36, s.quiet, x0, y1, width, 0, 0)
		y1 -= 58
	}
	gap := width / float64(len(days))
	bar := math.Min(gap*0.72, 150)
	if len(days) == 1 {
		// In a single issue the marks are two scores, not a series over time.
		for i, score := range []int{c.Mine, c.All} {
			x := x0 + width*(0.25+float64(i)/2)
			h := (y1 - y0) * math.Max(float64(score)/1000, 0.01)
			tone := []color.RGBA{s.accent, light}[i]
			box(s.img, x-146, y1-h, x+146, y1, math.Min(24, h/2), tone)
		}
		return
	}
	for i, d := range days {
		x := x0 + gap*(float64(i)+0.5) - bar/2
		h := (y1 - y0) * math.Max(float64(d.Points)/1000, 0.02)
		tone := s.accent
		if d.All != nil && d.Points < *d.All {
			tone = mix(s.accent, ink, 0.45)
		}
		box(s.img, x, y1-h, x+bar, y1, math.Min(bar*0.3, h/2), tone)
	}
	// Everyone's average, over the bars. Don't draw a line through an issue with no comparison.
	var line []pt
	drawLine := func() {
		if len(line) == 1 {
			x, y := line[0].x, line[0].y
			line = []pt{{x - bar/2, y}, {x + bar/2, y}}
		}
		if len(line) > 1 {
			s.stroke(line, 13, ink)
			s.stroke(line, 7, light)
		}
		line = nil
	}
	for i, d := range days {
		if d.All == nil {
			drawLine()
			continue
		}
		line = append(line, pt{x0 + gap*(float64(i)+0.5), y1 - (y1-y0)*float64(*d.All)/1000})
	}
	drawLine()
}

func pointsWord(n int) string {
	if n == 1 {
		return "1 точка"
	}
	return fmt.Sprintf("%d точки", n)
}

// stroke draws a line w wide, its corners round.
func (s *sheet) stroke(line []pt, w float64, c color.Color) {
	x0, y0, x1, y1 := line[0].x, line[0].y, line[0].x, line[0].y
	for _, p := range line {
		x0, y0, x1, y1 = math.Min(x0, p.x), math.Min(y0, p.y), math.Max(x1, p.x), math.Max(y1, p.y)
	}
	shape(s.img, x0-w, y0-w, x1+w, y1+w, c, func(z *vector.Rasterizer, ox, oy float64) {
		at := make([]pt, len(line))
		for i, p := range line {
			at[i] = pt{p.x - ox, p.y - oy}
		}
		band(z, at, false, w, true)
	})
}

// days are the issues played, each a square as strong as its points, a week to a column.
func (s *sheet) days(c Stat, in image.Rectangle) {
	width, y := float64(in.Dx()), float64(in.Min.Y)
	size := 118.0
	if s.story {
		size = 150
		y += 40
	}
	if len(c.Days) == 1 && c.Possible == 1 && c.Asked > 0 {
		s.first(c, in)
		return
	}
	of := fmt.Sprintf("%d от %d", len(c.Days), c.Possible)
	y = s.headline([]span{{"Изиграх", false}, {of, true}, {plural(c.Possible, "брой", "броя"), false}}, size, 72, y, width, 1)
	y = s.paragraph(rightWords(c), bold, size*0.37, s.quiet, 72, y+size*0.2, width)

	from, err1 := time.Parse(time.DateOnly, c.From)
	to, err2 := time.Parse(time.DateOnly, c.To)
	if err1 != nil || err2 != nil || to.Before(from) {
		return
	}
	// The same twelve calendar months as on the screen, including January 1 in a leap year.
	first := time.Date(to.Year(), to.Month()-11, 1, 0, 0, 0, 0, time.UTC)
	cut := from.Before(first)
	if cut {
		from = first
	}
	monday := from.AddDate(0, 0, -(int(from.Weekday())+6)%7)
	weeks := int(to.Sub(monday).Hours()/24)/7 + 1
	points := map[string]int{}
	for _, d := range c.Days {
		points[d.Day] = d.Points
	}
	// Few weeks lie across, a day to a column, as a calendar's page; many stand, a week to a column. A long year wraps
	// into two bands, so that its days stay large enough to see.
	y0, bottom := y+size*0.34, float64(in.Max.Y)
	if cut {
		s.label("Последните 12 месеца", bold, 34, s.quiet, 72, bottom, 368, 0, 0)
	}
	s.label("под 400", bold, 34, s.quiet, 634, bottom, 148, 1, 0)
	for i, p := range []int{200, 400, 600, 800, 1000} {
		x := 654 + 36*float64(i)
		box(s.img, x, bottom-26, x+29, bottom+3, 7, s.shade(p))
	}
	s.label("1000 точки", bold, 34, s.quiet, 846, bottom, 162, 0, 0)
	height := bottom - 62 - y0
	cols, rows, bands := weeks, 7, 1
	across := weeks <= 6
	if across {
		cols, rows = 7, weeks
	} else if weeks > 27 {
		bands = 2
		cols = (weeks + 1) / 2
	}
	cell := math.Min(width/float64(cols), (height-float64(bands-1)*40)/float64(rows*bands))
	cell = math.Min(cell, 134)
	// Up to a third wider than tall, so that a year reaches from edge to edge.
	wide := math.Max(cell, math.Min(width/float64(cols), cell*1.34))
	x0 := 72.0 + (width-wide*float64(cols))/2
	y0 += math.Max(0, (height-(cell*float64(rows*bands)+float64(bands-1)*40))/2)
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		n := int(d.Sub(monday).Hours()) / 24
		col, row, down := n/7, n%7, 0.0
		if across {
			col, row = n%7, n/7
		} else if bands == 2 && col >= cols {
			col, down = col-cols, cell*7+40
		}
		x, y := x0+wide*float64(col), y0+cell*float64(row)+down
		pad := cell * 0.08
		tone := s.track
		if p, ok := points[d.Format(time.DateOnly)]; ok {
			tone = s.shade(p)
		}
		box(s.img, x+pad, y+pad, x+wide-pad, y+cell-pad, cell*0.22, tone)
	}
}

// shade uses the same five steps as the calendar (statwords.ts, strength).
func (s *sheet) shade(points int) color.RGBA {
	return mix(s.accent, ink, 0.34+0.165*float64(min(4, max(0, points/200-1))))
}

// One day doesn't yet make a calendar. Give the player their score and one tile per question instead.
func (s *sheet) first(c Stat, in image.Rectangle) {
	d := c.Days[0]
	size, width := 112.0, float64(in.Dx())
	if s.story {
		size = 160
	}
	y := s.headline([]span{{fmt.Sprintf("Брой %d", d.Issue), false}}, size, 72, float64(in.Min.Y), width, 1)
	y = s.headline([]span{{pointsWord(d.Points), true}}, size*1.35, 72, y+size*0.2, width, 1)
	y = s.paragraph(rightWords(c), bold, size*0.46, s.quiet, 72, y+size*0.24, width)
	rows := (c.Asked + 4) / 5
	cell := math.Min(width/5, (float64(in.Max.Y)-y-30)/float64(rows))
	x0 := 72.0 + (width-5*cell)/2
	y += (float64(in.Max.Y) - y - float64(rows)*cell) / 2
	for i := range c.Asked {
		x, top := x0+float64(i%5)*cell, y+float64(i/5)*cell
		tone := s.track
		if i < c.Right {
			tone = s.accent
		}
		box(s.img, x+8, top+8, x+cell-8, top+cell-8, cell*0.2, tone)
	}
}

func rightWords(c Stat) string {
	words := fmt.Sprintf("%d %s", c.Right, plural(c.Right, "верен отговор", "верни отговора"))
	if c.Asked > 0 {
		words += fmt.Sprintf(" от %d %s", c.Asked, plural(c.Asked, "въпрос", "въпроса"))
	}
	return words + "."
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

// sector fills a part of a ring between two radii and two angles, `gap` kept on each side and its corners round by r.
func sector(dst draw.Image, cx, cy, r0, r1, a0, a1, gap, r float64, c color.Color) {
	r = math.Min(r, (r1-r0)/2-0.5)
	inner, outer := r0+r, r1-r
	edge := gap/2 + r
	var line []pt
	arc := func(rad, from, to float64) {
		for i := 0; i <= 24; i++ {
			sin, cos := math.Sincos(from + (to-from)*float64(i)/24)
			line = append(line, pt{cx + rad*cos, cy + rad*sin})
		}
	}
	oa, ia := math.Asin(math.Min(1, edge/outer)), math.Asin(math.Min(1, edge/inner))
	if a0+oa > a1-oa {
		return
	}
	arc(outer, a0+oa, a1-oa)
	if a0+ia < a1-ia {
		arc(inner, a1-ia, a0+ia)
	} else {
		// Too narrow at its foot for its corners: it ends in a point.
		mid := (a0 + a1) / 2
		foot := math.Max(inner, edge/math.Sin((a1-a0)/2))
		sin, cos := math.Sincos(mid)
		line = append(line, pt{cx + foot*cos, cy + foot*sin})
	}
	fill := func(z *vector.Rasterizer, ox, oy float64) {
		for i, p := range line {
			if i == 0 {
				z.MoveTo(float32(p.x-ox), float32(p.y-oy))
			} else {
				z.LineTo(float32(p.x-ox), float32(p.y-oy))
			}
		}
		z.ClosePath()
	}
	shape(dst, cx-r1, cy-r1, cx+r1, cy+r1, c, fill)
	shape(dst, cx-r1, cy-r1, cx+r1, cy+r1, c, func(z *vector.Rasterizer, ox, oy float64) {
		at := make([]pt, len(line))
		for i, p := range line {
			at[i] = pt{p.x - ox, p.y - oy}
		}
		band(z, at, true, 2*r, true)
	})
}

// portrait draws an animal on its tile, `size` across at (x, y): the tile a shade off a card of its own colour, lit
// from its top left corner as the client's.
func portrait(dst draw.Image, b beast, x, y, size float64) {
	n := int(math.Ceil(size))
	own := image.NewRGBA(image.Rect(0, 0, n, n))
	for py := range n {
		for px := range n {
			d := (float64(px)*0.34 + float64(py)*0.94) / (1.28 * float64(n))
			c := mix(b.tone, surf, 0.8+0.2*math.Min(1, d/0.56))
			if d > 0.56 {
				c = mix(b.tone, hex(0x190940), 1-0.15*(d-0.56)/0.44)
			}
			own.SetRGBA(px, py, c)
		}
	}
	paint(own, b.layers, b.inks, 0, 0, float64(n), 1)
	mask := image.NewRGBA(own.Bounds())
	box(mask, 0, 0, size, size, size*0.28, surf)
	at := image.Rect(int(x), int(y), int(x)+n, int(y)+n)
	draw.DrawMask(dst, at, own, image.Point{}, mask, image.Point{}, draw.Over)
}

// contrast is WCAG's contrast between two colours.
func contrast(a, b color.RGBA) float64 {
	l := func(c color.RGBA) float64 {
		f := func(v uint8) float64 {
			x := float64(v) / 255
			if x <= 0.04045 {
				return x / 12.92
			}
			return math.Pow((x+0.055)/1.055, 2.4)
		}
		return 0.2126*f(c.R) + 0.7152*f(c.G) + 0.0722*f(c.B)
	}
	x, y := l(a), l(b)
	return (math.Max(x, y) + 0.05) / (math.Min(x, y) + 0.05)
}
