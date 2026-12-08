// The Арена (/arena): its own page beside the game's. A guest comes in, sits down to a match the server deals, answers
// a question against the clock, sees the answer, and leaves; the front page then says what leaving cost, and the
// player's page and the board count the match.
import { expect, type Page, test } from "./test.ts";

// The Арена plays music and sounds; WebKit has no switch to keep them off the speakers, so the page's own is used.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("arena-sound", "off"));
});

async function front(page: Page) {
  await page.goto("/arena");
  await expect(page.locator(".lobby .brand")).toHaveText("АРЕНА");
  await expect(page.getByRole("button", { name: "ИГРАЙ" })).toBeVisible();
}

test("the front page: the arena's own, with the player a guest of the game", async ({ page }) => {
  await front(page);
  await expect(page).toHaveTitle("Арена · Алманах");
  // nobody else has played in the last minutes: the line that would count them keeps its place, unseen
  await expect(page.locator(".lobby .online")).toBeHidden();
  // the player is the game's: the same player on its pages
  const me = await page.request.get("/api/me");
  expect(me.ok()).toBe(true);
});

test("a match: a question answered against the clock, its answer, and leaving it costs the last place", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await front(page);
  await page.getByRole("button", { name: "ИГРАЙ" }).click();
  await expect(page.locator(".mbar-l")).toContainText(/Събираме играчи|Започваме/);
  await page.getByRole("button", { name: "Почни веднага" }).click();
  await expect(page.locator(".guests .guest:not(.empty)")).toHaveCount(20, { timeout: 15_000 });
  // the first question, four answers or true and false
  const opts = page.locator(".opts .opt");
  await expect(opts.first()).toBeVisible({ timeout: 15_000 });
  expect([2, 4]).toContain(await opts.count());
  await opts.first().click();
  await expect(page.locator(".opts .opt.mine")).toHaveCount(1);
  // the answer comes once the clock has run (15 s) or everyone answered
  await expect(page.locator(".opts.reveal")).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".opts .opt.right")).toHaveCount(1);
  // leaving asks first, saying the cost; the second tap leaves
  const leave = page.getByRole("button", { name: "Напусни" });
  await leave.click();
  await expect(leave).toContainText("Напусни?");
  await page.waitForTimeout(500);
  await leave.click();
  await expect(page.locator(".lobby .brand")).toBeVisible();
  // the front page says once what leaving came to, and the place shows in the last places
  await expect(page.locator(".my-matches .form-dot")).toHaveCount(1);
  // the player's page counts the match
  await page.getByRole("button", { name: "Ти" }).click();
  await expect(page.locator(".page")).toBeVisible();
  await page.getByRole("button", { name: "Затвори" }).first().click();
  // and the board has the player on it
  await page.getByRole("button", { name: "Класация" }).click();
  await expect(page.locator(".page .pod-you")).toContainText("Ти");
});
