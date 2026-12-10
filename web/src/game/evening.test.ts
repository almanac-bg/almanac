import assert from "node:assert/strict";
import { test } from "node:test";
import { type Evening, endOf, leftWords, lineWords, momentOf, nextAsk, placeWords, untilWords } from "./evening.ts";

const starts = 1_000_000_000;
const tonight = (over: Partial<Evening> = {}): Evening => ({
  day: "2026-12-09",
  now: starts,
  opens: starts - 600_000,
  starts,
  clock: 15_000,
  step: 25_000,
  settle: 17_000,
  played: true,
  seats: 5,
  watching: 0,
  dealt: true,
  rounds: 2,
  in: 5,
  ring: [],
  ...over,
});

test("an evening's moments follow its clock: shut, open, a step's question, closing, answer, cut, the end", () => {
  const e = tonight({ q: { n: 1, round: 2, left: 3, chapter: "history", text: "?", type: "truefalse" } });
  assert.deepEqual(momentOf(e, starts - 700_000), { is: "closed" });
  assert.deepEqual(momentOf(tonight({ dealt: false }), starts - 1000), { is: "open" });
  assert.deepEqual(momentOf(e, starts + 1000), { is: "question", k: 0 });
  assert.deepEqual(momentOf(e, starts + 16_000), { is: "closing", k: 0 });
  assert.deepEqual(momentOf(e, starts + 18_000), { is: "answer", k: 0 });
  assert.deepEqual(momentOf(e, starts + 23_000), { is: "cut", k: 0 });
  assert.deepEqual(momentOf(e, starts + 26_000), { is: "question", k: 1 });
  assert.deepEqual(momentOf({ ...e, ended: 3 }, starts + 75_000), { is: "end" });
});

test("the final has no cut, its answer shows the step out", () => {
  const e = tonight({ q: { n: 2, round: 0, left: 2, chapter: "history", text: "?", type: "truefalse" } });
  assert.deepEqual(momentOf(e, starts + 2 * 25_000 + 24_000), { is: "answer", k: 2 });
});

test("a hall of one at 21:00 is too few; one who hasn't played the day is sent to it first", () => {
  assert.deepEqual(momentOf(tonight({ seats: 1 }), starts + 1000), { is: "few" });
  assert.deepEqual(momentOf(tonight({ played: false }), starts - 1000), { is: "first" });
  assert.deepEqual(momentOf(tonight({ played: false }), starts + 1000), { is: "first" });
});

test("the page asks the server as the hall opens, at 21:00, as each answer is settled and each question served", () => {
  const e = tonight();
  assert.equal(nextAsk(e, starts - 700_000), starts - 600_000);
  assert.equal(nextAsk(e, starts - 1000), starts + 300);
  assert.equal(nextAsk(e, starts + 1000), starts + 17_300);
  assert.equal(nextAsk(e, starts + 20_000), starts + 25_300);
  assert.equal(nextAsk({ ...e, ended: 1 }, starts + 26_000), Number.POSITIVE_INFINITY);
});

test("Вечерта's words", () => {
  assert.equal(placeWords(4, 37), "4‑то място от 37");
  assert.equal(
    leftWords({ n: 0, round: 2, left: 19, chapter: "", text: "", type: "choice" }),
    "19 продължават · половината минават в кръг 3",
  );
  assert.equal(
    leftWords({ n: 0, round: 2, left: 4, chapter: "", text: "", type: "choice" }),
    "4 продължават · половината минават във финала",
  );
  assert.equal(untilWords(3 * 3_600_000 + 12 * 60_000), "3 ч 12 мин");
  const l = { starts, ends: starts + 200_000 };
  assert.equal(lineWords(l, starts - 3 * 3_600_000, "21:00"), "Днес в 21:00 · след 3 ч 0 мин");
  assert.equal(lineWords(l, starts - 60_000, "21:00"), "Залата е отворена");
  assert.equal(lineWords(l, starts + 1000, "21:00"), "Играе се сега");
});

test("an evening called off is said as it is; the seats it was dealt for decide too few", () => {
  assert.deepEqual(momentOf(tonight({ off: true, ended: 0 }), starts + 1000), { is: "off" });
  assert.deepEqual(momentOf(tonight({ off: true, ended: 3 }), starts + 80_000), { is: "off" });
  assert.deepEqual(momentOf(tonight({ seats: 1, of: 2 }), starts + 1000), { is: "question", k: 0 });
});

test("the evening's end, as the page knows it: exact once over, else its rounds and the final's most", () => {
  assert.equal(endOf(tonight({ ended: 4 }), 0), starts + 4 * 25_000);
  assert.equal(endOf(tonight({ rounds: 2 }), 0), starts + 7 * 25_000);
  assert.equal(endOf(tonight({ dealt: false }), 123), 123);
});
