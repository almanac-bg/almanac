// The fonts: Bulgarian and numerals each take one file. Other scripts are loaded only as needed. The ranges
// in the style are the very ones the files were cut to (fonts/subset.sh).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");
const script = readFileSync(new URL("./fonts/subset.sh", import.meta.url), "utf8");

/** The code points of a unicode-range ("U+0020-007E, U+00A0"). */
function points(range: string): Set<number> {
  const out = new Set<number>();
  for (const part of range.split(",")) {
    const [from = "", to = from] = part.trim().replace(/^U\+/, "").split("-");
    for (let c = Number.parseInt(from, 16); c <= Number.parseInt(to, 16); c++) out.add(c);
  }
  return out;
}

/** The ranges the script cuts a file to, by its variable's name. */
function cut(name: string): string {
  const m = script.match(new RegExp(`^${name}="([^"]+)"`, "m"));
  assert.ok(m?.[1], `subset.sh has no ${name}=`);
  return m[1].replace(/\\\n/g, "").replace(/,/g, ", ");
}

// A face is a family in a style.
const faces = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map(([, body = ""]) => ({
  family: `${body.match(/font-family: "([^"]+)"/)?.[1] ?? ""} ${body.match(/font-style: ([a-z]+)/)?.[1] ?? "normal"}`,
  file: body.match(/url\("\.\/fonts\/([a-z-]+)\.woff2"\)/)?.[1] ?? "",
  range: (body.match(/unicode-range:\s*([^;]+);/)?.[1] ?? "").replace(/\s+/g, " ").trim(),
}));

test("the text face covers Bulgarian and the rest, the numeral face only its figures and marks", () => {
  const families = new Set(faces.map((f) => f.family));
  assert.deepEqual([...families].sort(), ["Sofia Sans Extra Condensed normal", "Sofia Sans normal"]);
  for (const family of families) {
    const files = faces.filter((f) => f.family === family);
    if (family === "Sofia Sans Extra Condensed normal") {
      assert.equal(files.length, 1);
      assert.equal(files[0]?.range, cut("numerals"));
      const numerals = points(cut("numerals"));
      for (const c of "0123456789−+- ,./:%…") assert.ok(numerals.has(c.charCodeAt(0)), c);
      assert.equal(numerals.has("А".charCodeAt(0)), false);
      continue;
    }
    assert.equal(files.length, 2, `${family}: ${files.length} files`);
    const [main, rest] = files;
    assert.ok(main && rest);
    assert.ok(rest.file === `${main.file}-rest`, `${family}: ${main.file}, ${rest.file}`);
    assert.equal(main.range, cut("main"), `${family}: the first file's range isn't the one subset.sh cuts it to`);
    assert.equal(rest.range, cut("rest"), `${family}: the second file's range isn't the one subset.sh cuts it to`);
  }
});

test("a page of Bulgarian needs only the first file of a family, and no character is in both", () => {
  const main = points(cut("main"));
  const rest = points(cut("rest"));
  for (const c of main) assert.ok(!rest.has(c), `U+${c.toString(16).toUpperCase()} is in both files`);
  const bulgarian =
    "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЬЮЯабвгдежзийклмнопрстуфхцчшщъьюяѝ " +
    "0123456789 .,:;!?()[]%+-=/*&@#'\"„“–—…№·°×−€   ABCxyz";
  for (const ch of bulgarian) {
    const c = ch.codePointAt(0) ?? 0;
    assert.ok(main.has(c), `„${ch}“ (U+${c.toString(16).toUpperCase()}) isn't in the first file`);
  }
});
