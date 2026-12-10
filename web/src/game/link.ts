// A shared link is a question (the owner, 2026-12-09, v7; play/share.go): opened the same day by someone who hasn't
// started the day's ten, the run deals the link's question first, the dare over it („Мария го знаеше. Само 41 % го
// знаят. А ти?“); answered, the link's result takes the stage: got it or not, its fact as the book has it now, how
// whoever shared it did, and the way on to the other nine. Its words, apart from where they're drawn (run.ts draws
// them and plays the run; screens/today.ts opens it).

import type { Mark } from "./types.ts";

/** What a shared link says of its question (play.Share, play.Asked): its place in the issue, how many in a hundred
 * know it (−1: too few to say), and whose it was, by first name ("" for „Някой“); with the sharer's score. */
export interface LinkDare {
  n: number;
  known: number;
  name: string;
  /** The named sharer's face, beside their name (none for „Някой“). */
  face?: number;
  rights: number;
  of: number;
  /** The day, and its name if it has one (bank.DayName): the link's result's masthead. */
  day?: string;
  national?: string;
}

/** Whoever shared it, as the link says them: their first name, or „Някой“. */
export const sharer = (l: LinkDare): string => l.name || "Някой";

/** How many know it, in the dare's words: „Само 41 % го знаят.“ under half, „81 % го знаят.“ from half; "" for too
 * few to say (internal/card, KnownWords: the card's words). */
export function knownWords(known: number): string {
  if (known < 0) return "";
  return known < 50 ? `Само ${known} % го знаят.` : `${known} % го знаят.`;
}

/** The dare after the sharer's name: „ го знаеше. Само 41 % го знаят. А ти?“ */
export function dareWords(l: LinkDare): string {
  const known = knownWords(l.known);
  return ` го знаеше. ${known ? `${known} ` : ""}А ти?`;
}

/** The link's result, big: „Позна го. Знаят го само 41 %.“, or „Мария го знаеше. Ти още не.“ */
export function bigLine(l: LinkDare, hit: boolean): string {
  if (!hit) return `${sharer(l)} го знаеше. Ти още не.`;
  if (l.known < 0) return "Позна го.";
  return l.known < 50 ? `Позна го. Знаят го само ${l.known} %.` : `Позна го. Знаят го ${l.known} %.`;
}

/** After the sharer's name, how they did and what's left (`rest`, the questions that count after this one): „ изкара 7
 * от 10 днес. Останалите 9 те чакат.“; missed, the score to reach, where the rest can reach it. */
export function scoreWords(l: LinkDare, hit: boolean, rest: number): string {
  const ask = hit || l.rights > rest ? `Останалите ${rest} те чакат.` : `Ще стигнеш ли ${l.rights} в другите ${rest}?`;
  return ` изкара ${l.rights} от ${l.of} днес. ${ask}`;
}

/** How the link's result shows its fact: as the book has it after the answer, as the server says (Result.ink,
 * Result.pencil): written in ink by it, in pencil to come back, or neither (a fact the book had already: paper alone). */
export const linkFact = (r: { ink?: boolean; pencil?: boolean }): "ink" | "pencil" | "plain" =>
  r.ink ? "ink" : r.pencil ? "pencil" : "plain";

/** The way on from the link's result: against the sharer by name, or the rest by number. */
export const goWords = (l: LinkDare, rest: number): string =>
  l.name ? `Играй срещу ${l.name}` : `Играй останалите ${rest}`;

/** A run's trail in the issue's order (play.IssueTrail): as dealt, unless it dealt a shared link's question first
 * (`first`); then each mark in its question's place, and a place not reached yet empty (the dial leaves it as it
 * was). */
export function issueMarks(trail: Mark[], first: number | undefined): (Mark | undefined)[] {
  if (first === undefined) return trail;
  const out: (Mark | undefined)[] = [];
  trail.forEach((m, step) => {
    out[step === 0 ? first : step <= first ? step - 1 : step] = m;
  });
  return Array.from(out); // no holes: a place not reached is undefined
}
