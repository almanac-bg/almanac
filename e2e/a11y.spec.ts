import AxeBuilder from "@axe-core/playwright";
import { answer, moveOn, openGame, playedBefore, playRun, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** Text on a chapter's sheet (`.leaf`) in anything but the sheet's own ink: the page's greys (--ink-2, --ink-3,
 * --grey) are made for the page, and may lose contrast on a chapter’s colour. Text on a ground of its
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

// The main screens: nothing axe finds (contrast, names, roles, structure).
for (const path of [
  "/",
  "/me",
  "/friends",
  "/settings",
  "/stats",
  "/almanac",
  "/almanac/history",
  "/privacy",
  "/play/geography",
]) {
  test(`${path} is accessible`, async ({ page }) => {
    const check = async () => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    };
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await check();
    expect(await greyOnSheets(page)).toEqual([]);
    // A chapter opened by its address: „Започни“ first, its count, then a question.
    if (path === "/play/geography") {
      await page.getByRole("button", { name: "Започни", exact: true }).click();
      await page.getByRole("button", { name: "Веднага" }).click();
      await expect(page.locator(".split, .options, .keypad, .tf-options, .match").first()).toBeVisible();
      await check();
    }
  });
}

// Soft hyphens made the visible name of an animal differ from the button's accessible name.
test("the avatar choices have the same names on screen and aloud, even at twice the text", async ({ page }) => {
  await page.goto("/");
  await playedBefore(page, 1);
  await page.goto("/me");
  const open = page.getByRole("button", { name: "Смени аватара" });
  await open.click();
  const picker = page.getByRole("dialog", { name: "Аватар" });
  await expect(picker.locator(".pick-name")).toHaveCount(24);
  // Use the longest name in its bolder, selected weight. Try the narrowest phone and the first desktop width.
  await picker.getByRole("button", { name: "Костенурка" }).click();
  await expect(picker).toHaveCount(0);
  await open.click();
  await expect(picker.getByRole("button", { name: "Костенурка", pressed: true })).toBeVisible();
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = "200%";
    await document.fonts.ready;
  });
  for (const width of [320, 900]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(page.locator("html.tight")).toHaveCount(width === 320 ? 1 : 0);
    const labels = await page.locator(".pick-name").evaluateAll((els) =>
      els.map((el) => ({
        name: el.textContent,
        fits:
          el.clientHeight <= Number.parseFloat(getComputedStyle(el).lineHeight) + 1 &&
          el.scrollWidth <= el.clientWidth + 1,
      })),
    );
    expect(labels).toHaveLength(24);
    expect(
      labels.filter((l) => !l.fits),
      String(width),
    ).toEqual([]);
  }
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

