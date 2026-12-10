// What goes wrong is never a dead end: a screen that can't load says why, offers „Опитай пак“ where trying again can
// help (and tries again by itself as the line comes back), and a way on; a run offline keeps its clock and its frame.

import { answer, moveOn, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("Днес that can't load tries again, by a tap", async ({ page }) => {
  // Днес's page comes with the day in it, and Днес come back to is drawn from it (or from the day asked last): the
  // day is asked for over nothing only when the page came in at another screen. (A player: a new visitor's cover has
  // no places.)
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  await page.goto("/friends");
  await expect(page.getByRole("heading", { name: "Приятели", level: 1 })).toBeVisible();
  await page.route("**/api/day", (route) => route.abort("internetdisconnected"));
  await page.locator("nav.places-foot").getByRole("link", { name: "Днес" }).click();
  await expect(page.getByRole("alert")).toContainText("Няма връзка");
  await page.unroute("**/api/day");
  await page.getByRole("button", { name: "Опитай пак" }).click();
  await expect(page.locator(".issue")).toBeVisible();
});

test("the day that couldn't start offline says so until the line is back, then not", async ({ page, context }) => {
  await page.goto("/");
  await context.setOffline(true);
  await startDay(page);
  const said = page.locator(".today-side").getByRole("alert");
  await expect(said).toContainText("Няма връзка");
  await context.setOffline(false);
  await expect(said).toBeHidden();
  await expect(page.getByRole("button", { name: "Играй", exact: true })).toBeVisible();
});

test("a page that isn't there says so, with a way on", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  // An old link of something the game no longer has (a challenge's): said so, with the way to the day.
  await page.goto("/c/abc234");
  await expect(page.getByRole("heading", { name: "Няма такава страница" })).toBeVisible();

  // A chapter the book doesn't have (an old link): said so, not a blank page.
  await page.goto("/almanac/nothing");
  await expect(page.getByRole("heading", { name: "Няма такава страница" })).toBeVisible();
  await page.getByRole("link", { name: "Към днешния брой" }).click();
  await expect(page.locator(".issue")).toBeVisible();
});

test("a run offline: the clock stops at the tap, the answer picked marked, sent again by itself; the run keeps its frame", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await startDay(page);
  const q = page.locator("article.question");
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  // An answer tapped offline: the clock stops there, the answer picked marked so, and a moment in it says why nothing
  // comes yet, with nothing to tap: it goes by itself.
  await context.setOffline(true);
  await answer(page);
  if (await q.locator(".options, .tf-options").count()) await expect(q.locator(".option.picked")).toHaveCount(1);
  await expect.poll(() => q.locator(".q-drain").evaluate((b) => b.getAnimations()[0]?.playState)).toBe("paused");
  await expect(q.getByRole("alert")).toHaveText("Няма връзка със сървъра. Пращаме отговора ти пак…", {
    timeout: 10_000,
  });
  await expect(q.getByRole("button", { name: "Опитай пак" })).toHaveCount(0);
  await expect(q.locator(".q-secs")).toBeHidden();
  await expect(q.locator(".question-head")).toBeVisible();
  // The line back: the answer goes by itself.
  await context.setOffline(false);
  await expect(page.locator(".q-word")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".q-word")).not.toHaveText(/Времето изтече|Не стигна/);
  // Moving on offline: the run's frame stays, its head and arrow, and it goes on as the line comes back.
  await expect(page.locator("article.question.revealed .q-next")).toBeVisible();
  await context.setOffline(true);
  await moveOn(page);
  await expect(page.getByRole("alert")).toContainText("Няма връзка", { timeout: 10_000 });
  await expect(page.getByRole("link", { name: "Към Днес", exact: true })).toBeVisible();
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await context.setOffline(false);
  await expect(page.locator("article.question h1.ask")).toBeVisible({ timeout: 10_000 });
});

test("an answer through a server's restart (no line, then its 502s, the browser none the wiser) goes once, by itself, and counts", async ({
  page,
}) => {
  test.setTimeout(60_000);
  // The answers that reached the server, by their status.
  const answers: number[] = [];
  page.on("response", (r) => {
    if (/\/api\/runs\/\d+\/answer$/.test(r.url())) answers.push(r.status());
  });
  await page.goto("/");
  await startDay(page);
  const q = page.locator("article.question");
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  // The server goes away: its port refuses for four seconds, then Cloudflare's page of a server not answering, twice.
  const down = Date.now() + 4000;
  let bad = 2;
  await page.route(/\/api\/runs\/\d+\/answer$/, async (route) => {
    if (Date.now() < down) return route.abort("connectionrefused");
    if (bad-- > 0)
      return route.fulfill({ status: 502, contentType: "text/html", body: "<html>502 Bad gateway</html>" });
    return route.continue();
  });
  await answer(page);
  // Nothing to tap while it's away: it's said, and the answer comes in by itself once the server is back.
  await expect(q.getByRole("alert")).toHaveText("Няма връзка със сървъра. Пращаме отговора ти пак…", {
    timeout: 10_000,
  });
  await expect(q.getByRole("button", { name: "Опитай пак" })).toHaveCount(0);
  await expect(page.locator(".q-word")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".q-word")).not.toHaveText(/Времето изтече|Не стигна/);
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  expect(answers).toEqual([502, 502, 200]);
  // Nothing goes again, nothing moves on early.
  await page.waitForTimeout(1500);
  expect(answers).toEqual([502, 502, 200]);
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  expect(answers).toEqual([502, 502, 200]);
});

test("the server's trouble is said as its own while an answer is sent again", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await startDay(page);
  const q = page.locator("article.question");
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  let bad = true;
  await page.route(/\/api\/runs\/\d+\/answer$/, (route) =>
    bad
      ? route.fulfill({ status: 502, contentType: "text/html", body: "<html>502 Bad gateway</html>" })
      : route.continue(),
  );
  await answer(page);
  await expect(q.getByRole("alert")).toHaveText("При нас има прекъсване. Пращаме отговора ти пак…", {
    timeout: 10_000,
  });
  bad = false;
  await expect(page.locator(".q-word")).toBeVisible({ timeout: 10_000 });
});

test("an answer given in time that reached the server too late says so, never „Времето изтече“", async ({ page }) => {
  // The server's word on an answer that came past the time it takes one in (play/late.go): no answer, its time out.
  await page.route(/\/api\/runs\/\d+\/answer$/, async (route) => {
    const res = await route.fetch();
    const s = await res.json();
    Object.assign(s, { timedOut: true, right: false, exact: false, score: 0 });
    delete s.given;
    await route.fulfill({ response: res, json: s });
  });
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await answer(page);
  await expect(page.locator(".q-word")).toHaveText("Не стигна");
  await expect(page.locator(".q-known")).toHaveText("Отговорът ти не стигна до нас навреме.");
  // Nothing marked as the player's: it isn't the answer the server has.
  await expect(page.locator(".options > .option.wrong, .tf-options > .option.wrong")).toHaveCount(0);
});

test("„Напред“ pressed on a slow line stays pressed until the next question comes", async ({ page }) => {
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await answer(page);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route(/\/api\/runs\/\d+\/show$/, async (route) => {
    await held;
    await route.continue();
  });
  await moveOn(page);
  const go = page.locator("article.question.revealed .q-next");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await expect(go).toHaveCSS("opacity", "0.6");
  release();
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
});
