package card

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"strings"
)

// light is the mark's petals on the ink tile.
var light = color.RGBA{0xff, 0xf9, 0xea, 0xff}

// An Icon is one of the game's icons in web/public (the browser's, the phone's, the installed app's): one version of
// the mark, the rosette light on an ink tile with its one gold petal, as favicon.svg draws it.
// The files are drawn from here (`go test ./internal/card -run TestIcons -update`), and TestIcons holds them equal.
type Icon struct {
	File string
	Size int
	// Round gives the tile rounded corners on a clear ground (an icon shown as it is); without it, the ink fills
	// the square edge to edge, for a system that cuts its own shape (iOS, a maskable icon).
	Round bool
	// Span is how much of the side the rosette's petals take: less for a maskable icon, whose safe zone is the
	// middle circle of 80 %.
	Span float64
}

// Icons are the icons the game serves (server/pages.go lists the files).
var Icons = []Icon{
	{File: "favicon.ico", Size: 48, Round: true, Span: 306.0 / 512},
	{File: "icon-192.png", Size: 192, Round: true, Span: 306.0 / 512},
	{File: "icon-512.png", Size: 512, Round: true, Span: 306.0 / 512},
	{File: "icon-maskable-512.png", Size: 512, Span: 0.54},
	{File: "badge-96.png", Size: 96, Span: 0.84},
	{File: "apple-touch-icon.png", Size: 180, Span: 306.0 / 512},
}

// Draw draws the icon: a PNG, or, for a .ico file (what a browser asks for by itself), the same PNG after an ICO's
// header.
func (ic Icon) Draw() ([]byte, error) {
	b, err := ic.png()
	if err != nil || !strings.HasSuffix(ic.File, ".ico") {
		return b, err
	}
	ico := make([]byte, icoHeader)
	binary.LittleEndian.PutUint16(ico[2:], 1)               // an icon
	binary.LittleEndian.PutUint16(ico[4:], 1)               // one image
	ico[6], ico[7] = byte(ic.Size), byte(ic.Size)           // its width and height (under 256)
	binary.LittleEndian.PutUint16(ico[10:], 1)              // planes
	binary.LittleEndian.PutUint16(ico[12:], 32)             // bits a pixel
	binary.LittleEndian.PutUint32(ico[14:], uint32(len(b))) // its length
	binary.LittleEndian.PutUint32(ico[18:], icoHeader)      // where it starts
	return append(ico, b...), nil
}

// icoHeader is an ICO's header with one image's entry: 6 bytes, then 16.
const icoHeader = 6 + 16

// png draws the icon as a PNG.
func (ic Icon) png() ([]byte, error) {
	s := float64(ic.Size)
	img := image.NewRGBA(image.Rect(0, 0, ic.Size, ic.Size))
	span := s * ic.Span
	petals, first := light, gold
	switch {
	case ic.File == "badge-96.png":
		// Notifications use only the alpha channel.
		petals, first = surf, surf
	case ic.Round:
		box(img, 0, 0, s, s, s*118/512, ink)
	default:
		draw.Draw(img, img.Bounds(), image.NewUniform(ink), image.Point{}, draw.Src)
	}
	rosette(img, (s-span)/2, (s-span)/2, span, petals, first)
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}
