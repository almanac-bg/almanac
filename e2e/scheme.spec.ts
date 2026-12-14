import { expect, test } from "./test.ts";

test("the game and standalone pages ignore a saved night setting and the device's colour scheme", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("almanac.scheme", "night"));
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/settings", "/privacy"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    if (path === "/settings") {
      await expect(page.getByRole("switch", { name: "Звуци" })).toBeVisible();
      await expect(page.getByText("Изглед", { exact: true })).toHaveCount(0);
    }
    await expect(page.locator("html")).not.toHaveAttribute("data-scheme");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f3f4fa");
    await expect(page.locator('script[src="/scheme.js"]')).toHaveCount(0);
    for (const colorScheme of ["dark", "light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(243, 244, 250)");
      await expect(page.locator("body")).toHaveCSS("color", "rgb(22, 19, 43)");
    }
  }
});
