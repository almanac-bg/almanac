// The moment of an answer on a phone, upright and on its side, and on a laptop: the answer comes into place in one
// movement (run.ts, settle). The head holds still while the page moves, the right answer is never under the panel
// docking at the screen's foot, and it ends between the two, in sight, its pop waiting for it to get there. Where
// every kind of question ends at each size is layout.spec.ts's.

import { beside } from "./kinds.ts";
import { answer, dealt, moveOn, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** What watching an answer come into place saw: how many times the head changed size, in how many frames the right
 * answer was under the panel, and the right answer's way and pop: where it was drawn as the panel showed and where it
 * ended, its height then and at the end (`tall`: as laid out, the pop's scale aside), and how far its pop had run then
 * and a little later. */
interface Seen {
  flips: number;
  /** Of them, made in one frame: the head's count not gliding to its new size with the rest. */
  snaps: number;
  covered: number;
  /** Frames with the panel less than opaque: the answers under it showing through. */
  through: number;
  /** A choice's answers kept whole (the player's, the right one) that changed height from the panel's showing to the
   * fact (re-wrapped as their shares came): what the answer brings to a row comes in place once, with the panel. */
  rewrapped: number;
  done: boolean;
  right?: { from: number; to: number; height: number; tall: number[]; pic: boolean; pop: number[] };
}

/** Watches the answer come into place, from the answer to its fact: how many times the head changed size (stuck or
 * not) once the panel showed, in how many frames the right answer (of a choice) was under the panel, and how its pop
 * ran. */
async function watch(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { seen: Seen };
    const seen: Seen = { flips: 0, snaps: 0, covered: 0, through: 0, rewrapped: 0, done: false };
    w.seen = seen;
    const head = document.querySelector(".question-top");
    const shown = () => document.querySelector(".run-question .after:not([hidden])");
    const choices = [...document.querySelectorAll<HTMLElement>(".run-question .choices > .option")];
    let tall: number[] | null = null;
    let stuck = head?.classList.contains("stuck");
    const changes = new MutationObserver(() => {
      const now = head?.classList.contains("stuck");
      if (now !== stuck && shown()) {
        seen.flips++;
        if (!head?.querySelector(".count")?.getAnimations().length) seen.snaps++;
      }
      stuck = now;
    });
    if (head) changes.observe(head, { attributes: true, attributeFilter: ["class"] });
    let from = 0;
    const frame = (t: number) => {
      const panel = shown();
      const right = document.querySelector(".run-question button.option.right");
      // Under the panel docked at the screen's foot (a phone's: beside the question on a laptop, it's never over it).
      const docked = panel && getComputedStyle(panel).position === "fixed";
      if (docked && right && right.getBoundingClientRect().bottom > panel.getBoundingClientRect().top + 1)
        seen.covered++;
      if (panel && Number(getComputedStyle(panel).opacity) < 1) seen.through++;
      if (panel && !from) from = t;
      if (panel && !tall) tall = choices.map((o) => o.offsetHeight);
      if (panel && right) {
        const box = right.getBoundingClientRect();
        const pop = right.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === "pop");
        const ran = Number(pop?.currentTime ?? -1);
        const tall = (right as HTMLElement).offsetHeight;
        if (!seen.right)
          seen.right = {
            from: box.top,
            to: box.top,
            height: box.height,
            tall: [tall, tall],
            pic: right.classList.contains("pic-option"),
            pop: [ran],
          };
        else if (t - from > 100 && t - from < 200 && seen.right.pop.length === 1) seen.right.pop.push(ran);
        seen.right.to = box.top;
        seen.right.tall[1] = tall;
      }
      if (from && t - from > 1000) {
        // The rows that stay whole (the player's and the right one: the others go to a line each, as they should).
        seen.rewrapped = choices.filter((o, i) => o.matches(".right, .wrong") && o.offsetHeight !== tall?.[i]).length;
        seen.done = true;
        changes.disconnect();
      } else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/** Where the right answer of a choice ended: between the head and the panel docked at the screen's foot (on a
 * laptop, the panel beside it: the screen's foot). */
async function inSight(page: Page): Promise<void> {
  const at = await page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)?.getBoundingClientRect();
    const right = box(".run-question button.option.right");
    const panel = document.querySelector(".after");
    const foot =
      panel && getComputedStyle(panel).position === "fixed" ? panel.getBoundingClientRect().top : innerHeight;
    return right && { top: right.top, bottom: right.bottom, head: box(".question-top")?.bottom, panel: foot };
  });
  if (!at) return;
  expect(at.top).toBeGreaterThanOrEqual((at.head ?? 0) - 1);
  expect(at.bottom).toBeLessThanOrEqual((at.panel ?? 0) + 1);
}

