package server

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// The mobile browser bar and the installed app’s first frame match the page background.
func TestBrowserBarIsThePage(t *testing.T) {
	read := func(path string) string {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	bgs := regexp.MustCompile(`--bg: (#[0-9a-f]{6});`).FindAllStringSubmatch(read("../../web/src/app.css"), -1)
	if len(bgs) != 1 {
		t.Fatalf("expected one page background, got %v", bgs)
	}
	bg := bgs[0][1]
	if !strings.Contains(pageColours, `<meta name="theme-color" content="`+bg+`">`) {
		t.Errorf("browser bar doesn't match %s", bg)
	}
	manifest := read("../../web/public/manifest.webmanifest")
	for _, key := range []string{"background_color", "theme_color"} {
		if want := `"` + key + `": "` + bg + `"`; !strings.Contains(manifest, want) {
			t.Errorf("the manifest's %s isn't %s", key, bg)
		}
	}
}
