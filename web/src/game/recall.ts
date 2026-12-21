// Practice reuses the answers in an already completed review. No tolerance bands, points or player state.
import type { Answer, Reveal, Reviewed, View } from "./types.ts";

/** A fresh arrangement, and both directions through it: where an old answer is now, and the items in their new places. */
function shuffle(n: number, right?: number[]) {
  const places = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [places[i], places[j]] = [places[j] as number, places[i] as number];
  }
  // Avoid the exact same arrangement. As in bank.Order.Deal, no more than one row starts in its
  // right place. Among the four rotations of four rows there are always at least two such arrangements.
  for (let turn = 0; turn < n; turn++) {
    if (places.some((p, i) => p !== i) && (!right || places.filter((p, i) => p === right[i]).length < 2)) break;
    places.push(places.shift() as number);
  }
  return {
    at: (old: number) => places.indexOf(old),
    move: <T>(items: T[]) => places.map((i) => items[i] as T),
  };
}

/** Practise the answer itself. The letters and positions may change, with their key and credits, only in
 * this exercise. The original review, its answers and everyone's percentages stay as they were. */
export function practiceDeal(item: Pick<Reviewed, "view" | "reveal">): { view: View; reveal: Reveal } {
  const view = { ...item.view };
  const reveal = { ...item.reveal, crowd: undefined };
  switch (view.type) {
    case "choice":
    case "clues": {
      const options = shuffle(
        view.choices?.length ?? (view.type === "choice" && view.pictures ? view.pictures.length : 0),
      );
      if (view.choices) view.choices = options.move(view.choices);
      if (reveal.pick !== undefined) reveal.pick = options.at(reveal.pick);
      if (view.type === "choice" && view.pictures) {
        view.pictures = options.move(view.pictures);
        if (reveal.names) reveal.names = options.move(reveal.names);
        if (reveal.credits) reveal.credits = options.move(reveal.credits);
      }
      if (view.type === "clues") {
        view.clues = reveal.clues ?? view.clues;
        view.stepsMs = [];
        view.worth = undefined;
        view.lengths = undefined;
      }
      break;
    }
    case "order": {
      const rows = shuffle(view.items.length, reveal.order);
      view.items = rows.move(view.items);
      reveal.order = reveal.order?.map(rows.at);
      if (reveal.values) reveal.values = rows.move(reveal.values);
      break;
    }
    case "match": {
      const left = shuffle(view.left.length);
      const right = shuffle(view.right.length);
      view.left = left.move(view.left);
      view.right = right.move(view.right);
      if (reveal.pairs) reveal.pairs = left.move(reveal.pairs).map(right.at);
      if (reveal.decoy !== undefined) reveal.decoy = right.at(reveal.decoy);
      break;
    }
    case "split": {
      const cards = shuffle(view.items.length);
      view.items = cards.move(view.items);
      if (reveal.sides) reveal.sides = cards.move(reveal.sides);
      break;
    }
  }
  return { view, reveal };
}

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
