package card

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestStatContrast(t *testing.T) {
	zoo, err := beasts()
	if err != nil {
		t.Fatal(err)
	}
	check := func(name string, ground color.RGBA) {
		var s sheet
		s.onLight(ground)
		if c := contrast(s.quiet, ground); c < 4.5 {
			t.Errorf("%s: small print contrast %.2f", name, c)
		}
	}
	for name, b := range zoo {
		if contrast(ink, b.tone) >= 4.5 {
			check(name, b.tone)
		}
	}
	for name, ground := range vivid {
		check(name, ground)
	}
}

// statCards are cards of every kind, short words and long, few days and many.
func statCards() map[string]Stat {
	rose := Stat{Kind: "rose", Period: "2027", Right: 1629, Asked: 2330, Name: "Мила", Avatar: "fox"}
	for i, id := range []string{"general", "science", "history", "geography", "movies", "music", "sports", "technology",
		"literature", "nature"} {
		rose.Petals = append(rose.Petals, Petal{Chapter: id, Right: []int{76, 75, 100, 88, 63, 48, 3, 65, 0, 22}[i], Asked: 100})
	}
	bud := rose
	bud.Name, bud.Petals = "", append([]Petal(nil), rose.Petals...)
	bud.Petals[2].Asked, bud.Petals[2].Right = 0, 0
	played := func(from string, n, every int) []StatDay {
		d, _ := time.Parse(time.DateOnly, from)
		var out []StatDay
		for i := range n {
			if i%every != every-1 {
				out = append(out, StatDay{Day: d.AddDate(0, 0, i).Format(time.DateOnly), Points: 300 + i*137%701, All: new(540 + i*31%90)})
			}
		}
		return out
	}
	out := map[string]Stat{
		"rose": rose, "bud": bud,
		"owl": {Kind: "animal", Period: "2027", Animal: "owl", Like: "бухал", Avatar: "bear", Name: "Александрина-Виктория Константинова",
			Says: "75% от броевете ми започват между 22 и 4 часа."},
		"dolphin": {Kind: "animal", Period: "от началото", Animal: "dolphin", Like: "делфин",
			Says: "Чувствам се у дома в 9 от 10 теми: поне 6 от 10 верни във всяка."},
		"turtle": {Kind: "animal", Period: "декември 2026", Animal: "turtle", Like: "костенурка", Name: "名前",
			Says: "Не бързам: мисля с 34% по-дълго от средното."},
		"rare":       {Kind: "rare", Period: "декември 2026", Chapter: "geography", Topic: "География", Knew: 6, Issue: 31, Name: "Мила", Avatar: "owl"},
		"rarest":     {Kind: "rare", Period: "от началото", Chapter: "literature", Topic: "Изкуство и литература", Knew: 11, Issue: 412},
		"under-one":  {Kind: "rare", Period: "2027", Chapter: "geography", Topic: "География", Knew: 0, Issue: 411},
		"points":     {Kind: "points", Period: "от началото", Ahead: 71, Mine: 697, All: 563, Days: played("2027-01-01", 60, 9), Name: "Мила", Avatar: "owl"},
		"points-few": {Kind: "points", Period: "2026", Ahead: 9, Mine: 310, All: 563, Days: played("2026-12-01", 3, 9)},
		"first": {Kind: "days", Period: "от началото", Right: 5, Asked: 10, Days: []StatDay{{Day: "2026-12-21", Issue: 40, Points: 450}},
			Possible: 1, From: "2026-12-21", To: "2026-12-21"},
		"points-first": {Kind: "points", Period: "от началото", Mine: 450, All: 554, Days: []StatDay{{Issue: 40, Points: 450, All: new(554)}}},
		"month": {Kind: "days", Period: "декември 2026", Right: 143, Asked: 190, Days: played("2026-12-01", 22, 6), Possible: 22,
			From: "2026-12-01", To: "2026-12-22"},
		"quarter": {Kind: "days", Period: "от началото", Right: 1, Days: played("2026-11-12", 80, 4), Possible: 80,
			From: "2026-11-12", To: "2027-01-30", Name: "Мила", Avatar: "owl"},
		"year": {Kind: "days", Period: "2027", Right: 2611, Days: played("2027-01-01", 365, 7), Possible: 365,
			From: "2027-01-01", To: "2027-12-31"},
		"leap": {Kind: "days", Period: "2028", Right: 2662, Asked: 3660, Days: played("2028-01-01", 366, 367), Possible: 366,
			From: "2028-01-01", To: "2028-12-31"},
		"long": {Kind: "days", Period: "от началото", Right: 6842, Asked: 8380, Days: played("2026-11-12", 1005, 6),
			Possible: 1005, From: "2026-11-12", To: "2029-08-12"},
	}
	return out
}

// Every statistics card is a PNG of its size, a square or a story, the same each time; CARD_OUT keeps them to look at.
func TestDrawStat(t *testing.T) {
	for name, c := range statCards() {
		for _, story := range []bool{false, true} {
			c := c
			c.Story = story
			want, file := image.Pt(SquareSide, SquareSide), name
			if story {
				want, file = image.Pt(StoryWidth, StoryHeight), name+"-story"
			}
			t.Run(file, func(t *testing.T) {
				t.Parallel()
				b, err := DrawStat(c)
				if err != nil {
					t.Fatal(err)
				}
				img, err := png.Decode(bytes.NewReader(b))
				if err != nil || img.Bounds().Size() != want {
					t.Fatalf("%v %v", img.Bounds(), err)
				}
				if again, _ := DrawStat(c); !bytes.Equal(b, again) {
					t.Error("drawn differently the second time")
				}
				if dir := os.Getenv("CARD_OUT"); dir != "" {
					if err := os.WriteFile(filepath.Join(dir, "stat-"+file+".png"), b, 0o644); err != nil {
						t.Fatal(err)
					}
				}
			})
		}
	}
	if _, err := DrawStat(Stat{Kind: "salary"}); err == nil {
		t.Error("a card of nothing known")
	}
	if _, err := DrawStat(Stat{Kind: "animal", Animal: "unicorn"}); err == nil {
		t.Error("an animal nobody drew")
	}
}

// A name in letters the card's face doesn't have is left out, never drawn as boxes.
func TestStatNames(t *testing.T) {
	for name, want := range map[string]bool{"Мила": true, "Georgi 98": true, "ÀéíüŠćŘȘŁž ѝЇҐЎ": true, "": false, "名前": false, "Ελένη": false} {
		if CanSign(name) != want {
			t.Errorf("%s: %v", name, !want)
		}
	}
}
