// Статистики's sums and sentences, apart from its screen (screens/statistics.ts): what a player's numbers say, and when
// they say enough to be said. A sentence claims a difference (a strongest topic, an hour of the day) only where there
// are answers enough behind it; with fewer, the numbers stand by themselves.

import { count, dateWords, formatNumber, withWord } from "./words.ts";

/** Some of the issue's questions (play.Tally): how many asked and known; and over those that compare, how many, how
 * many known, and the share everyone knew (0 to 1). */
export interface Tally {
  id: string;
  asked: number;
  right: number;
  compared?: number;
  mine?: number;
  all?: number;
}

/** An issue finished (play.DayStat): `all` everyone's points on average, where it compares. */
export interface DayStat {
  day: string;
  issue: number;
  points: number;
  asked: number;
  right: number;
  all?: number;
}

/** From how many questions a share is said as a percent: under it, each answer shows for itself. */
export const enough = 3;
/** From how many questions one topic, kind or level is said to be stronger than another. */
export const sure = 6;

/** The share known, in percent: 100 only for all of them, 0 only for none. */
export function percent(t: { asked: number; right: number }): number {
  if (!t.asked || !t.right) return 0;
  return t.right === t.asked ? 100 : Math.min(99, Math.max(1, Math.round((100 * t.right) / t.asked)));
}

/** Only answers to the same questions on finished days. A comparison can cover less than the whole period. */
export function comparison(t: Tally) {
  const asked = t.compared ?? 0;
  if (asked < enough) return null;
  const mine = percent({ asked, right: t.mine ?? 0 });
  const all = Math.round(100 * (t.all ?? 0));
  return { mine, all, asked, by: mine - all };
}

/** Everyone's share in percent, to stand beside the player's; null where the two wouldn't be of the same thing. Some
 * of the questions may not compare yet (today's): the player's share of all of them must then be, within three points,
 * their share of those that do, and on the same side of everyone's. */
export function everyone(t: Tally): number | null {
  const n = t.compared ?? 0;
  if (n < enough || n < 0.8 * t.asked) return null;
  const [shown, fair, all] = [t.right / t.asked, (t.mine ?? 0) / n, t.all ?? 0];
  return Math.abs(shown - fair) <= 0.03 && (shown - all) * (fair - all) >= 0 ? Math.round(100 * all) : null;
}

/** Many tallies as one. */
export function sum(list: Tally[]): Tally {
  const out = { id: "", asked: 0, right: 0, compared: 0, mine: 0, all: 0 };
  for (const t of list) {
    out.asked += t.asked;
    out.right += t.right;
    out.compared += t.compared ?? 0;
    out.mine += t.mine ?? 0;
    out.all += (t.all ?? 0) * (t.compared ?? 0);
  }
  out.all = out.compared ? out.all / out.compared : 0;
  return out;
}

/** The strongest and the weakest of some tallies, where there are answers enough to tell them apart (`sure` each, and
 * fifteen points between them); null where there aren't. */
export function ends(list: Tally[]): [best: Tally, worst: Tally] | null {
  const said = list.filter((t) => t.asked >= sure).sort((a, b) => b.right / b.asked - a.right / a.asked);
  const best = said[0];
  const worst = said.at(-1);
  if (!best || !worst || percent(best) - percent(worst) < 15) return null;
  if (said[1] && percent(best) === percent(said[1])) return null;
  return [best, worst];
}

/** A topic's name as a sentence begins with it, and whether it's of many: „Историята ти е в кръвта“, „Технологиите ти
 * са в кръвта“. */
export const topicWords: Record<string, [name: string, many?: boolean]> = {
  general: ["Общата култура"],
  science: ["Науката"],
  history: ["Историята"],
  geography: ["Географията"],
  movies: ["Киното"],
  music: ["Музиката"],
  sports: ["Спортът"],
  technology: ["Технологиите", true],
  literature: ["Изкуството"],
  nature: ["Природата"],
};

/** The questions' kinds and levels, as a row names them. */
export const kindWords: Record<string, string> = {
  choice: "Избор",
  truefalse: "Вярно или не",
  number: "Число",
  order: "Подреди",
  match: "Свържи",
  split: "Раздели",
  clues: "Подсказки",
};
export const levelWords: Record<string, string> = { easy: "Лесни", medium: "Средни", hard: "Трудни" };

/** The hours an issue is mostly begun in: the shortest run of them (up to four, past midnight too) that holds half the
 * issues; null where there's none, or fewer than five issues. */
export function favourite(hours: number[]): { from: number; to: number; share: number } | null {
  const all = hours.reduce((a, b) => a + b, 0);
  if (all < 5) return null;
  for (let wide = 1; wide <= 4; wide++) {
    let best = 0;
    let from = 0;
    for (let h = 0; h < 24; h++) {
      let n = 0;
      for (let i = 0; i < wide; i++) n += hours[(h + i) % 24] ?? 0;
      if (n > best) [best, from] = [n, h];
    }
    if (best >= all / 2) return { from, to: (from + wide) % 24, share: percent({ right: best, asked: all }) };
  }
  return null;
}

