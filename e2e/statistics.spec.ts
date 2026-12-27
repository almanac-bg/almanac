import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chapters, cutOrOverlapping, own, playRun, ranked, startDay, tabBoxes } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** A player's numbers after a year of games, as the server sends them (play.Statistics). */
function numbers(period = "") {
  const tally = (id: string, right: number, asked: number, all = 0.6) => ({
    id,
    right,
    asked,
    compared: asked,
    mine: right,
    all,
  });
  const day = (n: number) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
  const fact = (chapter: string, answer: string) => ({
    id: `${chapter}-1`,
    chapter,
    question: "Коя държава има единственото неправоъгълно национално знаме?",
    answer,
    fact: "Знамето на Непал е от два триъгълника един над друг.",
    share: 0.06,
    right: 7,
    players: 120,
  });
  return {
    period,
    periods: ["2027", "2027-06", "2027-05", "2026", "2026-12"],
    from: day(0),
    to: day(172),
    issues: 149,
    possible: 173,
    asked: 1490,
    right: 1043,
    ink: 612,
    points: 697,
    versus: { issues: 148, mine: 697, all: 563, ahead: 71, tempo: 0.83 },
    chapters: chapters.map((id, i) => ({
      ...tally(id, [118, 117, 131, 127, 99, 76, 55, 102, 108, 110][i] ?? 0, 149),
      months: [
        tally("2026-12", 12, 20),
        tally("2027-05", id === "music" ? 6 : 14, 20),
        tally("2027-06", id === "music" ? 15 : 14, 20),
      ],
      themes: [tally("Европа", 40, 44), tally("Кулинарни традиции и празници", 9, 30)],
      rare: fact(id, "Непал"),
      games: { games: i + 1, asked: 10 * (i + 1), right: 7 * (i + 1) },
    })),
    days: Array.from({ length: 149 }, (_, i) => ({
      day: day(i),
      issue: 51 + i,
      right: 7,
      asked: 10,
      points: 300 + ((i * 137) % 700),
      all: 540 + ((i * 31) % 90),
    })),
    hours: Array.from({ length: 24 }, (_, h) => ({ 8: 9, 13: 21, 21: 34, 22: 50, 23: 35 })[h] ?? 0),
    speed: { typical: 8240, steps: [96, 79, 52, 16].map((n, i) => tally(String(i), n, 100)) },
    levels: [tally("easy", 83, 100, 0.8), tally("medium", 68, 100), tally("hard", 46, 100, 0.3)],
    kinds: ["split", "truefalse", "choice", "clues", "match", "order", "number"].map((id, i) =>
      tally(id, 77 - 4 * i, 100),
    ),
    rare: [fact("geography", "Непал"), fact("literature", "Русе")],
    records: {
      best: { day: day(40), issue: 91, points: 1000, all: 560 },
      perfect: 4,
      row: 26,
      quickest: { ms: 2100, ...fact("music", "Две и две е пет."), question: undefined, untrue: true },
    },
    duels: {
      won: 17,
      lost: 9,
      drawn: 2,
      rivals: [{ name: "Александрина Константинова", tag: "sasha", avatar: "bear", won: 12, lost: 6, drawn: 2 }],
    },
    animal: { id: "owl", name: "бухал", says: "Започваш 57% от броевете между 22 и 4 часа." },
  };
}

/** Only sharing needs a real finished issue: the server draws its actual card. */
async function withNumbers(page: Page, play = false): Promise<void> {
  await page.goto("/");
  if (play) {
    await startDay(page);
    await playRun(page);
  } else await ranked(page);
  await numbered(page);
}

async function numbered(page: Page): Promise<void> {
  await page.route(/\/api\/me\/statistics(\?|$)/, (route) =>
    route.fulfill({ json: numbers(new URL(route.request().url()).searchParams.get("period") ?? "") }),
  );
}

test("from Профил to Статистики: what's to come, then the first issue's answers, a dot each", async ({ page }) => {
  await page.goto("/");
  await ranked(page);
  await page.goto("/stats");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Статистики");
  const today = page.getByRole("link", { name: "Към днешния брой" });
  await expect(today).toBeVisible();
  if (await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)) {
    const gold = await today.evaluate((el) => getComputedStyle(el).backgroundColor);
    await today.hover();
    await expect(today).toHaveCSS("opacity", "0.9");
    await expect(today).toHaveCSS("background-color", gold);
  }
  await today.click();
  await startDay(page);
  await playRun(page);
  await page.goto("/me");
  await page.getByRole("link", { name: "Статистики" }).click();
  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.locator(".petal")).toHaveCount(10);
  await expect(page.locator(".petal-dot")).toHaveCount(10);
  await expect(page.locator(".rose-total")).toHaveCount(0);
  await expect(page.getByText("След още 2 броя листенцата ще се отворят")).toBeVisible();
  await expect(page.locator(".stat-figures")).toContainText("изигран от 1 брой");
  await page.getByRole("link", { name: "Профил" }).first().click();
  await expect(page).toHaveURL(/\/me$/);
});

