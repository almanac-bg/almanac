package deploy

import (
	"os"
	"os/exec"
	"path/filepath"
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

// Run a workflow's actual bash step, with GitHub, git and the network replaced by the test. A step that
// fails must not have handed a version to the publishing job.
func workflowStep(t *testing.T, workflow, name, stubs string, env ...string) (string, bool) {
	t.Helper()
	src, err := os.ReadFile("../.github/workflows/" + workflow + ".yml")
	if err != nil {
		t.Fatal(err)
	}
	_, after, found := strings.Cut(string(src), "      - name: "+name+"\n")
	block, _, _ := strings.Cut(after, "\n      - ")
	_, body, run := strings.Cut(block, "        run: |\n")
	if !found || !run {
		t.Fatalf("no run step %q in %s", name, workflow)
	}
	var script strings.Builder
	for line := range strings.SplitSeq(body, "\n") {
		if line != "" && !strings.HasPrefix(line, "          ") {
			break
		}
		script.WriteString(strings.TrimPrefix(line, "          ") + "\n")
	}
	dir := t.TempDir()
	output := filepath.Join(dir, "outputs")
	cmd := exec.Command("bash", "-eo", "pipefail", "-c", stubs+"\n"+script.String())
	cmd.Dir = dir
	cmd.Env = append([]string{"PATH=" + os.Getenv("PATH"), "RUNNER_TEMP=" + dir, "GITHUB_OUTPUT=" + output,
		"GITHUB_STEP_SUMMARY=" + filepath.Join(dir, "summary")}, env...)
	log, err := cmd.CombinedOutput()
	if err != nil {
		t.Logf("%v: %s", err, log)
	}
	got, readErr := os.ReadFile(output)
	if readErr != nil && !os.IsNotExist(readErr) {
		t.Fatal(readErr)
	}
	return string(got), err == nil
}

func TestReleasePlan(t *testing.T) {
	t.Parallel()
	const stubs = `
gh() {
  case "$1 $2" in
    "release list") [ "$FAIL" != list ] && echo "$LAST" ;;
    "release download") [ "$FAIL" != download ] && echo "$BEFORE" ;;
    *) return 2 ;;
  esac
}
git() {
  case "$1" in
    merge-base) [ "$FAIL" != ancestor ] ;;
    diff) [ "$FAIL" != diff ] && echo "$ADDED" ;;
    rev-list) echo "$PUBLISHED" ;;
    tag)
      [ "$FAIL" != tags ] || return 1
      if [[ $EXISTING == $3 ]]; then echo "$EXISTING"; fi ;;
    *) return 2 ;;
  esac
}`
	same, other := strings.Repeat("a", 64), strings.Repeat("b", 64)
	for _, c := range []struct {
		name, last, before, added, major, fail, want string
	}{
		{"unchanged", "v2.3.4", same, "", "", "", "v2.3.4"},
		{"program", "v2.3.4", other, "", "", "", "v2.3.5"},
		{"schema", "v2.3.4", other, "internal/store/migrations/0140_new.sql", "", "", "v2.4.0"},
		{"new major", "v2.3.4", same, "", "true", "", "v3.0.0"},
		{"first release", "", "", "", "", "", "v0.0.1"},
		{"no release data", "v2.3.4", same, "", "", "list", ""},
		{"no hash", "v2.3.4", same, "", "", "download", ""},
		{"bad hash", "v2.3.4", "partial", "", "", "", ""},
		{"not a version", "v2.3.04", other, "", "", "", ""},
		{"old rerun", "v2.3.4", other, "", "", "ancestor", ""},
		{"cannot compare schema", "v2.3.4", other, "", "", "diff", ""},
		{"cannot check tags", "v2.3.4", other, "", "", "tags", ""},
		{"patch too large", "v2.3.999999", other, "", "", "", ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			got, ok := workflowStep(t, "deploy", "The next version", stubs, "PROGRAM="+same,
				"LAST="+c.last, "BEFORE="+c.before, "ADDED="+c.added, "MAJOR="+c.major, "FAIL="+c.fail)
			want := ""
			if c.want != "" {
				if c.want != c.last {
					want = "release=" + c.want + "\n"
				}
				want += "deploy=" + c.want + "\n"
			}
			if ok != (c.want != "") || got != want {
				t.Fatalf("success %v, outputs %q, want %q", ok, got, want)
			}
		})
	}
	// A tag with no release may point at a different commit. Never attach the build to it.
	if out, ok := workflowStep(t, "deploy", "The next version", stubs, "PROGRAM="+same,
		"LAST=v2.3.4", "BEFORE="+other, "EXISTING=v2.3.5"); ok || out != "" {
		t.Fatalf("reused a tag: %q", out)
	}
	if out, ok := workflowStep(t, "deploy", "The next version", stubs, "PROGRAM="+same, "EXISTING=v2.3.4"); ok || out != "" {
		t.Fatalf("started over despite existing versions: %q", out)
	}
	// A rerun after the major was published should only retry putting that release live.
	if out, ok := workflowStep(t, "deploy", "The next version", stubs, "PROGRAM="+same, "LAST=v3.0.0",
		"BEFORE="+same, "MAJOR=true", "GITHUB_RUN_ATTEMPT=2", "GITHUB_SHA=abc", "PUBLISHED=abc"); !ok || out != "deploy=v3.0.0\n" {
		t.Fatalf("released twice for the same request: %q", out)
	}
}

