// The stage's words read, everywhere (web/DESIGN.md, „The stage“): every word on a page on the stage, at rest and under
// a pointer, and every word in a sheet over it, holds 3:1 against what is under it. White words once vanished on cream
// under the pointer („Прегледай въпросите“ turned paper under its white words) and a question's text in the questions'
// sheet stayed the stage's white on paper: a word's colour that comes from the stage, set on paper, is invisible.
import { answer, moveOn, playRun, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

// A pointer that hovers: a laptop (a phone's :hover is off: app.css keeps it to `(hover: hover)`).
test.use({ viewport: { width: 1366, height: 900 }, isMobile: false, hasTouch: false });

/** The words under `root` (a selector; the page by default) whose colour doesn't hold 3:1 on what's under them, as
 * „text (colour on ground: ratio)“. Grounds are composed from the element up to the first opaque one (the stage's own
 * colour under all); words over a picture or a gradient are left out, their ground unknown. */
async function illegible(page: Page, root = "body", only?: string): Promise<string[]> {
  return page.evaluate(
    ([root, only]) => {
      type C = [number, number, number, number];
      const parse = (s: string): C | null => {
        const srgb = s.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/);
        if (srgb) return [+(srgb[1] ?? 0) * 255, +(srgb[2] ?? 0) * 255, +(srgb[3] ?? 0) * 255, +(srgb[4] ?? 1)];
        const rgb = s.match(/^rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?\)/);
        if (rgb) return [+(rgb[1] ?? 0), +(rgb[2] ?? 0), +(rgb[3] ?? 0), rgb[4] === undefined ? 1 : +rgb[4]];
        const hex = s.trim().match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        if (hex)
          return [
            Number.parseInt(hex[1] ?? "", 16),
            Number.parseInt(hex[2] ?? "", 16),
            Number.parseInt(hex[3] ?? "", 16),
            1,
          ];
        return null;
      };
      const over = (top: C, under: C): C => {
        const a = top[3];
        return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
      };
      const lum = (c: C) => {
        const [r, g, b] = c.slice(0, 3).map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
      };
      const ratio = (a: C, b: C) => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
      };
      const stage = parse(getComputedStyle(document.documentElement).getPropertyValue("--stage")) ?? [255, 255, 255, 1];
      /** What's under an element's words, or null where a picture or a gradient is. */
      const ground = (el: Element): C | null => {
        const layers: C[] = [];
        for (let e: Element | null = el; e; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.backgroundImage !== "none" && e !== document.body && e !== document.documentElement) return null;
          const c = parse(s.backgroundColor);
          if (c && c[3] > 0) {
            layers.push(c);
            if (c[3] >= 1) break;
          }
          // A dialog is over the page: what's under it isn't its ground.
          if (e instanceof HTMLDialogElement) break;
        }
        return layers.reduceRight<C>((under, top) => over(top, under), stage);
      };
      const out: string[] = [];
      const scope = document.querySelector(root);
      if (!scope) return [`nothing at ${root}`];
      for (const el of [scope, ...scope.querySelectorAll("*")]) {
        if (only && !el.matches(only)) continue;
        if (el.closest("svg, [aria-hidden='true'], .lights")) continue;
        const words = [...el.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
          .map((n) => n.textContent?.trim())
          .join(" ");
        if (!words) continue;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (!r.width || !r.height || s.visibility !== "visible" || r.bottom < 0 || r.top > innerHeight) continue;
        const under = ground(el);
        const ink = parse(s.color);
        if (!under || !ink) continue;
        let alpha = ink[3];
        for (let e: Element | null = el; e; e = e.parentElement) alpha *= Number(getComputedStyle(e).opacity);
        const c = ratio(over([ink[0], ink[1], ink[2], alpha], under), under);
        if (c < 3)
          out.push(
            `${words.slice(0, 40)} (${s.color} on rgb(${under.slice(0, 3).map(Math.round).join(" ")}): ${c.toFixed(2)})`,
          );
      }
      return out;
    },
    [root, only] as const,
  );
}

/** Every link and button of the page in sight, hovered in turn: what of it doesn't read under the pointer. */
async function illegibleHovered(page: Page, root = "body"): Promise<string[]> {
  const out: string[] = [];
  const things = page.locator(`${root} :is(a[href], button):visible`);
  const n = await things.count();
  for (let i = 0; i < n; i++) {
    const thing = things.nth(i);
    const tag = `hover-${i}`;
    const box = await thing.boundingBox();
    if (!box || box.y < 0 || box.y > 900) continue;
    await thing.evaluate((el, tag) => el.setAttribute("data-hovered", tag), tag);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(220); // past a transition's 160ms
    const bad = await illegible(page, `[data-hovered="${tag}"]`);
    out.push(...bad.map((b) => `hovered: ${b}`));
    await thing.evaluate((el) => el.removeAttribute("data-hovered"));
  }
  await page.mouse.move(0, 0);
  return out;
}

