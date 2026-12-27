import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { dayAs, knows, own, ranked, readText } from "./play.ts";
import { expect, test } from "./test.ts";

/** Every live question with a fact in the sample bank (in one chapter's file, `chapter`). */
function sampleFacts(chapter = ""): string[] {
  const dir = resolve(import.meta.dirname, "..", "bank/sample/questions");
  return readdirSync(dir)
    .filter((f) => !chapter || f === `${chapter}.json`)
    .flatMap((f) =>
      (JSON.parse(readFileSync(resolve(dir, f), "utf8")) as { id: string; fact?: string; retired?: boolean }[])
        .filter((q) => q.fact && !q.retired)
        .map((q) => q.id),
    );
}

test("the cover switches between small and full illustrations as the tiles resize", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const cover = page.locator(".issue-toc");
  await expect(cover.locator(".pic-small:visible")).toHaveCount(10);
  await expect(cover.locator(".pic-full:visible")).toHaveCount(0);
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(cover.locator(".pic-small:visible")).toHaveCount(0);
  await expect(cover.locator(".pic-full:visible")).toHaveCount(10);
});

test("the cover, folded corner and visible sheet edges follow the order of the ten topics", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".issue-toc .glyph")).toHaveCount(10);
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    const { topics, sheets, corner } = await page.locator(".issue").evaluate((issue) => {
      const colour = (el: Element) => getComputedStyle(el).getPropertyValue("--tv").trim();
      const layers = [...issue.querySelectorAll(".issue-leaf, .stack-leaf")];
      layers.sort((a, b) => a.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom);
      const fold = issue.querySelector(".leaf-next");
      return {
        topics: [...issue.querySelectorAll(".issue-toc .glyph")].map(colour),
        sheets: layers.map(colour),
        corner: fold && colour(fold),
      };
    });
    expect(new Set(topics).size).toBe(10);
    expect(sheets).toEqual(topics);
    expect(corner).toBe(topics[1]);
  }
});

test("the topics button clears the navigation on a short phone, even on a national day", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.request.post("/api/guest", { data: {} });
  let players = 0;
  await dayAs(page, (day) => {
    day.day = "2026-09-28"; // The longest month and weekday, paired with a long national day.
    day.national = "Рожденият ден на Левски";
    day.issue = 1234;
    (day.board as { players: number }).players = players;
  });
  const contents = page.getByRole("button", { name: "Темите в броя" });
  // The cover starts showing the count at 100 players. Never depend on how many other tests have played.
  for (const n of [0, 100, 34_657]) {
    players = n;
    await page.goto("/");
    await expect(contents).toBeVisible();
    for (const [width, height, size] of [
      [320, 568, 100],
      [375, 667, 200],
      [320, 568, 200],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(async (percent) => {
        document.documentElement.style.fontSize = `${percent}%`;
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }, size);
      await expect(page.locator("html.tight")).toHaveCount(size === 200 ? 1 : 0);
      const top = await page.locator(".places-foot").evaluate((el) => el.getBoundingClientRect().top);
      const bottom = await contents.evaluate((el) => el.getBoundingClientRect().bottom);
      expect(bottom, `${width} × ${height} at ${size}%, ${n} players`).toBeLessThanOrEqual(top);
    }
  }
  await contents.click();
  await expect(page.locator(".contents-list .contents-row")).toHaveCount(10);
  await expect(contents).toHaveAttribute("aria-expanded", "true");
});

test("the cover's longest month and every chapter's name fit a narrow desktop at twice the text size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 768 });
  await dayAs(page, (day) => {
    day.day = "2026-09-28";
  });
  const enlarge = async () => {
    await page.evaluate(async () => {
      document.documentElement.style.fontSize = "200%";
      await document.fonts.ready;
    });
    await expect(page.locator("html")).toHaveCSS("font-size", "32px");
  };
  await page.goto("/");
  const month = page.locator(".issue-month");
  await expect(month).toHaveText("септември");
  await enlarge();
  const day = await page.locator(".issue-day").boundingBox();
  const box = await month.boundingBox();
  if (!day || !box) throw new Error("Missing date");
  expect(box.x).toBeGreaterThanOrEqual(day.x + day.width);
  expect(await month.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  await page.goto("/almanac");
  const names = page.locator(".card-name");
  await expect(names).toHaveCount(10);
  await enlarge();
  const clipped = await names.evaluateAll((all) =>
    all.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
  );
  expect(clipped).toEqual([]);
});