/** Where the fact ended, on a phone: its first line in sight in the panel, not under „Напред“ nor below the screen;
 * or, where the player's row and the right one leave it no room, those two right under the head: the page moved as far
 * as it may. On a phone on its side the answers' shares can do that: a pick's „ти“, share and ✕
 * on the line under its name where they don't fit beside it, and „Без отговор“ under the answers (a wrong pick of two
 * lines alone leaves the room: its „ти“ and ✕ beside the last, below). */
async function factInSight(page: Page): Promise<void> {
  const seen = await factSeen(page);
  if (seen !== false) return;
  const room = await page.evaluate(() => {
    const rows = [...document.querySelectorAll(".run-question button.option:is(.right, .wrong)")];
    const head = document.querySelector(".question-top")?.getBoundingClientRect().bottom ?? 0;
    return rows.length ? Math.min(...rows.map((r) => r.getBoundingClientRect().top)) - head : Number.POSITIVE_INFINITY;
  });
  expect(room, "the fact's first line is in sight, or the answers leave it no room").toBeLessThanOrEqual(16);
}

/** Whether the fact's first line is in sight in the panel (null: no fact). */
function factSeen(page: Page): Promise<boolean | null> {
  return page.evaluate(() => {
    const line = document.querySelector(".after .fact p")?.getBoundingClientRect();
    if (!line) return null;
    const y = line.top + 10;
    return y < innerHeight && !!document.elementFromPoint(line.left + 8, y)?.closest(".fact");
  });
}

/** Plays the day's ten, checking each answer's moment; `before` checks each question as it's asked, `after` each
 * answer where it ended. Returns how many right answers came from far (more than half their height): their pop
 * waited until they were there. */
async function playWatching(
  page: Page,
  {
    before,
    after,
    start = async () => {
      await page.goto("/");
      await startDay(page);
    },
  }: { before?: () => Promise<void>; after?: () => Promise<void>; start?: () => Promise<void> } = {},
): Promise<number> {
  test.slow(); // ten questions, each watched to its fact
  // The movement is what is watched: played even where the project has less motion (WebKit's, playwright.config.ts).
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await start();
  let far = 0;
  for (let n = 0; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await before?.();
    await watch(page);
    await answer(page);
    await page.waitForFunction(() => (window as unknown as { seen: Seen }).seen.done);
    const seen = await page.evaluate(() => (window as unknown as { seen: Seen }).seen);
    expect(seen.flips, `question ${n + 1}: the head changed size as the answer came into place`).toBeLessThanOrEqual(1);
    expect(seen.snaps, `question ${n + 1}: the head changed size in one frame`).toBe(0);
    expect(seen.covered, `question ${n + 1}: the right answer was under the panel`).toBe(0);
    expect(seen.through, `question ${n + 1}: the answers showed through the panel`).toBe(0);
    expect(seen.rewrapped, `question ${n + 1}: answers re-wrapped as the answer showed`).toBe(0);
    const r = seen.right;
    // What shows on an answer later (how everyone answered) doesn't make it taller, out of the room it settled in.
    if (r) expect(r.tall[1], `question ${n + 1}: the right answer grew once in place`).toBe(r.tall[0]);
    if (r && Math.abs(r.to - r.from) > r.height / 2 && r.pop.length === 2) {
      far++;
      expect(r.pop[1], `question ${n + 1}: the right answer popped on its way`).toBe(r.pop[0]);
    }
    await inSight(page);
    await after?.();
    await moveOn(page);
  }
  return far;
}

test.describe("upright", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("an answer comes into place in one movement, the right one in sight between the head and the panel", async ({
    page,
  }) => {
    // The choices' words as long as many of the bank's (the sample's are short), each about a line on a phone: what
    // the answer brings to their ends (✓ or ✕, how many gave it) never makes one wrap. The server judges the pick.
    const long = ["Шутър от първо лице", "Стратегия в реално време", "Платформър", "Ролева игра"];
    await page.route(/\/api\/(day$|runs\/)/, async (route) => {
      const res = await route.fetch();
      const s = await res.json().catch(() => null);
      const view = (s?.run ?? s?.state ?? s)?.question?.view;
      if (view?.type === "choice" && view.choices)
        view.choices = view.choices.map((c: string, i: number) => long[i] ?? c);
      await route.fulfill({ response: res, json: s });
    });
    const far = await playWatching(page, { after: () => factInSight(page) });
    // Some right answers come from far: the panel docks where they were.
    expect(far).toBeGreaterThan(0);
  });
});

