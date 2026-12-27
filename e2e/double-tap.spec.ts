// A double tap on „Напред“ on a phone: its second tap falls where „Напред“ was, on an answer of the next question.
import { answerAs, kinds } from "./kinds.ts";
import { answer, dealt, givenUp, moveOn, startDay } from "./play.ts";
import { expect, type Locator, test } from "./test.ts";

const named = (name: string) => {
  const q = kinds().find((k) => k.name === name)?.q;
  if (!q) throw new Error(`the sample needs a ${name}`);
  return q;
};

/** Both taps land at the original button, with a little finger movement if requested. A mouse in desktop Firefox. */
async function doubleTap(button: Locator, touch: boolean, drift = 0) {
  const page = button.page();
  await button.click({ trial: true });
  const b = await button.boundingBox();
  if (!b) throw new Error("no button to tap");
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  const tap = (y: number) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  return async () => {
    // Measure between finger downs. On a busy phone the first click may be delivered much later.
    await Promise.all([tap(y), page.waitForTimeout(150).then(() => tap(y + drift))]);
  };
}

test("a double tap opens the avatar picker without wearing the animal under the finger", async ({ page, hasTouch }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.request.post("/api/guest", { data: {} });
  await page.goto("/me");
  let writes = 0;
  page.on("request", (r) => {
    if (r.method() === "PATCH" && r.url().endsWith("/api/me/look")) writes++;
  });
  const twice = await doubleTap(page.getByRole("button", { name: "Смени аватара" }), hasTouch, 5);
  await twice();
  const picker = page.locator(".avatar-sheet[open]");
  await expect(picker).toBeVisible();
  expect(writes).toBe(0);
  // Reload can come as soon as the picker disappears. At that instant it must have given
  // back its history step already, or a late history.back() can cancel the reload.
  const hidden = await picker.evaluateHandle((box) => {
    const state = { depth: -1 };
    const watch = new MutationObserver(() => {
      state.depth = history.state.sheets ?? 0;
      watch.disconnect();
    });
    watch.observe(box, { attributes: true, attributeFilter: ["open"] });
    return state;
  });
  await picker.locator('.pick[aria-pressed="false"]').nth(2).click();
  await expect(picker).toHaveCount(0);
  expect(writes).toBe(1);
  expect(await hidden.evaluate((state) => state.depth)).toBe(0);
});

test("a double tap on a stacked close button puts away only the top dialog", async ({ page, hasTouch }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  await page.goto("/");
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await page.locator(".practice-start").click();
  const close = page.getByRole("button", { name: "Затвори", exact: true });
  await expect(page.locator(".practice-ask")).toBeVisible();
  const twice = await doubleTap(close, hasTouch);
  await twice();
  await expect(page.locator(".practice")).toHaveCount(0);
  await expect(page.locator(".review-sheet[open]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".review-sheet")).toHaveCount(0);
});

test("a double tap in practice neither reveals the next answer nor skips a solution", async ({ page, hasTouch }) => {
  const pair = [named("choice"), named("truefalse")];
  await page.goto("/");
  await dealt(
    page,
    "history",
    pair.map((q) => q.id),
  );
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  for (const [i, q] of pair.entries()) {
    await expect(page.locator(".question-head")).toContainText(`${i + 1} от 2`);
    await answerAs(page, q, "wrong");
    await moveOn(page);
  }
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await page.getByRole("button", { name: "Упражни 2 въпроса" }).click();
  await page.locator(".practice-show").click();
  const go = page.getByRole("dialog", { name: "Упражнение" }).getByRole("button", { name: /^(Напред|Завърши)$/ });
  const twice = await doubleTap(go, hasTouch);
  await twice();
  await expect(page.locator(".practice-ask .practice-at")).toContainText("2 от 2");
  // This same spot now shows the answer. A deliberate tap works, its echo must not finish the exercise.
  await page.locator(".practice-show").click({ trial: true });
  await twice();
  await expect(go).toHaveText("Завърши");
  await go.click();
  await expect(page.locator(".practice-end")).toBeVisible();
});

for (const name of ["choice", "truefalse", "order", "clues"])
  test(`a double tap on „Напред“ never answers the next question: ${name}`, async ({ page, hasTouch }) => {
    test.skip(!hasTouch, "a finger's tap: the desktop Firefox of these tests has no touch screen");
    await page.goto("/");
    await dealt(page, "history", [named("choice").id, named(name).id]);
    await page.goto("/play/history");
    await startDay(page, "Продължи");
    await answer(page);
    const go = page.locator(".up-next-go");
    await expect(go).toBeVisible();
    await page.waitForTimeout(900); // the panel has settled
    // A line of 50 ms, and 200 ms between the two taps.
    await page.route("**/show", async (r) => {
      await new Promise((on) => setTimeout(on, 50));
      await r.continue();
    });
    const sent: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/answer")) sent.push(r.postData() ?? "");
    });
    const b = await go.boundingBox();
    if (!b) throw new Error("no „Напред“");
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(200);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(700);
    await expect(page.locator(".question-head")).toContainText("2 от 2");
    expect(sent).toEqual([]);
    // And the question takes a tap as ever once it has been seen.
    await answer(page);
    await expect.poll(() => sent.length).toBe(1);
  });