test("a new player's ten chapters fit above the navigation on a tall phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/almanac");
  const cards = page.locator(".chapter-card");
  await expect(cards).toHaveCount(10);
  await expect(cards.locator(".sticker:visible")).toHaveCount(10);
  await expect(cards.locator(".sticker[aria-hidden=true] > g[stroke=white]")).toHaveCount(10);
  await expect(cards.locator(".card-ink, .card-rank")).toHaveCount(0);
  await expect(cards.first()).toHaveAccessibleName("Обща култура");
  await page.evaluate(() => document.fonts.ready);
  const last = await cards.last().boundingBox();
  const nav = await page.locator(".places-foot").boundingBox();
  if (!last || !nav) throw new Error("Missing chapter or navigation");
  expect(nav.y - (last.y + last.height)).toBeGreaterThanOrEqual(8);
});

test("a tall phone shows all ten empty chapters below a player's two-line name", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.request.post("/api/guest", { data: {} });
  const saved = await page.request.patch("/api/me", { data: { name: own("Сребриста лисица") } });
  expect(saved.ok()).toBe(true);
  await page.goto("/almanac");
  await expect(page.locator(".book-head h1")).toHaveText(/лисица/);
  await page.evaluate(() => document.fonts.ready);
  const nav = await page.locator(".places-foot").boundingBox();
  const last = await page.locator(".chapter-card").last().boundingBox();
  if (!nav || !last) throw new Error("Missing chapter or navigation");
  expect(nav.y - last.y - last.height).toBeGreaterThanOrEqual(8);
});

test("the book's contents: a chapter a row with its ink, and no count of it all", async ({ page }) => {
  // Every fact of the sample's „Кино и телевизия“ in ink, and one of „История“ in pencil.
  await page.goto("/");
  await knows(page, ["mov-300", "mov-302", "mov-960", "mov-961", "mov-962", "mov-963", "mov-964"], Date.now(), true);
  await knows(page, ["his-002"]);

  await page.goto("/almanac");
  await expect(page.locator(".book")).not.toContainText("факта");
  // Ten chapters, each a chapter's card with its ink, and nothing else to play at the book's head.
  const cards = page.locator(".chapter-card");
  await expect(cards).toHaveCount(10);
  const movies = cards.filter({ hasText: "Кино и телевизия" });
  await expect(movies).toContainText(/7\s*с\sмастило/);
  // While the issue is under way the ink is visible, but no chapter has earned its seal yet.
  await expect(cards.filter({ hasText: "География" })).toHaveText("География");
  await expect(cards.locator(".card-rank")).toHaveCount(0);
  await expect(page.locator(".book-head a")).toHaveCount(0);
  // The chapters in their numbers' order, whatever their ink: a book's contents.
  await expect(cards.first()).toContainText("Обща култура");
  await expect(cards.nth(4)).toContainText("Кино и телевизия");
  await movies.click();
  await expect(page).toHaveURL(/\/almanac\/movies$/);
  await expect(page.getByRole("heading", { level: 1, name: "Кино и телевизия" })).toBeVisible();
  await expect(page.locator(".entry")).toHaveCount(7);
  // Its game, a tap away.
  await expect(page.getByRole("link", { name: "Играй 10 въпроса" })).toHaveAttribute("href", "/play/movies");
});

test("the progress above the chapter game says where the next seal comes from", async ({ page }) => {
  await page.goto("/");
  await knows(page, sampleFacts("geography").slice(0, 4), Date.now(), true);
  await ranked(page, 1, { geography: 4 });
  await page.goto("/almanac/geography");
  const stand = page.locator(".chapter-stand");
  await expect(stand.locator(".standing-next")).toHaveText("още 1 до „Страница“");
  await expect(stand.locator(".chapter-next")).toHaveText("Само броят на деня носи печати.");
  await expect(page.locator(".chapter-play a")).toHaveAttribute("href", "/play/geography");
});