test("when statistics cannot open, the retry is in sight and brings the rose back", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await withNumbers(page);
  await page.route(/\/api\/me\/statistics$/, (route) => route.abort(), { times: 1 });
  await page.goto("/stats");
  const retry = page.getByRole("button", { name: "Опитай пак" });
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".stat-rose")).toBeHidden();
  await retry.click();
  await expect(page.locator(".stat-rose .petal").first()).toBeVisible();
  await expect(retry).toHaveCount(0);
});

test("tabbing both ways shows the whole focused month without choosing it", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await withNumbers(page);
  await page.goto("/stats");
  const periods = page.getByRole("group", { name: "Период", exact: true }).getByRole("button");
  await periods.first().focus();
  const n = await periods.count();
  expect(n).toBeGreaterThan(4);
  // On macOS WebKit visits buttons with Option+Tab. Tab alone skips them.
  const modifier = browserName === "webkit" && process.platform === "darwin" ? "Alt+" : "";
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 1; i < n; i++) {
      await page.keyboard.press(modifier + key);
      const month = periods.nth(key === "Tab" ? i : n - 1 - i);
      await expect(month).toBeFocused();
      await expect(month).toBeInViewport({ ratio: 0.99 });
    }
  }
  await expect(periods.first()).toHaveAttribute("aria-pressed", "true");
});

