// The pictures the server draws as the client does.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pictures } from "./pictures.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

// The server draws a shared day's card (internal/card) in Go, from the chapters' glyphs as pictures.ts draws them:
// kept in internal/card/glyphs.json, written again by WRITE_GLYPHS=1 npm test, and held equal here. The chapters are
// app.css's, each with its colour by day (--t-<id>).
test("the server's card has the chapters' glyphs as pictures.ts draws them", () => {
  const css = read("web/src/app.css");
  const day = css.slice(css.indexOf(":root {"), css.indexOf("@media (prefers-color-scheme: dark)"));
  const ids = [...day.matchAll(/--t-(\w+): #/g)].map((m) => m[1] ?? "");
  assert.ok(ids.length >= 10, "app.css has the chapters' colours");
  const glyphs = Object.fromEntries(
    ids.map((id) => [id, pictures[`chapter-${id}`] ?? assert.fail(`no picture for ${id}`)]),
  );
  const want = `${JSON.stringify(glyphs, null, 2)}\n`;
  const file = join(root, "internal/card/glyphs.json");
  if (process.env.WRITE_GLYPHS) writeFileSync(file, want);
  assert.equal(read("internal/card/glyphs.json"), want, "internal/card/glyphs.json is old: WRITE_GLYPHS=1 npm test");
});
