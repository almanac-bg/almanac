// What moves forever costs every frame it moves, and where nothing draws it once and moves it (WebKit without a
// graphics card, as CI's is) it is drawn anew in each of those frames. The stage's beams, blurred, took every page on
// the stage to a frame a second there, and the count's three seconds ran out before „Веднага“ could be tapped
// (December 2026). So what moves forever moves only as a layer is moved (transform, opacity: a graphics card's work,
// never a page drawn again), nothing that moves has a filter, and with less motion nothing moves forever at all
// (that one is held in the browser: e2e/progress.spec.ts).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = import.meta.dirname;

/** Every sheet's text, its comments out. */
const sheets = (readdirSync(src, { recursive: true }) as string[])
  .filter((f) => f.endsWith(".css") && !f.includes("vendor"))
  .map((file) => ({ file, text: readFileSync(join(src, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));

/** The game's own sheets: all but the Арена's, a world of its own (DECISIONS.md) with a look of its own. */
const game = sheets.filter((s) => !s.file.startsWith("arena"));

/** A sheet's @keyframes, by name: the properties each animates. */
function keyframes(text: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of text.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
    let depth = 1;
    let i = (m.index ?? 0) + m[0].length;
    const from = i;
    for (; i < text.length && depth > 0; i++) depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0;
    const props = new Set([...text.slice(from, i).matchAll(/([a-z-]+)\s*:/g)].map((p) => p[1] ?? ""));
    out.set(m[1] ?? "", props);
  }
  return out;
}

/** A sheet's rules, @keyframes left out: each selector (as written) with its declarations, all its rules together. */
function rules(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const plain = text.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  for (const [, head, body] of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // A rule nested after another's declarations: its selector is what follows the last of them.
    const selector = (head ?? "").split(";").at(-1)?.replace(/\s+/g, " ").trim() ?? "";
    out.set(selector, `${out.get(selector) ?? ""};${body}`);
  }
  return out;
}

/** The names of the @keyframes a rule's declarations run, of those in `known`. */
const running = (body: string, known: Map<string, Set<string>>) =>
  [...body.matchAll(/\banimation(?:-name)?\s*:([^;]*)/g)].flatMap((m) =>
    (m[1] ?? "").split(/[\s,]+/).filter((w) => known.has(w)),
  );

const endless = (body: string) => /\banimation(?:-iteration-count)?\s*:[^;]*\binfinite\b/.test(body);
const filtered = (body: string) => /(?:^|[;\s])(?:-webkit-)?(?:backdrop-)?filter\s*:\s*(?!none\b)/.test(body);

test("nothing that moves forever has a filter", () => {
  assert.ok(sheets.length >= 3, `only ${sheets.length} sheets found: the check no longer reads them?`);
  const found: string[] = [];
  for (const { file, text } of sheets)
    for (const [selector, body] of rules(text)) if (endless(body) && filtered(body)) found.push(`${file}: ${selector}`);
  assert.deepEqual(found, []);
});

test("in the game, what moves forever moves only as a layer: its transform and its opacity", () => {
  const layer = new Set(["transform", "translate", "rotate", "scale", "opacity"]);
  const found: string[] = [];
  let seen = 0;
  for (const { file, text } of game) {
    const known = keyframes(text);
    for (const [selector, body] of rules(text)) {
      if (!endless(body)) continue;
      const names = running(body, known);
      assert.ok(names.length, `${file}: ${selector} moves forever by @keyframes the check doesn't find`);
      for (const name of names) {
        seen++;
        const other = [...(known.get(name) ?? [])].filter((p) => !layer.has(p));
        if (other.length) found.push(`${file}: ${selector} (${name}: ${other.join(", ")})`);
      }
    }
  }
  assert.ok(seen >= 2, "the stage's beams and the hall's pulse move forever: the check no longer finds them?");
  assert.deepEqual(found, []);
});

test("in the game, nothing that moves has a filter, nor moves one", () => {
  const found: string[] = [];
  for (const { file, text } of game) {
    const known = keyframes(text);
    for (const [name, props] of known)
      if ([...props].some((p) => /(?:^|-)filter$/.test(p))) found.push(`${file}: @keyframes ${name}`);
    for (const [selector, body] of rules(text))
      if (running(body, known).length && filtered(body)) found.push(`${file}: ${selector}`);
  }
  assert.deepEqual(found, []);
});
