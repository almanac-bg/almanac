package server

import (
	"bytes"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/account"
	"github.com/almanac-bg/almanac/internal/backup"
	"github.com/almanac-bg/almanac/internal/push"
	"github.com/almanac-bg/almanac/internal/store"
)

// The privacy page is a promise (CLAUDE.md: privacy is what the page says), and it quotes numbers the code keeps:
// each is pinned here to the value the page was written for, beside the words that say it (in words or in digits).
// A constant changed fails this with the page's phrase to edit; the phrase edited, with the constant to check.
func TestPrivacyQuotesTheCode(t *testing.T) {
	var out bytes.Buffer
	if err := privacyBody.Execute(&out, map[string]any{"Operator": "x", "Contact": "a@b.c", "ContactParts": []string{"a@b.c"}}); err != nil {
		t.Fatal(err)
	}
	page := strings.Join(strings.Fields(out.String()), " ")
	journal, err := os.ReadFile("../../deploy/journald.conf")
	if err != nil {
		t.Fatal(err)
	}
	journald := func(key string) string {
		if m := regexp.MustCompile(`(?m)^` + key + `=(.*)$`).FindStringSubmatch(string(journal)); m != nil {
			return m[1]
		}
		return "(not set)"
	}
	day := 24 * time.Hour
	for _, q := range []struct {
		what      string
		got, want any
		phrase    string
	}{
		{"account.SessionDays", account.SessionDays, 400, "играта не бъде отворена 400 дни"},
		{"account.EmailRequestDays", account.EmailRequestDays, 60, "чака до 60 дни"},
		{"account.ReportDays", account.ReportDays, 30, "докато го прегледаме, и 30 дни след това"},
		{"backup.DaysKept", backup.DaysKept, 30 * day, "резервните копия на базата данни до месец"},
		{"store.CopiesKept", store.CopiesKept, 30 * day, "а от резервните копия до месец"},
		{"deploy/journald.conf's MaxRetentionSec", journald("MaxRetentionSec"), "14day", "записи пазим до 14 дни"},
		// journald deletes whole archived files only, and archives the one it writes to by MaxFileSec (a month unless
		// set): without it, a line outlives MaxRetentionSec by up to a month.
		{"deploy/journald.conf's MaxFileSec", journald("MaxFileSec"), "1day", "записи пазим до 14 дни"},
	} {
		if q.got != q.want {
			t.Errorf("%s is %v, and the privacy page says it's %v: „%s“ (privacy.go)", q.what, q.got, q.want, q.phrase)
		} else if !strings.Contains(page, q.phrase) {
			t.Errorf("the privacy page no longer says „%s“: is %s (%v) still told right?", q.phrase, q.what, q.want)
		}
	}
	// Every push service the game posts to is named: whoever runs it gets the address a browser is reached at.
	owners := map[string]string{"googleapis.com": "Google", "apple.com": "Apple", "mozilla.com": "Mozilla",
		"windows.com": "Microsoft"}
	for _, host := range push.Services {
		_, domain, _ := strings.Cut(strings.TrimPrefix(host, "."), ".")
		for strings.Count(domain, ".") > 1 {
			_, domain, _ = strings.Cut(domain, ".")
		}
		if owner, ok := owners[domain]; !ok {
			t.Errorf("push service %s: whose is it? Name it on the privacy page, and here", host)
		} else if !strings.Contains(page, owner) {
			t.Errorf("push service %s isn't named on the privacy page (%s)", host, owner)
		}
	}
}
