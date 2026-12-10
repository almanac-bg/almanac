import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { knows, ranked, readText } from "./play.ts";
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

test("the book: its title page's sums, its contents a line a chapter with its ink, the chapter last written in", async ({
  page,
}) => {
  // Every fact of the sample's „Кино и телевизия“ in ink, and a minute later one of „История“ in pencil.
  await page.goto("/");
  const films = ["mov-300", "mov-302", "mov-960", "mov-961", "mov-962", "mov-963", "mov-964"];
  await knows(page, films, Date.now() - 60_000, true);
  await knows(page, ["his-002"]);

  await page.goto("/almanac");
  // The title page: whose book, and what it knows and has in pencil.
  const title = page.locator(".book-leaf.left .title-page");
  await expect(title).toContainText("Алманахът на");
  // The days in a row at none are not said (a count at zero is hidden).
  await expect(title.locator(".tp-nums > p")).toHaveText([/^7\s*знам$/, /^1\s*в молив$/]);
  // The contents: ten chapters, a line each with its seal and its ink, none graded yet (a grade is counted as a day's
  // issue is over), and nothing else to play at the book's head.
  await expect(page.locator(".book-h")).toHaveText("Съдържание");
  const lines = page.locator(".toc > li");
  await expect(lines).toHaveCount(10);
  const movies = lines.filter({ hasText: "Кино и телевизия" });
  await expect(movies.locator(".toc-n")).toHaveText("7");
  await expect(lines.filter({ hasText: "География" }).locator(".toc-n")).toHaveText("0");
  await expect(page.locator(".toc-grade:not(:empty)")).toHaveCount(0);
  await expect(lines.locator("svg.seal.none")).toHaveCount(10);
  await expect(page.locator(".title-page a:not(.tp-settings, .keep-slip a)")).toHaveCount(0);
  // The chapters in their numbers' order, whatever their ink: a book's contents.
  await expect(lines.first()).toContainText("Обща култура");
  await expect(lines.nth(4)).toContainText("Кино и телевизия");
  // On the right leaf the chapter last written in, its entries, pencil said so, and the way to the rest of it.
  const right = page.locator(".book-leaf.right");
  await expect(right.locator(".ch-name")).toHaveText("История");
  await expect(right.locator(".ch-head .label")).toHaveText("Глава");
  await expect(right.locator(".ch-sub")).toHaveText(/^1\sв молив$/);
  await expect(right.locator(".entry")).toHaveCount(1);
  await expect(right.locator(".entry-when")).toHaveText(/^В молив от\s.*\s·\sще\sсе\sвърне\sв\sПовторение$/);
  await expect(right.locator(".book-more")).toHaveAttribute("href", "/almanac/history");
  await movies.getByRole("link").click();
  await expect(page).toHaveURL(/\/almanac\/movies$/);
  await expect(page.getByRole("heading", { level: 1, name: "Кино и телевизия" })).toBeVisible();
  await expect(page.locator(".entry")).toHaveCount(7);
  await expect(page.locator(".entry-when").first()).toHaveText(/^Знам го ·\s/);
  // The way back to the contents.
  await expect(page.locator(".chapter-book > a.back")).toHaveText(/Съдържание/);
  // A chapter with no ink yet: how far its first grade is, and what writes it.
  await page.goto("/almanac/geography");
  await expect(page.locator(".ch-next")).toHaveText(
    /^Още 5\sфакта с мастило до първата оценка, Среден\s3\. Всеки верен отговор в броя на деня записва един\.$/,
  );
});