/** The flags the sample bank has pictures of, and their names: a day's first choice shown as pictures, as a picture
 * choice of the bank's is (the sample's day has none). */
const flags = ["f0f6ec7e0b258f30", "703d76f0fe3c120e", "dc6a9216ca85cb89", "087b5a8d2e985d04"];
const flagNames = ["Литва", "Боливия", "Босна и Херцеговина", "Габон"];

/** Shows the day's first choice as pictures (the server's answer the same), wherever a question comes from (the day
 * started, a run's next, an answer's), answered with their names and how everyone answered; and, given `dated`, those
 * questions (by their place) dealt on their own date, their answers with a day's line and the longest fact the bank
 * takes (bank/check.go: 100 and 200 letters); given `full`, every answer as full as a panel gets: how everyone answered,
 * and a right one's fact written in ink (a right answer of the issue, met there first), or „Вярно е“ on a miss. The rest as
 * they are. */
async function aPictureChoice(page: Page, { dated = [] as number[], full = false } = {}): Promise<void> {
  let pictured: number | null = null;
  await page.route(/\/api\/(day$|runs\/)/, async (route) => {
    const res = await route.fetch();
    const s = await res.json().catch(() => null);
    const answered = route.request().postDataJSON()?.n;
    if (s?.reveal && answered === pictured) {
      s.reveal.names = flagNames;
      s.reveal.crowd = { answers: 40, right: 0.4, picks: [0.1, 0.4, 0.3, 0.2], today: true };
    }
    if (s?.reveal && full) {
      s.ink = s.right === true; // the server writes ink only for a right answer; a miss has „Вярно е“ instead
      s.reveal.crowd ??= { answers: 40, right: 0.4, today: true };
    }
    if (s?.reveal && dated.includes(answered)) {
      s.reveal.day = "През 1878 г. в Сан Стефано е подписан мирният договор, с който България се връща на картата.";
      s.reveal.fact =
        "Договорът е подписан в предградие на Цариград, а датата му става национален празник едва през 1990 г., " +
        "след дълги спорове в Народното събрание, и оттогава се чества всяка година с голямо внимание.";
    }
    const question = (s?.run ?? s?.state ?? s)?.question;
    if (question && dated.includes(question.n)) question.onThisDay = true;
    const view = question?.view;
    if (view?.type === "choice" && view.choices && (pictured ?? question.n) === question.n) {
      pictured = question.n;
      delete view.choices;
      view.pictures = flags.map((f) => ({
        src: `/qimg/${f}-600.webp`,
        srcset: `/qimg/${f}-600.webp 600w, /qimg/${f}.webp 1200w`,
        w: 1200,
        h: 720,
        alt: "Знаме",
      }));
    }
    await route.fulfill({ response: res, json: s });
  });
}

