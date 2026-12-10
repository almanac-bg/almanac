// The stage's words read, everywhere (web/DESIGN.md, „The stage“): every word on a page on the stage, at rest and under
// a pointer, and every word in a sheet over it, holds 3:1 against what is under it. White words once vanished on cream
// under the pointer („Прегледай въпросите“ turned paper under its white words) and a question's text in the questions'
// sheet stayed the stage's white on paper: a word's colour that comes from the stage, set on paper, is invisible.
import { playRun, startDay } from "./play.ts";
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
