// A double tap on „Напред“ on a phone: its second tap falls where „Напред“ was, on an answer of the next question.
import { kinds } from "./kinds.ts";
import { answer, dealt, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

const named = (name: string) => {
  const q = kinds().find((k) => k.name === name)?.q;
  if (!q) throw new Error(`the sample needs a ${name}`);
  return q;
};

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
