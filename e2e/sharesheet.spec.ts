import { daysPlayed, playRun, startDay, tabBoxes } from "./play.ts";
import { expect, test } from "./test.ts";

// The day's card comes a moment after the sheet opens (drawn by the server, some 110 kB): what's under the finger by
// then stays there. Come only with it, the card and its button grew the sheet by some 200 px and pushed the other
// buttons up, „Сподели картинката“ landing where „Копирай текста“ had been.
test("the share sheet keeps its place as the day's card comes", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: async () => {} });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
  });
  await page.goto("/");
  await daysPlayed(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  let come = () => {};
  const held = new Promise<void>((done) => {
    come = done;
  });
  await page.route("**/card/*.png*", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Сподели", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Сподели резултата" });
  await expect(sheet.locator(".share-text")).toContainText("/d/");
  const where = () =>
    sheet.evaluate(async (box) => {
      await Promise.all(box.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
      const top = (el: Element | undefined) => Math.round(el?.getBoundingClientRect().top ?? -1);
      return {
        panel: top(box.querySelector(".sheet-panel") ?? undefined),
        copy: top([...box.querySelectorAll("button")].find((b) => b.textContent === "Копирай текста")),
      };
    });
  const before = await where();
  come();
  const card = sheet.locator("img.share-card");
  await expect.poll(() => card.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1200);
  await expect(sheet.getByRole("button", { name: "Сподели картинката" })).toBeEnabled();
  expect(await where()).toEqual(before);
  const formats = sheet.getByRole("tablist", { name: "Формат" });
  const link = await tabBoxes(formats);
  await formats.getByRole("tab", { name: "Стори" }).click();
  await expect.poll(() => card.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(1920);
  expect(await tabBoxes(formats)).toEqual(link);
  const ratio = await card.evaluate((img) => img.clientWidth / img.clientHeight);
  expect(ratio).toBeCloseTo(9 / 16, 2);
  await formats.getByRole("tab", { name: "Връзка" }).click();
  expect(await tabBoxes(formats)).toEqual(link);
  expect(await where()).toEqual(before);
});
