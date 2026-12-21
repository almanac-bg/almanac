import assert from "node:assert/strict";
import { test } from "node:test";
import { practiceDeal, recalled } from "./recall.ts";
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

test("every possible shuffle keeps a picture, its caption, credit and answer together, and an order unsolved", (t) => {
  const names = ["a", "b", "c", "d"];
  const pictures = names.map((alt) => ({ alt, src: alt, srcset: "", w: 1, h: 1 }));
  const credits = names.map((credit) => ({ credit, license: "", source: credit }));
  const original = {
    view: { type: "choice" as const, text: "", pictures },
    reveal: { id: "", pick: 0, names, credits, crowd: { answers: 3, right: 0, picks: [0, 1, 1, 1] } },
  };
  const before = structuredClone(original);
  let draw: number[] = [];
  t.mock.method(Math, "random", () => draw.shift() ?? 0);
  for (let a = 0; a < 4; a++)
    for (let b = 0; b < 3; b++)
      for (let c = 0; c < 2; c++) {
        draw = [a / 4, b / 3, c / 2];
        const { view, reveal } = practiceDeal(original);
        assert.ok(view.type === "choice" && view.pictures);
        const labels = view.pictures.map((p) => p.alt);
        assert.notDeepEqual(labels, names);
        assert.deepEqual(labels, reveal.names);
        assert.deepEqual(
          labels,
          reveal.credits?.map((p) => p.credit),
        );
        assert.equal(labels[reveal.pick ?? -1], "a");
        assert.equal(reveal.crowd, undefined);
        draw = [a / 4, b / 3, c / 2];
        const order = practiceDeal({
          view: { type: "order", text: "", items: names, direction: "asc" },
          reveal: { id: "", order: [2, 0, 3, 1], values: [2, 4, 1, 3] },
        });
        assert.ok(order.view.type === "order");
        const items = order.view.items;
        assert.notDeepEqual(items, names);
        assert.deepEqual(
          order.reveal.order?.map((i) => items[i]),
          ["c", "a", "d", "b"],
        );
        assert.deepEqual(
          order.reveal.order?.map((i) => order.reveal.values?.[i]),
          [1, 2, 3, 4],
        );
        assert.ok((order.reveal.order?.filter((p, i) => p === i).length ?? 4) < 2);
      }
  assert.deepEqual(original, before);
});

test("a fresh exercise keeps both halves of a pair, the extra option and each card's group", () => {
  const match = practiceDeal({
    view: { type: "match", text: "", left: ["a", "b", "c", "d"], right: ["extra", "D", "C", "A", "B"] },
    reveal: { id: "", pairs: [3, 4, 2, 1], decoy: 0 },
  });
  assert.ok(match.view.type === "match");
  const { left, right } = match.view;
  assert.equal(right[match.reveal.decoy ?? -1], "extra");
  assert.deepEqual(
    match.reveal.pairs?.map((i) => right[i]),
    left.map((s) => s.toUpperCase()),
  );
  const split = practiceDeal({
    view: { type: "split", text: "", items: ["a", "b", "A", "c", "B", "C"], groups: ["a", "A"] },
    reveal: { id: "", sides: [0, 0, 1, 0, 1, 1] },
  });
  assert.ok(split.view.type === "split");
  assert.deepEqual(
    split.reveal.sides,
    split.view.items.map((t) => (t.toUpperCase() === t ? 1 : 0)),
  );
});
