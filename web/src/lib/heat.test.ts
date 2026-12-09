import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { heatOf, stageColour } from "./heat.ts";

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
