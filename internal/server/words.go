package server

import (
	"strconv"
	"strings"

	"github.com/almanac-bg/almanac/internal/play"
)

// withWord is „с“ or „със“ before a word, a name or a number (play.WithWord).
func withWord(text string) string { return play.WithWord(text) }

// sayInt is a whole number as the game writes it (the client's formatNumber, web/src/lib/words.ts): a no-break space
// between thousands from 10 000 up, the minus sign „−“ below zero: „15 448“, „1380“.
func sayInt(n int) string {
	s := strconv.Itoa(n)
	sign := ""
	if n < 0 {
		sign, s = "−", s[1:]
	}
	if len(s) <= 4 {
		return sign + s
	}
	var b strings.Builder
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteRune(' ')
		}
		b.WriteRune(c)
	}
	return sign + b.String()
}
