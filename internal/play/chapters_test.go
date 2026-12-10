package play

import "testing"

// A chapter of the book is one of the bank's: „Микс“ (every chapter at once) and „България“ are none.
func TestOnlyTheBanksChapters(t *testing.T) {
	w := setup(t)
	for _, chapter := range []string{"mix", "bulgaria", "nosuch", ""} {
		if w.g.IsChapter(chapter) {
			t.Errorf("%q is a chapter", chapter)
		}
	}
	if !w.g.IsChapter("history") {
		t.Error("history isn't a chapter")
	}
}