test("a chapter says nothing of its ink until its numbers have come", async ({ page }) => {
  // A fact in ink in „Кино и телевизия“; the chapter's numbers held back a moment, as on a slow line.
  await page.goto("/");
  await knows(page, ["mov-300"], Date.now(), true);
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(/\/api\/almanac\?/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/almanac/movies");
  await expect(page.getByRole("heading", { level: 1, name: "Кино и телевизия" })).toBeVisible();
  // Not „no ink yet“ while they're on their way: nothing.
  await expect(page.locator(".chapter-stand")).toHaveCount(0);
  release();
  await expect(page.locator(".chapter-ink")).toContainText(/1\s*с\sмастило/);
});

test("a chapter comes a page at a time, by its numbers", async ({ page }) => {
  // No chapter of the sample has more than a page of facts: the server's pages (play.AlmanacOf, its own tests) are
  // stood in for here, 95 facts of „География“, thirty to a page.
  const found = 95;
  await page.route(/\/api\/almanac\?/, async (route) => {
    const q = new URL(route.request().url()).searchParams;
    const at = Math.min(Number(q.get("page") ?? 0), Math.ceil(found / 30) - 1);
    const n = Math.max(0, Math.min(30, found - at * 30));
    const facts = Array.from({ length: Number(q.get("page") ?? 0) > at ? 0 : n }, (_, i) => ({
      id: `geo-${at * 30 + i}`,
      chapter: "geography",
      question: `Въпрос ${at * 30 + i + 1}`,
      answer: `Отговор ${at * 30 + i + 1}`,
      fact: "Факт.",
      at: Date.now() - (at * 30 + i) * 60_000,
      kind: "day",
      issue: 3,
    }));
    await route.fulfill({ json: { facts, found, ink: { geography: 0 } } });
  });
  await page.goto("/");
  await knows(page, ["geo-961"]); // a player, with a fact
  await page.goto("/almanac/geography");
  const entries = page.locator(".entry");
  await expect(entries).toHaveCount(30);
  await expect(page.locator(".chapter-facts .sect-note")).toHaveText(`${found} факта, най-новите първи`);
  await page.locator(".pages").getByRole("link", { name: "По-стари" }).click();
  await expect(page).toHaveURL(/\/almanac\/geography\?page=2$/);
  await expect(page.locator(".pages-at")).toHaveText("Страница 2\u00a0от\u00a04");
  // The page in the address: a reload opens it again.
  await page.reload();
  await expect(page.locator(".pages-at")).toHaveText("Страница 2\u00a0от\u00a04");
  await expect(entries).toHaveCount(30);
  // A page is an entry of the history: back is the page before, still in the chapter.
  await page.goBack();
  await expect(page).toHaveURL(/\/almanac\/geography$/);
  await expect(page.locator(".pages-at")).toHaveText("Страница 1\u00a0от\u00a04");
  await expect(page.locator(".pages").getByRole("button", { name: "По-нови" })).toBeDisabled();
  await page.goForward();
  await expect(page.locator(".pages-at")).toHaveText("Страница 2\u00a0от\u00a04");
  // A page past the last is the last.
  await page.goto("/almanac/geography?page=99");
  await expect(page.locator(".pages-at")).toHaveText("Страница 4\u00a0от\u00a04");
  await expect(page.locator(".pages").getByRole("button", { name: "По-стари" })).toBeDisabled();
  await expect(page).toHaveURL(/\/almanac\/geography\?page=4$/);
  await expect(entries).toHaveCount(5);
});

test("a new search clears stale results and can be retried, refined and cleared", async ({ page }) => {
  const facts = sampleFacts("geography");
  await page.goto("/");
  await knows(page, facts);
  await page.goto("/almanac/geography?page=1.5");
  const field = page.getByRole("searchbox");
  const entries = page.locator(".entry");
  const mark = entries.locator("mark").first();
  await expect(entries).toHaveCount(facts.length);
  await page.route(
    "**/api/almanac?*q=*",
    (route) => route.fulfill({ status: 503, json: { message: "Опитай отново." } }),
    { times: 1 },
  );
  await field.fill("луостр");
  await expect(entries).toHaveCount(0);
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Опитай пак" }).click();
  await expect.poll(() => readText(mark)).toBe("луостр");
  await field.fill("луостро");
  await expect.poll(() => readText(mark)).toBe("луостро");
  await page.getByRole("button", { name: "Изчисти търсенето" }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(entries).toHaveCount(facts.length);
  await expect(mark).toHaveCount(0);
  await expect(page).toHaveURL(/\/almanac\/geography$/);
});

test("Enter finds the first fact at once and a delayed match never takes focus from a new search", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto("/");
  await knows(page, sampleFacts("geography"));
  await page.clock.install();
  await page.goto("/almanac/geography");
  const field = page.getByRole("searchbox");
  const first = page.locator(".entry").first();
  await expect(field).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.clock.pauseAt(Date.now() + 1000);

  const words: string[] = [];
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/almanac?*q=*", async (route) => {
    const word = new URL(route.request().url()).searchParams.get("q") ?? "";
    words.push(word);
    if (word === "Дуна") await held;
    await route.continue();
  });
  await field.fill("Дунав");
  await field.press("Enter"); // before the delay for typing expires
  await expect(first).toBeFocused();
  const bottom = await first.evaluate((e) => e.getBoundingClientRect().bottom);
  expect(bottom).toBeLessThanOrEqual(await page.locator(".places-foot").evaluate((e) => e.getBoundingClientRect().top));
  await field.press("Enter"); // results already in
  await page.clock.runFor(400);
  await expect(first).toBeFocused();
  expect(words).toEqual(["Дунав"]);

  await field.fill("Дуна");
  await field.press("Enter");
  await expect.poll(() => words.at(-1)).toBe("Дуна");
  await field.fill("луостр");
  release();
  await page.clock.runFor(400);
  await expect.poll(() => readText(first.locator("mark").first())).toBe("луостр");
  await expect(field).toBeFocused();
  expect(words).toEqual(["Дунав", "Дуна", "луостр"]);
});

