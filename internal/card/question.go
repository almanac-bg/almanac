package card

import (
	"fmt"
	"image"
	"math"
	"strings"

	"golang.org/x/image/font"
)

// A shared link is a question (the owner, 2026-12-09, v7): its card is that question, as the v7 mockup's share card
// draws it (v5.css, .share-card): on the stage by night with a gold light from the upper left. At its left the
// question's dial: ten segments, as many in the chapter's colour as people in ten know it, the rest in pencil, the
// chapter's glyph on paper in its middle; at its right the mark and „АЛМАНАХ · 6 ДЕКЕМВРИ“, „САМО 41 % ЗНАЯТ“ big in
// gold, the question on paper, and „✓ Мария го знаеше. А ти?“. Never its answer, nor its options. While too few have
// answered it to say how many know it, the dial is the sharer's day (each of the ten in its heat if right, in pencil
// if not) and the gold line their score („МАРИЯ ПОЗНА 8 ОТ 10“): never a dial all pencil, which would read as nobody.

// Question is what a shared question's card shows (play.Share, play.Asked).
type Question struct {
	// Date is the day in words („6 декември“), National the day's name, a national day's or a name day's (bank.DayName).
	Date     string
	National string
	// Chapter is the question's chapter, Text what it asks.
	Chapter string
	Text    string
	// Known is how many in a hundred of the day's players know it (play.Asked.Known): -1 for too few to say, and
	// then the card says the sharer's day (Shape) in its place.
	Known int
	// Name is whoever shared it, by first name: "" for „Някой“.
	Name string
	// Shape is the sharer's day, as play.Share.Shape spells it: the dial and the gold line while Known is -1 (none:
	// the dial whole in the chapter's colour, and no gold line).
	Shape string
}

// KnownWords is how a card and the link's page say how many know a question: „Само 41 % знаят“ under half, „81 %
// знаят“ from half; "" for too few to say (Known −1). The number and its sign never part (a no-break space).
func KnownWords(known int) string {
	switch {
	case known < 0:
		return ""
	case known < 50:
		return fmt.Sprintf("Само %d %% знаят", known)
	}
	return fmt.Sprintf("%d %% знаят", known)
}

// DareWords is the line under the question: „Мария го знаеше. А ти?“, „Някой“ for no name.
func DareWords(name string) string {
	if name == "" {
		name = "Някой"
	}
	return name + " го знаеше. А ти?"
}

// ScoreWords is the gold line of a question's card while too few have answered it: whose day and its score, „Мария
// позна 8 от 10“ (of `shape`, play.Share.Shape).
func ScoreWords(name, shape string) string {
	if name == "" {
		name = "Някой"
	}
	rights, of := strings.Count(shape, "1"), len(shape)-strings.Count(shape, "3")
	return fmt.Sprintf("%s позна %d от %d", name, rights, of)
}

// The card's place (the mockup's share card at 1200 across: its padding 70, the dial's column 34 % of the rest, 28
// between them): the dial's middle and its scale, and where the words begin and end.
var qDial = ring{x: 250, y: 315, k: 347.0 / 220}

const (
	body    = 459.0
	bodyEnd = Width - 70.0
)

// display is the display face: Sofia Sans Extra Condensed, black, slanted as the browser slants it (italic).
const display = "sofia-sans-extra-condensed-900"

