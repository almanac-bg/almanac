// The line back while the page is out of view: the next question waits to be seen (run.ts, whenSeen).
import { kinds } from "./kinds.ts";
import { answer, dealt, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

const hidden = (page: Page, away: boolean) =>
  page.evaluate((away) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: away });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: away ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  }, away);

test("the line back while the page is out of view doesn't start the next question", async ({ page, context }) => {
  const [a, b] = ["choice", "truefalse"].map((name) => kinds().find((k) => k.name === name)?.q);
  if (!a || !b) throw new Error("the sample needs a choice and a statement");
  await page.goto("/");
  await dealt(page, "history", [a.id, b.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  await answer(page);
  await expect(page.locator(".up-next-go")).toBeVisible();
  await context.setOffline(true);
  await page.locator(".up-next-go").click();
  await expect(page.getByRole("alert")).toContainText("Няма връзка", { timeout: 10_000 });
  await hidden(page, true);
  let shows = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/show")) shows++;
  });
  await context.setOffline(false);
  await page.waitForTimeout(3000);
  expect(shows, "questions started out of view").toBe(0);
  await hidden(page, false);
  await expect(page.locator("article.question h1.ask")).toBeVisible();
});

test("a quiet retry while the tab is hidden waits before starting a question", async ({ page }) => {
  await page.goto("/");
  await dealt(page, "history", [kinds()[0].q.id]);
  await page.goto("/play/history");
  let shows = 0;
  await page.route("**/api/runs/*/show", async (route) => {
    if (++shows > 1) return route.continue();
    await hidden(page, true);
    await route.abort("internetdisconnected");
  });
  await startDay(page, "Продължи");
  await expect.poll(() => shows).toBe(1);
  await page.waitForTimeout(1400); // past the first retry at 800 ms
  expect(shows).toBe(1);
  await hidden(page, false);
  await expect(page.locator("article.question h1.ask")).toBeVisible();
  expect(shows).toBe(2);
});

test("a picture loading as the tab goes out of view waits before starting the clock", async ({ page }) => {
  const picture = kinds().find(({ name }) => name === "picture")?.q;
  if (!picture) throw new Error("the sample needs a picture");
  await page.goto("/");
  await dealt(page, "history", [picture.id]);
  await page.goto("/play/history");
  let starts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/start")) starts++;
  });
  await page.route(
    "**/qimg/**",
    async (route) => {
      await hidden(page, true);
      await route.continue();
    },
    { times: 1 },
  );
  const image = page.waitForResponse("**/qimg/**");
  await startDay(page, "Продължи");
  await (await image).finished();
  await page.waitForTimeout(500);
  expect(starts).toBe(0);
  await hidden(page, false);
  await expect(page.locator("article.question h1.ask")).toBeVisible();
  expect(starts).toBe(1);
});

test("a quiet retry doesn't start the question after leaving the game", async ({ page }) => {
  await page.goto("/");
  await dealt(page, "history", [kinds()[0].q.id]);
  await page.goto("/play/history");
  let shows = 0;
  await page.route("**/api/runs/*/show", async (route) => {
    if (++shows > 1) return route.continue();
    await page.goBack();
    await route.abort("internetdisconnected");
  });
  await startDay(page, "Продължи");
  await expect(page.locator(".issue")).toBeVisible();
  await page.waitForTimeout(1400);
  expect(shows).toBe(1);
});