test("the whole book finds words across chapters and returns to a marked fact and back", async ({ page }) => {
  await page.goto("/");
  await knows(page, [...sampleFacts("geography"), ...sampleFacts("history")]);
  await page.goto("/almanac");
  await page.getByRole("link", { name: "Търси във всички глави" }).click();
  const field = page.getByRole("searchbox", { name: "Търси във всички глави" });
  const hits = page.locator(".entry");
  await expect(field).toBeFocused();
  await expect(hits).toHaveCount(0);
  await field.fill("а");
  await expect(page.locator(".entry.ch-geography").first()).toBeVisible();
  await expect(page.locator(".entry.ch-history").first()).toBeVisible();
  await field.fill("Дунав");
  await expect(hits.first().locator("mark").first()).toHaveText(/дунав/i);
  const here = page.url();
  const id = await hits.first().getAttribute("data-fact");
  await hits.first().locator(".entry-chapter").press("Enter");
  await expect(page.locator(".entry.lit")).toHaveAttribute("data-fact", id ?? "");
  await expect(page.locator(".entry.lit")).toBeFocused();
  // The chapter already marks this fact. Avoid a second ring around it on keyboard entry.
  await expect(page.locator(".entry.lit")).toHaveCSS("outline-style", "none");
  await page.getByRole("link", { name: "Към търсенето" }).click();
  await expect(page).toHaveURL(here);
  await expect(field).toHaveValue("Дунав");
  await hits.first().locator(".entry-chapter").click();
  await expect(page.locator(".entry.lit")).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(here);
  await expect(field).toHaveValue("Дунав");
  await expect(hits.first()).toHaveAttribute("data-fact", id ?? "");
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await expect(page).toHaveURL(/\/almanac\?q=$/);
  await expect(hits).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".chapters")).toBeVisible();
});

