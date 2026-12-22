// What went wrong between two moments, found by the hunt of 22 December 2026: an answer that comes once its screen is
// left, a press begun in one place and ended in another, a change made in another tab.

import { readdirSync, readFileSync } from "node:fs";
import { befriend, knows, openGame, own, playRun } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** A game played, its review open: the sheet, and its „Нещо не е наред с въпроса?“ for each question. */
async function review(page: Page) {
  await openGame(page, "/play/history");
  await playRun(page);
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  const sheet = page.locator("dialog[open]");
  return { sheet, ask: sheet.getByRole("button", { name: "Нещо не е наред с въпроса?" }) };
}

/** A guest, made by the first thing that needs one. */
async function guest(page: Page) {
  await page.goto("/friends");
  await page.locator(".friends").getByRole("button", { name: "Добави приятел" }).click();
  await expect(page.getByLabel("Потребителско име или имейл на приятел")).toBeVisible();
}

test("a double tap on „Прати“ is one report", async ({ page }) => {
  test.setTimeout(90_000);
  const { sheet, ask } = await review(page);
  await ask.first().click();
  await sheet.locator("textarea").first().fill("Друга година");
  let sent = 0;
  await page.route("**/api/questions/*/report", async (route) => {
    sent++;
    await new Promise((done) => setTimeout(done, 400));
    await route.continue();
  });
  await sheet.getByRole("button", { name: "Прати" }).first().dblclick();
  await expect(sheet.getByText("Благодарим ти!")).toBeVisible();
  await page.waitForTimeout(500);
  expect(sent).toBe(1);
});

test("a draft in any of the open reports keeps a page behind a deploy as it is", async ({ page }) => {
  test.setTimeout(90_000);
  const { sheet, ask } = await review(page);
  await ask.first().click();
  await expect(sheet.locator("textarea")).toHaveCount(1);
  await ask.first().click();
  await expect(sheet.locator("textarea")).toHaveCount(2);
  await sheet.locator("textarea").nth(1).fill("Друга година");
  await page.evaluate(() => Object.assign(window, { before: true }));
  await page.route("**/api/**", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "x-almanac-version": "next" } });
  });
  const look = (shown: boolean) =>
    page.evaluate((shown) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => !shown });
      document.dispatchEvent(new Event("visibilitychange"));
    }, shown);
  // Away and back, twice: the first hears of the new version, the second would load it.
  for (const wait of [800, 1500]) {
    await look(false);
    await page.waitForTimeout(100);
    await look(true);
    await page.waitForTimeout(wait);
  }
  expect(await page.evaluate(() => "before" in window)).toBe(true);
});

test("a selection dragged past the sheet's edge leaves the sheet open", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1100, height: 800 });
  const { sheet, ask } = await review(page);
  await ask.first().click();
  const field = sheet.locator("textarea");
  await field.fill("Източникът дава друга година");
  await field.scrollIntoViewIfNeeded();
  const box = await field.boundingBox();
  if (!box) throw new Error("no field");
  await page.mouse.move(box.x + 150, box.y + 15);
  await page.mouse.down();
  await page.mouse.move(20, box.y + 15, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(field).toHaveValue("Източникът дава друга година");
  // A press beside it, begun and ended there, still puts it away.
  await page.mouse.click(20, box.y + 15);
  await expect(sheet).toHaveCount(0);
});

test("a selection dragged past the name sheet's edge isn't „Не сега“", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
  const friend = await (await browser.newContext()).newPage();
  await befriend(page, friend);
  await page.goto("/friends");
  await page.getByRole("button", { name: /^Дуел/ }).click();
  const name = page.getByRole("dialog").getByRole("textbox", { name: "Име" });
  await name.fill("Мария");
  const box = await name.boundingBox();
  if (!box) throw new Error("no field");
  await page.mouse.move(box.x + 60, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(20, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expect(name).toHaveValue("Мария");
});

test("a sign-in answered late leaves the player where they have gone", async ({ page }) => {
  await guest(page);
  await page.goto("/me");
  await page.getByRole("link", { name: "Имаш профил? Влез" }).click();
  await page.route("**/api/auth/code", (route) => route.fulfill({ json: { again: 60, digits: 6 } }));
  await page.route("**/api/auth/verify", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.fulfill({
      json: { user: { id: 999, name: "Ана", tag: "ana", email: "a@example.test" }, avatar: "cat" },
    });
  });
  await page.getByLabel("Имейл").fill("a@example.test");
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await page.getByLabel("Код").fill("123456");
  const answered = page.waitForResponse("**/api/auth/verify");
  await page.getByRole("button", { name: "Потвърди" }).click();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(/\/me$/);
  await page.locator("nav.places-foot a[href='/almanac']").click();
  await expect(page).toHaveURL(/\/almanac$/);
  await answered;
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/almanac$/);
});

