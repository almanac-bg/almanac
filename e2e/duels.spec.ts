// Both sides of a duel, from the invitation to the result, the review and a rematch.

import { answer, befriend, endedBefore, meetAs, moveOn, own, playRun, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** A game opened by a tap: its count, cut short. */
async function countIn(page: Page): Promise<void> {
  await expect(page.locator(".duel-pair .avatar")).toHaveCount(2);
  await page.getByRole("button", { name: /^(Започни дуела|Приеми и играй)$/ }).click();
  await page.getByRole("button", { name: "Играй веднага" }).click();
}

/** Does what loads a page, and waits until it has asked whether something has come to Приятели (the dot). */
async function lookedFor(page: Page, load: () => Promise<unknown>): Promise<void> {
  await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === "/api/friends/news"), load()]);
}

/** Plays a duel's ten as the second side: the other's answer shows beside the player's own, from the first. */
async function playSecond(page: Page, other: string): Promise<void> {
  for (let n = 0; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await answer(page);
    await expect(page.locator(".their-line")).toContainText(`${other}:`);
    if (n === 9) await expect(page.locator(".after .up-next-go")).toHaveText("Към резултата");
    await moveOn(page);
  }
}

test("a duel with a friend: played first and sent, played back when they can, its row, its questions days later", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await befriend(a, b);

  // Ana, in Приятели: a duel with her friend a tap away. Her name first (he'll see it), then her ten.
  await a.goto("/friends");
  await a.locator(".friend").getByRole("button", { name: /^Дуел/ }).click();
  const ana = own("Ана");
  await meetAs(a, ana);
  await expect(a).toHaveURL(/\/duel\/\d+$/);
  await countIn(a);
  await playRun(a);
  // Only her side is visible while she waits. The button brings her to this duel in Приятели.
  const waiting = a.locator(".duel-poster.s-theirs");
  await expect(waiting.getByRole("heading", { name: "Дуелът е изпратен" })).toBeVisible();
  await expect(waiting.locator(".mini > i")).toHaveCount(10);
  await expect(waiting.locator(".duel-score")).toHaveCount(1);
  await waiting.getByRole("button", { name: "Виж въпросите" }).click();
  await expect(a.locator("dialog.review-sheet .reviewed")).toHaveCount(10);
  await a.getByRole("dialog").getByRole("button", { name: "Затвори" }).click();
  await waiting.getByRole("link", { name: "Към Приятели", exact: true }).click();
  await expect(a).toHaveURL(/\/friends\?duel=\d+$/);
  const sent = a.locator(".duels-sent .duel-row.landed");
  await expect(sent).toHaveClass(/s-theirs/);
  await expect(sent.locator(".friend-name")).not.toBeEmpty();
  await expect(sent.locator(".mini > i")).toHaveCount(10);
  await expect(sent.locator(".friend-day")).toHaveText(/^Ти: \d+\s(точки|точка)$/);
  await expect(sent.locator(".duel-row-left")).toHaveText(/^още 7\sдни$/);
  await expect(sent.locator(".duel-card-go")).toHaveCount(0);
  await expect(sent.getByRole("link")).toHaveCount(1);
  await expect(sent.locator(".duel-card-open")).toHaveAccessibleName(/^Виж дуела (с|със) /);
  const sentId = ((await sent.getAttribute("id")) ?? "").replace("duel-", "");
  // Приятели is one page, no tabs; a duel she sent is his to play, not hers: not with those to play, but still in
  // sight, among those sent, until he answers it. Her friends, with their count.
  await a.goto("/friends");
  await expect(a.getByRole("tab")).toHaveCount(0);
  await expect(a.locator(".friend")).toHaveCount(1);
  await expect(a.locator(".sect.friends h2")).toHaveText("Приятели (1)");
  await expect(a.locator(".duels-open")).toHaveCount(0);
  await expect(a.locator(".duels-sent h2")).toHaveText("Изпратени дуели (1)");
  await expect(a.locator(".duels-sent .duel-row")).toHaveAttribute("id", `duel-${sentId}`);
  await expect(a.locator(".duels-sent .duel-row-left")).toHaveText(/^още 7\sдни$/);
  await expect(a.locator(".duels-played")).toHaveCount(0);
  await a.locator(".duels-sent .duel-card-open").click();
  await expect(a).toHaveURL(`/duel/${sentId}`);
  await expect(waiting).toBeVisible();

  // Bo: a number on Приятели (nothing over the day: Днес is the issue), the duel his to play there, a tap away.
  // Opened, the number stays (it counts what waits, not what's new), and no dot with it.
  const bDot = b.locator("nav.places-foot a[href='/friends']");
  await b.goto("/");
  await expect(bDot.locator(".place-count")).toHaveText("1");
  await expect(bDot).not.toHaveClass(/news/);
  await expect(b.locator(".notices")).toBeEmpty();
  await bDot.click();
  await expect(b).toHaveURL(/\/friends$/);
  await expect(bDot.locator(".place-count")).toHaveText("1");
  // A duel waits for him, first on the page: Ana's row, how long he has and „Играй“ filled, his friends under it. Only
  // „Играй“ leads to the game (nothing laid over the row), the one link on it: no name is one. One duel: no count.
  const turn = b.locator(".duels-open .duel-row");
  await expect(turn.locator(".friend-name")).toHaveText(ana);
  await expect(turn.locator(".friend-day")).toHaveText(/^още 7\sдни$/);
  await expect(turn.locator(".duel-count")).toHaveCount(0);
  await expect(turn.locator(".duel-card-open")).toHaveCount(0);
  await expect(turn.locator(".duel-card-go")).toHaveClass(/\bprimary\b/);
  await expect(turn.getByRole("link", { name: /^Играй/ })).toHaveAttribute("href", /^\/duel\/\d+$/);
  await expect(turn.getByRole("link")).toHaveCount(1);
  await expect(b.locator(".friend")).toHaveCount(1);
  await lookedFor(b, () => b.goto("/"));
  await expect(bDot).not.toHaveClass(/news/);
  await b.goto("/friends");
  await b.locator(".duels-open .duel-card-go").click();
  await countIn(b);
  await playSecond(b, ana);

  // His score and hers on the same address as the game. Both players can open the same result.
  await expect(b).toHaveURL(`/duel/${sentId}`);
  const result = b.locator(".duel-poster");
  await expect(result).toHaveClass(/won|lost|draw/);
  await b.keyboard.press("Shift");
  await expect(result.locator(".duel-total .num")).toHaveText(/^\d+:\d+$/);
  await expect(result.locator(".duel-card-row")).toHaveCount(2);
  await expect(result.locator(".mini > i")).toHaveCount(20);
  await result.getByRole("button", { name: "Виж въпросите" }).click();
  const sheet = b.locator("dialog.review-sheet");
  await expect(sheet.getByRole("heading", { name: "Въпросите" })).toBeVisible();
  await expect(sheet.locator(".review-of")).toHaveText(new RegExp(`^Дуел с ${ana} · \\d+:\\d+$`));
  await expect(sheet.locator(".reviewed")).toHaveCount(10);
  await expect(sheet.locator(".duel-q-side")).toHaveCount(20);
  await expect(
    sheet.locator(".reviewed").first().locator(".options, .tf-options, .number-out, ol, ul").first(),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Затвори" }).click();
  await expect(sheet).toHaveCount(0);
  await b.reload();
  await expect(result.locator(".duel-total .num")).toHaveText(/^\d+:\d+$/);
  // Returning to her tab refreshes the wait in place, even before its next scheduled check.
  await a.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(a.locator(".duel-poster")).toHaveClass(/won|lost|draw/);
  await a.keyboard.press("Shift");
  const his = await result.locator(".duel-score").allTextContents();
  await expect(a.locator(".duel-score")).toHaveText(his.reverse());

  // Ana: his result is news, a dot on Приятели; it goes as she opens it, and she sees it there, played.
  const aDot = a.locator("nav.places-foot a[href='/friends']");
  await a.goto("/");
  await expect(aDot).toHaveClass(/news/);
  await aDot.click();
  await expect(a).toHaveURL(/\/friends$/);
  await expect(aDot).not.toHaveClass(/news/);
  await expect(a.locator(".duels-played h2")).toHaveText("Завършени дуели");
  await expect(a.locator(".duels-open")).toHaveCount(0);
  const done = a.locator(".duels-played .duel-card").first();
  await expect(done).toHaveClass(/s-(won|lost|draw)/);
  // Its score between the two, a heavy numeral, and its end a chip, told apart at a glance: a win filled in ink with
  // its ✓, a loss and a draw outlined.
  await expect(done.locator(".duel-card-score")).toHaveText(/^\d+:\d+$/);
  const chip = done.locator(".duel-chip");
  const end = ((await done.getAttribute("class")) ?? "").match(/s-(\w+)/)?.[1];
  await expect(chip).toHaveClass(new RegExp(`\\b${end}\\b`));
  await expect(chip).toHaveText({ won: "✓ Победа", lost: "Загуба", draw: "Равенство" }[end ?? ""] ?? "");
  const fill = await chip.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fill === "rgba(0, 0, 0, 0)", `${end}'s chip filled: ${fill}`).toBe(end !== "won");
  // Under it, the day it ended, never the hour (time never counts): just played, today (yesterday, past midnight).
  await expect(done.locator(".duel-card-when")).toHaveText(/^(днес|вчера)$/);
  await lookedFor(a, () => a.goto("/"));
  await expect(aDot).not.toHaveClass(/news/);

  // Her friend's row: the duels between the two in words (not the friend's day: that's the day's board's), and „Дуел“,
  // a button.
  await a.goto("/friends");
  await expect(a.locator(".friend .friend-record")).toHaveText(/^Дуели помежду ви: (печелиш 1|губиш 1|1 равенство)$/);
  await expect(a.locator(".friend").getByRole("button", { name: /^Дуел/ })).toHaveClass(/\bbtn\b/);

  // A tap on the card leads to the result. Counting in a rematch can be cancelled back to it.
  await done.getByRole("link", { name: /^Виж дуела/ }).press("Enter");
  await expect(a).toHaveURL(`/duel/${sentId}`);
  await a.getByRole("button", { name: /Играем пак|Да решим спора|Искам реванш/ }).click();
  await expect(a.getByRole("timer")).toBeVisible();
  expect(new URL(a.url()).pathname).not.toBe(`/duel/${sentId}`);
  await a.getByRole("button", { name: "Отказ" }).click();
  await expect(a).toHaveURL(`/duel/${sentId}`);
  await expect(a.locator(".duel-poster")).toHaveClass(/won|lost|draw/);
  // The same opponent, a fresh run, and the previous result is still there.
  await a.getByRole("button", { name: /Играем пак|Да решим спора|Искам реванш/ }).click();
  await a.getByRole("button", { name: "Играй веднага" }).click();
  await expect(a.locator(".question-head")).toContainText("1 от 10");
  await expect(a.locator(".question-head .versus")).toContainText("Дуел");

  // The ten still open on a later day.
  await endedBefore(b, 3);
  await b.reload();
  await b.getByRole("button", { name: "Виж въпросите" }).press(" ");
  await expect(sheet.locator(".reviewed")).toHaveCount(10);
  await expect(sheet.getByRole("alert")).toHaveCount(0);
});