test.describe("on its side", () => {
  // The spread follows the screen's shape, including on a short window with a mouse.
  test.use({ viewport: { width: 844, height: 390 } });

  // The seeded choice has its right answer third. The fourth leaves both pictures in view after the answer.
  for (const [outcome, pick] of [
    ["right", 2],
    ["wrong", 3],
  ] as const) {
    test(`large text on a short screen leaves four visible pictures and room for the result (${outcome})`, async ({
      page,
    }) => {
      await page.goto("/");
      await dealt(page, "history", ["his-002"]);
      await aPictureChoice(page);
      await page.goto("/play/history");
      await page.getByRole("button", { name: "Продължи", exact: true }).click();
      await page.getByRole("button", { name: "Веднага" }).click();
      const choices = page.locator(".pic-option-img");
      await expect(choices).toHaveCount(4);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      for (const size of [
        { width: 844, height: 390 },
        { width: 568, height: 320 },
      ]) {
        await page.setViewportSize(size);
        expect(await choices.evaluateAll((all) => all.every((im) => im.getBoundingClientRect().height >= 64))).toBe(
          true,
        );
      }
      // At 568 × 320 the result button extended 65px past the edge and the sentence between it and the
      // verdict had a width of zero. Exercise both the pause and the longest label, „Към резултата“.
      await choices.first().scrollIntoViewIfNeeded();
      for (const choice of await choices.all()) await expect(choice).toBeInViewport({ ratio: 0.98 });
      await page.locator(".pic-option").nth(pick).click();
      const result = page.getByRole("button", { name: "Към резултата", exact: true });
      await expect(result).toBeVisible();
      await expect(page.locator(`.pic-option.mine.${outcome}`)).toBeVisible();
      await page.getByRole("button", { name: "Пауза за четене" }).click();
      const crowd = page.locator(".after .crowd-says");
      await expect(crowd).toBeVisible();
      // Let the verdict land, then check the whole button clears the fixed head, even after focus.
      const head = await page.locator(".question-top").evaluate((el) => el.getBoundingClientRect().bottom);
      expect(await result.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(head - 1);
      // The percentage has its own white background, including on a right answer in solid ink.
      const ink = await page.locator("body").evaluate((el) => getComputedStyle(el).color);
      const shares = page.locator(".pic-option:visible .crowd-share");
      await expect(shares).toHaveCount(outcome === "right" ? 1 : 2);
      for (const share of await shares.all()) {
        await expect(share).toHaveCSS("color", ink);
        expect(await share.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const sign = await share
          .locator("..")
          .locator(".sign")
          .evaluate((el) => el.getBoundingClientRect().bottom);
        expect(await share.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(sign);
      }
      for (const width of [568, 844, 1024]) {
        await page.setViewportSize({ width, height: 320 });
        expect(
          await crowd.evaluate((el) => el.getBoundingClientRect().width / parseFloat(getComputedStyle(el).fontSize)),
        ).toBeGreaterThanOrEqual(6);
        expect(await result.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
      await result.click();
      await expect(page.locator(".summary")).toBeVisible();
    });
  }

  test("a phone on its side has the question and its answers in the screen's height, the right one in sight, and a choice of pictures in a row", async ({
    page,
  }) => {
    await aPictureChoice(page, { full: true });
    let [pictures, words] = [0, 0];
    await playWatching(page, {
      before: async () => {
        await sideways(page);
        if (await page.locator(".pic-options").count()) {
          pictures++;
          const tops = await page
            .locator(".pic-options .option")
            .evaluateAll((all) => all.map((o) => o.getBoundingClientRect().top));
          expect(new Set(tops).size, "the pictures are a row").toBe(1);
        } else if (await page.locator(".answering .choices > .option").count()) words++;
      },
      after: () => factInSight(page),
    });
    expect(pictures, "a choice of pictures").toBeGreaterThan(0);
    expect(words, "a choice of words").toBeGreaterThan(0);
  });

  test("a wrong pick of two lines has its „ти“ and ✕ beside its last line, and the fact's first line shows under the right one", async ({
    page,
  }) => {
    // „Волфганг Амадеус Моцарт“ takes two lines in a column of two: once its „ти“ and ✕ took a third, and with the
    // right one under it, the fact's first line ended below the screen.
    await page.goto("/");
    await dealt(page, "music", ["mus-964"]);
    await page.goto("/play/music");
    await page.getByRole("button", { name: "Продължи", exact: true }).click();
    await page.getByRole("button", { name: "Веднага" }).click();
    await page.locator(".choices > .option", { hasText: "Моцарт" }).click();
    await expect(page.locator(".after .fact p")).toBeVisible();
    const mine = page.locator(".choices > .option.wrong");
    const lines = await mine.evaluate((row) => {
      const end = row.querySelector(".row-end")?.getBoundingClientRect();
      const tops = new Set<number>();
      const texts = document.createTreeWalker(row.querySelector(".option-words") as Node, NodeFilter.SHOW_TEXT);
      for (let t = texts.nextNode(); t; t = texts.nextNode()) {
        if (t.parentElement?.closest(".row-end")) continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        for (const r of range.getClientRects()) tops.add(Math.round(r.top));
      }
      const last = Math.max(...tops);
      return { words: tops.size, beside: !!end && end.top < last + 24 && end.bottom > last };
    });
    expect(lines).toEqual({ words: 2, beside: true });
    await expect.poll(() => factSeen(page), { message: "the fact's first line is in sight" }).toBe(true);
  });

  test("a focused choice stays clear of the head as the clock goes and the answers move up", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await dealt(page, "music", ["mus-964"]);
    await page.route(/\/api\/runs\/\d+\/answer/, async (route) => {
      const response = await route.fetch();
      const result = await response.json();
      result.reveal.crowd = { answers: 40, right: 0, picks: [1, 0, 0, 0], today: true };
      await route.fulfill({ response, json: result });
    });
    await page.goto("/play/music");
    await page.getByRole("button", { name: "Продължи", exact: true }).click();
    await page.getByRole("button", { name: "Веднага" }).click();
    const mine = page.locator(".choices > .option", { hasText: "Моцарт" });
    await expect(mine).toBeVisible();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await watch(page);
    await mine.click();
    await page.waitForFunction(() => (window as unknown as { seen: Seen }).seen.done);
    await inSight(page);
    const head = await page.locator(".question-top").evaluate((el) => el.getBoundingClientRect().bottom);
    expect(await mine.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(head);
  });
});

/** A question on a phone on its side: the header and the bar of places step aside, as upright; the head is small,
 * the chapter still in it; a choice's answers start on the screen; rows of a list are a phone's on its side (a list of
 * eight goes on below it: the sample's planets). */
async function sideways(page: Page): Promise<void> {
  await expect(page.locator(".places-foot")).toBeHidden();
  await expect(page.locator(".question-top")).toHaveClass(/stuck/);
  await expect(page.locator(".question-head .kicker").last()).toBeVisible();
  // Once the page has its fonts and the head its small size (a slow machine has the fallback's wider lines first).
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect
    .poll(() =>
      page
        .locator(".answering :is(.choices, .pic-options, .tf-options) > .option")
        .evaluateAll((all) => Math.max(0, ...all.map((o) => o.getBoundingClientRect().top))),
    )
    .toBeLessThan(390);
  const rows = await page
    .locator(".answering :is(.sortable-list, .match) .option")
    .evaluateAll((all) => all.map((o) => getComputedStyle(o).minHeight));
  for (const row of rows) expect(row).toBe("48px");
}

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1366, height: 650 }, isMobile: false, hasTouch: false });

  test("„Готово“ and „Отговори“ stay in sight while the clock runs, and the answer comes beside the question: a picture's, a day's line and the longest fact too", async ({
    page,
  }) => {
    await aPictureChoice(page, { dated: [6, 9] });
    await playWatching(page, {
      before: async () => {
        const send = page.locator(".answering .btn.primary.big").first();
        if (!(await send.count())) return;
        const box = await send.boundingBox();
        expect(box && box.y + box.height).toBeLessThanOrEqual(650);
      },
      after: async () => expect(await beside(page)).toEqual([]),
    });
  });
});

