// How the game says its numbers: a share of players („58 %“), the close answers beside a score's right ones, how a
// game's own players did with a question, and a count with its noun.

import type { Crowd, Mark, Spread } from "./types.ts";

/** Where a share of a spread's range a number lies (0 its low end, 1 its high), and the number at a share of it. */
function scaleOf(s: Spread): { pos: (v: number) => number; value: (x: number) => number } {
  const log = !!s.log && s.lo > 0;
  return {
    pos: (v) => (log ? (v <= 0 ? -1 : Math.log(v / s.lo) / Math.log(s.hi / s.lo)) : (v - s.lo) / (s.hi - s.lo || 1)),
    value: (x) => (log ? s.lo * (s.hi / s.lo) ** x : s.lo + x * (s.hi - s.lo)),
  };
}

/** Everyone's guesses at a number, on a range wide enough to take the player's own in (`mine`), so that their bar
 * stands beside the answer's: as many parts as before over the wider range, each part's guesses spread over the new
 * parts it overlaps. Those beyond the first range stay beyond the bars (where in the wider one they lie isn't known).
 * The spread as it was where `mine` is in it already (or, on a log scale, isn't above nothing). */
export function widen(s: Spread, mine: number): Spread {
  if ((mine >= s.lo && mine <= s.hi) || (s.log && mine <= 0)) return s;
  const n = s.bins.length;
  const wide: Spread = { ...s, lo: Math.min(s.lo, mine), hi: Math.max(s.hi, mine), bins: Array(n).fill(0) };
  const was = scaleOf(s);
  const now = scaleOf(wide);
  s.bins.forEach((x, i) => {
    const from = now.pos(was.value(i / n)) * n;
    const to = now.pos(was.value((i + 1) / n)) * n;
    for (let j = Math.max(0, Math.floor(from)); j < Math.min(n, Math.ceil(to)); j++) {
      const overlap = Math.min(to, j + 1) - Math.max(from, j);
      wide.bins[j] = (wide.bins[j] ?? 0) + (x * overlap) / (to - from || 1);
    }
  });
  return wide;
}

/** A spread's bars: each part's guesses, and those who typed the answer in the answer's part (`truth`), with the part a
 * number falls in (`bin`, the nearest end's for one beyond the range). */
export function barsOf(s: Spread, answer: number): { bins: number[]; truth: number; bin: (v: number) => number } {
  const n = s.bins.length;
  const { pos } = scaleOf(s);
  const bin = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(pos(v) * n)));
  const truth = bin(answer);
  return { bins: s.bins.map((x, i) => x + (i === truth ? (s.exact ?? 0) : 0)), truth, bin };
}

/** A spread's bars as the answer draws them: every guess the sentence under them counts (closerThan), so the two
 * agree. Its parts on a range that takes the player's own number in (widen), so their bar stands beside the answer's;
 * those beyond the range a guess scores in on a bar at its end (`beyond`), where there are any. A player's own number
 * beyond it where others' are too is on that end's bar with them: where in it they lie isn't known, so a range widened
 * for it would draw them wrong. With the answer's column (`truth`, those who typed it in it) and the player's (`yours`,
 * -1 for none). */
export function plotOf(
  all: Spread,
  answer: number,
  mine: number | null,
): { s: Spread; columns: number[]; beyond: boolean[]; truth: number; yours: number } {
  const side = mine === null ? 0 : mine < all.lo ? all.below : mine > all.hi ? all.above : 0;
  const s = mine === null || side > 0 ? all : widen(all, mine);
  const { bins, truth, bin } = barsOf(s, answer);
  const under = s.below > 0 ? 1 : 0;
  const over = s.above > 0 ? 1 : 0;
  const columns = [...(under ? [s.below] : []), ...bins, ...(over ? [s.above] : [])];
  const beyond = columns.map((_, i) => i < under || i >= under + bins.length);
  let yours = -1;
  if (mine !== null && mine < s.lo) yours = under ? 0 : -1;
  else if (mine !== null && mine > s.hi) yours = over ? columns.length - 1 : -1;
  else if (mine !== null) yours = bin(mine) + under;
  return { s, columns, beyond, truth: truth + under, yours };
}

