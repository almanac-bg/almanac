// What goes wrong is never a dead end: a screen that can't load says why, offers „Опитай пак“ where trying again can
// help (and tries again by itself as the line comes back), and a way on; a run offline keeps its clock and its frame.

import { kinds } from "./kinds.ts";
import { answer, dealt, moveOn, openGame, playRun, startDay } from "./play.ts";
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

test("a slow board never holds up the review and can be retried without moving it or replaying anything", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  let asks = 0;
  await page.route("**/api/day", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    if (++asks === 1) {
      await held;
      return route.abort("internetdisconnected");
    }
    const response = await route.fetch();
    const day = await response.json();
    day.board.average = 450;
    await route.fulfill({ response, json: day });
  });
  const calls: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/\/(answer|review|news)$/.test(path)) calls.push(path);
  });
  await playRun(page);
  const read = page.getByRole("button", { name: "Прегледай въпросите" });
  await expect(page.getByRole("status").filter({ hasText: "Зареждане на класацията" })).toBeVisible();
  const email = page.locator(".result-after").getByLabel("Имейл");
  await expect(email).toBeHidden();
  await expect(read).toBeVisible();
  const top = () => read.evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const before = await top();
  await read.click();
  await expect(page.locator(".reviewed")).toHaveCount(10);
  await page.keyboard.press("Escape");
  const asked = [...calls];
  release();
  const board = page.locator(".day-board");
  await expect(board.getByRole("alert")).toContainText("Няма връзка");
  await email.fill("test");
  await board.getByRole("button", { name: "Опитай пак" }).click();
  await expect(board.getByRole("tab", { name: "Всички" })).toBeVisible();
  await expect(email).toBeVisible();
  await expect(email).toHaveValue("test");
  expect(asks).toBe(2);
  expect(calls).toEqual(asked);
  expect(await top()).toBeCloseTo(before, 0);
});

test("a page that isn't there says so, with a way on", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  // An old link of something the game no longer has (a challenge's): said so, with the way to the day.
  await page.goto("/c/abc234");
  await expect(page.getByRole("heading", { name: "Няма такава страница" })).toBeVisible();

  // A chapter the game doesn't have (an old link): said so, not a blank page.
  await page.goto("/play/nothing");
  await expect(page.getByRole("heading", { name: "Няма такава страница" })).toBeVisible();
  await page.getByRole("link", { name: "Към днешния брой" }).click();
  await expect(page.locator(".issue")).toBeVisible();
});

test("a run offline: the clock runs on while the answer is sent, and the run keeps its frame", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await openGame(page, "/play/history");
  const q = page.locator("article.question");
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  // An answer tapped offline: the clock isn't stopped, and once the quiet tries are over, it says so under the question.
  await context.setOffline(true);
  await answer(page);
  await expect(q.locator(".timer")).not.toHaveClass(/stopped/);
  await expect(q.getByRole("alert")).toContainText("Няма връзка", { timeout: 10_000 });
  await expect(q.locator(".question-head")).toBeVisible();
  // The line back: the answer goes by itself.
  await context.setOffline(false);
  await expect(page.locator(".verdict")).toBeVisible({ timeout: 10_000 });
  // Moving on offline: the run's frame stays, its head and arrow, and it goes on as the line comes back.
  await expect(page.locator(".after .up-next")).toBeVisible();
  await context.setOffline(true);
  await moveOn(page);
  await expect(page.getByRole("alert")).toContainText("Няма връзка", { timeout: 10_000 });
  await expect(page.getByRole("link", { name: "Към Днес", exact: true })).toBeVisible();
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await context.setOffline(false);
  await expect(page.locator("article.question h1.ask")).toBeVisible({ timeout: 10_000 });
});