test("a chapter's grade: in the contents, on its leaf, and what's left to the next", async ({ page }) => {
  // Every chapter at Среден 3, its kept ink the grade's first (5), „Кино и телевизия“ with seven in ink.
  await page.goto("/");
  await knows(page, ["mov-300", "mov-302", "mov-960", "mov-961", "mov-962", "mov-963", "mov-964"], Date.now(), true);
  await ranked(page, 1, { movies: 7 });
  await page.goto("/almanac");
  const movies = page.locator(".toc > li").filter({ hasText: "Кино и телевизия" });
  await expect(movies.locator(".toc-grade")).toHaveText(/^Среден\s3$/);
  await expect(movies.locator("svg.seal")).not.toHaveClass(/\bnone\b/);
  await expect(movies.locator(".seal-grade")).toHaveText("3");
  await expect(page.locator(".toc-grade:not(:empty)")).toHaveCount(10);
  // On any phone the grade in words goes under the name, which keeps its line (review 2026-12-10: beside it, from
  // 360 to 414 px it broke the names); on a big screen it stays beside.
  const under = () =>
    page.locator(".toc-row").evaluateAll((rows) =>
      rows.map((r) => {
        const name = r.querySelector(".toc-name")?.getBoundingClientRect();
        const grade = r.querySelector(".toc-grade")?.getBoundingClientRect();
        return (grade?.top ?? 0) >= (name?.bottom ?? 0) - 1;
      }),
    );
  for (const width of [360, 414]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await under()).toEqual(Array(10).fill(true));
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(await under()).toEqual(Array(10).fill(false));
  await page.goto("/almanac/movies");
  await expect(page.locator(".ch-sub")).toHaveText(/^Среден\s3 · 7\sзнам$/);
  await expect(page.locator(".ch-next")).toHaveText(/^Още 13\sфакта с мастило до Добър\s4\.$/);
  // At the top, Отличен 6, nothing is left to say.
  await ranked(page, 4, { movies: 150 });
  await page.reload();
  await expect(page.locator(".ch-sub")).toHaveText(/^Отличен\s6 · 7\sзнам$/);
  await expect(page.locator(".ch-next")).toHaveCount(0);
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
  await expect(page.locator(".ch-head")).not.toContainText("знам");
  await expect(page.locator(".ch-next")).toHaveCount(0);
  release();
  await expect(page.locator(".ch-sub")).toHaveText(/^1\sзнам$/);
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

test("a page is of one chapter: every chapter at once and Bulgaria's are no page", async ({ page }) => {
  await page.goto("/");
  await knows(page, ["his-002", "geo-961"]);
  for (const path of ["/almanac/mix", "/almanac/bulgaria"]) {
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
  // The day's two, in ink, under facts met since (in pencil): they're down the page.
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

test("an entry's picture opens large, whole and credited, its headword the title, and goes again", async ({ page }) => {
  await page.goto("/");
  await knows(page, ["geo-901"]);
  await page.goto("/almanac/geography");
  const word = await readText(page.locator(".entry-word"));
  const thumb = page.getByRole("button", { name: "Виж снимката голяма" });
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
  // One under the other, ruled apart: none over the one before it.
  for (const [i, b] of boxes.slice(1).entries()) expect(b.top).toBeGreaterThanOrEqual((boxes[i]?.bottom ?? 0) - 0.5);
  // One leaf, nothing beside it: its head over the facts, in the same column.
  const head = await page.locator(".ch-head").boundingBox();
  expect(head && head.y + head.height <= (boxes[0]?.top ?? 0)).toBe(true);
  expect(Math.abs((head?.x ?? 0) - (boxes[0]?.left ?? 0))).toBeLessThanOrEqual(24);
  // No line runs too long: the chapter is one leaf, at most 47.5rem.
  expect(boxes[0]?.width).toBeLessThanOrEqual(47.5 * 16 + 1);
});

test("a chapter the book doesn't have is the page that isn't there; the book with a slash after it is the book", async ({
  page,
}) => {
  await page.goto("/almanac/nosuch");
  await expect(page.getByRole("heading", { level: 1, name: "Няма такава страница" })).toBeVisible();
  await page.goto("/almanac/");
  await expect(page).toHaveURL(/\/almanac$/);
  await expect(page.locator(".toc > li")).toHaveCount(10);
});

test("on a big screen the book is a spread, its contents a line a chapter; on a phone its leaves one under the other", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await knows(page, sampleFacts().slice(0, 12));
  await page.goto("/almanac");
  const lines = page.locator(".toc > li");
  await expect(lines).toHaveCount(10);
  const leaves = async () => {
    const [l, r] = [
      await page.locator(".book-leaf.left").boundingBox(),
      await page.locator(".book-leaf.right").boundingBox(),
    ];
    return { l: l ?? { x: 0, y: 0, width: 0, height: 0 }, r: r ?? { x: 0, y: 0, width: 0, height: 0 } };
  };
  // Side by side, the contents on the left, the chapter last written in on the right, at the same height.
  const wide = await leaves();
  expect(wide.r.x).toBeGreaterThanOrEqual(wide.l.x + wide.l.width - 1);
  expect(Math.abs(wide.r.y - wide.l.y)).toBeLessThanOrEqual(1);
  // A line a chapter, one under the other, each with its name, its dots and its ink on one row.
  const boxes = await lines.evaluateAll((all) =>
    all.map((e) => {
      const r = e.getBoundingClientRect();
      const n = e.querySelector(".toc-n")?.getBoundingClientRect();
      const name = e.querySelector(".toc-name")?.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        bottom: r.bottom,
        n: n?.right ?? 0,
        right: r.right,
        name: name?.right ?? 0,
        nl: n?.left ?? 0,
      };
    }),
  );
  expect(new Set(boxes.map((b) => Math.round(b.left))).size).toBe(1);
  for (const [i, b] of boxes.slice(1).entries()) expect(b.top).toBeGreaterThanOrEqual((boxes[i]?.bottom ?? 0) - 1);
  for (const b of boxes) {
    expect(b.n).toBeLessThanOrEqual(b.right + 1);
    expect(b.name).toBeLessThan(b.nl);
  }
  // On a phone the leaves one under the other.
  await page.setViewportSize({ width: 390, height: 800 });
  const narrow = await leaves();
  expect(narrow.r.y).toBeGreaterThanOrEqual(narrow.l.y + narrow.l.height - 1);
});
