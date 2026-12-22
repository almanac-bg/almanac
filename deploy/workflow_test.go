package deploy

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// The program is hashed and built from the repository's sources and go.sum's modules alone: the jobs that do it take no
// Go cache, which another job on main (the browsers', which runs npm's packages beside Go) could have written
// (go build checks no module it finds unpacked already).
func TestBuiltWithoutASharedCache(t *testing.T) {
	src, err := os.ReadFile("../.github/workflows/deploy.yml")
	if err != nil {
		t.Fatal(err)
	}
	for _, job := range []string{"plan", "build"} {
		_, body, ok := strings.Cut(string(src), "\n  "+job+":\n")
		if !ok {
			t.Fatalf("no job %s", job)
		}
		if next := regexp.MustCompile(`(?m)^  [a-z]+:$`).FindStringIndex(body); next != nil {
			body = body[:next[0]]
		}
		_, setup, ok := strings.Cut(body, "actions/setup-go@")
		if !ok {
			t.Fatalf("%s sets up no Go", job)
		}
		setup, _, _ = strings.Cut(setup, "\n      - ")
		if !strings.Contains(setup, "\n          cache: false") {
			t.Errorf("the job %s takes setup-go's cache, which other jobs write", job)
		}
	}
}
