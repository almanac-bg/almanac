import assert from "node:assert/strict";
import { test } from "node:test";
import type { DuelView, Side } from "../screens/duel.ts";
import { duelRecord, duelStory, markPoints } from "./duelstory.ts";

const side = (scores: number[]): Side => ({
  name: "Мира Иванова",
  done: true,
  points: scores.reduce((a, b) => a + b, 0),
  marks: scores.map((points) => ({ right: points === 100, close: points > 0 && points < 100, points })),
});

const match = (mine: number[], theirs: number[]): DuelView => {
  const you = side(mine);
  const opponent = side(theirs);
  return {
    id: 1,
    createdAt: 0,
    state: you.points > opponent.points ? "won" : you.points === opponent.points ? "draw" : "lost",
    you,
    opponent,
  };
};

test("a lead lost on the ninth and reversed on the tenth, from each side", () => {
  const a = [100, 0, 100, 0, 100, 100, 100, 0, 100, 100];
  const b = [0, 100, 100, 0, 100, 100, 100, 100, 0, 0];
  const win = duelStory(match(a, b));
  const loss = duelStory(match(b, a));
  assert.equal(win.at, 9);
  assert.equal(win.title, "Обрат на финала");
  assert.equal(loss.at, 9);
  assert.match(loss.line, /^Мира изравни/);
});

test("partial credit can turn a duel, even when both were close", () => {
  const a = [0, 0, 0, 0, 0, 0, 0, 0, 0, 75];
  const b = [25, 0, 0, 0, 0, 0, 0, 0, 0, 25];
  const win = duelStory(match(a, b));
  assert.equal(win.at, 9);
  assert.match(win.line, /25 точки/);
  assert.equal(markPoints({ right: true }), 100);
  assert.equal(markPoints({ right: false, missed: true }), 0);
});

test("a draw belongs to the player who caught up, or to neither when level throughout", () => {
  const a = [100, 100, 0, 0, 0, 0, 100, 0, 0, 0];
  const b = [100, 0, 0, 0, 0, 0, 100, 0, 0, 100];
  assert.equal(duelStory(match(a, b)).at, 9);
  assert.match(duelStory(match(b, a)).line, /^Навакса 100 точки/);
  assert.equal(duelStory(match(a, a)).at, undefined);
});

test("an early lead that holds, a perfect game and a game without all its marks", () => {
  const a = Array(10).fill(100);
  const b = [100, 100, 100, 100, 0, 100, 100, 0, 100, 0];
  assert.equal(duelStory(match(a, b)).title, "Без грешка!");
  assert.equal(duelStory(match(b, a)).at, 4);
  assert.equal(duelStory(match(a, b.slice(0, 5))).at, undefined);
  const d = match(a, b);
  if (d.you && d.opponent) {
    d.you.points -= 100;
    d.opponent.points -= 100;
  }
  assert.equal(duelStory(d).at, undefined);
});

test("the record counts victories and draws separately", () => {
  const d = match([], []);
  assert.equal(duelRecord(d), "Първи дуел помежду ви");
  d.record = { won: 0, lost: 0, drawn: 1 };
  assert.equal(duelRecord(d), "1 равенство");
  d.record = { won: 1, lost: 1, drawn: 2 };
  assert.equal(duelRecord(d), "По 1 победа · 2 равенства");
  d.record = { won: 4, lost: 7, drawn: 0 };
  assert.match(duelRecord(d), /^Мира води със 7 на 4/);
});
