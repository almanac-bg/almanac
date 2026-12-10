import assert from "node:assert/strict";
import { test } from "node:test";
import { barsOf, closerThan, closeWords, middleHalf, percent, plotOf, widen, withOwn } from "./numbers.ts";
import type { Mark } from "./types.ts";

const right: Mark = { right: true };
const close: Mark = { right: false, close: true };
const wrong: Mark = { right: false };

test("the player's own answer is in the crowd they're shown: what they picked never reads 0%, and it adds up", () => {
  // Twenty others today, sixteen right (the answer is second), four on the third; the player picked the first.
  const day = { answers: 20, right: 0.8, picks: [0, 0.8, 0.2, 0], today: true };
  const seen = withOwn(day, 0, false);
  assert.deepEqual(seen.picks?.map(percent), ["5\u00a0%", "76\u00a0%", "19\u00a0%", "0\u00a0%"]);
  assert.equal(percent(seen.right), "76\u00a0%", "the line says what the shares do");
  assert.equal(seen.answers, 21);
  assert.equal(seen.today, true);
  assert.equal(percent(withOwn(day, 1, true).right), "81\u00a0%", "right, among them");
  assert.equal(
    percent(withOwn({ answers: 1000, right: 0.5, picks: [0.5, 0.5, 0, 0] }, 3, false).picks?.[3] ?? 0),
    "под 1\u00a0%",
  );
});

test("a score says its close answers, not right but not nothing", () => {
  assert.equal(closeWords([wrong, wrong, close, wrong]), "\u00a0· 1\u00a0близо");
  assert.equal(closeWords([right, close, close, { ...close, void: true }]), "\u00a0· 2\u00a0близо");
  assert.equal(closeWords([right, wrong]), "");
  assert.equal(closeWords(), "");
});

test("a guess beyond everyone's range widens it to take the guess in, the guesses kept, as many bars", () => {
  // Ten parts of 1940–1970, three each; the player said 2000.
  const s = { lo: 1940, hi: 1970, bins: Array(10).fill(3), below: 1, above: 2 };
  const wide = widen(s, 2000);
  assert.equal(wide.lo, 1940);
  assert.equal(wide.hi, 2000);
  assert.equal(wide.bins.length, 10);
  const sum = (b: number[]) => b.reduce((a, x) => a + x, 0);
  assert.ok(Math.abs(sum(wide.bins) - 30) < 1e-9, "every guess in the bars still is");
  assert.deepEqual(wide.bins.slice(5), [0, 0, 0, 0, 0], "nobody guessed past 1970 within it");
  // Below it too; one within the range, or nothing on a log scale, leaves it as it was.
  assert.equal(widen(s, 1900).lo, 1900);
  assert.equal(widen(s, 1955), s);
  assert.equal(widen({ ...s, lo: 1, hi: 1000, log: true }, 0).lo, 1);
});

test("the bars draw every guess the sentence under them counts, those beyond the range on a bar at its end", () => {
  // Ten parts of 40–60, the answer 50; 10 % guessed under 40, 30 % over 60, 5 % typed the answer.
  const s = { lo: 40, hi: 60, bins: Array(10).fill(0.055), below: 0.1, above: 0.3, exact: 0.05 };
  const sum = (b: number[]) => b.reduce((a, x) => a + x, 0);
  // Inside the range: an end bar each side, the answer's and the player's among the parts.
  const inside = plotOf(s, 50, 57);
  assert.equal(inside.columns.length, 12);
  assert.ok(Math.abs(sum(inside.columns) - 1) < 1e-9, "every guess drawn, as every guess is counted");
  assert.deepEqual([inside.beyond[0], inside.beyond[11], inside.beyond[5]], [true, true, false]);
  assert.equal(inside.truth, 6);
  assert.equal(inside.yours, 9);
  // The 30 % over 60 are further off than 57, and drawn past it: the sentence counts them, the picture shows them.
  assert.ok(closerThan(s, 50, 57) > 0.3);
  // Beyond it where others are too: on that end's bar with them, the range as it was, and they aren't counted as
  // further (where in it they lie isn't known).
  const over = plotOf(s, 50, 90);
  assert.equal(over.s, s);
  assert.equal(over.yours, 11);
  assert.ok(closerThan(s, 50, 90) < 0.3);
  // Beyond it where nobody else is: the range widens to take it in, no end bar there.
  const under = plotOf({ ...s, below: 0, bins: Array(10).fill(0.065) }, 50, 20);
  assert.equal(under.s.lo, 20);
  assert.equal(under.beyond[0], false);
  assert.ok(under.yours >= 0 && under.yours < under.truth);
  assert.ok(Math.abs(sum(under.columns) - 1) < 1e-9);
});

test("how many the player was closer than: the guesses further off the answer than theirs", () => {
  // Ten parts of 0–100, ten guesses each, the answer 50.
  const s = { lo: 0, hi: 100, bins: Array(10).fill(10), below: 0, above: 0 };
  assert.ok(Math.abs(closerThan(s, 50, 60) - 0.8) < 1e-9);
  assert.equal(closerThan(s, 50, 50), 1);
  assert.equal(closerThan(s, 50, 200), 0, "never a share for one off the scale");
  assert.equal(closerThan({ ...s, bins: Array(10).fill(0) }, 50, 60), 0, "nothing to count, nothing said");
});

// Twelve parts of 4395–7395 around an answer of 5895, as the server counts them (shares of every guess).
const kili = (bins: number[], exact: number, below = 0, above = 0) => ({
  lo: 4395,
  hi: 7395,
  bins,
  below,
  above,
  exact,
});
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

test("most typed the answer, the player too: the half is the answer, its bar the tallest, the others' further off only", () => {
  const s = kili([0, 0, 0, 0.02, 0.03, 0.05, 0.05, 0.03, 0.02, 0, 0, 0], 0.7, 0.05, 0.05);
  assert.deepEqual(middleHalf(s, 5895), [5895, 5895]);
  for (const shown of [s, widen(s, 13933)]) {
    const { bins, truth } = barsOf(shown, 5895);
    assert.equal(bins.indexOf(Math.max(...bins)), truth, "those who typed it in the answer's bar");
  }
  // Ties are never further: 30 % typed something else.
  assert.ok(near(closerThan(s, 5895, 5895), 0.3));
});

test("the player wrong, some typed the answer: the half and the share count every guess, the right ones too", () => {
  const s = kili(Array(12).fill(0.05), 0.3, 0.05, 0.05);
  const [from, to] = middleHalf(s, 5895);
  assert.ok(near(from, 5395) && near(to, 6395), `${from}–${to}`);
  // One part off the answer: further are all but the answer's typers and the two parts within as far.
  assert.ok(near(closerThan(s, 5895, 6145), 0.6));
});

test("few guesses: the half and the share still add up", () => {
  const third = 1 / 3;
  const s = kili([0, 0, third, 0, 0, 0, 0, 0, 0, 0, 0, 0], third, 0, third);
  const [from, to] = middleHalf(s, 5895);
  assert.ok(near(from, 4395 + 250 * 2.75) && near(to, 7395), `${from}–${to}`);
  assert.ok(near(closerThan(s, 5895, 6000), 2 * third));
  assert.ok(near(closerThan(s, 5895, 5895), 2 * third), "the answer typed: as close as the one who also typed it");
});
