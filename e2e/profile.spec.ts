import { daysPlayed, playedBefore, playRun, ranked, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("a temporary failure opening a player can be retried and does not claim their profile is missing", async ({
  page,
}) => {
  await page.route("**/api/players/reader", (route) =>
    route.fulfill({ json: { name: "Теодора", tag: "reader", ranks: [], avatar: "fox" } }),
  );
  await page.route(
    "**/api/players/reader",
    (route) => route.fulfill({ status: 503, json: { message: "Опитай отново." } }),
    { times: 1 },
  );
  await page.goto("/players/reader");
  await expect(page.getByRole("alert")).toHaveText("Опитай отново.");
  await expect(page.getByText("Няма такъв профил")).toHaveCount(0);
  await page.getByRole("button", { name: "Опитай пак" }).click();
  await expect(page.locator(".me-tag")).toHaveText("@reader");
});

test("missing seals on a slow connection can be fetched again from Профил", async ({ page }) => {
  await page.goto("/");
  await ranked(page, 3);
  await page.route("**/api/players/*", (r) => r.fulfill({ status: 503, json: { message: "Опитай отново." } }), {
    times: 1,
  });
  await page.goto("/me");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Опитай пак" }).click();
  await expect(page.locator(".me-seals .seal-row")).toHaveCount(10);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Профил: one list of seals, never chosen, none on the avatar; only animals as avatars", async ({ page }) => {
  await page.goto("/");
  // Every chapter at Тетрадка: music with the most ink, history next, the rest at the rank's first (15).
  await ranked(page, 3, { music: 30, history: 20 });
  await page.goto("/me");
  // One list, a row a chapter: its seal, its name and its ink, and under them a bar of its ink out of the next rank's
  // in steps (40: 20, 10, 5 and five of one; 20 of 40 fills the first), the rank under its left end and what's left under its right. Nothing to
  // tap, nothing ringed as worn, no way to choose; no single chapter's ladder over it.
  const rows = page.locator(".me-seals .seal-list .seal-row");
  await expect(rows).toHaveCount(10);
  // Statistics can be reached without scrolling past all ten seals, even with the guest's sign-in links.
  const statistics = page.getByRole("link", { name: /^Статистики/ });
  await expect(statistics).toBeInViewport({ ratio: 1 });
  await expect(statistics).toHaveAttribute("href", "/stats");
  await expect(page.locator(".places-foot a")).toHaveCount(3);
  const history = rows.filter({ hasText: "История" });
  await expect(history.locator(".seal")).toHaveClass(/\bch-history\b/);
  await expect(history.locator(".seal-row-name")).toHaveText("История");
  await expect(history.locator(".seal-row-ink")).toHaveText("20 с мастило");
  await expect(history.locator(".standing-now")).toHaveText("Тетрадка");
  await expect(history.locator(".standing-next")).toHaveText(/^още\s20\sдо\s„Книга“$/);
  await expect(history.locator(".standing-bar")).toBeVisible();
  expect(
    await history
      .locator(".standing-bar > span > i")
      .evaluateAll((is) => is.map((i) => (i as HTMLElement).style.width)),
  ).toEqual(["100%", "0%", "0%", "0%", "0%", "0%", "0%", "0%"]);
  // The most ink first, then the bank's order. Beside „Печати“, the book's whole ink, the rows' summed.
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
  await expect(page.locator(".me-seals .sect-head h2")).toHaveText("Печати");
  await expect(page.locator(".me-seals .sect-note")).toHaveText("170 факта с\u00a0мастило");
  await expect(page.locator(".me-seals button, .ladder")).toHaveCount(0);
  await expect(page.locator(".screen")).not.toContainText(/избери|Носиш|Печатът на/);
  // The avatar is a face, nothing on it: no seal, here or in the bar.
  await expect(page.locator(".avatar .seal")).toHaveCount(0);
  // No day they started, and nothing of how long they've played.
  await expect(page.locator(".me-head")).not.toContainText(/\d{4}\u00a0г\./);
  expect((await page.request.patch("/api/me/seal", { data: { chapter: "music" } })).ok()).toBe(false);
  // An avatar is a face: the animals, and no chapter's art, whatever its rank, here or by the API. A choice
  // made rarely: on a sheet, not on the page.
  await expect(page.locator(".screen .pick")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Аватар" })).toHaveCount(0);
  await page.getByRole("button", { name: "Смени аватара" }).click();
  const sheet = page.getByRole("dialog", { name: "Аватар" });
  await expect(sheet.locator(".pick")).toHaveCount(24);
  // Both the seals and the animals are on the page. A shared CSS width used to override the
  // drawings' fine whiskers and thick handles, even though the share card kept their widths.
  const strokes = page.locator(".pic path[stroke-width]");
  expect(await strokes.count()).toBeGreaterThan(0);
  expect(
    await strokes.evaluateAll((paths) =>
      paths
        .filter((p) => Number.parseFloat(getComputedStyle(p).strokeWidth) !== Number(p.getAttribute("stroke-width")))
        .map((p) => p.outerHTML),
    ),
  ).toEqual([]);
  await expect(sheet).not.toContainText(/История|Страница/);
  for (const art of ["history", "geography"])
    expect((await page.request.patch("/api/me/look", { data: { avatar: art } })).ok()).toBe(false);
});

test("Профил's seals are there when a tag changed in Настройки is saved on the way back to it", async ({
  page,
}, info) => {
  const tag = `seals_${info.project.name.slice(0, 3)}${Date.now() % 100000}`;
  await page.goto("/");
  await ranked(page, 3);
  await page.goto("/settings");
  // The save as Настройки is left is done on the server, but its answer takes a moment: Профил opens with the old
  // tag, which is no one's by then.
  await page.route("**/api/me", async (r) => {
    if (r.request().method() !== "PATCH") return r.continue();
    const res = await r.fetch();
    await new Promise((done) => setTimeout(done, 800));
    await r.fulfill({ response: res });
  });
  await page.getByLabel("Потребителско име", { exact: true }).fill(tag);
  await page.locator(".intro").getByRole("link", { name: "Профил" }).click();
  await expect(page.locator(".me-tag")).toHaveText(`@${tag}`);
  await expect(page.locator(".me-seals .seal-list .seal-row")).toHaveCount(10);
  await expect(page.getByText("Още нямаш печат.")).toHaveCount(0);
});

test("Профил: the avatar is changed on a sheet, the one worn marked; a tap wears one, kept, and puts the sheet away", async ({
  page,
}) => {
  await page.goto("/");
  await playedBefore(page, 1);
  await page.goto("/me");
  // The avatar is the button, named for what it does; its pencil is on it, no word beside it.
  await expect(page.locator(".me-avatar-change")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Смени аватара" })).toHaveAttribute("title", "Смени аватара");
  await page.getByRole("button", { name: "Смени аватара" }).click();
  const sheet = page.getByRole("dialog", { name: "Аватар" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.pick[aria-pressed="true"]')).toHaveCount(1);
  // „Затвори“ puts it away, nothing changed.
  const was = await page.locator(".me-head .avatar").getAttribute("class");
  await sheet.getByRole("button", { name: "Затвори" }).click();
  await expect(sheet).toHaveCount(0);
  expect(await page.locator(".me-head .avatar").getAttribute("class")).toBe(was);
  // A tap on an animal wears it at once and puts the sheet away; kept, as Профил shows it again.
  await page.getByRole("button", { name: "Смени аватара" }).click();
  for (const [id, name] of Object.entries({
    lynx: "Рис",
    owl: "Бухал",
    otter: "Видра",
    woodpecker: "Кълвач",
    hoopoe: "Папуняк",
    bat: "Прилеп",
    salamander: "Дъждовник",
    wolf: "Вълк",
    rooster: "Петел",
    dolphin: "Делфин",
  })) {
    const choice = sheet.getByRole("button", { name, exact: true });
    await choice.click();
    await expect(sheet).toHaveCount(0);
    const worn = page.locator(`.me-head .avatar.sh-${id} .avatar-pic`);
    await expect(worn).toBeVisible();
    await page.reload();
    await expect(worn).toBeVisible();
    await page.getByRole("button", { name: "Смени аватара" }).click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
  }
  // On a short phone, even the last animal comes back in sight with the way out still in reach.
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("button", { name: "Смени аватара" }).click();
  await expect(sheet.getByRole("button", { name: "Делфин", pressed: true })).toBeInViewport({ ratio: 1 });
  await expect(sheet.getByRole("button", { name: "Затвори" })).toBeInViewport({ ratio: 1 });
  // Esc puts it away too.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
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
  // Under her @username, nothing: no day she started, no count of days.
  await expect(b.locator(".me-who > *")).toHaveCount(2);
  // Her avatar is hers to change, not his: no way to it here.
  await expect(b.getByRole("button", { name: "Смени аватара" })).toHaveCount(0);
  // A chapter's game writes no rank: nothing yet, and no lifetime totals nor how well she knows a chapter.
  await expect(b.getByText("Още няма печат.")).toBeVisible();
  await expect(b.locator(".me-head")).not.toContainText("Ниво");
  await expect(b.locator(".screen")).not.toContainText(/изиграна игра|верни отговори|Колко знае/);

  // Nobody on his device yet: told to play a game first or sign in, and no guest is made for the asking.
  await expect(b.locator(".player-actions .kicker")).toHaveText("Приятели");
  await expect(b.getByText("За да изпратиш покана, първо завърши една игра или влез с имейл.")).toBeVisible();
  await expect(b.getByRole("button", { name: "Добави приятел" })).toHaveCount(0);
  expect(await b.evaluate(async () => (await (await fetch("/api/me")).json()).user)).toBeNull();

  // Having a tag to receive invitations does not yet allow him to send one.
  await b.request.post("/api/guest", { data: {} });
  await b.reload();
  await expect(b.getByText("За да изпратиш покана, първо завърши една игра или влез с имейл.")).toBeVisible();
  await expect(b.getByRole("button", { name: "Добави приятел" })).toHaveCount(0);

  // He has played a game: he asks to be friends; she sees it on his profile and accepts there.
  await playedBefore(b, 1);
  await b.reload();
  await b.getByRole("button", { name: "Добави приятел" }).click();
  await expect(b.locator(".player-actions .kicker")).toHaveText("Покана за приятелство");
  await expect(b.getByText(`Чакаш отговор от ${ana.name}.`)).toBeVisible();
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
  // as Профил is: the head, how they stand, the seals.
  await daysPlayed(a, 3, 2, 1);
  await b.reload();
  await expect(b.locator(".player-actions .kicker")).toHaveText("Приятели");
  expect(await b.locator(".screen.me > .me-intro > *").evaluateAll((els) => els.map((e) => e.classList[0]))).toEqual([
    "me-head",
    "player-actions",
    "sect",
  ]);
  // Days played say nothing under her @username: no count of days, in a row or not.
  await expect(b.locator(".me-who > *")).toHaveCount(2);
  await expect(b.locator(".screen")).not.toContainText(/Играе от|без прекъсване|серия|простен|пропуснат/);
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
  await expect(a.locator(".me-head")).not.toContainText(/Играеш от|без прекъсване/);
  await expect(a.getByText(/Как (те|ме) виждат другите/)).toHaveCount(0);
  await a.goto(`/players/${ana.tag}`);
  await expect(a).toHaveURL(/\/me$/);
  await expect(a.getByRole("button", { name: "Смени аватара" })).toBeVisible();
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
  // The day's board names the player among the others, the name a link: to Профил.
  const board = page.locator(".day-board");
  await expect(board.locator(".rank-row.me a")).toHaveAttribute("href", "/me");
  await expect(page.locator(`a[href="/players/${me.tag}"]`)).toHaveCount(0);
  await board.locator(".rank-row.me a").first().click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole("button", { name: "Смени аватара" })).toBeVisible();
});
