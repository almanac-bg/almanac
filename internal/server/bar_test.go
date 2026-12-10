package server

import (
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// The browser's own bar (a phone's, over the page) is the page's colour, by day and by night: app.css's --bg, in the
// shell's theme-color and the client's (lib/prefs.ts, for a look chosen in Настройки), until a screen on the stage
// gives it the stage's (lib/heat.ts). An installed app's first frame is the stage Днес opens on (heat.ts, h1), never a
// lavender before the blue. They were once a cream of an older look, on a cool grey page.
func TestBrowserBarIsThePage(t *testing.T) {
	read := func(path string) string {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	var bgs []string
	for _, m := range regexp.MustCompile(`--bg: (#[0-9a-f]{6});`).FindAllStringSubmatch(read("../../web/src/app.css"), -1) {
		if !slices.Contains(bgs, m[1]) {
			bgs = append(bgs, m[1])
		}
	}
	if len(bgs) != 2 {
		t.Fatalf("app.css has --bg %v: one by day (first), one by night, was expected; change this test with it", bgs)
	}
	day, night := bgs[0], bgs[1]
	pages := read("pages.go")
	for scheme, c := range map[string]string{"light": day, "dark": night} {
		if want := `content="` + c + `" media="(prefers-color-scheme: ` + scheme + `)"`; !strings.Contains(pages, want) {
			t.Errorf("pages.go's theme-color by %s isn't %s", scheme, c)
		}
	}
	if want := `{ night: "` + night + `", day: "` + day + `" }`; !strings.Contains(read("../../web/src/lib/prefs.ts"), want) {
		t.Errorf("lib/prefs.ts's barColour isn't %s", want)
	}
	stage := regexp.MustCompile(`h1: "(#[0-9a-f]{6})"`).FindStringSubmatch(read("../../web/src/lib/heat.ts"))
	if stage == nil {
		t.Fatal("lib/heat.ts has no h1 in stageColour")
	}
	manifest := read("../../web/public/manifest.webmanifest")
	for _, key := range []string{"background_color", "theme_color"} {
		if want := `"` + key + `": "` + stage[1] + `"`; !strings.Contains(manifest, want) {
			t.Errorf("the manifest's %s isn't Днес's stage, %s", key, stage[1])
		}
	}
}
