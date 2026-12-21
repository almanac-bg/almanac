// Practice reuses the answers in an already completed review. No tolerance bands, points or player state.
import type { Answer, Reveal, View } from "./types.ts";

/** Whether the player recalled the answer exactly. A number is exact to the nearest step of the pad
 * (bank.Number.Exact). A number close enough for credit in a run may still be worth practising. */
export function recalled(view: View, key: Partial<Reveal>, given: Answer | null): boolean {
  if (!given) return false;
  const same = (mine: number[], right?: number[]) =>
    !!right && mine.length === right.length && mine.every((v, i) => v === right[i]);
  switch (view.type) {
    case "choice":
    case "clues":
      return "pick" in given && given.pick === key.pick;
    case "truefalse":
      return "truth" in given && given.truth === key.truth;
    case "number":
      return "value" in given && key.value !== undefined && Math.abs(given.value - key.value) <= view.step / 2 + 1e-9;
    case "order":
      return "order" in given && same(given.order, key.order);
    case "match":
      return "pairs" in given && same(given.pairs, key.pairs);
    case "split":
      return "sides" in given && same(given.sides, key.sides);
  }
}