test("on the stage every word reads, at rest, under the pointer and in its sheets", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator("html[data-heat]")).toBeAttached();
  expect(await illegible(page), "Днес").toEqual([]);
  expect(await illegibleHovered(page, "main"), "Днес, under the pointer").toEqual([]);
  expect(await illegibleHovered(page, "header"), "the bar, under the pointer").toEqual([]);

  await startDay(page);
  await playRun(page);
  await expect(page.locator(".summary")).toBeVisible();
  expect(await illegible(page), "the day's result").toEqual([]);
  expect(await illegibleHovered(page, "main"), "the day's result, under the pointer").toEqual([]);

  // The questions gone over: a sheet of paper, every word of it in the paper's ink.
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  const review = page.locator("dialog.review-sheet");
  await expect(review.locator(".reviewed").first()).toBeVisible();
  expect(await illegible(page, "dialog.review-sheet"), "the questions' sheet").toEqual([]);
  expect(await illegibleHovered(page, "dialog.review-sheet"), "the questions' sheet, under the pointer").toEqual([]);
  await review.getByRole("button", { name: "Затвори" }).click();

  // The share's sheet.
  await page.getByRole("button", { name: "Сподели" }).first().click();
  await expect(page.locator("dialog.share-sheet")).toBeVisible();
  expect(await illegible(page, "dialog.share-sheet"), "the share's sheet").toEqual([]);
  expect(await illegibleHovered(page, "dialog.share-sheet .share-ways"), "the share's sheet, hovered").toEqual([]);
  await page.keyboard.press("Escape");

  for (const path of ["/almanac", "/friends", "/evening"]) {
    await page.goto(path);
    await expect(page.locator("html[data-heat]")).toBeAttached();
    await expect(page.locator("main :is(h1, h2)").first()).toBeAttached();
    expect(await illegible(page), path).toEqual([]);
    expect(await illegibleHovered(page, "main"), `${path}, under the pointer`).toEqual([]);
  }

  // A sheet that asks: a new group's name.
  await page.goto("/friends");
  await page.getByRole("button", { name: /Нова група/ }).click();
  const ask = page.locator("dialog.sheet");
  await expect(ask).toBeVisible();
  expect(await illegible(page, "dialog.sheet"), "the new group's sheet").toEqual([]);
  expect(await illegibleHovered(page, "dialog.sheet"), "the new group's sheet, under the pointer").toEqual([]);
});

test("a question's every word reads: asked, under the pointer, answered, the leave ask, and given up", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await startDay(page);
  for (let n = 0; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await expect(page.locator("article.question .answering")).toBeVisible();
    // Every kind the day has, asked and under the pointer (a choice's rows, a pad's keys, a list's rows, a deck's sides).
    expect(await illegible(page, "article.question"), `question ${n + 1}, asked`).toEqual([]);
    expect(await illegibleHovered(page, "article.question .answering"), `question ${n + 1}, hovered`).toEqual([]);
    if (n === 1) {
      // The leave ask, while the question's time runs: a paper sheet over it.
      await page.getByRole("link", { name: "Към Днес" }).click();
      await expect(page.locator(".leave-ask")).toBeVisible();
      expect(await illegible(page, ".leave-ask"), "the leave ask").toEqual([]);
      expect(await illegibleHovered(page, ".leave-ask"), "the leave ask, under the pointer").toEqual([]);
      await page.getByRole("button", { name: "Остани" }).click();
    }
    await answer(page);
    // Answered: the verdict on the stage, the fact on paper (or hatched pencil), the lime row, „Напред“ on paper.
    await expect(page.locator("article.question.revealed .q-next")).toBeVisible();
    expect(await illegible(page, "article.question"), `question ${n + 1}, answered`).toEqual([]);
    expect(await illegibleHovered(page, "article.question .a-col"), `question ${n + 1}, answered, hovered`).toEqual([]);
    if (n === 7) break;
    await moveOn(page);
  }
  // Left while the ninth is asked, and back: the question given up, in the run's frame.
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("9 от 10", { timeout: 10_000 });
  await page.getByRole("link", { name: "Към Днес" }).click();
  await page.getByRole("button", { name: "Излез" }).click();
  await startDay(page, "Продължи");
  await expect(page.locator("article.question.revealed .q-word")).toHaveText("Без отговор");
  expect(await illegible(page, "article.question"), "the question given up").toEqual([]);
});