test("a duel opened from its link (a notification, a chat) ends on its result, never back out of the site", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await befriend(a, b);
  await a.goto("/friends");
  await a.locator(".friend").getByRole("button", { name: /^Дуел/ }).click();
  const ana = own("Ана");
  await meetAs(a, ana);
  await countIn(a);
  await playRun(a);
  await expect(a.locator(".duel-poster.s-theirs")).toBeVisible();
  const id = new URL(a.url()).pathname.split("/").pop();

  // Bo opens its link in a tab of its own, from outside the game (the page before it is no page of the game's): the
  // game's end goes back from its own entry once, not twice (bug hunt 2026-11-23: „…“ for good, or the page before).
  const link = await b.context().newPage();
  await link.goto(`/duel/${id}`);
  await expect(link.getByRole("heading", { name: "На ход си!" })).toBeVisible();
  await expect(link.locator(".duel-score")).toHaveCount(0);
  await countIn(link);
  await playSecond(link, ana);
  await expect(link).toHaveURL(`/duel/${id}`);
  await expect(link.locator(".duel-poster")).toHaveClass(/won|lost|draw/);
});

test("the duels to play, a row a friend, how many on the avatar, the first challenged played from it; played back, first of the played", async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const c = await (await browser.newContext()).newPage();
  await befriend(a, b);
  await befriend(c, b);
  // Ana sends him three, as many as may wait with one friend (play.DuelsToOne); then Cy one.
  const sentIds: string[] = [];
  const send = async (p: Page, name: string, n: number) => {
    await p.goto("/friends");
    await p.locator(".friend").getByRole("button", { name: /^Дуел/ }).click();
    if (n === 0) await meetAs(p, name);
    await countIn(p);
    await playRun(p);
    await expect(p.locator(".duel-poster.s-theirs")).toBeVisible();
    sentIds.push(new URL(p.url()).pathname.split("/").pop() ?? "");
  };
  const ana = own("Ана");
  for (let n = 0; n < 3; n++) await send(a, ana, n);
  // Hers are his to play: not with those to play, but each among those sent. Three wait for him: no fourth until he
  // plays one, and his row says so, „Дуел“ off.
  await a.goto("/friends");
  await expect(a.locator(".duels-open")).toHaveCount(0);
  await expect(a.locator(".duels-sent h2")).toHaveText("Изпратени дуели (3)");
  await expect(a.locator(".duels-sent .duel-row")).toHaveCount(3);
  // The last sent first.
  for (const [i, id] of [...sentIds].reverse().entries())
    await expect(a.locator(".duels-sent .duel-row").nth(i)).toHaveAttribute("id", `duel-${id}`);
  await expect(a.locator(".friend .friend-full")).toHaveText(
    "Вече чакат три дуела. Можеш да започнеш нов, щом приключи някой от тях.",
  );
  await expect(a.locator(".friend").getByRole("button", { name: /^Дуел/ })).toBeDisabled();
  await expect(a.locator(".duel-count")).toHaveCount(0);
  const cy = own("Цвети");
  await send(c, cy, 0);

  // Днес names none of them: the number on Приятели counts all four, on every page, until he plays them.
  await b.goto("/");
  await expect(b.getByRole("link", { name: "Приятели (4 те чакат)" })).toBeVisible();
  await expect(b.getByRole("link", { name: /^Играй/ })).toHaveCount(0);
  await expect(b.getByRole("button", { name: "Започни" })).toHaveClass(/primary/);

  // Bo: a row a friend, the four counted in the heading. Ana's first (her first challenge lapses first), her three as
  // a number on her avatar's shoulder, its „Играй“ filled, to her first; Cy's under it, „Играй“ outlined.
  await b.goto("/friends");
  const rows = b.locator(".duels-open .duel-row");
  await expect(b.locator(".duels-open h2")).toHaveText("Чакащи дуели (4)");
  await expect(rows).toHaveCount(2);
  const anas = rows.first();
  await expect(anas).toHaveAttribute("id", `duel-${sentIds[0]}`);
  await expect(anas.locator(".friend-name")).toHaveText(ana);
  await expect(anas.locator(".duel-count")).toHaveText("3");
  await expect(anas.locator(".friend-day")).toContainText("3 дуела");
  await expect(anas.locator(".duel-card-go")).toHaveClass(/\bprimary\b/);
  await expect(anas.locator(".duel-card-go")).toHaveAccessibleName(/^Играй първия от 3 дуела (с|със) /);
  await expect(rows.nth(1).locator(".friend-name")).toHaveText(cy);
  await expect(rows.nth(1).locator(".duel-count")).toHaveCount(0);
  await expect(rows.nth(1).locator(".duel-card-go")).not.toHaveClass(/\bprimary\b/);
  await anas.getByRole("link", { name: /^Играй/ }).click();
  await expect(b).toHaveURL(new RegExp(`/duel/${sentIds[0]}$`));
  await countIn(b);
  await playSecond(b, ana);

  // Its end: first of the played, at the page's foot, under the three still waiting and the friends, and brought into
  // sight. Ana's row has her next, two now.
  await expect(b.locator(".duel-poster")).toHaveClass(/won|lost|draw/);
  await b.goto(`/friends?duel=${sentIds[0]}`);
  const waiting = b.locator(".duels-open");
  const playedOnes = b.locator(".duels-played");
  await expect(waiting.getByRole("heading")).toHaveText("Чакащи дуели (3)");
  await expect(waiting.locator(".duel-row").first()).toHaveAttribute("id", `duel-${sentIds[1]}`);
  await expect(waiting.locator(".duel-row").first().locator(".duel-count")).toHaveText("2");
  await expect(playedOnes.getByRole("heading")).toHaveText("Завършени дуели");
  const landed = playedOnes.locator(".duel-card").first();
  await expect(landed).toHaveAttribute("id", `duel-${sentIds[0]}`);
  await expect(landed).toHaveClass(/\blanded\b/);
  await expect(landed).toHaveClass(/s-(won|lost|draw)/);
  await expect(landed).toBeInViewport();

  // Looked at, played: three still counted, and the number stays on Приятели itself.
  await expect(b.getByRole("link", { name: "Приятели (3 те чакат)" })).toBeVisible();
  // His day played: the result's action is sharing it, never a duel; the three still counted.
  await b.goto("/");
  await startDay(b);
  await playRun(b);
  await expect(b.locator(".result-share-go")).toBeVisible();
  await expect(b.getByRole("link", { name: /^Играй дуела/ })).toHaveCount(0);
  await expect(b.getByRole("link", { name: "Приятели (3 те чакат)" })).toBeVisible();
});

