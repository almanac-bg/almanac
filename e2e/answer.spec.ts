// The moment of an answer on a phone, upright and on its side, and on a laptop (DESIGN.md, Play): the verdict comes
// big on the stage with the fact on paper under it, the right row lime, and „Напред“ a paper slab in the page's flow
// under the answers, never a sheet stuck over them, in sight with the answers; the game waits for it. Where every kind of question ends at each
// size is layout.spec.ts's.

import { beside, panelFlaws } from "./kinds.ts";
import { answer, moveOn, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** Where an answer ended: „Напред“ whole on the screen, the right row and the player's over it (the page moved for
 * them, smoothly, if they were off the screen), the verdict too where it's beside them (a phone on its side, a laptop),
 * nothing over „Напред“, and the right row lime, its sign in it. */
async function inPlace(page: Page, where: string): Promise<void> {
  const seen = () =>
    page.evaluate(() => {
      const out: string[] = [];
      const inView = (r?: DOMRect) => !!r && r.top >= -1 && r.bottom <= innerHeight + 1;
      const go = document.querySelector("article.qrun.revealed .q-next")?.getBoundingClientRect();
      const word = document.querySelector(".q-said .q-word")?.getBoundingClientRect();
      if (!inView(go)) out.push("„Напред“");
      if (go && word && go.left >= word.right && !inView(word)) out.push("the verdict");
      for (const row of document.querySelectorAll("article.qrun .options > :is(.option.right, .option.wrong)"))
        if (!inView(row.getBoundingClientRect())) out.push(row.className);
      return out;
    });
  await expect.poll(seen, { message: `${where}: out of sight`, timeout: 3000 }).toEqual([]);
  expect.soft(await panelFlaws(page), where).toEqual([]);
  const right = page.locator("article.qrun.revealed .options > .option.right");
  if (await right.count()) await expect.soft(right.first().locator(".sign"), where).toBeVisible();
}

/** Plays the day's ten; `before` checks each question as it's asked, `after` each answer where it ended. */
async function playWatching(
  page: Page,
  { before, after }: { before?: () => Promise<void>; after?: (n: number) => Promise<void> } = {},
): Promise<void> {
  test.slow(); // ten questions, each looked at after its answer
  await page.goto("/");
  await startDay(page);
  for (let n = 0; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    expect(await page.evaluate(() => scrollY), `question ${n + 1} opens at the page's top`).toBe(0);
    await before?.();
    await answer(page);
    await expect(page.locator("article.question.revealed .q-next")).toBeVisible({ timeout: 10_000 });
    await after?.(n);
    await moveOn(page);
  }
}

test.describe("upright", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("an answer shows in place: „Напред“ and the answers in sight, the right row lime, „Напред“ in the page's flow", async ({
    page,
  }) => {
    // The choices' words as long as many of the bank's (the sample's are short), each about a line on a phone. The
    // server judges the pick.
    const long = ["Шутър от първо лице", "Стратегия в реално време", "Платформър", "Ролева игра"];
    await page.route(/\/api\/(day$|runs\/)/, async (route) => {
      const res = await route.fetch();
      const s = await res.json().catch(() => null);
      const view = (s?.run ?? s?.state ?? s)?.question?.view;
      if (view?.type === "choice" && view.choices)
        view.choices = view.choices.map((c: string, i: number) => long[i] ?? c);
      await route.fulfill({ response: res, json: s });
    });
    await playWatching(page, { after: (n) => inPlace(page, `question ${n + 1}`) });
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
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
  // A phone on its side is a touch screen (a coarse pointer): Playwright's Firefox is a computer's.
  test.skip(({ browserName }) => browserName === "firefox", "a computer's Firefox has no touch screen");

  test("a phone on its side has a choice's answers and a choice of pictures a scroll away, and the answer in place", async ({
    page,
  }) => {
    await aPictureChoice(page, { full: true });
    let pictures = 0;
    await playWatching(page, {
      before: async () => {
        if (await page.locator(".pic-options").count()) pictures++;
        expect(await outOfSight(page)).toEqual([]);
      },
      after: (n) => inPlace(page, `question ${n + 1}`),
    });
    expect(pictures, "a choice of pictures").toBeGreaterThan(0);
  });
});

/** What answers a question that can't be seen whole at some scroll, or runs off the screen's sides. */
async function outOfSight(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const o of document.querySelectorAll<HTMLElement>(
      ".answering :is(.choices, .pic-options, .tf-options) > .option",
    )) {
      const r = o.getBoundingClientRect();
      if (r.left < 0 || r.right > innerWidth + 0.5) out.push(`off the side: ${o.textContent}`);
      if (r.height > innerHeight) out.push(`taller than the screen: ${o.textContent}`);
    }
    return out;
  });
}

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1366, height: 650 }, isMobile: false, hasTouch: false });

  test("the answer comes beside the question: a picture's, a day's line and the longest fact too", async ({ page }) => {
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

test("the game waits for „Напред“: no question moves on by itself, however long the answer shows", async ({ page }) => {
  test.setTimeout(60_000);
  await page.clock.install(); // the page's timers, run on at once instead of waited for
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await answer(page);
  const go = page.locator("article.question.revealed .q-next");
  await expect(go).toBeVisible({ timeout: 10_000 });
  await page.clock.runFor(30_000);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await go.click();
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
});