/** All of a spread's guesses: its parts, those beyond them and those that typed the answer. */
const totalOf = (s: Spread) => s.below + s.above + (s.exact ?? 0) + s.bins.reduce((a, b) => a + b, 0);

/** Where the middle half of everyone's guesses fell (from a quarter of them to three quarters, from the lowest): every
 * guess counted, the answer typed a point at it, each part's guesses spread evenly over it, those beyond the range at
 * its ends. The two ends the same where more than half typed the answer. */
export function middleHalf(s: Spread, answer: number): [number, number] {
  const n = s.bins.length;
  const { pos, value } = scaleOf(s);
  const total = totalOf(s) || 1;
  // The guesses in order along the range, as pieces of it [from, to] (shares of the range) with their share.
  const p = Math.min(1, Math.max(0, pos(answer)));
  const exact = s.exact ?? 0;
  const pieces: [number, number, number][] = [[0, 0, s.below]];
  s.bins.forEach((x, i) => {
    const [from, to] = [i / n, (i + 1) / n];
    if (p > from && p < to) pieces.push([from, p, x * (p - from) * n], [p, p, exact], [p, to, x * (to - p) * n]);
    else pieces.push(...(p === from ? [[p, p, exact] as [number, number, number]] : []), [from, to, x]);
  });
  if (p === 1) pieces.push([1, 1, exact]);
  pieces.push([1, 1, s.above]);
  const at = (q: number) => {
    let sum = 0;
    for (const [from, to, x] of pieces) {
      const share = x / total;
      if (share && q <= sum + share) return value(from + ((q - sum) / share) * (to - from));
      sum += share;
    }
    return value(1);
  };
  return [at(0.25), at(0.75)];
}

/** How many of everyone's guesses (a share, 0 to 1) were further off the answer than the player's (`mine`), strictly:
 * each part of the range as far as it lies further off (its guesses spread evenly over it), and those beyond the range
 * where the player's distance ends inside it. Those who typed the answer are never further (nor, a tie, when the
 * player typed it too). */
export function closerThan(s: Spread, answer: number, mine: number): number {
  const n = s.bins.length;
  const { value } = scaleOf(s);
  const total = totalOf(s);
  if (!total) return 0;
  const d = Math.abs(mine - answer);
  const [a, b] = [answer - d, answer + d];
  let far = (a > s.lo ? s.below : 0) + (b < s.hi ? s.above : 0);
  s.bins.forEach((x, i) => {
    const [from, to] = [value(i / n), value((i + 1) / n)];
    const out = Math.max(0, Math.min(to, a) - from) + Math.max(0, to - Math.max(from, b));
    far += x * Math.min(1, out / (to - from || 1));
  });
  return far / total;
}

/** A share as the game writes it: „58 %“, and „под 1 %“ for what rounds to nothing but isn't. */
export function percent(x: number): string {
  return x > 0 && x < 0.005 ? "под 1\u00a0%" : `${Math.round(x * 100)}\u00a0%`;
}

/** The close answers beside a score's right ones („ · 1 близо“, glued to the score: the dot never starts a line), ""
 * for none: they count as not right, but a game of near misses never reads as nothing. */
export function closeWords(trail: Mark[] = []): string {
  const n = closeCount(trail);
  return n ? `\u00a0· ${n}\u00a0близо` : "";
}

/** How many of a run's answers were close („близо“), not right, of those that count. */
const closeCount = (trail: Mark[]) => trail.filter((m) => m?.close && !m.right && !m.void).length;

/** The share of players right at or under which a right answer is a rare one, told in gold: a quarter. */
export const rare = 0.25;

/** A crowd as the player sees it with their answer: the others' (as the server counts them: the day's are the others',
 * and everyone's ever has this answer only once it's counted again), with the player's own answer counted in — `mine`,
 * the place of the option they picked (-1: none, or a kind without options), and whether it was right — so that what
 * they picked never reads „0%“, and the shares and the line under them add up. */
export function withOwn(c: Crowd, mine: number, right: boolean): Crowd {
  const n = c.answers;
  const picks = c.picks?.map((x, i) => (x * n + (i === mine ? 1 : 0)) / (n + 1));
  return { ...c, answers: n + 1, right: (c.right * n + (right ? 1 : 0)) / (n + 1), picks };
}
