import { expect, test } from "./test.ts";

// The device says Day; the player chooses Night, then Day, then the device's again („Изглед“ in Настройки), and the
// choice holds over a reload and on the pages the server draws alone.
test.use({ colorScheme: "light" });

test("Night or Day, whatever the device says", async ({ page }) => {
  // The scheme's ground off the stage (every place but the Арена is on it now, whose tokens win where it's on).
  const ground = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      const heat = root.dataset.heat;
      delete root.dataset.heat;
      const bg = getComputedStyle(root).getPropertyValue("--bg").trim();
      if (heat) root.dataset.heat = heat;
      return bg;
    });
  await page.goto("/settings");
  const look = page.getByRole("radiogroup", { name: "Изглед" });
  await expect(look.getByRole("radio", { name: "Като устройството" })).toHaveAttribute("aria-checked", "true");
  expect(await ground()).toBe("#f3f4fa");

  await look.getByRole("radio", { name: "Нощ" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-scheme", "night");
  expect(await ground()).toBe("#0e0c1d");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-scheme", "night");
  await expect(page.getByRole("radiogroup", { name: "Изглед" }).getByRole("radio", { name: "Нощ" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(await ground()).toBe("#0e0c1d");

  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("radiogroup", { name: "Изглед" }).getByRole("radio", { name: "Ден" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-scheme", "day");
  expect(await ground()).toBe("#f3f4fa");

  // The pages the server draws alone (the privacy notice) look as chosen too, not as the device is set.
  await page.goto("/privacy");
  await expect(page.locator("html")).toHaveAttribute("data-scheme", "day");
  expect(await ground()).toBe("#f3f4fa");
  await page.goBack();

  await page.getByRole("radiogroup", { name: "Изглед" }).getByRole("radio", { name: "Като устройството" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-scheme");
  expect(await ground()).toBe("#0e0c1d");
});
