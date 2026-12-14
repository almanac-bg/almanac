import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { drawFace, faceCount, faceSpec } from "./avatar.ts";

test("the arena draws as many faces as the server assigns", () => {
  const src = readFileSync(new URL("../../../internal/play/arena.go", import.meta.url), "utf8");
  assert.equal(faceCount(), Number(/\bFaceCount\s*=\s*(\d+)/.exec(src)?.[1]));
});

test("a half turn and swapping the end colours cannot give two players the same diagonal", () => {
  const seen = new Map<string, number>();
  for (let n = 0; n < faceCount(); n++) {
    const s = faceSpec(n);
    if (s.c !== 21) continue; // Three discs on a diagonal.
    // Read each disc in screen order. The shadow beneath it has the same radius.
    const { svg } = drawFace(s);
    const dots = [...svg.matchAll(/<circle [^>]*r="([\d.]+)" fill="(#[a-f0-9]+)"/g)]
      .filter((_, i) => i % 2 === 1)
      .map(([, r, colour]) => `${r}${colour}`);
    assert.equal(dots.length, 3);
    if (s.turn >= 180) dots.reverse();
    const key = [s.t, s.turn % 180, ...dots].join();
    assert.ok(!seen.has(key), `faces ${seen.get(key)} and ${n} look alike`);
    seen.set(key, n);
  }
  assert.ok(seen.size > 0);
});
