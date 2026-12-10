package bank

import "testing"

// Orthodox Easter as the church keeps it, and the name days that move with it, beside the fixed ones and the national
// days first.
func TestDayName(t *testing.T) {
	for year, want := range map[int]string{2024: "2024-05-05", 2025: "2025-04-20", 2026: "2026-04-12",
		2027: "2027-05-02", 2028: "2028-04-16", 2030: "2030-04-28"} {
		if got := orthodoxEaster(year).Format("2006-01-02"); got != want {
			t.Errorf("Easter %d: %s, want %s", year, got, want)
		}
	}
	for day, want := range map[string]string{
		"2026-12-06": "Никулден", "2026-01-07": "Ивановден", "2026-03-03": "Освобождението", "2026-05-06": "Гергьовден",
		"2026-02-28": "Тодоровден", "2026-04-04": "Лазаровден", "2026-04-05": "Цветница", "2026-04-12": "Великден",
		"2027-06-10": "Спасовден", "2026-12-10": "", "nonsense": "", "2026-12-04": "Варвара", "2026-10-19": "Иван Рилски",
		"2040-05-06": "Великден", "2031-03-01": "Баба Марта", "2033-06-02": "Денят на Ботев",
	} {
		if got := DayName(day); got != want {
			t.Errorf("%s: %q, want %q", day, got, want)
		}
	}
}