func TestSquashRunsCI(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		title, body string
		ok          bool
	}{
		{"Publish the release", "Leave skip-checks off", true},
		{"Fix [CI skip]", "", false},
		{"Ship", "Body\n\n\nskip-checks:true", false},
		{"Ship", "Body\r\n\r\n\r\nskip-checks: true\r\n", false},
		{"Ship", "[skip actions]" + strings.Repeat("x", 60000), false},
	} {
		if _, ok := workflowStep(t, "pr-title", "The title and description don't skip CI", "",
			"TITLE="+c.title, "BODY="+c.body); ok != c.ok {
			t.Errorf("title %q, body %.48q passed: %v", c.title, c.body, ok)
		}
	}
}

func TestPublicHealthAfterDeploy(t *testing.T) {
	t.Parallel()
	if _, err := exec.LookPath("jq"); err != nil {
		t.Skip("jq is installed on the workflow's runner")
	}
	const stubs = `
sleep() { :; }
curl() {
  [ "${!#}" = https://almanac.bg/api/health ] || return 1
  if [ "$STATUS" = retry ] && [ ! -e health.json ]; then
    echo 'temporarily unavailable' > health.json
    return 22
  fi
  echo "$BODY" > health.json
  if [ "$STATUS" = retry ]; then echo 200; else echo "$STATUS"; fi
}`
	const commit = "1234567890abcdef1234567890abcdef12345678"
	const good = `{"ok":true,"version":"v2.3.4","writes":true,"bank":{"commit":"` + commit + `","questions":100}}`
	for _, c := range []struct {
		name, status, body string
		ok                 bool
	}{
		{"live", "200", good, true},
		{"transient failure", "retry", good, true},
		{"redirect", "301", good, false},
		{"challenge", "200", "<html>wait</html>", false},
		{"no response", "200", "", false},
		{"multiple responses", "200", "{}\n" + good, false},
		{"old version", "200", strings.Replace(good, "v2.3.4", "v2.3.3", 1), false},
		{"no writes", "200", strings.Replace(good, `"writes":true`, `"writes":false`, 1), false},
		{"missing revision", "200", strings.Replace(good, commit, "", 1), false},
		{"empty bank", "200", strings.Replace(good, "100", "0", 1), false},
		{"fallback bank", "200", strings.Replace(good, "100", `100,"refused":{"errors":1}`, 1), false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			if _, ok := workflowStep(t, "deploy", "Live through Cloudflare", stubs, "TAG=v2.3.4",
				"STATUS="+c.status, "BODY="+c.body); ok != c.ok {
				t.Fatalf("passed: %v", ok)
			}
		})
	}
}
