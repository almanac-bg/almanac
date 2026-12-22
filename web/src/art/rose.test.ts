import assert from "node:assert/strict";
import { test } from "node:test";
import { labelRadius, petalPath } from "./rose.ts";

test("the number stays on its petal, clear of the player's edge and everyone's stroke", () => {
  for (let mine = 0; mine <= 100; mine++) {
    const edge = 45 + 107 * Math.max(mine / 100, 0.09);
    for (let all = 0; all <= 100; all++) {
      const r = labelRadius(mine / 100, all);
      assert.ok(r >= 73 && r <= 140, `outside the petal at ${mine}, ${all}`);
      assert.ok(Math.abs(r - edge) >= 13.99, `edge at ${mine}, ${all}`);
      assert.ok(Math.abs(r - (45 + (107 * all) / 100)) >= 18.99, `stroke at ${mine}, ${all}`);
    }
  }
});

test("a petal is a closed outline inside its own part of the ring, whatever its length", () => {
  const half = Math.PI / 10;
  for (const r of [54, 80, 120, 152]) {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * 2 * half;
      const d = petalPath(r, a, half);
      assert.ok(!d.includes("NaN") && d.endsWith("Z"), d);
      for (const [, x, y] of d.matchAll(/(-?\d+\.\d\d) (-?\d+\.\d\d)/g)) {
        const [dx, dy] = [Number(x) - 200, Number(y) - 200];
        const far = Math.hypot(dx, dy);
        assert.ok(far > 44.9 && far < r + 0.1, `${far} of ${r}`);
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - a), Math.cos(Math.atan2(dy, dx) - a)));
        assert.ok(off < half, `${off} of ${half}`);
      }
    }
  }
});
