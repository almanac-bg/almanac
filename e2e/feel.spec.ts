// The voices and motion import only types. Run them in a blank page with the browser's own mixer and
// animation timeline. No test hooks in the game and no audio output on the machine running the test.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { expect, test } from "./test.ts";

type Feel = typeof import("../web/src/feel.ts");
function feelURL() {
  const source = readFileSync(new URL("../web/src/feel.ts", import.meta.url), "utf8");
  return `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString("base64")}`;
}

test("the browser renders every cue, with headroom even when the last answer meets the result", async ({ page }) => {
  const peaks = await page.evaluate(async (url) => {
    const { sound }: Feel = await import(url);
    // The knock and room use noise. Keep its samples the same across runs and browsers.
    let seed = 17;
    Math.random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const cues: Parameters<Feel["sound"]>[1][] = [
      "tap",
      "key",
      "count",
      "go",
      "tick",
      "hurry",
      "right",
      "exact",
      "partial",
      "wrong",
      "time",
      "end",
      "perfect",
      "win",
      "lose",
      "ping",
      "pip",
      "dud",
    ];
    // Measure both channels, allowing the reverb to die away between sounds.
    const rate = 44100;
    const span = 2.5;
    const ctx = new OfflineAudioContext(2, rate * span * (cues.length + 1), rate);
    for (const [i, cue] of cues.entries()) sound(ctx, cue, 0, i * span);
    const last = cues.length * span;
    sound(ctx, "tap", 0, last);
    sound(ctx, "exact", 0, last + 0.1);
    sound(ctx, "win", 0, last + 0.25);
    const audio = await ctx.startRendering();
    const left = audio.getChannelData(0);
    const right = audio.getChannelData(1);
    const peaks: Record<string, number> = {};
    for (const [i, name] of [...cues, "combined"].entries()) {
      let peak = 0;
      for (let j = i * span * rate; j < (i + 1) * span * rate; j++)
        peak = Math.max(peak, Math.abs(left[j]), Math.abs(right[j]));
      peaks[name] = peak;
    }
    return peaks;
  }, feelURL());
  for (const [cue, peak] of Object.entries(peaks)) {
    expect(peak, cue).toBeGreaterThan(0.001);
    expect(peak, cue).toBeLessThan(0.9);
  }
  expect(peaks.dud).toBeLessThan(peaks.pip);
  expect(peaks.wrong).toBeLessThan(peaks.right);
});

test("a key finishes a duel immediately, without stray notes or a score stuck halfway", async ({ page }) => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.setContent(
    '<div><b class="duel-score" data-n="800">800</b><b class="duel-score" data-n="700">700</b></div><output></output>',
  );
  await page.evaluate(async (url) => {
    const { duel }: Feel = await import(url);
    const card = document.querySelector("div");
    const log = document.querySelector("output");
    if (!card || !log) throw new Error("missing the duel card");
    duel(
      card,
      {
        mine: [100, 0, 100, 100, 100, 100, 0, 100, 100, 100],
        theirs: [100, 100, 0, 100, 100, 0, 100, 0, 100, 100],
        end: "win",
      },
      {
        calm: false,
        format: String,
        play: (name) => {
          log.value += `${name} `;
        },
      },
    );
  }, feelURL());
  const scores = page.locator(".duel-score");
  await expect(scores).toHaveText(["0", "0"]);
  await page.clock.runFor(200); // two questions shown, eight yet to go
  await expect(scores).toHaveText(["100", "200"]);
  await expect(page.locator("output")).toHaveText("pip dud");
  await page.keyboard.press("Tab");
  await expect(scores).toHaveText(["800", "700"]);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await page.clock.runFor(2000);
  await expect(scores).toHaveText(["800", "700"]);
  await expect(page.locator("output")).toHaveText("pip dud");
});
