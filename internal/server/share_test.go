package server

import (
	"bytes"
	"fmt"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/almanac-bg/almanac/internal/play"
)

// get asks for a page as a browser (`ua`: its user agent) with the player's cookies, if any, and says its status,
// its headers and its body.
func (p *player) get(path, ua string) (int, http.Header, string) {
	p.g.t.Helper()
	req, _ := http.NewRequest("GET", p.g.url+path, nil)
	req.Header.Set("User-Agent", ua)
	res, err := p.client.Do(req)
	if err != nil {
		p.g.t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	return res.StatusCode, res.Header, string(body)
}

const browserUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"

// A finished day is shared as its score and shape with a link of its own, made once; the link opens the day (as long
// as it lasts) with the card in its preview, says nothing of whose it was, and goes with the player; the shares and
// the links opened are counted, and nothing else.
func TestSharingTheDay(t *testing.T) {
	g := start(t)
	p, _ := g.guest()
	_, run := p.call("POST", "/api/day", map[string]any{})
	id := strconv.Itoa(int(run["id"].(float64)))
	if status, out := p.call("POST", "/api/runs/"+id+"/share", nil); status != 409 || out["error"] != "not_shared" {
		t.Fatalf("a day not finished, shared: %d %v", status, out)
	}
	playRun(p, run)
	status, out := p.call("POST", "/api/runs/"+id+"/share", nil)
	if status != 200 {
		t.Fatalf("share: %d %v", status, out)
	}
	link, _ := out["url"].(string)
	path := strings.TrimPrefix(link, g.url)
	day := g.srv.game.Today()
	issue := play.Issue(day)
	if !regexp.MustCompile(fmt.Sprintf(`^/d/%d-[a-z2-9]{8}$`, issue)).MatchString(path) {
		t.Fatalf("the link: %q", link)
	}
	_, state := p.call("GET", "/api/runs/"+id, nil)
	points := int(state["points"].(float64))
	if _, again := p.call("POST", "/api/runs/"+id+"/share", nil); again["url"] != link {
		t.Fatalf("shared again: %v, not %s", again["url"], link)
	}
	other, _ := g.guest()
	if status, _ := other.call("POST", "/api/runs/"+id+"/share", nil); status != 404 {
		t.Fatalf("someone else's day shared: %d", status)
	}
	// /admin's table counts it, once, on the day it was played.
	rows, _, err := g.srv.dayRows(t.Context())
	if err != nil || len(rows) == 0 || rows[0].Day != short(day) || rows[0].Shared != 1 {
		t.Fatalf("/admin's days: %v %+v", err, rows[:min(len(rows), 1)])
	}

	// Opened: the day's page, with the day shared in its boot and the card in its preview, and no name.
	_, me := p.call("GET", "/api/me", nil)
	u := me["user"].(map[string]any)
	shape := ""
	for _, m := range state["trail"].([]any) {
		switch m := m.(map[string]any); {
		case m["void"] == true:
			shape += "3"
		case m["right"] == true:
			shape += "1"
		case m["close"] == true:
			shape += "2"
		default:
			shape += "0"
		}
	}
	status, _, body := other.get(path, browserUA)
	card := fmt.Sprintf("%d-%s-%d", issue, shape, points)
	if status != 200 || !strings.Contains(body, fmt.Sprintf(`property="og:image" content="%s/card/%s.png`, g.url, card)) ||
		!strings.Contains(body, fmt.Sprintf(`content="%s · АЛМАНАХ, Брой %d"`, play.PointsWords(points), issue)) ||
		!strings.Contains(body, fmt.Sprintf(`"shared":{"day":"%s","issue":%d,"shape":"%s","points":%d,"link":"%d-%s"}`, day, issue, shape, points, issue, path[len(path)-8:])) {
		t.Fatalf("the shared day's page: %d\n%s", status, body)
	}
	// What the page says of the link (its preview, the day shared) names nobody; the day's board under it is
	// everyone's, as on Днес.
	head, _, _ := strings.Cut(body, `<script type="application/json" id="boot">`)
	shared := regexp.MustCompile(`"shared":\{[^}]*\}`).FindString(body)
	for _, secret := range []string{u["name"].(string), u["tag"].(string)} {
		if strings.Contains(head+shared, secret) {
			t.Fatalf("the shared day's page names the player (%q)", secret)
		}
	}

	// The card: the issue's, the shape's and the points', for any issue out, of 1200 × 630, cached by anyone.
	res, err := http.Get(fmt.Sprintf("%s/card/%s.png", g.url, card))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	res.Body.Close()
	img, err := png.Decode(bytes.NewReader(b))
	if res.StatusCode != 200 || err != nil || img.Bounds().Dx() != 1200 || img.Bounds().Dy() != 630 ||
		!strings.HasPrefix(res.Header.Get("Cache-Control"), "public") {
		t.Fatalf("the card: %d %v %v", res.StatusCode, err, res.Header)
	}
	// The very same result has a vertical image of its own. Neither cache entry replaces the other.
	status, h, portrait := other.get("/card/"+card+"-story.png", browserUA)
	story, err := png.DecodeConfig(strings.NewReader(portrait))
	if status != 200 || h.Get("Content-Type") != "image/png" || err != nil || story.Width != 1080 || story.Height != 1920 {
		t.Fatalf("story: %d %v %v", status, story, err)
	}
	if _, _, again := other.get("/card/"+card+".png", browserUA); again != string(b) {
		t.Error("story replaced the link preview")
	}
	// Only by its one name, cardOf's: an alias would have the same picture drawn, kept and cached again.
	for _, name := range []string{
		fmt.Sprintf("%d-%s-%d.png", issue+1, shape, points), // not out yet
		fmt.Sprintf("0%d-%s-%d.png", issue, shape, points),  // a leading zero
		fmt.Sprintf("00%d-%s-%d.png", issue, shape, points),
		fmt.Sprintf("%d-%s-%d.png", issue, shape[:9], points),                                          // fewer than ten marks
		fmt.Sprintf("%d-%s.png", issue, shape),                                                         // no points
		fmt.Sprintf("%d-%s-0%d.png", issue, shape, points),                                             // the points with a leading zero
		"1-0000000000-100.png", "1-1111111111-1001.png", "1-1000000000-200.png", "1-1111111111-+1.png", // not the shape's
		"0-1111111111-1000.png", "1-11111111111-1000.png", "1-4-0.png", "1--0.png", "1-1111-400.png",
		"1-1111111111-1000-story-story.png", "1-1111111111-1000.jpg", "1-1111111114-900.png", "+1-1111111111-1000.png",
	} {
		if status, _, _ := other.get("/card/"+name, browserUA); status != 404 {
			t.Errorf("card %s: %d", name, status)
		}
	}
	// The card's own address, its release's (?v=) or none, is one it's served by.
	for _, version := range []string{"", "v3.64.1"} {
		at := cardOf(play.Share{Issue: issue, Shape: shape, Points: points}, version)
		if before, after, _ := strings.Cut(at, "?"); cardName.FindStringSubmatch(before[len("/card/"):]) == nil ||
			(version != "" && after != "v="+version) {
			t.Errorf("the card's own address isn't one it's served by: %s", at)
		}
		if status, _, _ := other.get(at, browserUA); status != 200 {
			t.Errorf("card %s: %d", at, status)
		}
	}

	// Past a network's budget, a card not drawn yet is the site's picture, for a preview, marked a stand-in, which the
	// page sharing the day (game/share.ts) doesn't take for the day's card; one drawn already is the card still.
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "127.0.0.1:1"
	for range cardsNet {
		g.srv.allowFrom(r, "card", cardsNet, cardsSite, time.Hour)
	}
	another := fmt.Sprintf("%d-1111111111-1000", issue)
	if another == card {
		another = fmt.Sprintf("%d-1111111111-999", issue)
	}
	status, hdr, _ := other.get(fmt.Sprintf("/card/%s.png", another), browserUA)
	if status != 200 || hdr.Get("Content-Type") != "image/png" || hdr.Get(standIn) == "" ||
		hdr.Get("Cache-Control") != "no-store" {
		t.Fatalf("a card past its budget: %d %v", status, hdr)
	}
	status, hdr, _ = other.get(fmt.Sprintf("/card/%s.png", card), browserUA)
	if status != 200 || hdr.Get(standIn) != "" || !strings.HasPrefix(hdr.Get("Cache-Control"), "public") {
		t.Fatalf("a card drawn already, past the budget: %d %v", status, hdr)
	}
	// The site's own picture, at its current address and the one in older links.
	for _, path := range []string{"/og.png?v=test", "/og.png"} {
		res, err := http.Get(g.url + path)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		img, err := png.Decode(bytes.NewReader(b))
		if res.StatusCode != 200 || err != nil || img.Bounds().Dx() != 1200 || img.Bounds().Dy() != 630 ||
			res.Header.Get("Cache-Control") != "public, max-age=86400" {
			t.Fatalf("the site's picture at %s: %d %v %v", path, res.StatusCode, err, res.Header)
		}
	}

	// A link that isn't: another code, or the code with another issue.
	code := path[strings.LastIndex(path, "-")+1:]
	for _, wrong := range []string{fmt.Sprintf("/d/%d-abcdefgh", issue), fmt.Sprintf("/d/%d-%s", issue+1, code)} {
		if status, _, _ := other.get(wrong, browserUA); status != 404 {
			t.Errorf("%s: %d", wrong, status)
		}
	}
	// The player gone, the link goes too.
	if status, _ := p.call("DELETE", "/api/me", nil); status != 200 {
		t.Fatal("delete")
	}
	if status, _, _ := other.get(path, browserUA); status != 404 {
		t.Fatalf("a deleted player's link: %d", status)
	}
}

// Links are made within a player's budget an hour.
func TestSharesLimited(t *testing.T) {
	g := start(t)
	p, _ := g.guest()
	_, run := p.call("POST", "/api/day", map[string]any{})
	playRun(p, run)
	id := strconv.Itoa(int(run["id"].(float64)))
	for range sharesPlayer {
		if status, _ := p.call("POST", "/api/runs/"+id+"/share", nil); status != 200 {
			t.Fatalf("share: %d", status)
		}
	}
	if status, _ := p.call("POST", "/api/runs/"+id+"/share", nil); status != 429 {
		t.Fatalf("past the player's shares: %d", status)
	}
}