test("a chapter finds its facts by their words", async ({ page }) => {
  const facts = sampleFacts("geography"); // more than the ten from which a chapter is searched
  await page.goto("/");
  await knows(page, facts);
  await page.goto("/almanac/geography");
  const entries = page.locator(".entry");
  await expect(entries).toHaveCount(facts.length);
  // Found by a word of its answer, in any case.
  await page.getByRole("searchbox", { name: "Търси във фактите" }).fill("ДУНАВ");
  await expect(page).toHaveURL(/\?q=/);
  await expect(entries.first()).toContainText(/Дунав/i);
  for (const text of await entries.allTextContents()) expect(text).toMatch(/дунав/i);
  // What it found is marked in each entry, whole across a long word's soft hyphens, and nothing else is.
  const marks = page.locator(".entry mark");
  await expect(marks.first()).toBeVisible();
  for (const m of await marks.all()) expect((await readText(m)).toLowerCase()).toBe("дунав");
  for (const e of await entries.all()) await expect(e.locator("mark").first()).toBeVisible();
  // A long word, broken by syllables („по-лу-ост-ров“), is marked in one piece over its soft hyphens.
  await page.getByRole("searchbox", { name: "Търси във фактите" }).fill("луостр");
  await expect(page).toHaveURL(/\?q=%D0%BB/);
  await expect.poll(() => readText(marks.first())).toBe("луостр");
  for (const m of await marks.all()) {
    expect(await readText(m)).toBe("луостр");
    expect(await m.textContent()).toContain("­");
  }
  // No search, no marks.
  await page.getByRole("searchbox", { name: "Търси във фактите" }).fill("");
  await expect(page).toHaveURL(/\/almanac\/geography$/);
  await expect(entries).toHaveCount(facts.length);
  await expect(marks).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Търси във фактите" }).fill("щщщщщ");
  await expect(page.getByText("Нищо не е намерено. Опитай с друга дума.")).toBeVisible();
});

test("a game is of one chapter: every chapter at once and Bulgaria's are no page and no game", async ({ page }) => {
  await page.goto("/");
  await knows(page, ["his-002", "geo-961"]);
  for (const path of ["/almanac/mix", "/almanac/bulgaria", "/play/mix", "/play/bulgaria"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "Няма такава страница" })).toBeVisible();
  }
});

test("a chapter's entries: the latest first, each with its dateline; a statement is its own headword", async ({
  page,
}) => {
  await page.goto("/");
  const day = 24 * 3600_000;
  await knows(page, ["his-002", "geo-961"], Date.now() - 2 * day);
  await knows(page, ["his-960"], Date.now());
  await page.goto("/almanac/history");
  const items = page.locator(".entry");
  await expect(items).toHaveCount(2);
  // The latest first, each dated as it was learned.
  await expect(items.first().locator(".entry-when")).toBeVisible();
  // A true statement is the headword, with no question under it.
  const truth = items.first(); // learned today, the latest
  await expect(truth.locator(".entry-q")).toHaveCount(0);
  await expect
    .poll(() => readText(truth.locator(".entry-word")))
    .toBe("Българската държава на Балканите е основана през 681 г.");
  // An entry reads as it was lived: the dateline, the question, its answer as the headword, then the fact.
  await expect(items.last().locator(".entry-q")).toHaveCount(1); // learned first
  expect(
    await items
      .last()
      .locator(".entry-when, .entry-q, .entry-word, .entry-lines, .entry-fact")
      .evaluateAll((all) => all.map((e) => e.className)),
  ).toEqual(["entry-when", "entry-q", expect.stringMatching(/^entry-(word|lines)$/), "entry-fact"]);
  // Two facts are read at a glance: no search over them.
  await expect(page.getByRole("searchbox", { name: "Търси във фактите" })).toHaveCount(0);
  // An untrue statement says so.
  await page.goto("/almanac/geography");
  await expect
    .poll(() => readText(page.locator(".entry-word", { hasText: "Дунав" })))
    .toBe("Невярно: Дунав се влива в Черно море на българска земя.");
});