test("a name changed in another tab isn't put back by leaving Настройки", async ({ context }) => {
  const here = await context.newPage();
  await guest(here);
  await here.goto("/settings");
  const name = (page: Page) => page.getByRole("textbox", { name: "Име", exact: true });
  await expect(name(here)).not.toHaveValue("");
  const other = await context.newPage();
  await other.goto("/settings");
  const renamed = own("Нова Мария");
  await name(other).fill(renamed);
  await other.getByRole("button", { name: "Запази" }).click();
  await expect(other.getByText("Запазено.")).toBeVisible();
  await here.bringToFront();
  await here.waitForTimeout(300);
  await here.locator("nav.places-foot a[href='/almanac']").click();
  await here.waitForTimeout(800);
  expect(await here.evaluate(() => fetch("/api/me").then((r) => r.json()))).toMatchObject({ user: { name: renamed } });
});

test("a page of facts opened in another tab doesn't scroll the next chapter", async ({ page }) => {
  await page.goto("/");
  const ids = readdirSync("bank/sample/questions").flatMap((f) =>
    (JSON.parse(readFileSync(`bank/sample/questions/${f}`, "utf8")) as { id: string }[]).map((q) => q.id),
  );
  await knows(page, ids);
  await page.reload();
  await page.goto("/almanac?q=а");
  await page.getByRole("link", { name: "По-стари" }).click({ modifiers: ["ControlOrMeta"] });
  await page.waitForTimeout(500);
  await page.locator("nav.places-foot a[href='/almanac']").first().click();
  await page.locator(".chapter-card").first().click();
  await expect(page.locator(".entry").first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

// The worker's own scope, as far as the test needs it (the e2e types know the page's only).
interface Worker {
  WindowClient: { prototype: { focus: () => Promise<unknown> } };
  dispatchEvent(e: Event): boolean;
}

test("a notification for Днес, tapped with the game on Приятели, opens Днес", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "only Chromium lets a test into a service worker");
  // As on a server that has a key for notifications (the tests' has none): the page then registers its worker.
  await page.route(
    (url) => url.pathname === "/",
    async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace(
        /(id="boot">)([\s\S]*?)(<\/script>)/,
        (_, open: string, json: string, close: string) =>
          open + JSON.stringify({ ...JSON.parse(json), push: "BKey" }).replaceAll("<", "\\u003c") + close,
      );
      await route.fulfill({ response: res, body });
    },
  );
  const registered = context.waitForEvent("serviceworker");
  await page.goto("/"); // the window is opened here: its client's url for good
  const worker = await registered;
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // A link of the game's own, as any it draws: followed in place (the first screen shows no places).
  await page.evaluate(() => {
    const link = Object.assign(document.createElement("a"), { href: "/friends" });
    document.getElementById("main")?.append(link);
    link.click();
  });
  await expect(page).toHaveURL(/\/friends$/);
  await worker.evaluate(async () => {
    const scope = self as unknown as Worker;
    scope.WindowClient.prototype.focus = () => Promise.resolve(); // only a real tap may focus
    let done: Promise<unknown> | undefined;
    const tap = Object.assign(new Event("notificationclick"), {
      notification: { data: { url: "/" }, close() {} },
      waitUntil: (p: Promise<unknown>) => {
        done = p;
      },
    });
    scope.dispatchEvent(tap);
    await done;
  });
  await expect(page).toHaveURL(/:\d+\/$/);
});
