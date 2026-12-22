import { openGame, playRun } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

const inView = (page: Page, shown: boolean) =>
  page.evaluate((shown) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => !shown });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (shown ? "visible" : "hidden"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, shown);

test("an exercise under way keeps a page behind a deploy as it is", async ({ page }) => {
  await page.clock.install();
  await openGame(page, "/play/history");
  await playRun(page);
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await page.getByRole("button", { name: /^Упражни/ }).click();
  const box = page.getByRole("dialog", { name: "Упражнение" });
  await box.getByRole("button", { name: "Покажи отговора" }).click();
  await box.getByRole("button", { name: "Напред" }).click();
  await expect(box.locator(".practice-at")).toContainText("2 от");
  // A deploy meanwhile; away for over a minute, and back.
  await page.route("**/api/**", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "x-almanac-version": "next" } });
  });
  await inView(page, false);
  await page.clock.fastForward(61_000);
  const asked = page.waitForResponse("**/api/me");
  await inView(page, true);
  await asked;
  await page.clock.runFor(1000);
  await page.waitForTimeout(1500);
  await expect(box.locator(".practice-at")).toContainText("2 от", { timeout: 2000 });
});