test("a chapter opened at facts shows them marked for a moment, and its address is the chapter's own", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/");
  const day = 24 * 3600 * 1000;
  // The day's two, in ink, under a chapter's game played since (grey): they're down the page.
  await knows(page, ["his-002", "his-960"], Date.now() - day, true);
  await knows(
    page,
    sampleFacts("history").filter((id) => id !== "his-002" && id !== "his-960"),
  );
  await page.goto("/almanac/history?fact=his-002&fact=his-960");
  const lit = page.locator(".entry.lit");
  await expect(lit).toHaveCount(2);
  expect(await lit.evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.fact).sort())).toEqual([
    "his-002",
    "his-960",
  ]);
  // The first of them in sight, though it's far down the chapter; the tint is the chapter's colour, fading.
  await expect(lit.first()).toBeInViewport();
  expect(await lit.first().evaluate((e) => getComputedStyle(e, "::after").animationName)).toBe("lit");
  // Read once: the address is the chapter's own, so a reload, or coming back, marks nothing.
  await expect(page).toHaveURL(/\/almanac\/history$/);
  await page.reload();
  await expect(page.locator(".entry").first()).toBeVisible();
  await expect(page.locator(".entry.lit")).toHaveCount(0);
});

test("a picture question's entry shows its picture, credited; a choice of pictures shows its answer's", async ({
  page,
}) => {
  await page.goto("/");
  // A flag over its question (geo-901), a choice of flags (geo-965), and a question without a picture (his-002).
  await knows(page, ["geo-901", "geo-965"]);
  await page.goto("/almanac/geography");
  const entries = page.locator(".entry");
  await expect(entries).toHaveCount(2);
  for (const e of await entries.all()) {
    const pic = e.locator("img.entry-pic");
    await expect(pic).toBeVisible();
    await expect(pic).toHaveAttribute("loading", "lazy");
    await expect(pic).toHaveAttribute("src", /^\/qimg\/[0-9a-f]{16}-600\.webp$/);
    // Drawn, at its own shape, beside the question and headword, in the entry's small text its credit.
    expect(await pic.evaluate((im: HTMLImageElement) => im.complete && im.naturalWidth > 0)).toBe(true);
    await expect(e.locator(".credit")).toContainText("Снимка:");
    const [p, word] = [await pic.boundingBox(), await e.locator(".entry-word").boundingBox()];
    expect(p && word && p.x > word.x).toBe(true);
    // The fact right under the headword, beside a picture taller than both: no hole between them.
    const fact = await e.locator(".entry-fact").boundingBox();
    expect(fact && word && fact.y - (word.y + word.height)).toBeLessThanOrEqual(16);
  }
  await page.goto("/");
  await knows(page, ["his-002"]);
  await page.goto("/almanac/history");
  await expect(page.locator(".entry")).toHaveCount(1);
  await expect(page.locator(".entry img, .entry .credit")).toHaveCount(0);
});

test("Forward cannot reopen the last search's picture while typing a new one", async ({ page }) => {
  await page.goto("/");
  await knows(page, sampleFacts("geography"));
  await page.goto("/almanac/geography");
  const thumb = page.locator(".entry-zoom").first();
  const picture = page.getByRole("dialog");
  await thumb.press("Enter");
  await expect(picture).toBeVisible();
  await page.goBack();
  await expect(thumb).toBeFocused();
  const field = page.getByRole("searchbox");
  await field.fill("луостр");
  await page.goForward();
  await expect(page.locator(".entry mark").first()).toBeVisible();
  await expect(page).toHaveURL(/\/geography\?q=/);
  await expect(field).toBeFocused();
  await expect(picture).toHaveCount(0);
});