test("at double text size a topic's explanation fits under its percentage on the narrowest phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await withNumbers(page);
  await page.goto("/stats");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(page.locator("html.tight")).toHaveCount(1);
  await page
    .getByRole("button", { name: /^Обща култура:/ })
    .first()
    .press("Enter");
  const top = page.getByRole("dialog").locator(".stat-topic-top").first();
  await expect(top).toBeVisible();
  expect(await top.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test("the sentences say what the numbers do, and a period changes them", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const told = page.locator(".stat .tell");
  for (const words of [
    "Историята ти е в кръвта. Спортът още не.",
    "Средно си пред 71 от 100 играчи.",
    "Играеш като бухал.",
    "Най-силният ти месец е юни.",
    "Само 6% отговориха вярно. Ти си сред тях.",
    "Твоето време е между 22 и 24\u00a0ч.",
    "Обикновено отговаряш за 8,2 секунди.",
    "Личният ти връх е 1000 точки.",
    "Водиш в дуелите със 17 на 9.",
    "Изиграни са 149 от 173 броя.",
  ])
    await expect(told.filter({ hasText: words })).toHaveCount(1);
  await expect(page.getByText("със 17% по-бързо")).toBeVisible();
  await expect(page.locator(".rose-total")).toHaveText("70%");
  await expect(page.locator(".stat-standing")).toHaveText("С 10 пункта над средното за всички.");
  await expect(page.locator(".stat-records")).toContainText("Невярно: Две и две е пет.");
  await page.getByRole("tab", { name: "Спрямо всички" }).click();
  await expect(page.getByRole("heading", { name: "По история си с 28 пункта над средното." })).toBeVisible();
  const first = page.locator(".stat-gap").first();
  await expect(first).toContainText("История");
  await expect(first).toContainText("Ти 88% · Всички 60%");
  await expect(first).toContainText("+28 пункта");
  await first.click();
  await expect(page.getByRole("dialog", { name: "История" })).toContainText("131 верни от 149");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Верни отговори" }).click();
  await page.locator(".stat-games button").first().click();
  await expect(page.getByRole("dialog").locator(".stat-topic-top").first()).toContainText("10 игри по темата");
  await expect(page.getByRole("dialog").locator(".stat-topic-top").first()).toContainText(
    "70 верни отговора от 100 извън броя.",
  );
  await page.keyboard.press("Escape");
  // One chart of three at a time.
  await page.getByRole("tab", { name: "Трудност" }).click();
  await expect(page.getByRole("heading", { name: "Отговаряш вярно на 46% от трудните въпроси." })).toBeVisible();
  await page.getByRole("tab", { name: "Вид" }).click();
  await expect(page.getByRole("heading", { name: "Най-добре се справяш с „Раздели“." })).toBeVisible();
  await expect(page.getByText("със 17% по-бързо")).toBeHidden();
  await page.getByText("Как смятаме числата?").click();
  await expect(page.locator(".stat-foot")).toContainText("Броевете с молив");
});

test("a rare answer below one percent and a fraction just below the next rounding step", async ({ page }) => {
  await withNumbers(page);
  const data = numbers();
  const [first, second] = data.rare;
  if (!first || !second) throw new Error("no rare answers");
  Object.assign(first, { share: 0.005, right: 1, players: 200 });
  Object.assign(second, { share: 0.105, right: 9, players: 86 });
  await page.route(/\/statistics$/, (route) => route.fulfill({ json: data }));
  await page.goto("/stats");
  await expect(page.getByText("Под 1% отговориха вярно. Ти си сред тях.")).toBeVisible();
  await expect(page.locator(".stat-rares .stat-rare-n b")).toHaveText(["<1%", "10%"]);
});

test("a missing question keeps its own space in the rose and small samples stay counts", async ({ page }) => {
  await withNumbers(page);
  const data = numbers();
  const first = data.chapters[0];
  if (!first) throw new Error("no topic");
  const { right, asked } = first;
  Object.assign(first, { asked: 2, right: 1, compared: 0 });
  Object.assign(data, { asked: data.asked - asked + 2, right: data.right - right + 1 });
  await page.route(/\/statistics$/, (route) => route.fulfill({ json: data }));
  await page.goto("/stats");
  await expect(page.locator(".petal-body")).toHaveCount(9);
  await expect(page.locator(".petal-dot")).toHaveCount(2);
  await expect(page.locator(".rose-total")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Сподели: Роза" })).toHaveCount(0);
  await expect(page.locator(".stat-records")).toBeAttached();
  await expect(page.getByRole("slider", { name: "Ден по ден" })).toBeVisible();
  // The missing sector must not be divided between the other nine. Look at the first and last side of each petal.
  await expect
    .poll(() =>
      page.locator(".petal-body").evaluateAll((paths) =>
        paths.every((path, i) => {
          const shape = path as SVGPathElement;
          const direction = -Math.PI / 2 + ((i + 1) * Math.PI) / 5;
          const length = shape.getTotalLength();
          for (let n = 0; n <= 60; n++) {
            const { x, y } = shape.getPointAtLength((length * n) / 60);
            const d = Math.atan2(y - 200, x - 200) - direction;
            if (Math.cos(d) < Math.cos(Math.PI / 10)) return false;
          }
          return true;
        }),
      ),
    )
    .toBe(true);
});

test("months stay readable after a year, including a direct link to an earlier one", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await withNumbers(page);
  const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}`);
  await page.route(/\/api\/me\/statistics(\?|$)/, (route) => {
    const data = numbers(new URL(route.request().url()).searchParams.get("period") ?? "");
    data.periods = [...months].reverse().concat("2027", "2026-12", "2026");
    for (const c of data.chapters) {
      c.months = months.map((id, i) => ({ id, right: i, asked: 11, mine: i, compared: 11, all: 0.6 }));
    }
    return route.fulfill({ json: data });
  });
  await page.goto("/stats?period=2026-12");
  const picker = page.getByRole("combobox", { name: "Месец или година" });
  await expect(picker).toHaveValue("2026-12");
  await picker.selectOption("2027");
  await expect(page).toHaveURL(/period=2027$/);
  await expect(page.locator(".statistics")).toHaveAttribute("aria-busy", "false");
  const items = page.locator(".stat-cols > li");
  await expect(items).toHaveCount(12);
  await expect(items.first().locator("i")).toHaveCount(0);
  await expect(items.last()).toContainText("100%");
  expect(await items.evaluateAll((list) => new Set(list.map((el) => el.getBoundingClientRect().top)).size)).toBe(2);
  expect(await cutOrOverlapping(page)).toEqual([]);
  await page.getByRole("button", { name: "От началото" }).click();
  await expect(picker).toHaveValue("");
  await expect(page).toHaveURL(/\/stats$/);
});

test("the first cards line up and every gap, including the animal's, is the same in two and three columns", async ({
  page,
}) => {
  await withNumbers(page);
  await page.goto("/stats");
  await expect(page.locator(".stat-animal")).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, n] of [
    [1024, 2],
    [1440, 3],
  ] as const) {
    await page.setViewportSize({ width, height: 920 });
    const stacks = page.locator(".stat-stack");
    await expect(stacks).toHaveCount(n);
    const edges = await page.locator(".bar, .stat-hero, .stat-deck").evaluateAll((boxes) =>
      boxes.map((box) => {
        const { left, right } = box.getBoundingClientRect();
        return [left, right];
      }),
    );
    expect(edges).toEqual([edges[0], edges[0], edges[0]]);
    const offsets = await stacks.evaluateAll((columns) =>
      columns.flatMap((column) => {
        const gap = Number.parseFloat(getComputedStyle(column).rowGap);
        let next = column.getBoundingClientRect().top;
        return Array.from(column.children, (card) => {
          const { top, bottom } = card.getBoundingClientRect();
          const offset = top - next;
          next = bottom + gap;
          return offset;
        });
      }),
    );
    expect(offsets.filter((d) => Math.abs(d) > 1)).toEqual([]);
    // The full-size share button in some headers shouldn't push the title down relative to its neighbours.
    const titles = await page
      .locator(".stat > .stat-head + .tell")
      .evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().top - (el.parentElement?.getBoundingClientRect().top ?? 0)),
      );
    expect(titles.length).toBeGreaterThan(1);
    expect(Math.max(...titles) - Math.min(...titles)).toBeLessThanOrEqual(1);
  }
});

test("enlarged statistics still fit their cards without leaving a full stop on a line by itself", async ({ page }) => {
  await withNumbers(page);
  // This name has no syllable breaks and used to push the share button across the rose.
  expect((await page.request.patch("/api/me", { data: { name: own("А123456789012345678901234") } })).ok()).toBe(true);
  const data = numbers();
  for (const chapter of data.chapters) {
    const first = chapter.months[0];
    if (first) Object.assign(first, { id: "2026-09", right: 19 });
  }
  const clues = data.kinds.find((k) => k.id === "clues");
  if (clues) clues.right = 99;
  await page.route(/\/statistics$/, (route) => route.fulfill({ json: data }));
  await page.goto("/stats");
  await page.getByRole("tab", { name: "Вид" }).click();
  const titles = page.locator(".stat .tell:visible");
  for (const phrase of ["септември 2026", "между 22 и 24", "„Подсказки“"])
    await expect(titles.filter({ hasText: phrase })).toBeVisible();
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = "200%";
    await document.fonts.ready;
  });
  for (const width of [320, 900, 1200, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    // The font can be ready before prefs.measure has seen the new rem. Wait for the matching layout
    // in both directions. The phone already has zero stacks before that first resize.
    await expect(page.locator("html.tight")).toHaveCount(width === 320 ? 1 : 0);
    await expect(page.locator(".stat-stack")).toHaveCount(width < 900 ? 0 : width < 1200 ? 2 : 3);
    // At 900px the page can fit two columns of cards while half the header is already too narrow
    // for the player's name, the share button and the three figures beside the rose.
    const clipped = await page
      .locator(".stat-top, .stat-who, .stat-hero .stat-figures li")
      .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className));
    expect(clipped, `header at ${width}px`).toEqual([]);
    const broken = await titles.evaluateAll((els) =>
      els
        .filter((el) => {
          if (el.scrollWidth > el.clientWidth + 2) return true;
          if (el.lastChild?.textContent !== ".") return false;
          const stop = document.createRange();
          stop.selectNodeContents(el.lastChild);
          return stop.getBoundingClientRect().left < el.getBoundingClientRect().left + 1;
        })
        .map((el) => el.textContent),
    );
    expect(broken, String(width)).toEqual([]);
    // At 200% a desktop column can be as narrow as the phone. „Вид“ used to leave its switch,
    // and a label and percentage could take the whole row, leaving zero width for the bar.
    const overflow = await page
      .locator(".stat .segmented")
      .evaluateAll((groups) =>
        groups.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.getAttribute("aria-label")),
      );
    expect(overflow, String(width)).toEqual([]);
    const bars = await page.locator(".named .stat-bar:visible").evaluateAll((all) => all.map((bar) => bar.clientWidth));
    expect(bars.length).toBeGreaterThan(0);
    expect(Math.min(...bars), String(width)).toBeGreaterThanOrEqual(60);
  }
});

test("switching topics keeps the tabs in place when the sentence above loses a line", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const tabs = page.getByRole("tablist", { name: "Подреди темите" });
  for (const width of [375, 900, 1200]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator(".stat-stack")).toHaveCount(width < 900 ? 0 : width < 1200 ? 2 : 3);
    await tabs.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const before = await tabBoxes(tabs);
    for (const name of ["Спрямо всички", "Верни отговори"]) {
      await tabs.getByRole("tab", { name }).click();
      expect(await tabBoxes(tabs), `${name}, ${width}px`).toEqual(before);
    }
  }
});

test("opening a fact keeps its question under the pointer in two and three columns", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const summary = page.locator(".stat-rare summary").first();
  const position = () =>
    summary.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return [Math.round(b.left), Math.round(b.top + scrollY)];
    });
  for (const [width, n] of [
    [1440, 3],
    [1024, 2],
  ] as const) {
    await page.setViewportSize({ width, height: 920 });
    await expect(page.locator(".stat-stack")).toHaveCount(n);
    await page.evaluate(() => document.fonts.ready);
    await summary.scrollIntoViewIfNeeded();
    const start = await position();
    await summary.click();
    await expect(page.locator(".stat-rare-fact").first()).toBeVisible();
    expect(await position()).toEqual(start);
    await summary.click();
    expect(await position()).toEqual(start);
  }
});

test("a period: in the address, beside the one before it, and never under another's numbers", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const tab = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(tab("Декември 2026")).toHaveCount(1);
  // On its way: the numbers before stand back and say so; the tab keeps the focus as they come.
  let come = () => {};
  const held = new Promise<void>((done) => {
    come = done;
  });
  await page.route(/statistics\?period=2027-06$/, async (route) => {
    await held;
    await route.fulfill({ json: numbers("2027-06") });
  });
  await tab("Юни").click();
  await expect(tab("Юни")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".statistics")).toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".stat-who")).toHaveAttribute("inert", "");
  await expect(page.locator(".stat-rose")).toHaveAttribute("inert", "");
  await expect(page.locator(".stat-news")).toHaveText("Зареждане…");
  await tab("Юни").focus();
  come();
  await expect(page.locator(".statistics")).toHaveAttribute("aria-busy", "false");
  await expect(tab("Юни")).toBeFocused();
  await expect(page.locator(".stat-standing")).toContainText("+5 пункта спрямо май. Най-много напредва музиката.");
  await expect(page).toHaveURL(/\/stats\?period=2027-06$/);
  // Away and back, it's still June.
  await page.locator(".stat-rare summary").first().click();
  await page.getByRole("link", { name: "Виж го в Алманаха" }).first().click();
  await expect(page).toHaveURL(/\/almanac\//);
  await page.goBack();
  await expect(tab("Юни")).toHaveAttribute("aria-pressed", "true");
  // One that can't be had: said, and June stays chosen.
  await page.route(/statistics\?period=2026$/, (route) => route.abort());
  await tab("2026").click();
  await expect(page.locator(".stat-news")).not.toBeEmpty();
  await expect(page.locator(".stat-news")).not.toHaveText("Зареждане…");
  await expect(tab("Юни")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/period=2027-06$/);
});

test("leaving while a period loads never renames the next screen", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  let release = () => {};
  const held = new Promise<void>((ready) => {
    release = ready;
  });
  await page.route(/statistics\?period=2027-06$/, async (route) => {
    await held;
    await route.abort();
  });
  await page.getByRole("button", { name: "Юни", exact: true }).click();
  await expect(page.locator(".statistics")).toHaveAttribute("aria-busy", "true");
  await page.locator(".stat-top .back").click();
  await expect(page).toHaveURL(/\/me$/);
  const lost = page.waitForEvent("requestfailed", (request) => request.url().endsWith("period=2027-06"));
  release();
  await lost;
  await expect(page.getByRole("link", { name: /Статистики/ })).toBeVisible();
  await expect(page).toHaveURL(/\/me$/);
});

test("a month that's over promises nothing", async ({ page }) => {
  await withNumbers(page);
  const few = numbers("2026-11");
  await page.route(/\/api\/me\/statistics\?period=2026-11$/, (route) =>
    route.fulfill({
      json: {
        ...few,
        from: "2026-11-12",
        to: "2026-11-30",
        issues: 2,
        asked: 20,
        right: 12,
        animal: undefined,
        until: 5,
        chapters: few.chapters.map((c) => ({ ...c, asked: 2, right: 1, compared: 0 })),
      },
    }),
  );
  await page.goto("/stats?period=2026-11");
  await expect(page.getByText("Всяко листенце се отваря след 3 отговора по темата.")).toBeVisible();
  await expect(page.getByText(/още \d+ бро/)).toHaveCount(0);
  await expect(page.locator(".stat-animal")).toHaveCount(0);
});

test("Forward cannot put an earlier period's numbers over the month now chosen", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const petal = page.getByRole("button", { name: /^История:/ }).first();
  const topic = page.getByRole("dialog", { name: "История" });
  await petal.press("Enter");
  await expect(topic).toBeVisible();
  await page.goBack();
  await expect(petal).toBeFocused();
  const june = page.getByRole("button", { name: "Юни", exact: true });
  await june.click();
  await expect(page.locator(".statistics")).toHaveAttribute("aria-busy", "false");
  await page.goForward();
  await expect(page).toHaveURL(/\/stats\?period=2027-06$/);
  await expect(june).toHaveAttribute("aria-pressed", "true");
  await expect(topic).toHaveCount(0);
  await petal.press("Enter");
  await expect(topic).toBeVisible();
});

test("Back from a topic stays on statistics, and a link out leaves no extra step", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const petal = page.getByRole("button", { name: /^История:/ }).first();
  await petal.press("Enter");
  const topic = page.getByRole("dialog", { name: "История" });
  await expect(topic).toBeVisible();
  await page.goBack();
  await expect(petal).toBeFocused();
  await expect(topic).toHaveCount(0);
  await petal.press("Enter");
  await topic.getByRole("link", { name: "Отвори в Алманаха" }).click();
  await expect(page).toHaveURL(/\/almanac\/history$/);
  await page.goBack();
  await expect(petal).toBeVisible();
  await expect(topic).toHaveCount(0);
  expect(await page.evaluate(() => history.state.i)).toBe(0);
});

test("a petal opens its topic, by keyboard too, and a chart is read with the arrows", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const petal = page.getByRole("button", { name: /^История: 131 от 149, 88%, средно за всички 60%$/ }).first();
  await petal.focus();
  await page.keyboard.press("Enter");
  const topic = page.getByRole("dialog", { name: "История" });
  await expect(topic).toContainText("131 верни от 149 въпроса в броя на деня");
  await expect(topic).toContainText("Европа");
  await expect(topic.getByRole("link", { name: "Играй по темата" })).toHaveAttribute("href", "/play/history");
  await page.keyboard.press("Escape");
  await expect(topic).toHaveCount(0);
  const days = page.getByRole("slider", { name: "Точките в последните 30 броя" });
  await expect(days).toHaveAttribute("aria-valuetext", /^Брой 199, /);
  await days.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(days).toHaveAttribute("aria-valuetext", /^Брой 198, /);
  await expect(page.locator(".stat-read").first()).toContainText("Брой 198");
  await expect(page.locator(".stat-read").first()).toContainText("7 от 10 верни");
  const calendar = page.getByRole("slider", { name: "Ден по ден" });
  await expect(calendar).toHaveAttribute("aria-valuetext", /^Брой 199, 29 май/);
  await calendar.focus();
  await page.keyboard.press("ArrowUp");
  await expect(calendar).toHaveAttribute("aria-valuetext", /^Брой 192, 22 май/);
  await page.keyboard.press("End");
  await expect(calendar).toHaveAttribute("aria-valuetext", "22 юни: без изигран брой");
  const prev = page.getByRole("button", { name: "Предишен ден" });
  const next = page.getByRole("button", { name: "Следващ ден" });
  await expect(next).toBeDisabled();
  await prev.click();
  await expect(calendar.locator(".at")).toHaveAttribute("data-day", "2027-06-21");
  await expect(page.locator(".stat-date")).toContainText("21 юни");
  await next.click();
  await expect(calendar.locator(".at")).toHaveAttribute("data-day", "2027-06-22");
});

test("duel counts keep their columns and a rare draw only its share of the bar", async ({ page }) => {
  await withNumbers(page);
  const data = numbers();
  Object.assign(data.duels, { won: 1635, drawn: 21, lost: 22 });
  const rival = data.duels.rivals[0];
  if (!rival) throw new Error("no rival");
  Object.assign(rival, { won: 792, drawn: 1, lost: 0 });
  await page.route(/\/statistics$/, (route) => route.fulfill({ json: data }));
  await page.goto("/stats");
  const total = page.locator(".stat-duel-total");
  await expect(total).toContainText("1678 дуела");
  await expect(total.locator(".stat-outcomes b")).toHaveText(["1635", "21", "22"]);
  const row = page.locator(".stat-rivals li").first();
  await expect(row.locator(".stat-outcomes b")).toHaveText(["792", "1", "0"]);
  await expect(row.getByRole("link")).toHaveAccessibleName(/792 победи, 1 равенство и 0 загуби/);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const fraction = await total.locator(".stat-score").evaluate((bar) => {
      const part = bar.querySelector(".drawn");
      if (!part) throw new Error("no draws");
      return part.getBoundingClientRect().width / bar.getBoundingClientRect().width;
    });
    expect(fraction).toBeCloseTo(21 / 1678, 3);
    const fits = await total
      .locator(".stat-outcomes b")
      .evaluateAll((cells) =>
        cells.every(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.clientHeight <= Number.parseFloat(getComputedStyle(el).lineHeight) + 1,
        ),
      );
    expect(fits).toBe(true);
    await expect(row.locator(".stat-score i")).toHaveCount(2);
  }
});

test("the system palette keeps the comparison keys the colour of the marks they explain", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ forcedColors: "active", colorScheme, reducedMotion: "reduce" });
    const rose = await page
      .locator(".petal-all:not(.under)")
      .first()
      .evaluate((el) => getComputedStyle(el).stroke);
    const bar = await page
      .locator(".stat-days em")
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect(page.locator(".stat-hero .stat-key")).toHaveCSS("background-color", rose);
    await expect(page.locator(".stat:has(.stat-days) .stat-key.across")).toHaveCSS("background-color", bar);
  }
});

test("one month numbers the days and moves between the last day and a missed one", async ({ page }) => {
  await withNumbers(page);
  const data = numbers("2027-05");
  data.from = "2027-05-01";
  data.to = "2027-05-31";
  data.days = data.days.filter((d) => d.day >= data.from);
  data.issues = data.days.length;
  data.possible = 31;
  await page.route(/statistics\?period=2027-05$/, (r) => r.fulfill({ json: data }));
  await page.goto("/stats?period=2027-05");
  const calendar = page.getByRole("slider", { name: "Ден по ден" });
  await expect(calendar.locator(".at")).toHaveText("29");
  await calendar.locator('[data-day="2027-05-31"]').click();
  await expect(calendar).toHaveAttribute("aria-valuetext", "31 май: без изигран брой");
  await calendar.locator('[data-day="2027-05-01"]').click();
  await expect(page.getByRole("button", { name: "Предишен ден" })).toBeDisabled();
  await expect(page.locator(".stat-date")).toContainText("7 от 10 верни");
});

test("a picture to share: chosen, seen, and saved; the name on it only when asked for", async ({ page }) => {
  await withNumbers(page, true);
  await page.goto("/stats");
  const asked: string[] = [];
  page.on("request", (r) => r.url().includes("/statistics/card") && asked.push(new URL(r.url()).search));
  // A transfer can succeed yet leave a PNG that won't decode. Retrying must fetch new bytes.
  await page.route(/statistics\/card\?kind=days/, (r) => r.fulfill({ contentType: "image/png", body: "broken" }), {
    times: 1,
  });
  await page.getByRole("button", { name: "Сподели: Календар" }).click();
  const box = page.getByRole("dialog", { name: "Сподели" });
  await expect(box.getByText("Картинката не се зареди.")).toBeVisible();
  await expect(box.getByRole("link", { name: "Свали картинката" })).toHaveCount(0);
  await box.getByRole("button", { name: "Опитай пак" }).click();
  // The server's own picture, of the issue just played.
  await expect(box.getByRole("img", { name: "Картинка: Календар" })).toBeVisible();
  expect(asked).toHaveLength(2);
  await box.getByRole("tab", { name: "Стори" }).click();
  await expect.poll(() => box.locator("canvas").evaluate((c) => (c as HTMLCanvasElement).height)).toBe(1920);
  const thumb = box.locator("canvas");
  const before = await thumb.evaluate((c) => c.clientWidth);
  const zoom = box.getByRole("button", { name: "Увеличи картинката" });
  await zoom.focus();
  await zoom.press("Enter");
  const large = page.locator(".stat-full canvas");
  await expect(large).toBeVisible();
  expect(await large.evaluate((c) => c.clientWidth)).toBeGreaterThan(before);
  await page.keyboard.press("Escape");
  await expect(thumb).toBeVisible();
  await expect(zoom).toBeFocused();
  await zoom.press("Enter");
  await expect(large).toBeVisible();
  await page.goBack();
  await expect(zoom).toBeFocused();
  await expect(thumb).toBeVisible();
  await expect(box.getByRole("tab", { name: "Стори" })).toHaveAttribute("aria-selected", "true");
  await thumb.click();
  await large.click();
  await expect(thumb).toBeVisible();
  expect(asked).toHaveLength(3);
  expect(asked.some((q) => q.includes("name"))).toBe(false);
  // An unsupported letter should never leave the player expecting a signature on an anonymous picture.
  await page.route(/statistics\/card\?.*name=1/, async (r) => {
    const response = await r.fetch();
    await r.fulfill({ response, headers: { ...response.headers(), "X-Almanac-Name": "omitted" } });
  });
  await box.getByRole("switch", { name: "Име и аватар" }).click();
  await expect.poll(() => asked.at(-1)).toBe("?kind=days&period=&story=1&name=1");
  await expect(box.getByText(/Не можем да изпишем цялото ти име/)).toBeVisible();
  // One it has no numbers for is said, with the way to ask again.
  await page.route(/statistics\/card\?kind=animal/, (r) => r.fulfill({ status: 503, json: {} }));
  await box.getByRole("button", { name: "Животно" }).click();
  await expect(box.getByRole("button", { name: "Опитай пак" })).toBeVisible();
});

test("turning the name off retires the named picture immediately and saves precisely the preview", async ({ page }) => {
  await withNumbers(page, true);
  await page.goto("/stats");
  const cards = /\/statistics\/card\?/;
  const requests: string[] = [];
  let release = () => {};
  const delayed = new Promise<void>((ready) => {
    release = ready;
  });
  await page.route(cards, async (route) => {
    const url = route.request().url();
    requests.push(url);
    if (url.endsWith("story=1")) await delayed;
    await route.continue();
  });
  await page.getByRole("button", { name: "Сподели: Календар" }).click();
  const dialog = page.getByRole("dialog");
  const named = dialog.getByRole("switch", { name: "Име и аватар" });
  const save = dialog.getByRole("link", { name: "Свали картинката" });
  await expect(save).toBeVisible();
  await named.click();
  await expect(save).toBeVisible();
  await dialog.getByRole("tab", { name: "Стори" }).click();
  await expect(dialog.locator('canvas[height="1920"]')).toBeVisible();
  const picture = page.waitForResponse((response) => response.url().endsWith("story=1"));
  // Same event loop turn: even a very short overlap could share the player's name.
  const enabled = await named.evaluate((button) => {
    (button as HTMLButtonElement).click();
    return !!button.closest("dialog")?.querySelector("canvas, .share-ways a, .share-ways button:enabled");
  });
  release();
  expect(enabled).toBe(false);
  const png = await (await picture).body();
  await expect(save).toBeVisible();
  const downloading = page.waitForEvent("download");
  await save.click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe("almanah-days-story.png");
  expect((await readFile(await file.path())).equals(png)).toBe(true);
  expect(requests).toHaveLength(4);
  // Only a File goes to the device. Exercise both cancelling and sharing without invoking a real share sheet.
  await page.evaluate(() => {
    let calls = 0;
    Object.defineProperties(navigator, {
      canShare: { value: () => true, configurable: true },
      share: {
        configurable: true,
        value: async (data: ShareData) => {
          const file = data.files?.[0];
          document.documentElement.dataset.shared = JSON.stringify([
            ++calls,
            Object.keys(data),
            data.files?.length,
            file?.name,
            file?.type,
          ]);
          if (calls === 1) throw new DOMException("cancelled", "AbortError");
        },
      },
    });
  });
  await dialog.getByRole("tab", { name: "Квадрат" }).click();
  const send = dialog.getByRole("button", { name: "Сподели картинката" });
  await expect(save).toBeVisible();
  for (const n of [1, 2]) {
    await send.click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-shared",
      JSON.stringify([n, ["files"], 1, "almanah-days.png", "image/png"]),
    );
  }
  await expect(dialog).toHaveCount(0);
  expect(requests).toHaveLength(4);
});

test("an animal worn from here is the player's avatar", async ({ page }) => {
  await withNumbers(page);
  await page.goto("/stats");
  const wear = page.getByRole("button", { name: "Избери за аватар" });
  await page.route("**/api/me/look", (route) => route.abort());
  await wear.click();
  await expect(page.locator(".stat-wear-said")).not.toBeEmpty();
  await page.unroute("**/api/me/look");
  await wear.click();
  await expect(page.getByText("Вече е твоят аватар.")).toBeVisible();
  await expect(page.locator(".stat-me .avatar")).toHaveClass(/\bsh-owl\b/);
  await expect(wear).toHaveCount(0);
  await expect(page.locator(".stat-wear-said")).toBeFocused();
});

for (const width of [320, 390, 768, 1280])
  test(`a year of numbers at ${width}px: nothing past its place, and accessible`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await withNumbers(page);
    await page.goto("/stats");
    await expect(page.locator(".stat-foot")).toBeAttached();
    const past = () =>
      page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push("the page scrolls sideways");
        for (const card of document.querySelectorAll(".stat, .stat-topic .sheet-panel, .stat-share .sheet-panel")) {
          const box = card.getBoundingClientRect();
          for (const el of card.querySelectorAll("*:not(.sr, .stat-tab, .stat-tabs, .stat-tabs *)")) {
            const r = el.getBoundingClientRect();
            if (r.width > 1 && (r.right > box.right + 1 || r.left < box.left - 1))
              out.push(`${card.className} > ${el.getAttribute("class") ?? el.tagName}`);
          }
        }
        return out;
      });
    const axe = async () =>
      (await new AxeBuilder({ page }).analyze()).violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
      );
    expect(await past()).toEqual([]);
    expect(await cutOrOverlapping(page)).toEqual([]);
    expect(await axe()).toEqual([]);
    await page.locator(".petal").nth(2).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await past()).toEqual([]);
    expect(await axe()).toEqual([]);
    // At twice the text on a phone (a big screen's columns go by the browser's own size: layout.spec).
    if (width > 400) return;
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await page.setViewportSize({ width: width + 1, height: 800 });
    await expect(page.locator("html.tight")).toBeAttached();
    expect(await past()).toEqual([]);
  });