// DrawQuestion draws a shared question's card as a PNG.
func DrawQuestion(q Question) ([]byte, error) {
	all, err := fonts()
	if err != nil {
		return nil, err
	}
	p := &picture{img: image.NewRGBA(image.Rect(0, 0, Width, Height)), fonts: all}
	nightGround(p.img)
	tone, ok := vivid[q.Chapter]
	if !ok {
		tone = vivid["mix"]
	}
	// The dial: how many know it; too few to say, the sharer's day.
	few := strings.ToUpper(KnownWords(q.Known))
	if few == "" && q.Shape != "" {
		dayRing(p.img, qDial, q.Shape, false)
		few = strings.ToUpper(ScoreWords(q.Name, q.Shape))
	} else {
		lit := max(0, int(math.Round(float64(q.Known)/10)))
		if few == "" {
			lit = 10 // nothing to say of it, and no day to show: whole in its chapter's colour
		}
		for i := range 10 {
			if i < lit {
				qDial.paint(p.img, i, 10, tone)
			} else {
				qDial.pencil(p.img, i, 10, 1)
			}
			qDial.edge(p.img, i, 10, night)
		}
	}
	circle(p.img, qDial.x, qDial.y, 48.4*qDial.k, paper)
	const g = 64.0
	if err := grounded(p.img, q.Chapter, tone, qDial.x-g/2, qDial.y-g/2, g); err != nil {
		return nil, err
	}

	width := bodyEnd - body
	// The head: the mark and the name with the day, in the display face, spaced.
	head := strings.ToUpper(Name + " · " + q.Date)
	if q.National != "" {
		head += " · " + strings.ToUpper(q.National)
	}
	hs := 25.0
	for hs > 16 && p.measure(p.face(display, hs), head, hs*0.08)+48 > width {
		hs--
	}
	headFace := p.face(display, hs)
	// The gold line, as wide as the words have room for at most.
	fs := 73.0
	if w := p.measure(p.face(display, fs), few, 0) + fs*slant; few != "" && w > width {
		fs *= width / w
	}
	fewFace := p.face(display, fs)
	// The question on paper: as big as lets it fit in four lines.
	const padX, padY = 25.0, 22.0
	qs, lines := questionLines(p, q.Text, width-2*padX)
	lh := qs * 1.2
	boxH := float64(len(lines))*lh + 2*padY
	meFace := p.face("sofia-sans-800", 27)

	// Set in the middle of the card's height, the blocks one under another, 16 apart.
	const headH, meH, gap = 35.0, 32.0, 16.0
	fewH := 0.0
	if few != "" {
		fewH = fs*0.9 + gap
	}
	total := headH + gap + fewH + boxH + gap + meH
	y := math.Round((Height - total) / 2)
	rosetteIn(p.img, body, y, headH, white, lamp)
	p.italic(headFace, white, body+48, y+headH/2+capHeight(headFace)/2, head, hs*0.08)
	y += headH + gap
	if few != "" {
		p.italic(fewFace, lamp, body, y+fs*0.45+capHeight(fewFace)/2, few, 0)
		y += fewH
	}
	box(p.img, body, y+9.5, bodyEnd, y+boxH+9.5, 9.5, black)
	box(p.img, body, y, bodyEnd, y+boxH, 9.5, paper)
	qf := p.face("sofia-sans-800", qs)
	for i, l := range lines {
		p.write(qf, onPaper, body+padX, y+padY+lh*float64(i)+lh/2+capHeight(qf)/2, l, 0)
	}
	y += boxH + gap
	// ✓ on lime, then whose it was.
	box(p.img, body, y, body+meH, y+meH, 6, lime)
	check(p.img, body+meH/2, y+meH/2, meH, white)
	p.write(meFace, white, body+meH+12.6, y+meH/2+capHeight(meFace)/2, DareWords(q.Name), 0)
	return p.png()
}

// capHeight is how tall a face's capitals stand over the baseline: what sets a line in the middle of its row.
func capHeight(face font.Face) float64 {
	b, _, _ := face.GlyphBounds('Н')
	return -float64(b.Min.Y) / 64
}

// questionLines are a question's words on the card's paper (`width` wide): as big as lets them fit in four lines
// (47, the mockup's, down to 24), at most five, the fifth cut a word short with „…“ past that (longer than any the
// bank keeps).
func questionLines(p *picture, text string, width float64) (float64, []string) {
	qs, lines := 47.0, []string(nil)
	for ; qs >= 24; qs-- {
		lines = wrap(p, p.face("sofia-sans-800", qs), text, width)
		if len(lines) <= 4 && float64(len(lines))*qs*1.2 <= 200 {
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