test("a duel left before its first question isn't one to play; one begun goes on with its own run from „Играй“", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await befriend(a, b);
  // Whatever „Играй“ opens, never another game: no chapter's game is started meanwhile.
  const other: string[] = [];
  a.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (r.method() === "POST" && (path === "/api/chapter" || path === "/api/day")) other.push(path);
  });

  // A tap on „Дуел“, then „Отказ“ on the count: no question shown, so nothing waits in Приятели.
  await a.goto("/friends");
  await a.locator(".friend").getByRole("button", { name: /^Дуел/ }).click();
  const ana = own("Ана");
  await meetAs(a, ana);
  await expect(a).toHaveURL(/\/duel\/\d+$/);
  const duel = new URL(a.url()).pathname;
  await expect(a.getByRole("heading", { name: "Нов дуел" })).toBeVisible();
  await a.getByRole("button", { name: "Започни дуела" }).click();
  await a.getByRole("button", { name: "Отказ" }).click();
  await expect(a).toHaveURL(/\/friends$/);
  await expect(a.locator(".friend")).toHaveCount(1);
  await expect(a.locator(".duel-card, .duel-row")).toHaveCount(0);

  // Tapped again: the same duel. Its first question answered, then away.
  await a.locator(".friend").getByRole("button", { name: /^Дуел/ }).click();
  await expect(a).toHaveURL(duel);
  await countIn(a);
  await expect(a.locator(".question-head")).toContainText("1 от 10", { timeout: 10_000 });
  await answer(a);
  await expect(a.locator(".verdict")).toBeVisible();
  await a.goto("/friends");

  // Hers to play, and „Играй“ goes on with the duel's own run, where it was left.
  await expect(a.locator(".duels-open .duel-row")).toContainText("Довърши своята игра");
  await a.locator(".duels-open .duel-card-go").click();
  await expect(a).toHaveURL(duel);
  await a.setViewportSize({ width: 568, height: 320 });
  await expect(a.locator(".duel-body .trail li").last()).toBeVisible();
  await a.setViewportSize({ width: 390, height: 844 });
  await a.getByRole("button", { name: "Продължи" }).click();
  await expect(a.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  await expect(a.locator(".question-head .versus")).toContainText("Дуел с");
  expect(other).toEqual([]);
});

