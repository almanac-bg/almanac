// A missed question can be tried locally, after the official result. The same interactions work in a review.
import AxeBuilder from "@axe-core/playwright";
import { answerAs, closeable, kinds } from "./kinds.ts";
import { dealt, givenUp, moveOn, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("Back from practice goes through the same review and result, one sheet at a time", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  let release = () => {};
  const pending = new Promise<void>((ready) => {
    release = ready;
  });
  await page.route("**/api/runs/*/review", async (r) => {
    await pending;
    await r.continue();
  });
  await page.goto("/almanac");
  await page.getByRole("navigation", { name: "Основна навигация" }).getByRole("link", { name: "Днес" }).click();
  const start = page.getByRole("button", { name: "Прегледай въпросите" });
  await start.focus();
  const top = await start.evaluate((el) => el.getBoundingClientRect().top);
  await page.keyboard.press("Enter");
  await expect(page.locator(".review-sheet")).toBeVisible();
  release();
  const launch = page.getByRole("button", { name: "Упражни 10 въпроса" });
  await launch.press("Enter");
  const practice = page.getByRole("dialog", { name: "Упражнение" });
  await practice.getByRole("button", { name: "Покажи отговора" }).click();
  await practice.getByRole("button", { name: "Напред", exact: true }).click();
  await expect(page.locator(".practice-at")).toContainText("2 от 10");
  await page.goBack();
  await expect(launch).toBeFocused();
  await expect(page.locator(".practice")).toHaveCount(0);
  await page.goForward();
  await expect(page.locator(".practice-at")).toContainText("1 от 10");
  await page.goBack();
  await expect(launch).toBeFocused();
  await page.goBack();
  await expect(start).toBeFocused();
  // The preview can add a half pixel of height. Browsers can round the scroll to either nearest pixel.
  const after = await start.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(after - top)).toBeLessThanOrEqual(0.5);
  await page.goBack();
  await expect(page.locator(".chapter-card").first()).toBeVisible();
  // Picking the later entry in the history menu crosses a page. Its old dialogs are gone.
  await page.evaluate(() => history.go(3));
  await expect(start).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".chapter-card").first()).toBeVisible();
});

