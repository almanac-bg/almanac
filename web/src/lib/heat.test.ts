import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scope } from "./dom.ts";
import { heatOf, onStage, stageColour } from "./heat.ts";

test("a screen stays on its stage when a part of it with a heat of its own goes, whatever comes in its place", () => {
  // Днес's „…“ gave way to „Няма връзка“ off the stage, on the old page by Day or Night (review 2026-12-10).
  const dataset: Record<string, string> = {};
  Object.assign(globalThis, { document: { documentElement: { dataset }, querySelectorAll: () => [] } });
  try {
    const [, leave] = scope(() => onStage("pen"));
    const [, partGoes] = scope(() => onStage("h1"));
    assert.equal(dataset.heat, "h1");
    partGoes();
    assert.equal(dataset.heat, "pen", "the screen's own heat, under what replaces the part");
    leave();
    assert.equal(dataset.heat, undefined);
  } finally {
    Reflect.deleteProperty(globalThis, "document");
  }
});

test("the day's ten climb three blue, three pink, three fire, and the tenth black", () => {
  assert.deepEqual(
    Array.from({ length: 10 }, (_, n) => heatOf(n)),
    ["h1", "h1", "h1", "h2", "h2", "h2", "h3", "h3", "h3", "h4"],
  );
});

test("a game of another length climbs the same way, its last black", () => {
  assert.deepEqual(
    Array.from({ length: 5 }, (_, n) => heatOf(n, 5)),
    ["h1", "h1", "h2", "h3", "h4"],
  );
  assert.equal(heatOf(0, 1), "h4");
});

test("the browser's bar takes each heat's stage, as app.css draws it", () => {
  const css = readFileSync(new URL("../app.css", import.meta.url), "utf8");
  const at = css.indexOf("/* ---- The stage (web/DESIGN.md");
  for (const [heat, colour] of Object.entries(stageColour)) {
    const block =
      heat === "h1" ? /:root\[data-heat\] \{([^}]*)\}/ : new RegExp(`:root\\[data-heat="${heat}"\\] \\{([^}]*)\\}`);
    const stage = /--stage: (#[0-9a-f]{6});/.exec(block.exec(css.slice(at))?.[1] ?? "")?.[1];
    assert.equal(colour, stage, `${heat}'s bar`);
  }
});