test("every duel played, beyond the ten listed, in a dialog a page at a time", async ({ page }) => {
  // The server's answers made here: 23 played, the ten latest listed, the rest a page of ten at a time.
  const duel = (id: number) => ({
    id,
    state: id % 2 ? "won" : "lost",
    you: { name: "Заек 817", points: 750, done: true, look: { avatar: "hare" } },
    opponent: { name: `Мария ${id}`, tag: `maria${id}`, points: 520, done: true, look: { avatar: "fox" } },
    runId: id,
    first: true,
    createdAt: Date.now(),
    endedAt: Date.now(),
  });
  const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => duel(from - i));
  await page.goto("/");
  expect((await page.request.post("/api/guest", { data: {} })).ok()).toBe(true);
  await page.route("**/api/duels", (r) =>
    r.fulfill({ json: { yours: [], theirs: [], played: ids(23, 10), playedAll: 23 } }),
  );
  await page.route("**/api/duels/played?page=*", (r) => {
    const n = Number(new URL(r.request().url()).searchParams.get("page"));
    return r.fulfill({ json: { duels: ids(23 - (n - 1) * 10, n === 3 ? 3 : 10), page: n, pages: 3 } });
  });
  await page.goto("/friends");
  const played = page.locator(".duels-played");
  await expect(played.locator(".duel-card")).toHaveCount(10);
  // The faces in the same place card after card, whatever stands between them („✓ Победа“, „Загуба“).
  for (const side of [1, 2]) {
    const lefts = await played
      .locator(`.duel-card-side:nth-child(${side === 1 ? 1 : 3}) .avatar`)
      .evaluateAll((all) => all.map((a) => Math.round(a.getBoundingClientRect().left)));
    expect(new Set(lefts).size, `side ${side}: ${lefts}`).toBe(1);
  }
  // Under the last, the way to all of them.
  const all = played.getByRole("button", { name: "Всички завършени дуели (23)" });
  expect(
    await played.locator(".duel-cards, .duels-all-open").evaluateAll((els) => els.map((e) => e.className)),
  ).toEqual(["duel-cards", "btn duels-all-open"]);
  await all.click();
  const box = page.getByRole("dialog", { name: "Завършени дуели" });
  await expect(box.locator(".duel-card")).toHaveCount(10);
  await expect(box.locator(".pages-at")).toHaveText("Страница 1\u00a0от\u00a03");
  await expect(box.getByRole("button", { name: "По-нови" })).toBeDisabled();
  await box.getByRole("button", { name: "По-стари" }).click();
  await expect(box.locator(".pages-at")).toHaveText("Страница 2\u00a0от\u00a03");
  await expect(box.locator(".duel-card").first()).toHaveAttribute("id", "duel-13");
  await box.getByRole("button", { name: "По-стари" }).click();
  await expect(box.locator(".duel-card")).toHaveCount(3);
  await expect(box.getByRole("button", { name: "По-стари" })).toBeDisabled();
  await box.getByRole("button", { name: "По-нови" }).click();
  await expect(box.locator(".pages-at")).toHaveText("Страница 2\u00a0от\u00a03");
  // The entire card is a link to this game, here as in the list.
  await expect(box.locator(".duel-card").first().getByRole("link")).toHaveCount(1);
  await expect(box.locator(".duel-card").first().locator(".duel-card-open")).toHaveAccessibleName(
    "Виж дуела с Мария 13",
  );
  await box.locator(".sheet-head").getByRole("button", { name: "Затвори" }).click();
  await expect(box).toHaveCount(0);
});