test("a slow answer stays selected, warns on leaving and shows the retry even on a short phone", async ({ page }) => {
  const first = kinds().find(({ name }) => name === "choice")?.q;
  if (!first) throw new Error("the sample needs a choice");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await dealt(page, "history", [first.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  const choice = page.locator(".choices .option").last();
  await expect(choice).toBeVisible();
  const sent: string[] = [];
  let release = () => {};
  const wait = new Promise<void>((done) => {
    release = done;
  });
  let online = false;
  await page.route("**/api/runs/*/answer", async (route) => {
    sent.push(route.request().postData() ?? "");
    await wait;
    if (!online) return route.abort();
    return route.continue();
  });
  await choice.click();
  await expect(page.locator(".timer .sending")).toHaveText("Изпращане…");
  await expect(page.locator(".timer .secs")).toBeVisible();
  await expect(choice).toHaveClass(/picked/);
  release();
  const retry = page.getByRole("button", { name: "Опитай пак" });
  await expect(retry).toBeInViewport({ ratio: 1, timeout: 10_000 });
  await page.locator(".game-leave").click();
  await expect(page.getByRole("alertdialog")).toContainText("отговорът може да не се запази");
  await page.getByRole("button", { name: "Остани" }).click();
  online = true;
  await retry.click();
  await expect(page.locator(".verdict")).toBeVisible();
  await expect(choice).toHaveClass(/mine/);
  expect(new Set(sent).size).toBe(1);
});

test("an answer tried again offline, by hand and as the line comes back, goes once; its verdict shows", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  // The answers that reached the server, by their status.
  const answers: number[] = [];
  page.on("response", (r) => {
    if (/\/api\/runs\/\d+\/answer$/.test(r.url())) answers.push(r.status());
  });
  await openGame(page, "/play/history");
  const q = page.locator("article.question");
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  // Offline: the answer, and „Опитай пак“ tapped twice while the line is still out.
  await context.setOffline(true);
  await answer(page);
  const again = q.getByRole("button", { name: "Опитай пак" });
  for (let i = 0; i < 2; i++) {
    await expect(again).toBeVisible({ timeout: 10_000 });
    await again.click();
  }
  await expect(again).toBeVisible({ timeout: 10_000 });
  // The line back: the answer goes once, and its verdict shows, on its own question.
  await context.setOffline(false);
  await expect(page.locator(".verdict")).toBeVisible({ timeout: 10_000 });
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  // The line drops and comes back once more: nothing goes again, nothing moves on early.
  await context.setOffline(true);
  await context.setOffline(false);
  await page.waitForTimeout(1000);
  await expect(page.locator(".verdict")).toBeVisible();
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  expect(answers).toEqual([200]);
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  expect(answers).toEqual([200]);
});

test("an answer to a duel past its time says so, with the way to Приятели, where the duel shows how it ended", async ({
  page,
}) => {
  await openGame(page, "/play/history");
  const q = page.locator("article.question");
  await expect(q.locator(".question-head")).toContainText("1 от 10");
  // The server's word on an answer to a duel whose time ran out meanwhile (play.ErrDuelOver), as the API says it.
  await page.route("**/api/runs/*/answer", (route) =>
    route.fulfill({
      status: 410,
      contentType: "application/json",
      body: JSON.stringify({ error: "duel_over", message: "Този дуел вече свърши." }),
    }),
  );
  await answer(page);
  await expect(q.getByRole("alert")).toContainText("Този дуел вече свърши.");
  await q.getByRole("link", { name: "Към Приятели" }).click();
  await expect(page).toHaveURL(/\/friends$/);
  await expect(page.getByRole("heading", { name: "Приятели", level: 1 })).toBeVisible();
});

test("a failed request on Продължи never trades a chapter in progress for ten new questions", async ({ page }) => {
  const [first, second] = ["choice", "truefalse"].map((kind) => kinds().find(({ name }) => name === kind)?.q);
  if (!first || !second) throw new Error("the sample needs a choice and a statement");
  await page.goto("/");
  await dealt(page, "history", [first.id, second.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  await answer(page);
  await expect(page.locator(".up-next-go")).toBeVisible();
  await page.reload();
  await expect(page.locator(".start-screen")).toContainText("Следва въпрос 2 от 2.");
  let starts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/chapter")) starts++;
  });
  await page.route("**/api/runs/*", (route) => route.abort("internetdisconnected"), { times: 1 });
  await startDay(page, "Продължи");
  await expect(page.locator(".failure, .question-head").first()).toBeVisible();
  expect(starts).toBe(0);
  await page.getByRole("button", { name: "Опитай пак" }).click();
  await expect(page.locator(".question-head")).toContainText("2 от 2");
});

test("a chapter result survives a failed lookup on reload", async ({ page }) => {
  await page.goto("/");
  await dealt(page, "history", [kinds()[0].q.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  await answer(page);
  await moveOn(page);
  await expect(page.locator(".summary")).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state.result)).toBeTruthy();
  await page.route("**/api/runs/*", (route) => route.abort("internetdisconnected"), { times: 1 });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Няма връзка");
  await page.getByRole("button", { name: "Опитай пак" }).click();
  await expect(page.locator(".summary")).toBeVisible();
});

test("the button and the returning network retry a failed step once", async ({ page }) => {
  await page.goto("/");
  await dealt(page, "history", [kinds()[0].q.id]);
  await page.goto("/play/history");
  let shows = 0;
  await page.route("**/api/runs/*/show", (route) =>
    ++shows <= 3 ? route.abort("internetdisconnected") : route.continue(),
  );
  await startDay(page, "Продължи");
  await page.getByRole("button", { name: "Опитай пак" }).evaluate((el: HTMLButtonElement) => {
    el.click();
    window.dispatchEvent(new Event("online"));
  });
  await expect(page.locator("article.question h1.ask")).toBeVisible();
  expect(shows).toBe(4);
});

test("the chapter in a reloaded tab belongs only to its player", async ({ page, context }) => {
  await page.goto("/");
  await dealt(page, "history", [kinds()[0].q.id]);
  await page.goto("/play/history");
  await expect(page.getByRole("button", { name: "Продължи", exact: true })).toBeVisible();
  await context.clearCookies();
  await page.reload();
  await expect(page.getByRole("button", { name: "Започни", exact: true })).toBeVisible();
  await page.request.post("/api/guest", { data: {} });
  await page.reload();
  await expect(page.getByRole("button", { name: "Започни", exact: true })).toBeVisible();
});