/** A length of time in seconds, to a tenth: „8,2 секунди“. */
export function secondsWords(ms: number): string {
  const s = Math.round(ms / 100) / 10;
  return `${formatNumber(s, 0.1)} ${s === 1 ? "секунда" : "секунди"}`;
}

/** How a tempo (the player's time over everyone's) is said, where it's a tenth off at least: „с 18% по-бързо“. */
export function tempoWords(tempo?: number): string {
  if (!tempo) return "";
  const off = Math.round(100 * Math.abs(1 - tempo));
  return off < 10 ? "" : `${withWord(`${off}%`)} ${tempo < 1 ? "по-бързо" : "по-бавно"}`;
}

const monthNames = [
  "Януари",
  "Февруари",
  "Март",
  "Април",
  "Май",
  "Юни",
  "Юли",
  "Август",
  "Септември",
  "Октомври",
  "Ноември",
  "Декември",
];

/** A period's name on its tab: „От началото“, „2027“, „Юни“; a month of a year before `year` with its year. */
export function periodWords(period: string, year = ""): string {
  if (!period) return "От началото";
  const [y = "", m] = period.split("-");
  if (!m) return y;
  const name = monthNames[Number(m) - 1] ?? "";
  return y === year ? name : `${name} ${y}`;
}

/** The questions of the topics by month, the first first: every topic's in one. */
export function byMonth(topics: { months?: Tally[] }[]): Tally[] {
  const ids = [...new Set(topics.flatMap((t) => (t.months ?? []).map((m) => m.id)))].sort();
  return ids.map((id) => ({ ...sum(topics.flatMap((t) => (t.months ?? []).filter((m) => m.id === id))), id }));
}

/** From how many questions a month's or a year's share is set beside another's: three issues. */
export const monthEnough = 30;

/** What changed in a period (a month, a year) since the one before it that was played, from the topics' months over
 * all of the player's time: how many points of percent, and the topic that rose the most (fifteen at least, ten
 * questions in each). Null with nothing before it, or too little in either. */
export function change(
  topics: { id: string; months?: Tally[] }[],
  period: string,
): { since: string; by: number; best?: string } | null {
  if (!period) return null;
  const of = (t: { months?: Tally[] }, p: string) => sum((t.months ?? []).filter((m) => m.id.startsWith(p)));
  const whole = (p: string) => sum(topics.map((t) => of(t, p)));
  const before = [...new Set(byMonth(topics).map((m) => m.id.slice(0, period.length)))].filter((p) => p < period);
  const since = before.at(-1);
  if (!since || whole(since).asked < monthEnough || whole(period).asked < monthEnough) return null;
  const [rise, next] = topics
    .map((t) => ({ id: t.id, was: of(t, since), now: of(t, period) }))
    .filter((t) => t.was.asked >= 10 && t.now.asked >= 10)
    .map((t) => ({ id: t.id, by: percent(t.now) - percent(t.was) }))
    .sort((a, b) => b.by - a.by);
  return {
    since,
    by: percent(whole(period)) - percent(whole(since)),
    best: rise && rise.by >= 15 && rise.by !== next?.by ? rise.id : undefined,
  };
}

/** A calendar's month: its name, how many days stand empty before its first (Monday first), and its days as dates. */
export interface Month {
  id: string;
  name: string;
  before: number;
  days: string[];
}

/** The months from one day to another, a year of them at most, the latest kept. */
export function monthsOf(from: string, to: string): Month[] {
  const out: Month[] = [];
  const [y0 = 0, m0 = 1] = from.split("-").map(Number);
  const [y1 = 0, m1 = 1] = to.split("-").map(Number);
  for (let n = Math.max(y0 * 12 + m0 - 1, y1 * 12 + m1 - 12); n <= y1 * 12 + m1 - 1; n++) {
    const y = Math.floor(n / 12);
    const m = n % 12;
    const id = `${y}-${String(m + 1).padStart(2, "0")}`;
    const long = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    out.push({
      id,
      name: monthNames[m] ?? "",
      before: (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7,
      days: Array.from({ length: long }, (_, i) => `${id}-${String(i + 1).padStart(2, "0")}`),
    });
  }
  return out;
}

/** How strong an issue's points are, 0 to 4: a day's shade in the calendar. */
export const strength = (points: number): number =>
  points >= 1000 ? 4 : points >= 800 ? 3 : points >= 600 ? 2 : points >= 400 ? 1 : 0;

/** An issue in words, under the chart it's picked in. */
export function dayWords(d: DayStat): string {
  const all = d.all !== undefined ? `, средно за всички ${formatNumber(d.all)}` : "";
  const right = d.asked ? `, ${d.right} от ${d.asked} верни` : "";
  return `Брой ${d.issue}, ${dateWords(d.day)}: ${count(d.points, "точка", "точки")}${right}${all}`;
}
