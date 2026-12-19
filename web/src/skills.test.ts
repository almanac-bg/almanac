// The skills' runs start many agents at once, side by side in one folder (they once shared a session's scratchpad): an
// agent that keeps its scripts in a shared place under a common name (a.py, build.py) runs or overwrites another's (a
// fixer ran another chunk's build.py, 21 Nov 2026; the blind answerers left a.py and add.py side by side, 4 Dec 2026).
// So every script that starts agents gives each a scratch folder of its own and says to keep out of the scratchpad.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..", "..");
const skills = join(root, ".agents", "skills");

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

// The skills' runs pin a model per role in .agents/runner/lineup.mjs, for whichever agent starts them. In every lineup
// the writer, the checker and the blind answerer are three different models, so that one model's blind spot doesn't
// pass its own check; the default lineup needs Claude only (OpenAI is the owner's to try, never required); and every
// role a script asks for is in every lineup.
type Lineup = Record<string, { cli: string; model: string }>;
test("every lineup gives writer, checker and blind answerer three different models, the default needs Claude only, and each has every role a script asks for", async () => {
  const { LINEUPS, LINEUP_NAME } = (await import(join(root, ".agents", "runner", "lineup.mjs"))) as {
    LINEUPS: Record<string, Lineup>;
    LINEUP_NAME: string;
  };
  if (!process.env.ALMANAC_LINEUP) assert.equal(LINEUP_NAME, "claude");
  assert.ok(LINEUPS.claude, "there is no claude lineup");
  for (const spec of Object.values(LINEUPS.claude ?? {}))
    assert.equal(spec.cli, "claude", `the default lineup runs ${spec.model} in ${spec.cli}`);
  for (const [name, lineup] of Object.entries(LINEUPS)) {
    const models = ["writer", "checker", "blind"].map((r) => lineup[r]?.model);
    assert.equal(new Set(models).size, 3, `${name}: writer, checker, blind: ${models.join(", ")}`);
    for (const [role, spec] of Object.entries(lineup)) {
      assert.ok(["claude", "codex"].includes(spec.cli), `${name} ${role}: ${spec.cli} is neither claude nor codex`);
    }
  }
  for (const d of readdirSync(skills, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const f of readdirSync(join(skills, d.name)).filter((f) => f.endsWith(".js"))) {
      const text = readFileSync(join(skills, d.name, f), "utf8");
      if (!/\bagent\(/.test(text)) continue;
      const { meta } = await import(join(skills, d.name, f));
      for (const [name, lineup] of Object.entries(LINEUPS)) {
        for (const role of meta.roles ?? [])
          assert.ok(lineup[role], `${d.name}/${f} asks for the role ${role}, not in ${name}`);
      }
      for (const [, role] of text.matchAll(/role: '(\w+)'/g)) {
        assert.ok(meta.roles?.includes(role), `${d.name}/${f} starts a ${role} it doesn't list in meta.roles`);
      }
    }
  }
});