// A run as a screen reader has it: each question takes the focus as it opens, and its answer's verdict is said once,
// in plain words, in the run's one live region; the answer shown passes axe too.
test("a run is read out: the question takes the focus, the verdict is said", async ({ page }) => {
  test.setTimeout(60_000);
  await openGame(page, "/play/history");
  const region = page.locator(".run > [role=status]");
  await expect(region).toHaveCount(1);
  for (let n = 0; n < 2; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`);
    await expect(page.locator("h1.ask")).toBeFocused();
    await answer(page);
    await expect(region).toHaveText(/^(Точно!|Вярно!|Близо!|Не е това\.|Времето изтече\.)/);
    // The verdict on the screen says nothing by itself: the region says it.
    await expect(page.locator(".after .verdict")).not.toHaveAttribute("role");
    if (n === 0) {
      await expect(page.locator(".after .up-next-go")).toBeVisible();
      // Once what fades in has (a colour mid-fade isn't one to judge).
      await page.waitForFunction(() =>
        document.getAnimations().every((a) => !(a instanceof CSSAnimation) || a.playState !== "running"),
      );
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    }
    await moveOn(page);
  }
});

// The day played: its result, the news it brought and the way on.
test("the day's result is accessible", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  await expect(page.locator(".result-share")).toBeVisible();
  // The day's board in, on its first tab (all България: no friends yet), then on the other.
  await expect(page.locator(".day-board .rank-row").first()).toBeVisible();
  // The result's moment over (feel.ts: the tiles, the score), every part as it stays.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
  for (const tab of ["Всички", "Приятели"]) {
    await page.locator(".day-board").getByRole("tab", { name: tab }).click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      tab,
    ).toEqual([]);
  }
  // The score's sheet in the sheet's ink.
  expect(await greyOnSheets(page)).toEqual([]);
});

// A played duel's card in Приятели, as one won against a friend today has it (the server's answers for it
// made here): the two face to face, the score, the two rows of marks, and its questions on a sheet.
test("a duel's card and its questions are accessible", async ({ page }) => {
  const side = (name: string, tag: string, rights: number[]) => ({
    name,
    tag,
    points: rights.reduce((n, p) => n + (p === 1 ? 100 : p === 2 ? 50 : 0), 0),
    done: true,
    look: { avatar: "hare" },
    marks: rights.map((p) => ({ right: p === 1, close: p === 2, points: p === 1 ? 100 : p === 2 ? 50 : 0 })),
  });
  const duel = {
    id: 1,
    state: "won",
    you: side("Заек 817", "", [1, 1, 0, 1, 1, 2, 1, 1, 1, 1]),
    opponent: side("Мария", "maria", [1, 0, 1, 1, 1, 0, 1, 0, 1, 0]),
    runId: 1,
    first: true,
    createdAt: Date.now(),
    endedAt: Date.now(),
  };
  // One right for both, one that parted them.
  const asked = (n: number, right: boolean) => ({
    n,
    chapter: "history",
    view: { type: "truefalse", text: "София е столица на България от 1879 г." },
    reveal: { id: `q${n}`, truth: true, fact: "София става столица на 3 април 1879 г." },
    given: { truth: right },
    right,
  });
  await page.goto("/");
  expect((await page.request.post("/api/guest", { data: {} })).ok()).toBe(true);
  await page.route("**/api/duels", (r) => r.fulfill({ json: { yours: [], theirs: [], played: [duel] } }));
  await page.route("**/api/runs/1/review", (r) =>
    r.fulfill({ json: { questions: [asked(0, true), asked(1, false)] } }),
  );
  await page.goto("/friends?duel=1");
  const card = page.locator(".duel-card.landed");
  await expect(card.locator(".duel-chip")).toHaveText("✓ Победа");
  // Whatever moves, at its end. Waited for, not cut short by a key: a key would be the page's first touch, which
  // starts the audio (lib/sound.ts) just as axe reads the page, and Firefox on CI's Linux crashed under that now and
  // then.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
  await expect(card.locator(".duel-card-score")).toHaveText("850:600");
  // The two rows of marks, ten small squares each, right filled and близо half: nothing says how fast.
  await expect(card.locator(".duel-card-row")).toHaveCount(2);
  await expect(card.locator(".mini > i")).toHaveCount(20);
  await expect(card.locator(".mini > i.right")).toHaveCount(14);
  await expect(card.locator(".mini > i.partial")).toHaveCount(1);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

  // Its questions in their dialog, each with how it went for the two, its answers and its fact: a button over the
  // card, named for them; no name a link on a played card.
  await expect(card.getByRole("link")).toHaveCount(0);
  await card.getByRole("button", { name: "Въпросите от дуела с Мария" }).click();
  const sheet = page.locator("dialog.review-sheet");
  await expect(sheet.locator(".reviewed")).toHaveCount(2);
  await expect(sheet.locator(".duel-q-side")).toHaveCount(4);
  await expect(sheet.locator(".fact")).toHaveCount(2);
  await expect(sheet.getByRole("complementary", { name: "Знаеше ли? Въпрос 2" })).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
  const rows = await new AxeBuilder({ page }).analyze();
  expect(rows.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
});

// Another player's profile: someone made for it, seen by a stranger.
test("a player's profile is accessible", async ({ page, playwright }) => {
  const other = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  const { user } = await (await other.post("/api/guest", { data: {} })).json();
  await other.dispose();
  await page.goto(`/players/${user.tag}`);
  // A stranger with no game yet: asked to play one first (or sign in) to add friends.
  await expect(page.getByRole("link", { name: "Към днешния брой" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
});
