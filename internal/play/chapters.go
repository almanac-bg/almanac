package play

import (
	"slices"

	"github.com/almanac-bg/almanac/internal/bank"
)

// IsChapter is whether a chapter is one of the bank's: a chapter of the book.
func (g *Game) IsChapter(id string) bool {
	return slices.ContainsFunc(g.Bank().Categories, func(c bank.Category) bool { return c.ID == id })
}