test("a number left blank is marked once in the review, alongside the right answer", async ({ page }) => {
  const number = kinds().find(({ name }) => name === "number");
  if (!number) throw new Error("the sample needs a number");
  await page.clock.install();
  await page.goto("/");
  await dealt(page, "history", [number.q.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  await expect(page.locator(".keypad")).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect(page.locator(".verdict-word")).toHaveText("Времето изтече.");
  await expect(page.locator(".number-answer")).toBeVisible();
  await expect(page.locator(".number-said")).toHaveCount(0);
  await moveOn(page);
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await page.setViewportSize({ width: 320, height: 568 });
  const card = page.locator(".reviewed");
  await expect(card).toContainText("Без отговор");
  expect((await card.textContent())?.match(/Без отговор/g)).toHaveLength(1);
  await expect(card.locator(".number-answer")).toBeVisible();
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test("untimed practice works for every kind, costs nothing and leaves the original review unchanged", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const all = kinds().filter(({ name }) =>
    ["choice", "truefalse", "pictures", "picture", "order", "match", "split", "clues", "number"].includes(name),
  );
  await page.goto("/");
  await dealt(
    page,
    "history",
    all.map(({ q }) => q.id),
  );
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  for (const [i, { q }] of all.entries()) {
    await expect(page.locator(".question-head")).toContainText(`${i + 1} от ${all.length}`);
    await answerAs(page, q, closeable(q) ? "close" : "wrong");
    if (closeable(q))
      await expect(page.locator(".verdict.partial .verdict-points")).toHaveText(
        q.type === "number" ? "+25 точки" : "+50 точки",
      );
    await moveOn(page);
  }
  const score = page.locator(".summary .score-n");
  await expect(score).toHaveText("175");
  await expect(page.locator(".score-count > span")).toHaveText([`Верни отговори 0 от ${all.length}`, "Близо 4"]);
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await expect(page.locator(".reviewed")).toHaveCount(all.length);
  await expect(page.locator(".reviewed:has(.picture) .credit a").first()).toBeVisible();
  const original = await page.locator(".reviewed-says").allTextContents();
  const calls: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/api/runs/") || path === "/api/day" || path === "/api/play") calls.push(path);
  });
  const launch = page.getByRole("button", { name: `Упражни ${all.length} въпроса` });
  const review = page.locator(".review-sheet");
  const scroll = () => review.locator(".sheet-panel").evaluate((el) => el.scrollTop);
  const was = await scroll();
  await launch.press("Enter");
  const box = page.getByRole("dialog", { name: "Упражнение" });
  await expect(box.locator(".ask")).toBeFocused();
  await expect(review).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(launch).toBeFocused();
  expect(await scroll()).toBe(was);
  await launch.click();
  const closeAt = () => box.getByRole("button", { name: "Затвори" }).evaluate((el) => el.getBoundingClientRect().top);
  const top = await closeAt();
  for (const [i, { q }] of all.entries()) {
    await expect(box.locator(".practice-ask .ask")).toBeFocused();
    expect(await closeAt()).toBeCloseTo(top, 0);
    await expect(box.locator(".practice-at")).toContainText(`${i + 1} от ${all.length}`);
    await expect(box.locator(".timer, .up-next, .verdict-points, .crowd")).toHaveCount(0);
    if (q.type === "clues") {
      await expect(box.locator(".clue")).toHaveCount(3);
      await expect(box.locator(".clue.later, .clue.now")).toHaveCount(0);
    }
    if (!i || q.type === "order" || q.type === "match") {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => v.id)).toEqual([]);
    }
    if (q.type === "order") {
      const rows = box.locator(".sortable-list").getByRole("button");
      const first = rows.first();
      await first.press("Space");
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await first.press("Enter");
      await expect(first).toHaveAttribute("aria-pressed", "false");
      await first.press("ArrowDown");
      await expect(rows.nth(1)).toBeFocused();
      await expect(rows.nth(1)).toHaveAccessibleName(/^2/);
    }
    await answerAs(page, q, "right", "practice");
    await expect(box.locator(".practice-solution .verdict-word")).toHaveText("Точно!");
    if (q.pictures) {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => v.id)).toEqual([]);
    }
    await expect(box.locator(".verdict-points, .crowd")).toHaveCount(0);
    await box.getByRole("button", { name: /^(Напред|Завърши)$/ }).click();
  }
  await expect(box.locator(".practice-end")).toContainText(`${all.length} от ${all.length}`);
  expect(await closeAt()).toBeCloseTo(top, 0);
  await box.getByRole("button", { name: "Към прегледа" }).click();
  await expect(launch).toBeFocused();
  expect(await scroll()).toBe(was);
  expect(await page.locator(".reviewed-says").allTextContents()).toEqual(original);
  expect(calls).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(score).toHaveText("175");
});

test("a second pass includes only misses, including a revealed answer, and never a withdrawn question", async ({
  page,
}) => {
  const all = kinds().filter(({ name }) => ["choice", "truefalse", "picture", "number"].includes(name));
  await page.goto("/");
  await dealt(
    page,
    "history",
    all.map(({ q }) => q.id),
  );
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  for (const [i, { q }] of all.entries()) {
    await expect(page.locator(".question-head")).toContainText(`${i + 1} от ${all.length}`);
    if (q.type === "number") {
      // One step short in this sample: a right answer, yet worth hearing the exact value and the 50 points.
      await page.keyboard.type(String(Number(q.answer) - 1));
      await page.keyboard.press("Enter");
      const exact = await page.locator(".number-answer strong").textContent();
      await expect(page.locator(".run > [role=status]")).toHaveText(
        `Вярно! Точното число е ${exact?.replace(/\.$/, "")}. 50 точки.`,
      );
    } else await answerAs(page, q, "wrong");
    await moveOn(page);
  }
  await page.route("**/api/runs/*/review", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.questions[1].void = true;
    json.questions[0].given = null;
    await route.fulfill({ response, json });
  });
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await page.getByRole("button", { name: "Упражни 2 въпроса" }).click();
  const box = page.getByRole("dialog", { name: "Упражнение" });
  await box.getByRole("button", { name: "Покажи отговора" }).click();
  await box.getByRole("button", { name: "Напред" }).click();
  await box.getByRole("button", { name: "Вярно", exact: true }).waitFor();
  const tf = all.find(({ name }) => name === "truefalse");
  if (!tf) throw new Error("no statement in the sample");
  await page.keyboard.press(tf.q.answer ? "1" : "2");
  await box.getByRole("button", { name: "Завърши" }).click();
  await box.getByRole("button", { name: "Опитай пак · 1 въпрос" }).click();
  await expect(box.locator(".practice-at")).toContainText("1 от 1");
  await expect(box.locator(".options.choices")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Въпросите" })).toBeVisible();
});
