// A duel's first question left with its time running (its tab closed, another device): „Играй“ goes straight to it.
import { befriend, meetAs, own } from "./play.ts";
import { expect, test } from "./test.ts";

test("a duel's first question already running isn't counted down to", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await befriend(a, b);
  await a.goto("/friends");
  await a.locator(".friend").getByRole("button", { name: /^Дуел/ }).click();
  await meetAs(a, own("Ана"));
  await a.getByRole("button", { name: "Веднага" }).click();
  await expect(a.locator("article.question h1.ask")).toBeVisible();
  const again = await a.context().newPage();
  await a.close();
  await again.goto("/friends");
  await again.locator(".duel-card-go").first().click();
  // Not „Приготви се“, three of the question's seconds gone under it.
  await expect(again).toHaveURL(/\/duel\/\d+$/);
  await expect(again.locator("main h1").first()).toHaveText(/^Дуел с/, { timeout: 2000 });
  await again.getByRole("button", { name: "Продължи" }).click();
  await expect(again.locator(".question-head")).toContainText("1 от 10", { timeout: 1500 });
});
