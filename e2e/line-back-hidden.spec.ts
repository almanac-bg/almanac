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
