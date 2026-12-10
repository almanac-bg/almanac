// Вечерта's rules as the page reads them (play/evening.go has them all): what the evening sends, which of its moments
// a time is in, and its words that depend on nothing but numbers. The page itself is screens/evening.ts.

import { ordinal } from "../lib/ordinal.ts";

/** A face in the hall's ring: the round it went out at (none: still in). */
export interface HallFace {
  face: number;
  out?: number;
}

/** A player the hall names: the final's two, the winners (a visitor gets faces alone). */
export interface Who {
  name: string;
  face: number;
}

/** The question of a step: its round (0: the final's), how many were in as it was asked, its words and options, and
 * once settled the right one (a true-or-not's 0 true, 1 false) and how many went out at it. */
export interface EveQuestion {
  n: number;
  round: number;
  left: number;
  chapter: string;
  text: string;
  type: "choice" | "truefalse";
  choices?: string[];
  right?: number;
  out?: number;
}

/** The player's part: their face; with a seat, whether it's late (watching), the round they went out at and their
 * place; their answer to the question now, and once settled whether it was right. */
export interface EveMe {
  face: number;
  seat: boolean;
  late?: boolean;
  out?: number;
  place?: number;
  pick?: number;
  right?: boolean;
}

/** Вечерният брой: the day's question the fewest knew. */
export interface Paper {
  text: string;
  type: string;
  known: number;
  wrong?: string;
  wrongShare?: number;
  right?: string;
  truth?: boolean;
  number?: number;
  unit?: string;
}

/** The evening as the server sends it (play.Evening): times in ms, by the server's clock. */
export interface Evening {
  day: string;
  now: number;
  opens: number;
  starts: number;
  clock: number;
  step: number;
  settle: number;
  played: boolean;
  seats: number;
  /** The seats it was dealt for, which every place is of. */
  of?: number;
  /** Called off: no questions to deal, or the server away for more than a step mid-game. */
  off?: boolean;
  watching: number;
  dealt: boolean;
  rounds: number;
  in: number;
  final?: number;
  ended?: number;
  ring: HallFace[];
  q?: EveQuestion;
  two?: Who[];
  winners?: Who[];
  me?: EveMe;
  friends?: string[];
  paper?: Paper;
}

/** The evening as Днес says it (play.EveningLine): today's start, when it ends (the latest it can, until it has), and
 * the player's place last night. */
export interface EveningLine {
  starts: number;
  ends: number;
  last?: { place: number; of: number };
}

/** How many questions the final has at most (play.EveningFinalMost). */
export const finalMost = 5;

/** How long a cut shows after its answer, in a round (the rest of the step is the hall thinning). */
export const answerShows = 3000;

/** Which of the evening's moments a time is in: before the hall opens; one who hasn't played the day (`first`); the
 * hall open; too few at 21:00; a step's question, its clock run out (`closing`), its answer, its cut; the end; and an
 * evening called off (`off`). `k` is the step. */
export type Moment =
  | { is: "closed" | "first" | "open" | "few" | "end" | "off" }
  | { is: "question" | "closing" | "answer" | "cut"; k: number };

export function momentOf(e: Evening, t: number): Moment {
  const over = e.ended !== undefined && e.ended !== null && t >= e.starts + e.ended * e.step;
  const seats = e.of ?? e.seats;
  if (e.off && over) return { is: "off" };
  if (over && e.dealt && seats >= 2) return { is: "end" };
  if (!e.played)
    return t >= e.starts && e.dealt && seats < 2 ? { is: "few" } : { is: t < e.opens ? "closed" : "first" };
  if (t < e.opens) return { is: "closed" };
  if (t < e.starts || !e.dealt) return { is: "open" };
  if (seats < 2) return { is: "few" };
  const k = Math.floor((t - e.starts) / e.step);
  const within = t - e.starts - k * e.step;
  if (within < e.clock) return { is: "question", k };
  if (within < e.settle) return { is: "closing", k };
  // In the final there is no cut: the answer shows the step out.
  const final = e.q?.n === k && e.q.round === 0;
  if (final || within < e.settle + answerShows) return { is: "answer", k };
  return { is: "cut", k };
}

/** The next moment worth asking the server at, after t: the hall opening, 21:00, a question served, an answer
 * settled (a little after, so that it is), the end. */
export function nextAsk(e: Evening, t: number): number {
  const lag = 300;
  if (t < e.opens) return e.opens;
  if (t < e.starts) return e.starts + lag;
  if (e.ended !== undefined && t >= e.starts + e.ended * e.step) return Number.POSITIVE_INFINITY;
  const k = Math.floor((t - e.starts) / e.step);
  const settled = e.starts + k * e.step + e.settle + lag;
  return t < settled ? settled : e.starts + (k + 1) * e.step + lag;
}

/** „Кръг 2 от 5“, or „Финал“. */
export function roundWords(q: EveQuestion, rounds: number): string {
  return q.round ? `Кръг ${q.round} от ${Math.max(rounds, q.round)}` : "Финал";
}

/** How many play the round, and where half of them go on: „19 играят · половината минават в кръг 3“ (or „във
 * финала“): none goes on before the cut (review 2026-12-10). */
export function leftWords(q: EveQuestion): string {
  const on = Math.ceil(q.left / 2);
  const where = on <= 2 ? "във финала" : `в кръг ${q.round + 1}`;
  return `${q.left} играят · половината минават ${where}`;
}

/** A place, as Вечерта says it: „4‑то място от 37“. */
export function placeWords(place: number, of: number): string {
  return `${ordinal(place, "n")} място от ${of}`;
}

/** The time to a moment, in words: „3 ч 12 мин“, „12 мин“, under a minute „по-малко от минута“. */
export function untilWords(ms: number): string {
  const min = Math.ceil(ms / 60_000);
  if (ms < 60_000) return "по-малко от минута";
  const h = Math.floor(min / 60);
  return h ? `${h} ч ${min % 60} мин` : `${min} мин`;
}

/** The countdown in the hall: „4:12“. */
export function countdownWords(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** When an evening ends, as the page knows it: exactly once it has, else the latest it can (its rounds and the
 * final's most), and until it's dealt, `latest` (Днес's, by the seats so far). */
export function endOf(e: Evening, latest: number): number {
  if (e.ended !== undefined && e.ended !== null) return e.starts + e.ended * e.step;
  return e.dealt ? e.starts + (e.rounds + finalMost) * e.step : latest;
}

/** The evening's line on the day's result, by the time: when, open, or playing (over, the line goes). `at` is the
 * start's time of day („21:00“). */
export function lineWords(l: EveningLine, t: number, at: string): string {
  if (t < l.starts - 10 * 60_000) return `Днес в ${at} · след ${untilWords(l.starts - t)}`;
  return t < l.starts ? "Залата е отворена" : "Играе се сега";
}