// Fixed scores complement the two real players above, whose answers can produce any of the three outcomes.
for (const [state, title, action, mine, theirs] of [
  ["won", "Победа!", "Играем пак", 100, 25],
  ["lost", "Загуба", "Искам реванш", 25, 100],
  ["draw", "Равенство", "Да решим спора", 100, 100],
] as const) {
  test(`a duel result and another game with the same friend: ${state}`, async ({ page }) => {
    await page.goto("/");
    await page.request.post("/api/guest", { data: {} });
    const name = own("Ана");
    await page.request.patch("/api/me", { data: { name } });
    const side = (name: string, last: number) => ({
      name,
      done: true,
      points: 900 + last,
      marks: [...Array(9).fill({ right: true, points: 100 }), { right: last === 100, close: last < 100, points: last }],
    });
    const duel = {
      id: 1,
      state,
      createdAt: Date.now(),
      friendId: 42,
      runId: 10,
      you: side(name, mine),
      opponent: side("Константинос Константинополски", theirs),
      record: { won: 4, lost: 3, drawn: 1 },
    };
    const invites: number[] = [];
    await page.route("**/api/me/news", (r) => r.fulfill({ json: {} }));
    await page.route("**/api/duels/1", (r) => r.fulfill({ json: { duel } }));
    await page.route("**/api/duels", (r) => {
      invites.push(r.request().postDataJSON().friend);
      return r.fulfill({
        status: 409,
        json: { error: "duels_to_one", message: "Вече чакат три дуела с този приятел." },
      });
    });
    await page.goto("/duel/1");
    const poster = page.locator(".duel-poster");
    await expect(poster.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await page.keyboard.press("Shift");
    await expect(poster.locator(".duel-score")).toHaveText([String(900 + mine), String(900 + theirs)]);
    await expect(poster.locator(".duel-crown")).toHaveCount(state === "draw" ? 0 : 1);
    await expect(poster.locator(".deciding")).toHaveCount(state === "draw" ? 0 : 1);
    if (state !== "draw")
      await expect(
        poster
          .locator(".duel-card-row")
          .nth(state === "won" ? 0 : 1)
          .locator(".mini i")
          .last(),
      ).toHaveClass(/deciding/);
    for (const [width, height] of [
      [320, 568],
      [568, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(poster.locator(".mini i").last()).toBeVisible();
      expect(await poster.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    // At the limit the reason stays with the score and no game starts.
    await poster.getByRole("button", { name: action }).click();
    await expect(poster.getByRole("alert")).toHaveText("Вече чакат три дуела с този приятел.");
    expect(invites).toEqual([42]);
    await expect(page).toHaveURL("/duel/1");
  });
}

test("a duel that expires on the invitation cannot count in again while settlement is pending", async ({ page }) => {
  const duel = {
    id: 1,
    state: "yours",
    you: { name: "Мира" },
    opponent: { name: "Ана" },
    until: Date.now() + 1000,
  };
  await page.route("**/api/duels/1", (r) => r.fulfill({ json: { duel } }));
  await page.route("**/api/duels/1/play", (r) =>
    r.fulfill({ status: 410, json: { error: "duel_over", message: "Този дуел вече свърши." } }),
  );
  await page.goto("/duel/1");
  await countIn(page);
  await expect(page.getByRole("alert")).toHaveText("Този дуел вече свърши.");
  await expect(page.getByRole("link", { name: "Към Приятели" })).toHaveAttribute("href", "/friends");
  await expect(page.getByRole("button", { name: "Приеми и играй" })).toHaveCount(0);
});

test("a duel that is gone is said to be gone, to a guest too: not a sign-in", async ({ page }) => {
  await page.goto("/");
  expect((await page.request.post("/api/guest", { data: {} })).ok()).toBe(true);
  await page.goto("/duel/999999");
  await expect(page.getByRole("heading", { name: "Няма такава страница" })).toBeVisible();
});
