// The last change of lead in a duel, seen from either side. Use the actual points (including partial credit),
// never the number of right answers. The server alone calls the result.
import { count, pointsWords, withWord } from "../lib/words.ts";
import type { DuelMark, DuelView } from "../screens/duel.ts";
import { shortName } from "./knew.ts";

export const markPoints = (m?: DuelMark) => m?.points ?? (m?.right ? 100 : 0);

export interface DuelStory {
  title: string;
  line: string;
  /** Which question to highlight and open in the review, from zero. */
  at?: number;
}

const ordinal = [
  "първия",
  "втория",
  "третия",
  "четвъртия",
  "петия",
  "шестия",
  "седмия",
  "осмия",
  "деветия",
  "последния",
];

export function duelStory(d: DuelView): DuelStory {
  const name = shortName(d.opponent?.name ?? "Съперникът");
  const mine = d.you?.marks ?? [];
  const theirs = d.opponent?.marks ?? [];
  const margin = (d.you?.points ?? 0) - (d.opponent?.points ?? 0);
  const win = d.state === "won";
  const diff = pointsWords(Math.abs(margin));
  const title = !margin ? "Рамо до рамо" : `${Math.abs(margin) <= 100 ? "Само " : ""}${diff} разлика`;
  const fallback = {
    title,
    line: !margin
      ? "Имате еднакъв брой точки."
      : win
        ? `Печелиш дуела ${withWord(name)}.`
        : `${name} печели този дуел.`,
  };
  // No invented turning point when a game was cut short or the marks are incomplete.
  if (mine.length !== 10 || theirs.length !== 10) return fallback;
  let a = 0;
  let b = 0;
  const gaps = mine.map((m, i) => {
    a += markPoints(m);
    b += markPoints(theirs[i]);
    return a - b;
  });
  if (a !== d.you?.points || b !== d.opponent?.points) return fallback;
  const gap = a - b;
  // Walk back over the final lead (or tie) to when it started.
  let at = gaps.length - 1;
  while (at > 0 && Math.sign(gaps[at - 1] ?? 0) === Math.sign(gap)) at--;
  const before = gaps[at - 1] ?? 0;
  const when = `на ${ordinal[at]} въпрос`;
  if (!gap) {
    if (!at) return { title, line: "След всеки от десетте въпроса бяхте наравно." };
    const madeUp = pointsWords(Math.abs(before));
    return {
      title: at === 9 ? "Точно навреме" : title,
      line:
        before < 0
          ? `Навакса ${madeUp} ${when} и изравни резултата.`
          : `${name} навакса ${madeUp} ${when} и изравни резултата.`,
      at,
    };
  }
  if (at === 9 && !before && (gaps[7] ?? 0) * gap < 0) {
    return {
      title: win ? "Обрат на финала" : title,
      line: win
        ? "Изравни на деветия въпрос и спечели с последния отговор."
        : `${name} изравни на деветия въпрос и те изпревари на последния.`,
      at,
    };
  }
  if (at === 9)
    return {
      title: win ? (before ? "Обрат на финала" : "Решаващ отговор") : title,
      line: before
        ? win
          ? `Стопи разлика от ${pointsWords(-before)} и поведе ${when}.`
          : `${name} навакса ${pointsWords(before)} и поведе ${when}.`
        : `След деветия въпрос бяхте наравно. ${win ? "Спечели" : `${name} спечели`} с последния отговор.`,
      at,
    };
  if (win && d.you?.points === 1000)
    return { title: "Без грешка!", line: "По 100 точки на всеки от десетте въпроса.", at };
  const leader = win ? "Поведе" : `${name} поведе`;
  return { title: win && before ? "Обрат!" : title, line: `${leader} ${when} и задържа преднината си докрай.`, at };
}

/** The pair's record counts games, unlike the big numbers on the result. */
export function duelRecord(d: DuelView): string {
  const { won = 0, lost = 0, drawn = 0 } = d.record ?? {};
  if (!won && !lost && !drawn) return "Първи дуел помежду ви";
  const lead = Math.max(won, lost);
  const leader = won > lost ? "Водиш" : `${shortName(d.opponent?.name ?? "Съперникът")} води`;
  const wins =
    won === lost
      ? won
        ? `По ${count(lead, "победа", "победи")}`
        : ""
      : `${leader} ${withWord(String(lead))} на ${Math.min(won, lost)} по победи`;
  return [wins, drawn ? count(drawn, "равенство", "равенства") : ""].filter(Boolean).join(" · ");
}
