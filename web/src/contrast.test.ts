// Contrast on the page, its controls and the coloured chapter sheets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");

const root = /:root \{([^}]*)\}/.exec(css)?.[1] ?? "";
const palette = new Map([...root.matchAll(/--([a-z0-9-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));

function colour(name: string): number[] {
  const hex = palette.get(name);
  assert.ok(hex, `missing --${name}`);
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
}

const luminance = (c: number[]) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
    const v = (c[i] ?? 0) / 255;
    return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
};
const mix = (a: number[], b: number[], share: number) =>
  a.map((v, i) => (v * share + (b[i] ?? 0) * (100 - share)) / 100);

const chapters = [
  "general",
  "science",
  "history",
  "geography",
  "movies",
  "music",
  "sports",
  "technology",
  "literature",
  "nature",
  "mix",
];

test("every chapter has a matching sheet colour and deep ink", () => {
  for (const prefix of ["t-", "d-"]) {
    const ids = [...palette.keys()].filter((name) => name?.startsWith(prefix)).map((name) => name?.slice(2));
    assert.deepEqual(ids.sort(), [...chapters].sort());
  }
});

test("text holds 4.5:1 on the page and its surfaces, and a control's line 3:1", () => {
  for (const ground of ["bg", "surface", "surface-2"])
    for (const text of ["ink", "ink-2", "ink-3", "grey"]) {
      const c = contrast(colour(text), colour(ground));
      assert.ok(c >= 4.5, `--${text} on --${ground} is ${c.toFixed(2)}`);
    }
  for (const ground of ["bg", "surface"]) {
    const c = contrast(colour("line-2"), colour(ground));
    assert.ok(c >= 3, `--line-2 on --${ground} is ${c.toFixed(2)}`);
  }
  const c = contrast(colour("on-action"), colour("action"));
  assert.ok(c >= 4.5, `the action's text is ${c.toFixed(2)}`);
});

test("what a search found in the book (its chapter's tone under the ink) holds 4.5:1", () => {
  const share = Number(/\.entry mark \{[^}]*color-mix\(in srgb, var\(--tv\) (\d+)%, transparent\)/.exec(css)?.[1]);
  assert.ok(share > 0, "no tone for .entry mark");
  for (const ch of chapters)
    for (const ground of ["bg", "surface"]) {
      const tone = mix(colour(`t-${ch}`), colour(ground), share);
      const c = contrast(colour("ink"), tone);
      assert.ok(c >= 4.5, `ink on ${ch}'s mark on --${ground} is ${c.toFixed(2)}`);
    }
});

test("the ink on every chapter's sheet holds 4.5:1", () => {
  for (const ch of chapters) {
    const c = contrast(colour("on-sheet"), colour(`t-${ch}`));
    assert.ok(c >= 4.5, `ink on ${ch}'s sheet is ${c.toFixed(2)}`);
  }
});

/** The share of the fill a track takes in a rule (`color-mix(in srgb, <fill> N%, transparent)`). */
function trackShare(selector: string): number {
  const rule = css.slice(css.indexOf(`${selector} {`));
  return Number(
    /background: color-mix\(in srgb, [^ ]+ (\d+)%, transparent\)/.exec(rule.slice(0, rule.indexOf("}")))?.[1],
  );
}

test("the bar's fill holds 3:1 on the page and its track, in every chapter's colour", () => {
  const share = trackShare(".standing-bar > span");
  assert.ok(share > 0, "no track for .standing-bar");
  for (const ch of chapters)
    for (const ground of ["bg", "surface"]) {
      const fill = colour(`d-${ch}`);
      const g = colour(ground);
      const page = contrast(fill, g);
      const track = contrast(fill, mix(fill, g, share));
      assert.ok(page >= 3, `${ch}'s bar on --${ground} is ${page.toFixed(2)}`);
      assert.ok(track >= 3, `${ch}'s bar on its track on --${ground} is ${track.toFixed(2)}`);
    }
});

test("on a chapter's sheet the bar is the sheet's ink, 3:1 on its track", () => {
  const share = trackShare(".leaf .standing-bar > span");
  assert.ok(share > 0, "no track for .leaf .standing-bar");
  const ink = colour("on-sheet");
  for (const ch of chapters) {
    const sheet = colour(`t-${ch}`);
    const c = contrast(ink, mix(ink, sheet, share));
    assert.ok(c >= 3, `the bar on ${ch}'s sheet is ${c.toFixed(2)}`);
  }
});

test("the statistics bars stand out from their tracks in every topic", () => {
  for (const selector of [".stat-bar > i", ".stat-col i"]) {
    const rule = css.slice(css.indexOf(`${selector} {`)).split("}")[0];
    assert.ok(rule?.includes("var(--td, var(--deep"), `no deep fill for ${selector}`);
  }
  for (const ch of chapters) {
    const c = contrast(colour(`d-${ch}`), colour("line"));
    assert.ok(c >= 3, `${ch}'s bar on its track is ${c.toFixed(2)}`);
  }
});

test("no stylesheet reorders a screen: what's read is in the HTML's order", () => {
  for (const sheet of ["app.css"]) {
    const text = readFileSync(new URL(`./${sheet}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(text, /(^|[;{\s])order\s*:/, `${sheet} sets an order`);
  }
});
