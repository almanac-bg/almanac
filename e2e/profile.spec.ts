import { daysPlayed, playedBefore, playRun, ranked, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("Профил: one list of grades, never chosen, none on the face", async ({ page }) => {
  await page.goto("/");
  // Every chapter at Добър 4: music with the most ink, history next, the rest at the grade's first (20).
  await ranked(page, 2, { music: 40, history: 25 });
  await page.goto("/me");
  // One list, a row a chapter: its seal (the grade pressed in its wax), its name and its ink, and under them a bar of
  // its ink out of the next grade's in steps (50: 25, 13, 6, 3 and three of one; 25 of 50 fills the first), the grade
  // under its left end and what's left under its right. Nothing to tap, nothing ringed as worn, no way to choose; no
  // single chapter's ladder over it.
  const rows = page.locator(".me-seals .seal-list .seal-row");
  await expect(rows).toHaveCount(10);
  const history = rows.filter({ hasText: "История" });
  await expect(history.locator(".seal")).toHaveClass(/\bch-history\b/);
  await expect(history.locator(".seal .seal-grade")).toHaveText("4");
  await expect(history.locator(".seal-row-name")).toHaveText("История");
  await expect(history.locator(".seal-row-ink")).toHaveText("25 с мастило");
  await expect(history.locator(".standing-now")).toHaveText(/^Добър\s4$/);
  await expect(history.locator(".standing-next")).toHaveText(/^още\s25\sдо\s„Много\sдобър\s5“$/);
  await expect(history.locator(".standing-bar")).toBeVisible();
  expect(
    await history
      .locator(".standing-bar > span > i")
      .evaluateAll((is) => is.map((i) => (i as HTMLElement).style.width)),
  ).toEqual(["100%", "0%", "0%", "0%", "0%", "0%", "0%"]);
  // The most ink first, then the bank's order. Beside „Оценки“, the book's whole ink, the rows' summed.
  await expect(rows.locator(".seal-row-name")).toHaveText([
    "Музика",
    "История",
    "Обща култура",
    "Наука",
    "География",
    "Кино и телевизия",
    "Спорт",
    "Технологии и игри",
    "Изкуство и литература",
    "Природа и животни",
  ]);
  await expect(page.locator(".me-seals .sect-head h2")).toHaveText("Оценки");
  await expect(page.locator(".me-seals .sect-note")).toHaveText("225 факта с\u00a0мастило");
  await expect(page.locator(".me-seals button, .ladder")).toHaveCount(0);
  await expect(page.locator(".screen")).not.toContainText(/избери|Носиш|Печатът на|Оценката на/);
  // The face, nothing on it (the owner, 2026-11-22): no seal, here or in the bar.
  await expect(page.locator(".avatar .seal")).toHaveCount(0);
  // No day they started: the streak says how long they've kept at it.
  await expect(page.locator(".me-head")).not.toContainText(/\d{4}\u00a0г\./);
  expect((await page.request.patch("/api/me/seal", { data: { chapter: "music" } })).ok()).toBe(false);
  // A face is a face: no chapter's art, whatever its rank, by the API either.
  for (const art of ["history", "geography"])
    expect((await page.request.patch("/api/me/face", { data: { face: art } })).ok()).toBe(false);
});

test("Профил: a tap on the face gives another, nobody else's, kept, and the bar's with it", async ({ page }) => {
  await page.goto("/");
  await playedBefore(page, 1);
  await page.goto("/me");
  // The face is the button, named for what it does; its ↻ is on it, no word beside it, no sheet.
  const button = page.getByRole("button", { name: "Друго лице" });
  await expect(button).toHaveAttribute("title", "Друго лице");
  const face = page.locator(".me-head .avatar");
  const was = await face.getAttribute("data-face");
  expect(Number(was)).toBeGreaterThanOrEqual(0);
  await expect(face.locator("svg g").first()).toBeAttached();
  await button.click();
  await expect(face).not.toHaveAttribute("data-face", was ?? "");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const now = await face.getAttribute("data-face");
  // Kept: Профил shows it again, and the bar's way to Профил wears it everywhere but on Профил itself.
  await page.reload();
  await expect(face).toHaveAttribute("data-face", now ?? "");
  await expect(page.locator(".bar-me")).toBeHidden();
  await page.goto("/almanac");
  await expect(page.locator(".bar-me .avatar")).toHaveAttribute("data-face", now ?? "");
});

test("a player's profile: asked to be friends from it, and friends there", async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();

  // Ana plays a chapter.
  await a.goto("/almanac/history");
  await a.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await playRun(a);
  const ana = await a.evaluate(
    async () => (await (await fetch("/api/me")).json()).user as { name: string; tag: string },
  );

  // Bo opens her profile (a board's name is a link to it).
  await b.goto(`/players/${ana.tag}`);
  await expect(b.getByRole("heading", { level: 1, name: ana.name })).toBeVisible();
  await expect(b.locator(".me-tag")).toHaveText(`@${ana.tag}`);
  // No day she started: the streak alone says how long she's kept at it (and here she has none).
  await expect(b.locator(".me-line")).toHaveCount(0);
  // Her face is hers to change, not his: no way to it here.
  await expect(b.getByRole("button", { name: "Друго лице" })).toHaveCount(0);
  // A chapter's game writes no rank and no streak: nothing yet, and no lifetime totals nor how well she knows a chapter.
  await expect(b.getByText("Още няма оценка.")).toBeVisible();
  await expect(b.locator(".me-streak")).toHaveCount(0);
  await expect(b.locator(".me-head")).not.toContainText("Ниво");
  await expect(b.locator(".screen")).not.toContainText(/изиграна игра|верни отговори|Колко знае/);

  // Nobody on his device yet: told to play a game first or sign in, and no guest is made for the asking.
  await expect(b.locator(".player-actions .kicker")).toHaveText("Приятели");
  await expect(b.getByText("За да добавяш приятели, първо изиграй една игра или влез с имейл.")).toBeVisible();
  await expect(b.getByRole("button", { name: "Добави приятел" })).toHaveCount(0);
  expect(await b.evaluate(async () => (await (await fetch("/api/me")).json()).user)).toBeNull();

  // He has played a game: he asks to be friends; she sees it on his profile and accepts there.
  await playedBefore(b, 1);
  await b.reload();
  await b.getByRole("button", { name: "Добави приятел" }).click();
  await expect(b.locator(".player-actions .kicker")).toHaveText("Покана за приятелство");
  await expect(b.getByText(`Чака отговор от ${ana.name}.`)).toBeVisible();
  const bo = await b.evaluate(
    async () => (await (await fetch("/api/me")).json()).user as { name: string; tag: string },
  );
  await a.goto("/friends");
  await a.locator(".invitation").getByRole("link", { name: bo.name }).click();
  await expect(a.getByText(`${bo.name} иска да сте приятели.`)).toBeVisible();
  await a.getByRole("button", { name: "Приеми" }).click();
  await expect(a.locator(".player-actions .kicker")).toHaveText("Приятели");
  await expect(a.locator(".player-actions")).toContainText("Още нямате дуели.");

  // Friends now, on his side too, with a duel a tap away (its name first, a drawn one: duels.spec); the page laid out
  // as Профил is: the head, her streak as it is now by her tag (as Профил has it, without the week's forgiving:
  // hers), how they stand, the seals.
  await daysPlayed(a, 3, 2, 1);
  await b.reload();
  await expect(b.locator(".player-actions .kicker")).toHaveText("Приятели");
  expect(await b.locator(".screen.me > .me-intro > *").evaluateAll((els) => els.map((e) => e.classList[0]))).toEqual([
    "me-head",
    "player-actions",
    "sect",
  ]);
  // Her streak, under her @username, said of her; no flame.
  await expect(b.locator(".me-head .me-line.me-streak")).toHaveText("Играе от 3 дни без прекъсване");
  await expect(b.locator(".me-head .me-streak .picture, .me-head .me-streak svg")).toHaveCount(0);
  await expect(b.locator(".me-streak")).not.toHaveAttribute("title");
  await expect(b.locator(".screen")).not.toContainText(/простен|пропуснат/);
  await expect(b.getByRole("button", { name: /^Дуел (с|със) / })).toBeVisible();
  // The duels between them so far, as numerals with their words under them: wins and losses, draws only where any.
  for (const [rec, want] of [
    [{ won: 3, lost: 0, drawn: 0 }, ["3твои победи", "0твои загуби"]],
    [{ won: 1, lost: 2, drawn: 1 }, ["1твоя победа", "2твои загуби", "1равенство"]],
  ] as const) {
    await b.route(`**/api/players/${ana.tag}`, async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), record: rec } });
    });
    await b.reload();
    await expect(b.locator(".player-record .player-stat")).toHaveText([...want]);
    await b.unroute(`**/api/players/${ana.tag}`);
  }

  // Профил has no way to the page as others see it: her own, opened by its tag, is Профил.
  await a.goto("/me");
  await expect(a.locator(".me-head .me-streak")).toHaveText("Играеш от 3 дни без прекъсване");
  await expect(a.getByText(/Как (те|ме) виждат другите/)).toHaveCount(0);
  await a.goto(`/players/${ana.tag}`);
  await expect(a).toHaveURL(/\/me$/);
  await expect(a.getByRole("button", { name: "Друго лице" })).toBeVisible();
  await expect(a.locator(".player-actions")).toHaveCount(0);
  await a.goto(`/players/${ana.tag.toUpperCase()}`);
  await expect(a).toHaveURL(/\/me$/);
  await a.goto("/players/nosuchplayer");
  await expect(a.getByRole("heading", { name: "Няма такъв профил" })).toBeVisible();
});

test("a link to oneself goes to Профил, wherever one's name is: never to one's page by its tag", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  const me = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user as { tag: string });
  // The result, with its rivals: nowhere a link to the player's own page by its tag; their face in the corner is the
  // way to Профил.
  await expect(page.locator(".rivals")).toBeVisible();
  await expect(page.locator(`a[href="/players/${me.tag}"]`)).toHaveCount(0);
  await page.locator(".bar-me").click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole("button", { name: "Друго лице" })).toBeVisible();
});
