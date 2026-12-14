package card

import (
	"bytes"
	"encoding/binary"
	"flag"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "draw the icons and wordmark again")

const public = "../../web/public"

// The icons in web/public are the ones Icon draws: one version of the mark, never a colour of an older look left in
// one of them (the phone's icon stayed lilac for weeks after the game turned bright). -update draws them again.
func TestIcons(t *testing.T) {
	for _, ic := range Icons {
		b, err := ic.Draw()
		if err != nil {
			t.Fatal(err)
		}
		path := filepath.Join(public, ic.File)
		if *update {
			if err := os.WriteFile(path, b, 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		have, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if !alike(t, icoPNG(t, have), icoPNG(t, b)) {
			t.Errorf("web/public/%s isn't what Icon draws: go test ./internal/card -run TestIcons -update", ic.File)
		}
	}
}

// icoPNG is the PNG in an icon's file: the file itself, or the one image after an ICO's header (Draw), the header
// checked.
func icoPNG(t *testing.T, b []byte) []byte {
	t.Helper()
	if !bytes.HasPrefix(b, []byte{0, 0, 1, 0}) {
		return b
	}
	if len(b) < icoHeader || binary.LittleEndian.Uint16(b[4:]) != 1 || binary.LittleEndian.Uint32(b[18:]) != icoHeader ||
		int(binary.LittleEndian.Uint32(b[14:])) != len(b)-icoHeader {
		t.Fatalf("an ICO not as Draw makes it: % x", b[:min(len(b), icoHeader)])
	}
	return b[icoHeader:]
}

// alike says two PNGs are the same picture: the same size, and every pixel within a few levels of the other's (the
// rasterizer's arithmetic differs a little between machines: an edge's antialiasing, never a colour).
func alike(t *testing.T, a, b []byte) bool {
	t.Helper()
	ia, err := png.Decode(bytes.NewReader(a))
	if err != nil {
		t.Fatal(err)
	}
	ib, err := png.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	if ia.Bounds() != ib.Bounds() {
		return false
	}
	near := func(x, y uint32) bool { return max(x, y)-min(x, y) <= 4<<8 }
	for y := ia.Bounds().Min.Y; y < ia.Bounds().Max.Y; y++ {
		for x := ia.Bounds().Min.X; x < ia.Bounds().Max.X; x++ {
			r1, g1, b1, a1 := ia.At(x, y).RGBA()
			r2, g2, b2, a2 := ib.At(x, y).RGBA()
			if !near(r1, r2) || !near(g1, g2) || !near(b1, b2) || !near(a1, a2) {
				return false
			}
		}
	}
	return true
}

// The same paths as the PNGs, in the bar, the browser tab and the mail icon.
func TestIconsSVG(t *testing.T) {
	src, err := os.ReadFile("../../web/src/art/pictures.ts")
	if err != nil || !bytes.Contains(src, []byte(petal)) {
		t.Fatal("the perfect result must use the mark's petal", err)
	}
	for _, name := range []string{"favicon.svg", "bimi.svg", "../src/art/wordmark.svg"} {
		var b strings.Builder
		b.WriteString(`<svg xmlns="http://www.w3.org/2000/svg" `)
		if name == "bimi.svg" {
			b.WriteString(`version="1.2" baseProfile="tiny-ps" `)
		}
		accent, rest := "#ffc21a", "#fff9ea"
		if name == "../src/art/wordmark.svg" {
			accent, rest = "#e0a81e", "#16132b"
			fmt.Fprintln(&b, `viewBox="0 0 732 100" fill="#16132b"><title>АЛМАНАХ</title>`)
			for _, l := range letters {
				fmt.Fprintf(&b, "  <path d=\"%s\" transform=\"translate(%d 0)\"/>\n", l.d, l.x)
			}
			fmt.Fprintln(&b, `  <g transform="translate(632 0)">`)
		} else {
			fmt.Fprintln(&b, `viewBox="0 0 512 512"><title>АЛМАНАХ</title>`)
			radius := ""
			if name == "favicon.svg" {
				radius = ` rx="118"`
			}
			fmt.Fprintf(&b, `  <rect width="512" height="512"%s fill="#16132b"/>`+"\n", radius)
			fmt.Fprintln(&b, `  <g transform="translate(103 103) scale(3.06)">`)
		}
		for i, tr := range []string{"translate(0 0)", "translate(100 0) scale(-1 1)", "translate(0 100) scale(1 -1)", "translate(100 100) scale(-1 -1)"} {
			c := rest
			if i == 0 {
				c = accent
			}
			fmt.Fprintf(&b, `    <path d="%s" fill="%s" transform="%s"/>`+"\n", petal, c, tr)
		}
		fmt.Fprintln(&b, "  </g>\n</svg>")
		file := filepath.Join(public, name)
		if *update {
			if err := os.WriteFile(file, []byte(b.String()), 0644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if have, err := os.ReadFile(file); err != nil || string(have) != b.String() {
			t.Errorf("%s is stale: go test ./internal/card -run TestIcons -update", file)
		}
	}
}