test("the answers' shares add up: those that ran out of time are said under them, and only when there are some", async ({
  page,
}) => {
  // Shares are of every answer, the ones that ran out too (bank.Crowd): here a tenth of them ran out.
  await page.route(/\/api\/runs\/\d+\/answer/, async (route) => {
    const res = await route.fetch();
    const s = await res.json();
    if (s?.reveal) {
      const n = route.request().postDataJSON()?.n;
      s.reveal.crowd =
        n === 0
          ? { answers: 40, right: 0.3, picks: [0.3, 0.3, 0.2, 0.1], today: true }
          : {
              answers: 40,
              right: 0.5,
              picks: [0.5, 0.5, 0, 0].slice(0, s.reveal.truth === undefined ? 4 : 2),
              today: true,
            };
    }
    await route.fulfill({ response: res, json: s });
  });
  await page.goto("/");
  await startDay(page);
  await answer(page);
  // With the player's own answer among them (40 + 1): 4 of 41 gave none.
  await expect(page.locator(".crowd-none")).toHaveText("Без отговор: 10 %");
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await answer(page);
  await expect(page.locator(".verdict")).toBeVisible();
  await expect(page.locator(".crowd-share").first()).toBeVisible();
  await expect(page.locator(".crowd-none")).toHaveCount(0);
});

test("a touch of the answer's panel holds the game there, its line saying so: it waits for „Напред“", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.clock.install(); // the page's timers, run on at once instead of waited for
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await answer(page);
  const go = page.locator(".after .up-next-go");
  await expect(go).toBeVisible({ timeout: 10_000 });
  // On a phone too, the line says what it does.
  const label = page.locator(".after .up-next-label");
  await expect(label).toBeVisible();
  await expect(label).toContainText("след малко");
  await page.locator(".after .verdict").dispatchEvent("pointerdown");
  await expect(label).toHaveText("Продължаваш с „Напред“.");
  // Past the longest it would wait on its own (a choice's: 3 s and a fact's 9 s at most, from its beat): it hasn't
  // set off for the next (moving on marks the panel going at once, before the next question comes).
  await page.clock.runFor(13_000);
  await expect(page.locator(".after")).not.toHaveClass(/\bgoing\b/);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await go.click();
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
});
