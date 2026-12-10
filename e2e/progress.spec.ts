import { playedBefore, playRun, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("sounds stay off once turned off, and less motion is the device's", async ({ page }) => {
  await page.goto("/");
  await playedBefore(page, 1);

  // Sounds are on until turned off, and stay off on this device.
  await page.goto("/settings");
  await expect(page.getByRole("switch", { name: "Звуци" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("switch", { name: "Звуци" }).click();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Звуци" })).toHaveAttribute("aria-checked", "false");

  // Достъпност has no switches of the game's own: the text's size and less motion are the device's.
  await expect(page.getByRole("switch", { name: "По-малко движение" })).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "Размер на текста" })).toHaveCount(0);
  // The device's less motion stills every transition but the timer's, on the game's pages and on the server's own (the
  // privacy page has the style without the script).
  const moving = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll("*")].filter((e) =>
          getComputedStyle(e)
            .transitionDuration.split(",")
            .some((d) => Number.parseFloat(d) > 0),
        ).length,
    );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await moving(), "the buttons' transitions").toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await moving(), "a transition with less motion").toBe(0);
  await page.goto("/privacy");
  await expect(page.locator("h1").first()).toBeVisible();
  expect(await moving(), "a transition with less motion, on the privacy page").toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

// What moves forever on the stage (its beams of light) costs every frame it moves: it moves only as a layer is moved
// (its transform, its opacity), with no filter on it, and with less motion it doesn't move at all (motion.test.ts holds
// the sheets to it; this, the page as the browser draws it).
test("what moves forever on the stage moves only as a layer, and not at all with less motion", async ({ page }) => {
  const endless = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity)
        .map((a) => {
          const effect = a.effect as KeyframeEffect;
          const el = effect.target as Element;
          const style = getComputedStyle(el, effect.pseudoElement);
          const moves = new Set(
            effect
              .getKeyframes()
              .flatMap((k) => Object.keys(k))
              .filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p)),
          );
          const name = `${(a as CSSAnimation).animationName ?? "?"} on .${el.className}${effect.pseudoElement ?? ""}`;
          const other = [...moves].filter((p) => !["transform", "translate", "rotate", "scale", "opacity"].includes(p));
          return [
            other.length ? `${name} moves ${other.join(", ")}` : "",
            style.filter !== "none" ? `${name} has a filter` : "",
            (style.backdropFilter ?? "none") !== "none" ? `${name} has a backdrop filter` : "",
          ]
            .filter(Boolean)
            .join("; ");
        }),
    );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("html[data-heat] .lights")).toBeVisible();
  const moving = await endless();
  expect(moving.length, "the beams sweep").toBeGreaterThan(0);
  expect(moving.filter(Boolean), "what moves forever").toEqual([]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await endless(), "what moves forever with less motion").toEqual([]);
});

// What the day wrote in the book is the line under the dial (the v7 mockup): no card of its ink, its chapters or the
// facts met before; a grade risen, the one thing of it said apart, on paper right under the score.
test("just played, the day's ink is the line under the dial, a grade risen on paper", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/api/me/news", (route) =>
    route.fulfill({
      json: {
        ink: 3,
        chapters: [
          { chapter: "history", ink: 2, facts: ["his-002", "his-960"] },
          { chapter: "geography", ink: 1, facts: ["geo-961"] },
        ],
        metBefore: 1,
        rose: { ranks: [{ chapter: "history", name: "Среден 3", to: 1, ink: 5 }] },
      },
    }),
  );
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  await expect(page.locator(".summary .after-line")).toBeVisible();
  const rankup = page.locator(".summary .result-main > .rankup.paper");
  await expect(rankup.locator(".label")).toHaveText("Нова оценка");
  await expect(rankup.locator(".rankup-name")).toHaveText("История · Среден 3");
  await expect(page.locator(".summary :is(.inkline, .ink-row, .ink-chapters, .news-met, .news-rose)")).toHaveCount(0);
  await expect(page.locator(".summary")).not.toContainText("Днес в Алманаха");
  await expect(page.locator(".summary .day-entry, .summary .entry-q, .summary .standing")).toHaveCount(0);
  await expect(page.locator(".summary .btn.primary")).toHaveCount(1);
});

test("after the day: one gold thing to do next", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await playedBefore(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  // One action, a slab: sending the day.
  const gold = page.locator(".result .slab");
  await expect(gold).toHaveCount(1);
  await expect(gold).toHaveText("Изпрати");
  await expect(page.locator(".open-goals, .goal")).toHaveCount(0);
});

// On a slow line what the game brought comes a while after the score: what goes under the score waits for it, drawn
// whole, so the one action isn't pushed down under the thumb as it comes; the focus is the score's, not the page's.
test("the result lands still: its action drawn once, under what the day wrote, and the focus on the score", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await playedBefore(page, 1);
  await page.reload();
  await page.route("**/api/me/news", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.fulfill({
      json: {
        ink: 2,
        chapters: [{ chapter: "history", ink: 2, facts: [] }],
        rose: { ranks: [{ chapter: "history", name: "Среден 3", to: 1, ink: 5 }] },
      },
    });
  });
  // Where the action is first drawn, and whether the grade the day raised was there over it then.
  await page.evaluate(() => {
    new MutationObserver((_, seen) => {
      const action = document.querySelector(".day-share");
      if (!action) return;
      seen.disconnect();
      const at = Math.round(action.getBoundingClientRect().top + scrollY);
      document.body.dataset.action = JSON.stringify({ at, news: !!document.querySelector(".rankup") });
    }).observe(document.body, { childList: true, subtree: true });
  });
  await startDay(page);
  await playRun(page);
  await expect(page.locator("h1.score")).toBeFocused();
  const action = page.locator(".day-share");
  await expect(action.getByRole("button", { name: "Изпрати" })).toBeEnabled();
  await expect(page.locator(".rivals")).toBeVisible();
  const first = JSON.parse((await page.locator("body").getAttribute("data-action")) ?? "{}");
  expect(first.news).toBe(true);
  expect(await action.evaluate((a) => Math.round(a.getBoundingClientRect().top + scrollY))).toBe(first.at);
});

test("the result's action comes all the same when what the day wrote can't", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await playedBefore(page, 1);
  await page.reload();
  await page.route("**/api/me/news", (route) => route.abort());
  await startDay(page);
  await playRun(page);
  await expect(page.locator(".day-share").getByRole("button", { name: "Изпрати" })).toBeEnabled();
  await expect(page.locator(".streak-line")).toBeVisible();
  await expect(page.locator(".rankup")).toHaveCount(0);
});