test("an entry's picture opens large, whole and credited, its headword the title, and goes again", async ({ page }) => {
  await page.goto("/");
  await knows(page, ["geo-901"]);
  await page.goto("/almanac/geography");
  const word = await readText(page.locator(".entry-word"));
  const thumb = page.getByRole("button", { name: "Увеличи снимката" });
  const sheet = page.locator("dialog.picture-sheet");
  // Opened by the thumbnail: the largest file, drawn whole, wider than the thumbnail; the headword and the credit.
  await thumb.click();
  await expect(sheet).toBeVisible();
  expect(await readText(sheet.getByRole("heading", { level: 2 }))).toBe(word);
  const big = sheet.locator("img.picture-large");
  await expect(big).toHaveAttribute("src", /^\/qimg\/[0-9a-f]{16}\.webp$/);
  await expect.poll(() => big.evaluate((im: HTMLImageElement) => im.complete && im.naturalWidth > 0)).toBe(true);
  await expect(big).toHaveCSS("object-fit", "contain");
  expect((await big.boundingBox())?.width ?? 0).toBeGreaterThan(200);
  await expect(sheet.locator(".credit")).toContainText("Снимка:");
  // Put away by „Затвори“, by Esc, and by a tap beside it.
  await sheet.getByRole("button", { name: "Затвори" }).click();
  await expect(sheet).toHaveCount(0);
  await thumb.click();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await thumb.click();
  await page.mouse.click(5, 5);
  await expect(sheet).toHaveCount(0);
  // Turn a short phone while reading at twice the text size. The picture used to shrink to zero.
  await thumb.click();
  await page.setViewportSize({ width: 568, height: 320 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(big).toBeInViewport({ ratio: 0.98 });
  expect((await big.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  await sheet.getByRole("button", { name: "Затвори" }).click();
  await expect(sheet).toHaveCount(0);
});

test("on a big screen a chapter's entries are one column, the latest first, top to bottom", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/");
  await knows(page, sampleFacts("geography"));
  await page.goto("/almanac/geography");
  const entries = page.locator(".entry");
  await expect(entries.first()).toBeVisible();
  const boxes = await entries.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
  expect(new Set(boxes.map((b) => Math.round(b.left))).size).toBe(1);
  for (const [i, b] of boxes.slice(1).entries()) expect(b.top).toBeGreaterThan(boxes[i]?.bottom ?? 0);
  expect(boxes[0]?.width).toBeLessThanOrEqual(44 * 16 + 1);
  // Scrolled to its last fact, the chapter's head and its „Играй“ are still beside them: no half a screen left empty.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const play = await page.getByRole("link", { name: "Играй 10 въпроса" }).boundingBox();
  expect(play && play.y >= 0 && play.y + play.height <= 900).toBe(true);
});

test("a chapter the book doesn't have is the page that isn't there; the book with a slash after it is the book", async ({
  page,
}) => {
  await page.goto("/almanac/nosuch");
  await expect(page.getByRole("heading", { level: 1, name: "Няма такава страница" })).toBeVisible();
  await page.goto("/almanac/");
  await expect(page).toHaveURL(/\/almanac$/);
  await expect(page.locator(".chapter-card")).toHaveCount(10);
});

test("on a big screen the book's chapters are five across, none over another", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await ranked(page);
  await page.goto("/almanac");
  await expect(page.locator(".card-rank .standing-bar")).toHaveCount(10);
  await expect(page.locator(".card-top .seal .pic:visible")).toHaveCount(10);
  await expect(page.locator(".card-top .sticker")).toHaveCount(0);
  const rows = page.locator(".chapter-card");
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toHaveAccessibleName(/^Обща култура Тетрадка още/);
  const boxes = await rows.evaluateAll((all) =>
    all.map((e) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }),
  );
  expect(new Set(boxes.map((b) => Math.round(b.left))).size).toBe(5);
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1).toBe(false);
  // Narrower, where names take two lines: each card's foot (its rank and bar) at the card's foot, level along a row.
  await page.setViewportSize({ width: 1024, height: 768 });
  const feet = await page
    .locator(".chapter-card")
    .evaluateAll((all) =>
      all.map((c) => [
        Math.round(c.getBoundingClientRect().top),
        Math.round(c.querySelector(".card-rank")?.getBoundingClientRect().bottom ?? 0),
      ]),
    );
  for (const [top, foot] of feet)
    expect(feet.filter(([t]) => t === top).map(([, f]) => f)).toEqual(feet.filter(([t]) => t === top).map(() => foot));
});
