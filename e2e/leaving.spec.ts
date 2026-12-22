// Leaving a game and coming back to it: back asks while a question's time runs (the browser's back too), a game
// starts only after a tap, a reload goes back to the question it left, and back comes to a page where it was left. A
// chapter's game left for another page is over.

import { kinds } from "./kinds.ts";
import { answer, dealt, moveOn, openGame, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

const asked = "Ако излезеш сега, въпросът остава без отговор.";
/** A chapter's game asks so: left, it's over. */
const over = "Ако излезеш сега, играта свършва.";

test("the browser's back asks in the day's ten, opened from outside, and never leaves the game", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  // Back mid-question: asked first, over the answers (nothing under the clock moves), and „Остани“ plays on.
  const options = page.locator("article.question .answering");
  const before = await options.boundingBox();
  await page.goBack();
  await expect(page.getByText(asked)).toBeVisible();
  expect(await options.boundingBox()).toEqual(before);
  await expect(page.getByRole("button", { name: "Остани" })).toBeFocused();
  await page.getByRole("button", { name: "Остани" }).click();
  await expect(page.getByText(asked)).toBeHidden();
  await answer(page);
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  // Back again, and „Излез“: the question given up, Днес waits with the rest of the day, in the game still.
  await page.goBack();
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page.locator(".issue")).toContainText("Следва въпрос 3 от 10.");
  await expect(page).toHaveURL(/\/$/);
});

test("Esc mid-question asks as the arrow out does, „Остани“ first; Esc again plays on, „Излез“ leaves", async ({
  page,
}) => {
  await page.goto("/almanac/history");
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await page.getByRole("button", { name: "Веднага" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await expect(page.locator("article.question .answering")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(over)).toBeVisible();
  await expect(page.getByRole("button", { name: "Остани" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByText(over)).toBeHidden();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page).toHaveURL(/\/almanac$/);
});

test("while it asks, keys are the ask's: none answers the question behind it, of any kind", async ({ page }) => {
  test.setTimeout(60_000);
  const of = (name: string) => kinds().find((k) => k.name === name)?.q.id ?? "";
  await page.goto("/");
  await dealt(page, "history", [of("number"), of("choice"), of("truefalse")]);
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/answer")) sent.push(r.url());
  });
  await page.goto("/play/history");
  await page.getByRole("button", { name: "Продължи", exact: true }).click();
  await page.getByRole("button", { name: "Веднага" }).click();
  const stay = page.getByRole("button", { name: "Остани" });
  // Nothing went to the server, and the question still waits, its verdict unshown.
  const unanswered = async (n: number) => {
    await page.evaluate(() => new Promise((on) => setTimeout(on, 300)));
    expect(sent).toEqual([]);
    await expect(page.locator(".verdict")).toHaveCount(0);
    await expect(page.locator(".question-head")).toContainText(`${n} от 3`);
  };

  // A number half typed, then Esc, then Enter on „Остани“: it stays, and the number is still there to send.
  await expect(page.locator(".question-head")).toContainText("1 от 3");
  const four = page.locator(".keypad").getByRole("button", { name: "4", exact: true });
  // The pad's keys are disabled until the question opens for an answer: a key focused before that isn't focused at all.
  await expect(four).toBeEnabled();
  await expect(page.locator(".number-empty")).toBeVisible();
  await four.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".number .typed")).toHaveText("4");
  await expect(page.locator(".number-empty")).toHaveCount(0);
  await page.keyboard.type("2");
  await expect(page.locator(".number .typed")).toHaveText("42");
  await page.keyboard.press("Escape");
  await expect(page.getByText(over)).toBeVisible();
  await expect(stay).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(over)).toBeHidden();
  await unanswered(1);
  await expect(four).toBeFocused();
  // Tab and Shift+Tab stay in the ask. Enter on the arrow out opens it, never sends the number.
  await page.locator(".game-leave").focus();
  await page.keyboard.press("Enter");
  await expect(stay).toBeFocused();
  for (const key of ["Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    await expect(page.getByRole("button", { name: "Излез", exact: true })).toBeFocused();
    await page.keyboard.press(key);
    await expect(stay).toBeFocused();
  }
  await unanswered(1);
  await page.keyboard.press("Escape");
  await expect(page.getByText(over)).toBeHidden();
  await expect(page.locator(".game-leave")).toBeFocused();
  await page.locator(".game-leave").blur();
  await page.keyboard.press("Enter");
  await expect(page.locator(".verdict")).toBeVisible();
  expect(sent).toHaveLength(1);
  sent.length = 0;
  await moveOn(page);

  // A choice, and „Вярно или невярно“: „1“ with the ask up answers neither; once it's gone, „1“ answers.
  for (const n of [2, 3]) {
    await expect(page.locator(".question-head")).toContainText(`${n} от 3`, { timeout: 10_000 });
    await expect(page.locator("article.question .answering")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(stay).toBeFocused();
    await page.keyboard.press("1");
    await expect(page.getByText(over)).toBeVisible();
    await unanswered(n);
    await page.keyboard.press("Escape");
    await expect(page.getByText(over)).toBeHidden();
    await page.keyboard.press("1");
    await expect(page.locator(".verdict")).toBeVisible();
    expect(sent).toHaveLength(1);
    sent.length = 0;
    if (n === 2) await moveOn(page);
  }
});

