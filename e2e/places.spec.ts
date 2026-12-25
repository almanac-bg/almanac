import { givenUp, playRun, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** Where each of the three places' links sits and how wide it is, in the bar on a big screen or at the foot on a
 * phone. */
async function placeBoxes(page: Page, bar: string): Promise<string[]> {
  return page.locator(`${bar} a`).evaluateAll((links) =>
    links.map((a) => {
      const r = a.getBoundingClientRect();
      return `${Math.round(r.left)}:${Math.round(r.width)}`;
    }),
  );
}

// On a slow line a place come back to is drawn at once from what it showed last, and asked again behind it: never a
// blank page while it comes, nor the page left held on the screen.
test("a place come back to is drawn at once from what it showed last, on a slow line", async ({ page }) => {
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  await expect(page.locator(".summary")).toBeVisible();
  const tab = (href: string) => page.locator(`nav.places-foot a[href='${href}']`).click();
  for (const [href, drawn] of [
    ["/almanac", ".chapters"],
    ["/", ".summary"],
  ] as const) {
    await tab(href);
    await expect(page.locator(drawn).first()).toBeVisible();
  }
  // From here every answer of the server's takes two seconds.
  await page.route("**/api/**", async (route) => {
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue().catch(() => {});
  });
  for (const [href, drawn] of [
    ["/almanac", ".chapters"],
    ["/", ".summary"],
  ] as const) {
    await tab(href);
    await expect(page.locator(drawn).first()).toBeVisible({ timeout: 600 });
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The first time too: Днес come back to is drawn at once from the day its page came with, on a slow line and with no
// line at all (where it once showed „…“, then the line's error).
test("Днес come back to the first time is drawn at once from the day its page came with, offline too", async ({
  page,
  context,
}) => {
  const tab = (href: string) => page.locator(`nav.places-foot a[href='${href}']`).click();
  const away = async () => {
    await page.goto("/");
    await expect(page.locator(".issue")).toBeVisible();
    await tab("/almanac");
    await expect(page.locator(".chapters")).toBeVisible();
  };
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" })); // a player: the places at the foot
  await away();
  await page.route("**/api/**", async (route) => {
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue().catch(() => {});
  });
  await tab("/");
  await expect(page.locator(".issue")).toBeVisible({ timeout: 600 });
  await page.unrouteAll({ behavior: "ignoreErrors" });

  await away();
  await context.setOffline(true);
  await tab("/");
  await expect(page.locator(".issue")).toBeVisible({ timeout: 600 });
  await page.waitForTimeout(500); // the day asked again, and not had
  await expect(page.locator(".issue")).toBeVisible();
  await expect(page.getByText("Няма връзка")).toHaveCount(0);
  await context.setOffline(false);
});

test("the wordmark and all the bar's buttons fit beside a full count at large text", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  await page.route(/\/api\/friends\/news$/, (r) => r.fulfill({ json: { waiting: 120 } }));
  await page.goto("/almanac");
  await expect(page.locator(".places .place-count")).toHaveText("99+");
  for (const [width, height] of [
    [568, 320],
    [640, 400],
    [900, 800],
    [1088, 800],
    [1366, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const size of [100, 200]) {
      const buttons = await page.evaluate(async (percent) => {
        document.documentElement.style.fontSize = `${percent}%`;
        await document.fonts.ready;
        return Array.from(document.querySelectorAll(".bar a, .bar button"), (b) => {
          const { left, right, width, height } = b.getBoundingClientRect();
          return { left, right, width, height };
        });
      }, size);
      const at = `${width}px, ${size}%`;
      expect(buttons, at).toHaveLength(7);
      // The wordmark is 732:100. At 88px wide its letters are 12px tall.
      expect(buttons[0]?.width, at).toBeGreaterThanOrEqual(88);
      for (const [i, button] of buttons.entries()) {
        expect(Math.min(button.width, button.height), at).toBeGreaterThanOrEqual(44);
        // The two tools touch. Firefox reports their common edge as 950.000015 and 950.
        expect(button.left + 0.001, at).toBeGreaterThanOrEqual(buttons[i - 1]?.right ?? 0);
        expect(button.right, at).toBeLessThanOrEqual(width);
      }
    }
  }
});

// Moving between the places never moves the places: the one here is marked by its well and its ink, never by a
// heavier weight, which made its name wider and nudged its neighbours (seen on a laptop, 21 Nov).
for (const [name, size, bar] of [
  ["a laptop", { width: 1366, height: 900 }, ".places"],
  ["a phone", { width: 390, height: 664 }, ".places-foot"],
] as const) {
  test(`the places stay put as the player moves between them, on ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    // The day played can be the only page long enough for a scrollbar beside the places.
    await page.request.post("/api/guest", { data: {} });
    const run = await (await page.request.post("/api/day", { data: {} })).json();
    await givenUp(page, run.id);
    const seen: string[][] = [];
    for (const path of ["/almanac", "/friends", "/", "/almanac"]) {
      await page.goto(path);
      if (path === "/") await expect(page.locator(".day-board")).toBeVisible();
      await expect(page.locator(`${bar} a[aria-current="page"]`)).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      seen.push(await placeBoxes(page, bar));
    }
    for (const boxes of seen.slice(1)) expect(boxes).toEqual(seen[0]);
  });
}
