// What goes wrong is never a dead end: a screen that can't load says why, offers „Опитай пак“ where trying again can
// help (and tries again by itself as the line comes back), and a way on; a run offline keeps its clock and its frame.

import { answerAs, kinds } from "./kinds.ts";
import { answer, dealt, moveOn, playDealt, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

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

// What became of an answer, as the server has it, the screen says whole: its word, its fact's card and its mark in
// the run's trail agree (the server's, never one of them made up on the way: a test's reply edited by hand once
// showed „Не стигна“ over a fact in ink and a ✓).
test.describe("what became of an answer, every part of the screen agreeing", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  const choice = () => {
    const k = kinds().find((k) => k.q.type === "choice" && !k.q.pictures);
    if (!k) throw new Error("no choice of words in the bank");
    return k.q;
  };
  const q = (page: Page) => page.locator("article.question");
  const mark = (page: Page) => page.locator(".q-rail li").first();
  const open = async (page: Page) => {
    await page.goto("/");
    await dealt(page, [choice().id]);
    await playDealt(page);
    await expect(q(page).locator(".choices")).toBeVisible();
  };

  test("taken right, its reply lost and the answer sent again: right, as the server has it", async ({ page }) => {
    let first = true;
    await page.route(/\/api\/runs\/\d+\/answer$/, async (route) => {
      if (!first) return route.continue();
      first = false;
      await route.fetch(); // in at the server, its reply lost on the way back
      await route.abort("connectionreset");
    });
    await open(page);
    await answerAs(page, choice(), "right");
    await expect(q(page).locator(".q-next")).toBeVisible({ timeout: 15_000 });
    expect(first).toBe(false);
    await expect(q(page).locator(".q-word")).not.toHaveText("Не стигна");
    await expect(q(page).locator(".options > .option.right")).toHaveCount(1);
    await expect(mark(page)).toHaveClass(/\bright\b/);
  });

  test("tapped in time, at the server only past the time it takes one in: „Не стигна“, in pencil, no ✓", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    let down = true;
    await page.route(/\/api\/runs\/\d+\/answer$/, (route) =>
      down ? route.abort("connectionrefused") : route.continue(),
    );
    await open(page);
    await answerAs(page, choice(), "right");
    // Sent again and again until the screen says it's past the time (play/late.go), and a little more: then through.
    await expect(q(page).getByRole("alert")).toHaveText("Отговорът ти не стигна до нас навреме.", { timeout: 90_000 });
    await page.waitForTimeout(3000);
    down = false;
    await expect(q(page).locator(".q-next")).toBeVisible({ timeout: 15_000 });
    await expect(q(page).locator(".q-word")).toHaveText("Не стигна");
    await expect(q(page).locator(".q-known")).toHaveText("Отговорът ти не стигна до нас навреме.");
    await expect(q(page).locator(".q-fact.ink")).toHaveCount(0);
    await expect(q(page).locator(".q-fact")).toHaveCount(1);
    await expect(mark(page)).not.toHaveClass(/\bright\b/);
    // Nothing marked as the player's: it isn't an answer the server has; the right one shown, as it is.
    await expect(q(page).locator(".options > .option.wrong")).toHaveCount(0);
    await expect(q(page).locator(".options > .option.right")).toHaveCount(1);
  });

  test("no answer before the time ran out: „Времето изтече“, in pencil, no ✓", async ({ page }) => {
    test.setTimeout(150_000);
    await open(page);
    await expect(q(page).locator(".q-next")).toBeVisible({ timeout: 90_000 });
    await expect(q(page).locator(".q-word")).toHaveText("Времето изтече");
    await expect(q(page).locator(".q-fact.ink")).toHaveCount(0);
    await expect(mark(page)).not.toHaveClass(/\bright\b/);
    await expect(q(page).locator(".options > .option.wrong")).toHaveCount(0);
  });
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
