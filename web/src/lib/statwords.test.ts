import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  byMonth,
  change,
  comparison,
  dayWords,
  ends,
  everyone,
  favourite,
  kindWords,
  monthsOf,
  percent,
  periodWords,
  secondsWords,
  strength,
  sum,
  tempoWords,
  topicWords,
} from "./statwords.ts";

const of = (id: string, right: number, asked: number, compared = 0, all = 0) => ({
  id,
  right,
  asked,
  compared,
  mine: (compared * right) / asked,
  all,
});

test("a difference is claimed only with answers enough behind it", () => {
  assert.equal(ends([of("music", 2, 2), of("sports", 0, 2)]), null);
  assert.equal(ends([of("music", 8, 10), of("sports", 7, 10)]), null);
  assert.equal(ends([of("music", 8, 10), of("science", 16, 20), of("sports", 4, 10)]), null);
  assert.deepEqual(
    ends([of("sports", 3, 10), of("music", 9, 10), of("movies", 3, 3)])?.map((t) => t.id),
    ["music", "sports"],
  );
  assert.equal(ends([]), null);
});

test("everyone's share stands beside the player's only when it's of the same questions", () => {
  assert.equal(everyone(of("music", 5, 10, 10, 0.564)), 56);
  assert.equal(everyone(of("music", 5, 10, 7, 0.5)), null);
  assert.equal(everyone(of("music", 1, 2, 2, 0.5)), null);
  assert.equal(everyone({ id: "music", asked: 9, right: 1 }), null);
  // Seven of nine that compare, and all eight not: six in ten beside everyone's five wouldn't be the same questions.
  const today = (right: number, mine: number, all: number) => ({ id: "", asked: 10, right, compared: 9, mine, all });
  assert.equal(everyone(today(6, 5, 0.58)), null);
  assert.deepEqual(comparison(today(6, 5, 0.58)), { mine: 56, all: 58, asked: 9, by: -2 });
  assert.equal(comparison(of("music", 1, 2, 2, 0.5)), null);
  assert.equal(everyone(today(9, 8, 0.6)), 60);
  assert.equal(everyone(today(5, 5, 0.6)), null);
  assert.deepEqual([percent({ asked: 300, right: 299 }), percent({ asked: 300, right: 1 })], [99, 1]);
  const both = sum([of("a", 1, 4, 4, 0.25), of("b", 3, 12, 12, 0.75)]);
  assert.deepEqual([percent(both), everyone(both)], [25, 63]);
});

test("the hours an issue is begun in, over midnight too", () => {
  const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0);
  assert.deepEqual(favourite(hours({ 23: 4, 0: 4, 9: 3 })), { from: 23, to: 1, share: 73 });
  assert.deepEqual(favourite(hours({ 8: 9, 20: 3 })), { from: 8, to: 9, share: 75 });
  assert.equal(favourite(hours({ 8: 4 })), null);
  assert.equal(favourite(hours({ 8: 364, 12: 1 }))?.share, 99);
  assert.equal(favourite(hours({ 1: 2, 7: 2, 13: 2, 19: 2 })), null);
});

test("the calendar's months: whole, Monday first, a year at most", () => {
  const [nov, dec, ...more] = monthsOf("2026-11-12", "2026-12-22");
  assert.equal(more.length, 0);
  assert.deepEqual([nov?.name, nov?.before, nov?.days.length], ["Ноември", 6, 30]);
  assert.deepEqual([dec?.id, dec?.before, dec?.days.at(-1)], ["2026-12", 1, "2026-12-31"]);
  const long = monthsOf("2026-11-12", "2028-02-03");
  assert.deepEqual([long.length, long[0]?.id, long.at(-1)?.days.length], [12, "2027-03", 29]);
});

test("what changed since the period before", () => {
  const topic = (id: string, ...months: [string, number, number][]) => ({
    id,
    months: months.map(([m, right, asked]) => of(m, right, asked)),
  });
  const topics = [
    topic("music", ["2026-12", 5, 20], ["2027-02", 15, 20], ["2027-03", 1, 1]),
    topic("sports", ["2026-12", 10, 20], ["2027-02", 9, 20]),
  ];
  assert.deepEqual(
    byMonth(topics).map((m) => [m.id, m.right, m.asked]),
    [
      ["2026-12", 15, 40],
      ["2027-02", 24, 40],
      ["2027-03", 1, 1],
    ],
  );
  assert.deepEqual(change(topics, "2027-02"), { since: "2026-12", by: 22, best: "music" });
  assert.deepEqual(change(topics, "2027"), { since: "2026", by: 23, best: "music" });
  assert.equal(change(topics, "2027-03"), null);
  assert.equal(change(topics, "2026-12"), null);
  assert.equal(change(topics, ""), null);
});

test("the words around the numbers", () => {
  assert.equal(secondsWords(8240), "8,2 секунди");
  assert.equal(secondsWords(1000), "1 секунда");
  assert.equal(tempoWords(0.82), "с 18% по-бързо");
  assert.equal(tempoWords(1.3), "с 30% по-бавно");
  assert.equal(tempoWords(0.83), "със 17% по-бързо");
  assert.equal(tempoWords(1.05) + tempoWords(undefined), "");
  assert.deepEqual(
    [periodWords(""), periodWords("2027"), periodWords("2027-06", "2027"), periodWords("2026-12", "2027")],
    ["От началото", "2027", "Юни", "Декември 2026"],
  );
  assert.equal(
    dayWords({ day: "2026-12-03", issue: 22, points: 740, right: 7, asked: 9, all: 563 }),
    "Брой 22, 3 декември: 740 точки, 7 от 9 верни, средно за всички 563",
  );
  assert.match(
    dayWords({ day: "2026-11-12", issue: 1, points: 0, right: 0, asked: 10, all: 0 }),
    /средно за всички 0$/,
  );
  assert.deepEqual([0, 400, 799, 800, 1000].map(strength), [0, 1, 2, 3, 4]);
});

test("every topic and kind of the server's has its words here", () => {
  const root = join(import.meta.dirname, "..", "..", "..");
  const kinds = /var TypeOrder = \[\]string\{([^}]*)\}/.exec(
    readFileSync(join(root, "internal/bank/balance.go"), "utf8"),
  )?.[1];
  assert.deepEqual(Object.keys(kindWords).sort(), [...(kinds ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]).sort());
  const css = readFileSync(join(root, "web/src/app.css"), "utf8");
  const topics = new Set([...css.matchAll(/--t-(\w+): #/g)].map((m) => m[1]).filter((id) => id !== "mix"));
  assert.deepEqual(Object.keys(topicWords).sort(), [...topics].sort());
});
