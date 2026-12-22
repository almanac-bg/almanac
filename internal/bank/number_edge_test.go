package bank

import (
	"encoding/json"
	"testing"
)

// A guess exactly a fifth of the tolerance off is right („много близо“: RightFrom), and one a whole tolerance off is
// worth nothing, on a grid of tenths and hundredths as on one of whole numbers, on either side of the answer.
func TestNumberBoundariesOnADecimalGrid(t *testing.T) {
	for _, c := range []struct {
		answer, step, tolerance float64
		guess                   string
		points                  int
		right                   bool
	}{
		{65, 1, 20, "69", 50, true}, // whole numbers: as documented
		{65, 1, 20, "61", 50, true},
		{65, 1, 20, "85", 0, false},
		{6.5, 0.1, 2, "6.9", 50, true}, // the same question in tenths
		{6.5, 0.1, 2, "6.1", 50, true},
		{4.4, 0.1, 1, "4.6", 50, true},
		{4.4, 0.1, 1, "4.2", 50, true},
		{0.65, 0.01, 0.2, "0.69", 50, true},
		{0.65, 0.01, 0.2, "0.85", 0, false},
		{8.3, 0.1, 2.4, "5.9", 0, false},
	} {
		q := &Number{Head: Head{Type: "number"}, Answer: c.answer, Step: c.step, Scale: "linear", Tolerance: c.tolerance}
		g, err := q.Deal(0).Grade(json.RawMessage(`{"value":` + c.guess + `}`))
		if err != nil {
			t.Fatal(err)
		}
		if g.Points() != c.points || g.Right != c.right {
			t.Errorf("answer %v ± %v, guess %s: %d points, right %v; want %d, %v", c.answer, c.tolerance, c.guess,
				g.Points(), g.Right, c.points, c.right)
		}
	}
}
