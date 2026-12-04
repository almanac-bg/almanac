// The skills' workflows run many agents at once in one session, whose scratchpad they share: an agent that keeps its
// scripts there under a common name (a.py, build.py) runs or overwrites another's (a fixer ran another chunk's
// build.py, 21 Nov 2026; the blind answerers left a.py and add.py side by side, 4 Dec 2026). So every workflow that
// starts agents gives each a scratch folder of its own and says to keep out of the scratchpad.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..", "..");
const skills = join(root, ".claude", "skills");

test("every skill workflow that starts agents gives each its own scratch folder", () => {
  const scripts = readdirSync(skills, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) =>
      readdirSync(join(skills, d.name))
        .filter((f) => f.endsWith(".js"))
        .map((f) => join(d.name, f)),
    );
  assert.ok(scripts.length > 0, "no workflow scripts found");
  const missing = scripts.filter((s) => {
    const text = readFileSync(join(skills, s), "utf8");
    return /\bagent\(/.test(text) && !/tmp\/[^\s`]*\$\{[^}]+\}[^\n]*never in the scratchpad/.test(text);
  });
  assert.deepEqual(
    missing,
    [],
    "these start agents without a scratch folder of each one's own, away from the scratchpad",
  );
});