test("the browser's back in a chapter asks, its address kept while it does; „Излез“ comes to its chapter", async ({
  page,
}) => {
  await page.goto("/almanac/history");
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await page.getByRole("button", { name: "Веднага" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  // Back once, then again while it asks: the game's address stays, the question with it.
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(page.getByText(over)).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/play\/history$/);
    await expect(page.locator(".question-head")).toContainText("1 от 10");
  }
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page).toHaveURL(/\/almanac\/history$/);
  await expect(page.getByRole("link", { name: "Играй 10 въпроса" })).toBeVisible();
});

test("a chapter counts in only after a tap; a reload goes back to its question, and keeps its result", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install(); // the page's timers, run on at once instead of waited for
  await page.goto("/almanac/history");
  // The page's time stands still through the count and the reload: a runner that stalls three seconds (CI's does)
  // would otherwise let the count run out first, and the reload would come back to a question already shown.
  await page.clock.pauseAt(Date.now() + 1000);
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  // A reload in the count starts nothing: the chapter waits for „Започни“, past the count's three seconds too.
  await page.reload();
  await expect(page.getByRole("button", { name: "Започни", exact: true })).toBeVisible();
  await page.clock.runFor(3500);
  await expect(page.getByRole("heading", { name: "Приготви се" })).toHaveCount(0);
  await page.clock.resume();
  await page.getByRole("button", { name: "Започни", exact: true }).click();
  await page.getByRole("button", { name: "Веднага" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  // A reload mid-question: straight back to it, its time still running (no count first): never more of it than before.
  const secsLeft = async () =>
    Number(
      await page
        .locator(".timer .secs")
        .first()
        .textContent()
        .then((t) => (t ?? "").replace(/\D/g, "")),
    );
  // Some of its time gone first (a second less shown), so that a reload that gave it all back would show more.
  const full = await secsLeft();
  await expect.poll(secsLeft).toBeLessThan(full);
  const before = await secsLeft();
  await page.reload();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await expect(page.getByRole("heading", { name: "Приготви се" })).toHaveCount(0);
  expect(await secsLeft()).toBeLessThanOrEqual(before);
  await answer(page);
  await moveOn(page);
  for (let n = 1; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await answer(page);
    await moveOn(page);
  }
  await expect(page.locator(".summary")).toBeVisible({ timeout: 10_000 });
  const score = (await page.locator(".summary .score-n").textContent()) ?? "";
  // The result stays the page's: a reload shows it again, and no new game starts.
  await page.reload();
  await expect(page.locator(".summary .score-n")).toHaveText(score);
  await expect(page.getByRole("heading", { name: "Приготви се" })).toHaveCount(0);
  // Back goes to the chapter, where the tap was; forward comes to the result again.
  await page.goBack();
  await expect(page.locator(".chapter")).toBeVisible();
  await page.goForward();
  await expect(page.locator(".summary .score-n")).toHaveText(score);
});

test("„Отказ“ on the count of a chapter opened from outside comes back to its start, not to Днес", async ({ page }) => {
  await page.goto("/play/history");
  const begin = page.getByRole("button", { name: "Започни", exact: true });
  for (const out of ["click", "Escape"]) {
    await begin.click();
    await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
    // On a phone the count's ring is in the middle of the screen it has to itself.
    if (out === "click") {
      const ring = await page.locator(".ready-clock").boundingBox();
      const height = page.viewportSize()?.height ?? 0;
      expect(Math.abs((ring?.y ?? 0) + (ring?.height ?? 0) / 2 - height / 2)).toBeLessThan(24);
    }
    if (out === "click") await page.getByRole("button", { name: "Отказ", exact: true }).click();
    else await page.keyboard.press("Escape");
    await expect(begin).toBeVisible();
    await expect(page.getByRole("heading", { name: "Приготви се" })).toHaveCount(0);
    await expect(page).toHaveURL(/\/play\/history$/);
    // The game's own entry given back: the tab's first page again, back from which leaves.
    await expect.poll(() => page.evaluate(() => history.state?.game)).toBeUndefined();
    expect(await page.evaluate(() => history.state?.from)).toBeUndefined();
  }
});

test("a chapter's game goes on only in its own tab: another starts one of its own", async ({ page, context }) => {
  test.setTimeout(60_000);
  await openGame(page, "/play/history");
  await answer(page);
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  // Another tab (another device, as far as the game knows): the game under way in the first isn't offered here.
  const other = await context.newPage();
  await other.goto("/play/history");
  await expect(other.getByRole("button", { name: "Започни", exact: true })).toBeVisible();
  await expect(other.locator(".start-screen")).not.toContainText("Следва въпрос");
  await other.goto("/almanac/history");
  await expect(other.locator(".chapter-play")).not.toContainText("Следва въпрос");
  await other.close();
  // The first, reloaded, goes straight back to its question.
  await page.reload();
  await expect(page.locator(".question-head")).toContainText("2 от 10");
});

test("the ways back pop the history; back comes to a page and its board where they were", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  await page.goto("/me");
  const length = await page.evaluate(() => history.length);
  await page.getByRole("link", { name: "Настройки" }).click();
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
  await page.locator("a.back").filter({ hasText: "Профил" }).click();
  await expect(page).toHaveURL(/\/me$/);
  // Back to Профил by its own way is back in the history: nothing piled up (back now leaves, not to Настройки).
  expect(await page.evaluate(() => history.length)).toBe(length + 1);
  expect(await page.evaluate(() => history.state?.from)).toBeUndefined();

  // A page back where it was.
  await page.setViewportSize({ width: 360, height: 320 }); // short, for Профил to scroll
  await page.goto("/friends");
  await expect(page.getByRole("heading", { name: "Приятели", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Профил" }).first().click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole("link", { name: "Настройки" })).toBeVisible();
  // What Профил loads after it opens, in: scrolled before, the page would move as it comes (the browser keeps what's
  // in view), and be kept where it moved to.
  await expect(page.locator(".me-seals")).toBeVisible();
  await page.evaluate(() => scrollTo(0, 200));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  // Kept in its entry once it stops (router.ts).
  await expect.poll(() => page.evaluate(() => history.state?.y)).toBe(y);
  await page.goBack();
  await expect(page).toHaveURL(/\/friends$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/me$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
});

test("on a laptop the day's ten have the screen to themselves: the cross is the way out, back to Днес once", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  // The frame steps aside while a question is asked.
  await expect(page.locator("nav.places")).toBeHidden();
  await page.getByRole("link", { name: "Към Днес" }).click();
  await page.getByRole("button", { name: "Излез" }).click();
  // Back where the game was opened, in place of the game's own entry, not over it.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".issue")).toContainText("Следва въпрос 2 от 10.");
  await expect(page.locator("nav.places")).toBeVisible();
  expect(await page.evaluate(() => history.state)).toMatchObject({ i: 0 });
  expect(await page.evaluate(() => history.state?.game)).toBeUndefined();
});

test("a game's page left before it's ready holds nothing over the page come to", async ({ page }) => {
  await page.goto("/");
  await dealt(page, "history", [kinds()[0].q.id]);
  await page.goto("/almanac/history");
  await expect(page.locator(".chapter")).toBeVisible();
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/almanac\/history$/);
  // Come back to the game's page without a tap, its start-up waits for this tab's game; meanwhile the player goes back.
  let free = () => {};
  const held = new Promise<void>((on) => {
    free = on;
  });
  await page.route(/\/api\/runs\/\d+$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goForward();
  await expect(page).toHaveURL(/\/play\/history$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/almanac\/history$/);
  const answered = page.waitForResponse(/\/api\/runs\/\d+$/);
  free();
  // Its answer read, and what it would have started drawn: a frame or two after.
  await (await answered).finished();
  await page.evaluate(() => new Promise((on) => requestAnimationFrame(() => requestAnimationFrame(on))));
  // Nothing of the game came: no game's entry over the chapter, and the header and the places are there.
  expect(await page.evaluate(() => history.state?.game)).toBeUndefined();
  await expect(page.getByRole("heading", { name: "Приготви се" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Продължи", exact: true })).toHaveCount(0);
  await expect(page.locator("nav.places-foot")).toBeVisible();
});

test("reloading during the last answer of a chapter opens its result", async ({ page }) => {
  await page.goto("/");
  await dealt(page, "history", [kinds()[0].q.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  await answer(page);
  await expect(page.locator(".up-next-go")).toHaveText("Към резултата");
  await page.reload();
  await expect(page.locator(".summary")).toBeVisible();
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await expect(page.locator(".reviewed")).toHaveCount(1);
});

for (const path of ["/", "/play/history"]) {
  test(`leaving ${path} while the guest is made doesn't start a game`, async ({ page }) => {
    await page.goto(path);
    let starts = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && /\/api\/(chapter|day)$/.test(r.url())) starts++;
    });
    await page.route("**/api/guest", async (route) => {
      await page.goBack();
      await route.continue();
    });
    const guest = page.waitForResponse("**/api/guest");
    await startDay(page);
    await (await guest).finished();
    await expect(page.locator(".issue")).toBeVisible();
    await page.evaluate(() => new Promise((on) => requestAnimationFrame(() => requestAnimationFrame(on))));
    expect(starts).toBe(0);
  });
}

test("a clue that failed to load can't keep asking for the game after it was left", async ({ page }) => {
  const clues = kinds().find(({ name }) => name === "clues")?.q;
  if (!clues) throw new Error("the sample needs clues");
  await page.goto("/");
  await dealt(page, "history", [clues.id]);
  await page.goto("/play/history");
  let asks = 0;
  let shown = false;
  await page.route("**/api/runs/*/show", async (route) => {
    shown = true;
    const response = await route.fetch();
    const json = await response.json();
    json.question.moreMs = 100;
    await route.fulfill({ response, json });
  });
  let fail = () => {};
  const held = new Promise<void>((on) => {
    fail = on;
  });
  await page.route("**/api/runs/*", async (route) => {
    // „Продължи“ asks for the run once before its first question is shown.
    if (!shown) return route.continue();
    asks++;
    await held;
    await route.abort("internetdisconnected");
  });
  await startDay(page, "Продължи");
  await expect.poll(() => asks).toBe(1);
  await page.locator(".game-leave").click();
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page.locator(".book")).toBeVisible();
  fail();
  await page.waitForTimeout(1500);
  expect(asks).toBe(1);
});
