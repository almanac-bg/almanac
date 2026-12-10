import { daysPlayed, playedBefore, playRun, ranked, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("the book's title page and contents: a grade a chapter, in words, never chosen, none on the face", async ({
  page,
}) => {
  await page.goto("/");
  // Every chapter at Добър 4 (the ranks alone, straight in the database: no fact in the book).
  await ranked(page, 2, { music: 40, history: 25 });
  await page.goto("/almanac");
  // The contents, a line a chapter in the book's order: its seal (the grade pressed in its wax), its name, its grade in
  // words and its ink. No bar, nothing ringed as worn, no way to choose; no single chapter's ladder.
  const rows = page.locator(".toc .toc-row");
  await expect(rows).toHaveCount(10);
  const history = rows.filter({ hasText: "История" });
  await expect(history.locator(".seal")).toHaveClass(/\bch-history\b/);
  await expect(history.locator(".seal .seal-grade")).toHaveText("4");
  await expect(history.locator(".toc-grade")).toHaveText(/^Добър\s4$/);
  await expect(rows.locator(".toc-name")).toHaveText([
    "Обща култура",
    "Наука",
    "История",
    "География",
    "Кино и телевизия",
    "Музика",
    "Спорт",
    "Технологии и игри",
    "Изкуство и литература",
    "Природа и животни",
  ]);
  await expect(page.locator(".toc button, .ladder, .standing, [role=progressbar]")).toHaveCount(0);
  await expect(page.locator(".screen")).not.toContainText(/избери|Носиш|Печатът на|Оценката на/);
  // The face, nothing on it (the owner, 2026-11-22): no seal, here or in the bar.
  await expect(page.locator(".avatar .seal")).toHaveCount(0);
  // No day they started: the streak says how long they've kept at it.
  await expect(page.locator(".title-page")).not.toContainText(/\d{4} г\./);
  expect((await page.request.patch("/api/me/seal", { data: { chapter: "music" } })).ok()).toBe(false);
  // A face is a face: no chapter's art, whatever its rank, by the API either.
  for (const art of ["history", "geography"])
    expect((await page.request.patch("/api/me/face", { data: { face: art } })).ok()).toBe(false);
});

test("the title page: a tap on the face gives another, nobody else's, kept, and the bar's with it", async ({
  page,
}) => {
  await page.goto("/");
  await playedBefore(page, 1);
  await page.goto("/almanac");
  // The face is the button, named for what it does; its ↻ is on it, no word beside it, no sheet.
  const button = page.getByRole("button", { name: "Друго лице" });
  await expect(button).toHaveAttribute("title", "Друго лице");
  const face = page.locator(".title-page .tp-face .avatar");
  const was = await face.getAttribute("data-face");
  expect(Number(was)).toBeGreaterThanOrEqual(0);
  await expect(face.locator("svg g").first()).toBeAttached();
  await button.click();
  await expect(face).not.toHaveAttribute("data-face", was ?? "");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const now = await face.getAttribute("data-face");
  // Kept: the book shows it again, and the bar's way to the book wears it.
  await page.reload();
  await expect(face).toHaveAttribute("data-face", now ?? "");
  await expect(page.locator(".bar-me .avatar")).toHaveAttribute("data-face", now ?? "");
});

test("a player's page: asked to be friends from it, and friends there", async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();

  // Ana is a player, with a game of nothing played before.
  await a.goto("/");
  await playedBefore(a, 1);
  const ana = await a.evaluate(
    async () => (await (await fetch("/api/me")).json()).user as { name: string; tag: string },
  );

  // Bo opens her page (a board's name is a link to it): her book's title page and contents.
  await b.goto(`/players/${ana.tag}`);
  await expect(b.getByRole("heading", { level: 1, name: ana.name })).toBeVisible();
  await expect(b.locator(".tp-tag")).toHaveText(`@${ana.tag}`);
  await expect(b.locator("a.back")).toContainText("Приятели");
  // Her face is hers to change, not his: no way to it here; her contents read only.
  await expect(b.getByRole("button", { name: "Друго лице" })).toHaveCount(0);
  await expect(b.locator(".toc .toc-row")).toHaveCount(10);
  await expect(b.locator(".toc a")).toHaveCount(0);
  // A game of nothing writes no grade and no streak: no numbers yet, and no lifetime totals nor how well she knows a chapter.
  await expect(b.locator(".tp-nums")).toHaveCount(0);
  await expect(b.locator(".toc-grade:not(:empty)")).toHaveCount(0);
  await expect(b.locator(".screen")).not.toContainText(/Ниво|изиграна игра|верни отговори|Колко знае/);

  // Nobody on his device yet: told to play a game first or sign in, and no guest is made for the asking.
  await expect(b.locator(".player-actions .label")).toHaveText("Приятели");
  await expect(b.getByText("За да добавяш приятели, първо изиграй една игра или влез с имейл.")).toBeVisible();
  await expect(b.getByRole("button", { name: "Добави приятел" })).toHaveCount(0);
  expect(await b.evaluate(async () => (await (await fetch("/api/me")).json()).user)).toBeNull();

  // He has played a game: he asks to be friends; she sees it on his page and accepts there.
  await playedBefore(b, 1);
  await b.reload();
  await b.getByRole("button", { name: "Добави приятел" }).click();
  await expect(b.locator(".player-actions .label")).toHaveText("Покана за приятелство");
  await expect(b.getByText(`Чака отговор от ${ana.name}.`)).toBeVisible();
  const bo = await b.evaluate(
    async () => (await (await fetch("/api/me")).json()).user as { name: string; tag: string },
  );
  await a.goto("/friends");
  await a.locator(".invitation").getByRole("link", { name: bo.name }).click();
  await expect(a.getByText(`${bo.name} иска да сте приятели.`)).toBeVisible();
  await a.getByRole("button", { name: "Приеми" }).click();
  await expect(a.locator(".player-actions .label")).toHaveText("Приятели");
  await expect(a.locator(".player-actions")).toContainText("Виждате резултатите си всеки ден.");

  // Friends now, on his side too: her title page, how they stand, her contents; her streak as it is now (without the
  // week's forgiving: hers).
  await daysPlayed(a, 3, 2, 1);
  await b.reload();
  await expect(b.locator(".player-actions .label")).toHaveText("Приятели");
  expect(await b.locator(".player-spread > *").evaluateAll((els) => els.map((e) => e.classList[1]))).toEqual([
    "player-title",
    "strip",
    "player-toc",
  ]);
  const streak = b.locator(".tp-nums p").filter({ hasText: "поред" });
  await expect(streak).toHaveText(/^3\s*дни поред$/);
  await expect(streak).not.toHaveAttribute("title");
  await expect(b.locator(".screen")).not.toContainText(/простен|пропуснат/);

  // No way to the page as others see it: her own, opened by its tag, is her book.
  await a.goto("/almanac");
  await expect(a.locator(".tp-nums p").filter({ hasText: "поред" })).toHaveText(/^3\s*дни поред$/);
  await expect(a.getByText(/Как (те|ме) виждат другите/)).toHaveCount(0);
  await a.goto(`/players/${ana.tag}`);
  await expect(a).toHaveURL(/\/almanac$/);
  await expect(a.getByRole("button", { name: "Друго лице" })).toBeVisible();
  await expect(a.locator(".player-actions")).toHaveCount(0);
  await a.goto(`/players/${ana.tag.toUpperCase()}`);
  await expect(a).toHaveURL(/\/almanac$/);
  await a.goto("/players/nosuchplayer");
  await expect(a.getByRole("heading", { name: "Няма такъв профил" })).toBeVisible();
  await expect(a.getByRole("link", { name: "Към Приятели" })).toBeVisible();
});

test("a link to oneself goes to one's book, wherever one's name is: never to one's page by its tag", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  const me = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user as { tag: string });
  // The result, with its rivals: nowhere a link to the player's own page by its tag; their face in the corner is the
  // way to their book.
  await expect(page.locator(".rivals")).toBeVisible();
  await expect(page.locator(`a[href="/players/${me.tag}"]`)).toHaveCount(0);
  await page.locator(".bar-me").click();
  await expect(page).toHaveURL(/\/almanac$/);
  await expect(page.getByRole("button", { name: "Друго лице" })).toBeVisible();
  // The page that went: /me is the book.
  await page.goto("/me");
  await expect(page).toHaveURL(/\/almanac$/);
});
