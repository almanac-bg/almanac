// A player's face is a number (users.face): the server gives the numbers, the client draws them, so the two must
// count the same faces, and face n must stay the face it was: a change to the order or the parts would give every
// player another face.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { faceCount, faceFromName, faceSpec } from "./face.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("the client draws as many faces as the server gives", () => {
  const server = /const FaceCount = (\d+)/.exec(read("internal/account/account.go"))?.[1];
  assert.equal(faceCount(), Number(server), "account.FaceCount");
  const migration = read("internal/store/migrations/0130_faces.sql");
  assert.match(migration, new RegExp(`i \\+ 1 < ${faceCount()}\\)`), "0130 gave faces out of as many");
});

test("every face stays the one it was, and no two are alike", () => {
  const h = createHash("sha256");
  const seen = new Set<string>();
  for (let n = 0; n < faceCount(); n++) {
    const { v: _, ...parts } = faceSpec(n);
    const key = JSON.stringify(parts);
    assert.ok(!seen.has(key), `face ${n} is another's`);
    seen.add(key);
    h.update(key);
  }
  assert.equal(h.digest("hex").slice(0, 16), "c3d7a04653b3c2ac", "the faces changed: every player would have another");
});

test("a face from a name is the same every time, and one of them", () => {
  assert.equal(faceFromName("Мария"), faceFromName("Мария"));
  assert.ok(faceFromName("Мария") >= 0 && faceFromName("Мария") < faceCount());
});
