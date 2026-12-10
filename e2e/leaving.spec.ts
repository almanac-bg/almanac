// Leaving a game and coming back to it: back asks while a question's time runs (the browser's back too), a game
// starts only after a tap, a reload goes back to the question it left, and back comes to a page where it was left.

import { kinds } from "./kinds.ts";
import { answer, dealt, moveOn, playDealt, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

const asked = "Ако излезеш сега, въпросът остава без отговор.";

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
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await expect(page.locator("article.question .answering")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(asked)).toBeVisible();
  await expect(page.getByRole("button", { name: "Остани" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByText(asked)).toBeHidden();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page.locator(".issue")).toContainText("Следва въпрос 2 от 10.");
  await expect(page).toHaveURL(/\/$/);
});

test("while it asks, keys are the ask's: none answers the question behind it, of any kind", async ({ page }) => {
  test.setTimeout(60_000);
  const of = (name: string) => kinds().find((k) => k.name === name)?.q.id ?? "";
  await page.goto("/");
  await dealt(page, [of("number"), of("choice"), of("truefalse")]);
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/answer")) sent.push(r.url());
  });
  await playDealt(page);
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
  await page.keyboard.type("42");
  await page.keyboard.press("Escape");
  await expect(page.getByText(asked)).toBeVisible();
  await expect(stay).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText(asked)).toBeHidden();
  await unanswered(1);
  // Tab past „Излез“, out of the ask, then Enter: nothing behind it is pressed, and the focus is back on „Остани“.
  await page.keyboard.press("Escape");
  await expect(stay).toBeFocused();
  const inAsk = () => page.evaluate(() => !!document.activeElement?.closest(".leave-ask"));
  for (let i = 0; i < 3 && (await inAsk()); i++) await page.keyboard.press("Tab"); // WebKit's Tab skips buttons
  expect(await inAsk()).toBe(false);
  await page.keyboard.press("Enter");
  await expect(page.getByText(asked)).toBeVisible();
  await expect(stay).toBeFocused();
  await unanswered(1);
  await page.keyboard.press("Escape");
  await expect(page.getByText(asked)).toBeHidden();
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
    await expect(page.getByText(asked)).toBeVisible();
    await unanswered(n);
    await page.keyboard.press("Escape");
    await expect(page.getByText(asked)).toBeHidden();
    await page.keyboard.press("1");
    await expect(page.locator(".verdict")).toBeVisible();
    expect(sent).toHaveLength(1);
    sent.length = 0;
    if (n === 2) await moveOn(page);
  }
});

test("„Отказ“ on the count of Повторение opened from outside comes back to its start, not to Днес", async ({
  page,
}) => {
  await page.goto("/");
  await dealt(page, [kinds()[0].q.id]);
  await page.goto("/recall");
  const begin = page.getByRole("button", { name: "Продължи", exact: true });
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
    await expect(page).toHaveURL(/\/recall$/);
    // The game's own entry given back: the tab's first page again, back from which leaves.
    await expect.poll(() => page.evaluate(() => history.state?.game)).toBeUndefined();
    expect(await page.evaluate(() => history.state?.from)).toBeUndefined();
  }
});

test("the ways back pop the history; back comes to a page and its board where they were", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  await page.goto("/almanac");
  const length = await page.evaluate(() => history.length);
  await page.getByRole("link", { name: "Настройки" }).click();
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
  await page.locator("a.back").filter({ hasText: "Алманах" }).click();
  await expect(page).toHaveURL(/\/almanac$/);
  // Back to the book by its own way is back in the history: nothing piled up (back now leaves, not to Настройки).
  expect(await page.evaluate(() => history.length)).toBe(length + 1);
  expect(await page.evaluate(() => history.state?.from)).toBeUndefined();

  // A page back where it was.
  await page.setViewportSize({ width: 360, height: 320 }); // short, for the book to scroll
  await page.goto("/friends");
  await expect(page.getByRole("heading", { name: "Приятели", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Алманах", exact: true }).first().click();
  await expect(page).toHaveURL(/\/almanac$/);
  await expect(page.getByRole("link", { name: "Настройки" })).toBeVisible();
  // What the book loads after it opens, in: scrolled before, the page would move as it comes (the browser keeps what's
  // in view), and be kept where it moved to.
  await expect(page.locator(".toc-n:not(:empty)").first()).toBeVisible();
  await page.evaluate(() => scrollTo(0, 200));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  // Kept in its entry once it stops (router.ts).
  await expect.poll(() => page.evaluate(() => history.state?.y)).toBe(y);
  await page.goBack();
  await expect(page).toHaveURL(/\/friends$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/almanac$/);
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
