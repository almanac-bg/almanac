package play

import "testing"

// A shared day is its score and its shape: each of the ten in its place, a question that counts for nobody kept apart
// (it has no place in the score), a close answer apart from a right one and from a wrong one.
func TestShareShape(t *testing.T) {
	s := State{Trail: []Mark{
		{Right: true}, {Right: true}, {}, {Right: true}, {Void: true},
		{Right: true}, {Close: true}, {Right: true}, {Right: true}, {},
	}}
	sh := Share{Code: "k4f2m7qa", Day: "2026-11-20", Issue: Issue("2026-11-20"), Shape: shapeOf(s.Trail)}
	if sh.Shape != "1101312110" || sh.Counted() != 9 {
		t.Fatalf("shape %q, of %d", sh.Shape, sh.Counted())
	}
	if PointsWords(640) != "640 точки" || PointsWords(1) != "1 точка" || PointsWords(0) != "0 точки" {
		t.Fatal(PointsWords(640), PointsWords(1))
	}
	if got := sh.Path(); got != "/d/9-k4f2m7qa" {
		t.Fatalf("the path: %q", got)
	}
}

// An issue's day is the day whose issue it is.
func TestIssueDay(t *testing.T) {
	for _, day := range []string{FirstIssue, "2026-11-20", "2027-03-01", "2028-02-29"} {
		if got := IssueDay(Issue(day)); got != day {
			t.Errorf("%s: %s", day, got)
		}
	}
	if IssueDay(0) != "" {
		t.Error("issue 0")
	}
	if DateWords("2026-11-20") != "20 ноември" {
		t.Error(DateWords("2026-11-20"))
	}
}

// A card's points must be ones its shape could be worth: none above a hundred for each right or close answer, and
// some exactly when there is one.
func TestFits(t *testing.T) {
	for _, c := range []struct {
		shape  string
		points int
		fits   bool
	}{
		{"1101312110", 640, true}, {"1101312110", 700, true}, {"1101312110", 701, false},
		{"0000000000", 0, true}, {"0000000000", 10, false}, {"0000000020", 0, false}, {"0000000020", 40, true},
		{"1111111111", 1000, true}, {"1111111111", -1, false},
	} {
		if got := Fits(c.shape, c.points); got != c.fits {
			t.Errorf("%s with %d: %v", c.shape, c.points, got)
		}
	}
}
