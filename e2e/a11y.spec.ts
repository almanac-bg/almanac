import AxeBuilder from "@axe-core/playwright";
import { answer, moveOn, playRun, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** Text on a chapter's sheet (`.leaf`) in anything but the sheet's own ink: the page's greys (--ink-2, --ink-3,
 * --grey) are made for the page, and on a chapter's colour they fall as low as 1.05:1 by night. Text on a ground of its
 * own inside the sheet (a chip, the issue's pill) is that ground's, and not judged here. */
async function greyOnSheets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const sheet of document.querySelectorAll<HTMLElement>(".leaf")) {
      const ink = getComputedStyle(sheet).color;
      for (const el of sheet.querySelectorAll<HTMLElement>("*")) {
        const words = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
        if (!words || !el.getClientRects().length) continue;
        let ground: HTMLElement | null = el;
        while (ground && ground !== sheet && getComputedStyle(ground).backgroundColor === "rgba(0, 0, 0, 0)")
          ground = ground.parentElement;
        if (ground !== sheet) continue;
        const color = getComputedStyle(el).color;
        if (color !== ink) out.push(`${el.className}: ${el.textContent?.trim().slice(0, 24)} (${color})`);
      }
    }
    return out;
  });
}

// The main screens, light and dark: nothing axe finds (contrast, names, roles, structure).
for (const scheme of ["light", "dark"] as const) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });
    for (const path of ["/", "/me", "/friends", "/settings", "/almanac", "/almanac/history", "/privacy", "/evening"]) {
      test(`${path} is accessible`, async ({ page }) => {
        const check = async () => {
          const { violations } = await new AxeBuilder({ page }).analyze();
          expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
        };
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        await check();
        expect(await greyOnSheets(page)).toEqual([]);
      });
    }
  });
}

// A run as a screen reader has it: each question takes the focus as it opens, and its answer's verdict is said once,
// in plain words, in the run's one live region; the answer shown passes axe too.
for (const scheme of ["light", "dark"] as const) {
  test(`a run is read out: the question takes the focus, the verdict is said (${scheme})`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    await startDay(page);
    const region = page.locator(".run > [role=status]");
    await expect(region).toHaveCount(1);
    for (let n = 0; n < 2; n++) {
      await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`);
      await expect(page.locator("h1.ask")).toBeFocused();
      await answer(page);
      await expect(region).toHaveText(/^(Точно!|Вярно!|Близо, но не се брои\.|Не е това\.|Времето изтече\.)/);
      // The verdict on the screen says nothing by itself: the region says it.
      await expect(page.locator(".after .verdict")).not.toHaveAttribute("role");
      if (n === 0) {
        await expect(page.locator(".after .up-next-go")).toBeVisible();
        // Once what fades in has (a colour mid-fade isn't one to judge); the stage's light sweeps for good.
        await page.waitForFunction(() =>
          document
            .getAnimations()
            .every(
              (a) =>
                !(a instanceof CSSAnimation) ||
                a.playState !== "running" ||
                a.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY,
            ),
        );
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }
      await moveOn(page);
    }
  });
}

// The day played: its result, the news it brought and the way on.
for (const scheme of ["light", "dark"] as const) {
  test(`the day's result is accessible (${scheme})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    await startDay(page);
    await playRun(page);
    await expect(page.locator(".result-share")).toBeVisible();
    // The rivals in (none yet: why), and the result's moment over (feel.ts: the dial's signs, the score), every part
    // as it stays.
    await expect(page.locator(".rivals")).toContainText("Още нямаш приятели.");
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY),
    );
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    // The score's sheet in the sheet's ink.
    expect(await greyOnSheets(page)).toEqual([]);
  });
}

// Another player's profile: someone made for it, seen by a stranger.
for (const scheme of ["light", "dark"] as const) {
  test(`a player's profile is accessible (${scheme})`, async ({ page, playwright }) => {
    const other = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    const { user } = await (await other.post("/api/guest", { data: {} })).json();
    await other.dispose();
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`/players/${user.tag}`);
    // A stranger with no game yet: asked to play one first (or sign in) to add friends.
    await expect(page.getByRole("link", { name: "Към днешния брой" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}
