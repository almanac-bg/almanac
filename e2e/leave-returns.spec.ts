// „Излез“ out of a question of the day's ten whose answer (or giving up) hasn't reached the server.
import { answer, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("„Излез“ while the answer is still on its way leaves for Днес, not back into the question", async ({ page }) => {
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await page.route("**/answer", () => {}); // a slow line: no reply yet
  await answer(page);
  await page.locator(".game-leave").click();
  await expect(page.locator(".leave-text")).toContainText("може да не се запази");
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page.locator(".issue")).toBeVisible({ timeout: 5000 });
  await expect(page.locator("article.question")).toHaveCount(0);
});

test("„Излез“ on a line that hangs leaves within a few seconds", async ({ page }) => {
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await expect(page.locator("article.question h1.ask")).toBeVisible();
  await page.route("**/answer", () => {}); // a phone in a tunnel: the line is up and carries nothing
  await page.locator(".game-leave").click();
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page.locator(".issue")).toBeVisible({ timeout: 6000 });
});
