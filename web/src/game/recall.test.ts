import assert from "node:assert/strict";
import { test } from "node:test";
import { recalled } from "./recall.ts";
import type { View } from "./types.ts";

test("exact numbers on a decimal pad include half the step, even below zero", () => {
  const view: View = { type: "number", text: "", step: 0.1, signed: true };
  assert.ok(recalled(view, { value: -2.05 }, { value: -2.1 }));
  assert.ok(recalled(view, { value: -2.05 }, { value: -2 }));
  assert.ok(!recalled(view, { value: -2.06 }, { value: -2 }));
  assert.ok(!recalled(view, {}, { value: 0 }));
});

test("zero and false are real answers, a missing answer or incomplete order never matches", () => {
  const statement: View = { type: "truefalse", text: "" };
  assert.ok(recalled(statement, { truth: false }, { truth: false }));
  assert.ok(!recalled(statement, { truth: false }, null));
  assert.ok(recalled({ type: "choice", text: "" }, { pick: 0 }, { pick: 0 }));
  const order: View = { type: "order", text: "", items: [], direction: "desc" };
  assert.ok(!recalled(order, { order: [0, 1, 2, 3] }, { order: [0, 1, 2] }));
  assert.ok(!recalled(order, { order: [0, 1, 2, 3] }, { order: [0, 1, 3, 2] }));
  assert.ok(!recalled(order, { order: [0, 1, 2, 3] }, { pairs: [0, 1, 2, 3] }));
});
