// What moves forever costs every frame it moves. A filter on it (a blur, a shadow drawn by a filter) is drawn anew in
// each of those frames wherever nothing draws it once and moves it, as WebKit without a graphics card does: the
// stage's beams, blurred, took every page on the stage to a frame a second there, and the count's three seconds ran
// out before „Веднага“ could be tapped (December 2026). So nothing with an endless animation has a filter.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("nothing that moves forever has a filter", () => {
  const src = import.meta.dirname;
  const sheets = (readdirSync(src, { recursive: true }) as string[]).filter(
    (f) => f.endsWith(".css") && !f.includes("vendor"),
  );
  assert.ok(sheets.length >= 3, `only ${sheets.length} sheets found: the check no longer reads them?`);
  const found: string[] = [];
  for (const file of sheets) {
    const text = readFileSync(join(src, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    // Each innermost rule: its selector and its declarations.
    for (const [, selector, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const endless = /\banimation(-iteration-count)?\s*:[^;]*\binfinite\b/.test(body ?? "");
      if (endless && /(^|[;\s])filter\s*:\s*(?!none)/.test(body ?? ""))
        found.push(`${file}: ${(selector ?? "").trim()}`);
    }
  }
  assert.deepEqual(found, []);
});
