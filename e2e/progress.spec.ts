import { openGame, playedBefore, playedFair, playRun, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("a chapter's game never tells how well the chapter is known, and the avatar is anyone's to choose", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await playedBefore(page, 1);
  await openGame(page, "/play/history");
  await playRun(page);
  // How well the chapter is known is the game's own (play/mastery.go): never told. Nothing about XP, levels or
  // achievements: the game has none.
  await expect(page.locator(".summary")).toBeVisible();
  await expect(page.locator(".summary")).not.toContainText(/XP|[Нн]иво \d|[Пп]остижени|оценка|Познавач|Новак/);

  // The avatar, on its sheet over Профил: every animal, none locked, and nothing else (never a seal).
  await page.goto("/me");
  await page.getByRole("button", { name: "Смени аватара" }).click();
  const sheet = page.getByRole("dialog", { name: "Аватар" });
  await expect(sheet.locator(".pick")).toHaveCount(24);
  await expect(sheet.locator(".pick:disabled")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Рис", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  // Avatars are pictures (art/pictures.ts): the lynx is drawn on its tile.
  await expect(page.locator(".me-head .avatar.sh-lynx .avatar-pic path").first()).toBeAttached();
  // Fine details drop away at the size of the bar's portrait.
  await expect(page.locator(".me-head .avatar.sh-lynx .fine").first()).toBeVisible();
  // Kept: Профил shows it.
  await page.goto("/me");
  await expect(page.locator(".me-head .avatar.sh-lynx")).toBeVisible();
  // The frame's way to Профил wears it too, everywhere but on Профил itself (its head shows it there).
  await expect(page.locator(".bar-me")).toBeHidden();
  await page.goto("/almanac");
  await expect(page.locator(".bar-me .avatar.sh-lynx")).toBeVisible();
  await expect(page.locator(".bar-me .avatar.sh-lynx .fine").first()).toBeHidden();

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
  // WebKit's project has less motion (playwright.config.ts): the buttons' transitions are counted without it.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await moving(), "the buttons' transitions").toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await moving(), "a transition with less motion").toBe(0);
  await page.goto("/privacy");
  await expect(page.locator("h1").first()).toBeVisible();
  expect(await moving(), "a transition with less motion, on the privacy page").toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

// What the day wrote, as the server would have it: the whole of its ink at a glance, its chapters each with its own,
// in the order the issue asked them, and the facts met before; no single question picked out of the ten, and no
// one chapter's bar beside the day's whole ink.
test("just played, the day's ink is told whole, by its chapters", async ({ page }) => {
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
      },
    }),
  );
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  const news = page.locator(".summary .day-news");
  await expect(news.locator("h2")).toHaveText("Днес в Алманаха");
  await expect(news.locator(".ink-row")).toHaveText("+3 с\u00a0мастило");
  await expect(news.locator(".ink-chapters a")).toHaveCount(2);
  // Each chapter a tap from the facts the day wrote in it, named in the address.
  await expect(news.getByRole("link", { name: "История: +2" })).toHaveAttribute(
    "href",
    "/almanac/history?fact=his-002&fact=his-960",
  );
  await expect(news.getByRole("link", { name: "География: +1" })).toHaveAttribute(
    "href",
    "/almanac/geography?fact=geo-961",
  );
  await expect(news.locator(".news-met")).toHaveText("Един от фактите вече беше в Алманаха ти и остава в сиво.");
  await expect(page.locator(".summary .day-entry, .summary .entry-q, .summary .standing")).toHaveCount(0);
  await expect(page.locator(".summary .btn.primary")).toHaveCount(1);
});

test("the first ink shows the open book once, then the nib with the same count", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  // The test plays faster than a person. Restore its ink before asking for the game's news.
  await page.route(
    "**/api/me/news",
    async (route) => {
      await playedFair(page);
      await route.continue();
    },
    { times: 1 },
  );
  await playRun(page);
  const row = page.locator(".day-news .ink-row");
  await expect(row.getByRole("img", { name: "Първи факт с мастило" })).toBeVisible();
  await expect(row).toHaveAttribute("href", "/almanac");
  const count = await row.textContent();
  await page.reload();
  await expect(row.locator(".i-nib")).toBeVisible();
  await expect(row.locator(".first-ink")).toHaveCount(0);
  await expect(row).toHaveText(count ?? "");
});

test("after the day: one gold thing to do next", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await playedBefore(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  // One gold action: sharing the day.
  const gold = page.locator(".btn.primary");
  await expect(gold).toHaveCount(1);
  await expect(gold).toHaveText("Сподели");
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
    await route.fulfill({ json: { ink: 2, chapters: [{ chapter: "history", ink: 2, facts: [] }] } });
  });
  // Where the action is first drawn, and whether what the day wrote was there over it then.
  await page.evaluate(() => {
    new MutationObserver((_, seen) => {
      const action = document.querySelector(".result-share");
      if (!action) return;
      seen.disconnect();
      const at = Math.round(action.getBoundingClientRect().top + scrollY);
      document.body.dataset.action = JSON.stringify({ at, news: !!document.querySelector(".day-news") });
    }).observe(document.body, { childList: true, subtree: true });
  });
  await startDay(page);
  await playRun(page);
  await expect(page.locator("h1.score")).toBeFocused();
  const action = page.locator(".result-share");
  await expect(action.getByRole("button", { name: "Сподели" })).toBeEnabled();
  await expect(page.locator(".day-board")).toBeVisible();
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
  await expect(page.locator(".result-share").getByRole("button", { name: "Сподели" })).toBeEnabled();
  await expect(page.locator(".day-news")).toHaveCount(0);
});
