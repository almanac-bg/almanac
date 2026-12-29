// Duels on one's own time (play/duels.go), with a friend, challenged from their row in Приятели: played first and
// sent, played back when the friend can, its end on its row in Приятели (there is no page of a duel's result), with
// its questions in their dialog, on any day. Приятели is one page: the duels waiting, the friends, the duels played.

import { answer, befriend, endedBefore, meetAs, moveOn, own, playRun, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** A game opened by a tap: its count, cut short. */
async function countIn(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  await page.getByRole("button", { name: "Веднага" }).click();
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
    // A duel has no result page: its last answer's way on goes to it, in Приятели.
    if (n === 9) await expect(page.locator(".after .up-next-go")).toHaveText("Към дуела");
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
  // Sent: she lands on Приятели, the duel's row first there, once, as it's sent: who it waits for, her score and her
  // squares under his name, and how long he has; nothing of hers on it (she's in every one).
  await expect(a).toHaveURL(/\/friends\?duel=\d+$/);
  const sent = a.locator(".duels-sent .duel-row.landed");
  await expect(sent).toHaveClass(/s-theirs/);
  await expect(sent.locator(".friend-name")).not.toBeEmpty();
  await expect(sent.locator(".mini > i")).toHaveCount(10);
  await expect(sent.locator(".friend-day")).toHaveText(/^Ти: \d+\s(точки|точка)$/);
  await expect(sent.locator(".duel-row-left")).toHaveText(/^още 7\sдни$/);
  // Nothing of hers to do there: no „Играй“, no name a link (a profile is the friends' list's); the row is her
  // questions.
  await expect(sent.locator(".duel-card-go")).toHaveCount(0);
  await expect(sent.getByRole("link")).toHaveCount(0);
  await expect(sent.locator(".duel-card-open")).toHaveAccessibleName(/^Въпросите от дуела (с|със) /);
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
  // Its old page comes to it, shown as it landed.
  await a.goto(`/duel/${sentId}`);
  await expect(a).toHaveURL(new RegExp(`/friends\\?duel=${sentId}$`));
  await expect(a.locator(".duel-row.landed")).toHaveClass(/s-theirs/);
  await a.goto("/"); // Away from Приятели when Bo finishes, so his result will be news.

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

  // The end lands on Приятели, the duel's card first of the played, never a page of its own: the score counts up once,
  // and the two rows of marks are on it, his and hers.
  await expect(b).toHaveURL(/\/friends\?duel=\d+$/, { timeout: 10_000 });
  const result = b.locator(".duel-card.landed");
  await expect(result).toHaveClass(/s-(won|lost|draw)/);
  // In one draw, the finished duels from their head at the screen's top (as far as the page goes), the new one marked.
  await expect(result).toHaveClass(/\blit\b/);
  expect(
    await b.locator(".duels-played").evaluate((el) => {
      const top = el.getBoundingClientRect().top;
      return top >= 0 && (top <= 40 || scrollY >= document.documentElement.scrollHeight - innerHeight - 1);
    }),
  ).toBe(true);
  await b.keyboard.press("Shift"); // the moment, to its end
  await expect(result.locator(".duel-card-score")).toHaveText(/^\d+:\d+$/);
  await expect(result.locator(".duel-card-row")).toHaveCount(2);
  await expect(result.locator(".mini > i")).toHaveCount(20);
  await expect(b.locator(".duels-open")).toHaveCount(0);
  await expect(b.locator(".duel-card")).toHaveCount(1);
  // A played card opens its questions, the whole of it (no name on it a link: those are an open duel's), with no
  // button on it to say so: a tap on it (here on its marks) opens the ten in their dialog, each with how it went for
  // the two side by side, its answers and its fact.
  const open = result.locator(".duel-card-open");
  await expect(open).toHaveAccessibleName(`Въпросите от дуела с ${ana}`);
  await expect(result.getByRole("link")).toHaveCount(0);
  const box = await result.boundingBox();
  await b.mouse.click((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) - 20);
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
  // A reload: the row as it is, landed already. Its old page comes here too.
  await b.reload();
  await expect(result.locator(".duel-card-score")).toHaveText(/^\d+:\d+$/);
  const played = new URL(b.url()).searchParams.get("duel");
  await b.goto(`/duel/${played}`);
  await expect(b).toHaveURL(new RegExp(`/friends\\?duel=${played}$`));
  // The row leads to its questions and her profile, nothing else: a new duel starts from the friend's row, the one way
  // here. From the keyboard too: Enter opens them, as Space does.
  await expect(result.locator("button")).toHaveCount(1);
  await open.focus();
  await b.keyboard.press("Enter");
  await expect(sheet.locator(".reviewed")).toHaveCount(10);
  await sheet.getByRole("button", { name: "Затвори" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(b.getByRole("link", { name: "Нов дуел" })).toHaveCount(0);
  await expect(b.locator(".friend").getByRole("button", { name: /^Дуел/ })).toBeVisible();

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

  // Days later the duel is still in Приятели, and its questions still open from it (a duel's alone: play.Review).
  await endedBefore(b, 3);
  await b.reload();
  await b.getByRole("button", { name: `Въпросите от дуела с ${ana}` }).press(" ");
  await expect(sheet.locator(".reviewed")).toHaveCount(10);
  await expect(sheet.getByRole("alert")).toHaveCount(0);
});

test("a duel opened from its link (a notification, a chat) ends on its card in Приятели, never back out of the site", async ({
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
  await expect(a).toHaveURL(/\/friends\?duel=\d+$/);
  const id = new URL(a.url()).searchParams.get("duel");

  // Bo opens its link in a tab of its own, from outside the game (the page before it is no page of the game's): the
  // game's end goes back from its own entry once, not twice (bug hunt 2026-11-23: „…“ for good, or the page before).
  const link = await b.context().newPage();
  await link.goto(`/duel/${id}`);
  // Its start on a card, the two face to face over its words, as a chapter's game has its glyph.
  await expect(link.locator(".start-card .start-faces .avatar")).toHaveCount(2);
  await link.getByRole("button", { name: "Започни", exact: true }).click();
  await countIn(link);
  await playSecond(link, ana);
  await expect(link).toHaveURL(new RegExp(`/friends\\?duel=${id}$`), { timeout: 10_000 });
  await expect(link.locator(".duel-card.landed")).toHaveClass(/s-(won|lost|draw)/);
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
    await expect(p).toHaveURL(/\/friends\?duel=\d+$/);
    sentIds.push(new URL(p.url()).searchParams.get("duel") ?? "");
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
  await expect(b).toHaveURL(/\/friends\?duel=\d+$/, { timeout: 10_000 });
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

test("a duel left before its first question isn't one to play; one begun goes on with its own run from „Продължи“", async ({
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
  await expect(a.getByRole("heading", { name: "Приготви се" })).toBeVisible();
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

  // Hers to play, and „Продължи“ goes on with the duel's own run, where it was left.
  const resume = a.locator(".duels-open .duel-card-go");
  await expect(resume).toHaveText("Продължи");
  await expect(resume).toHaveAccessibleName(/^Продължи дуела (с|със) /);
  await resume.click();
  await expect(a).toHaveURL(duel);
  await a.getByRole("button", { name: "Продължи" }).click();
  await expect(a.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  await expect(a.locator(".question-head .versus")).toContainText("Дуел с");
  expect(other).toEqual([]);
});

test("the way to play or resume a duel never covers the time left", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const challenge = (id: number) => ({
    id,
    first: id === 1,
    resume: id === 1 || id === 2,
    state: "yours",
    opponent: { name: "Пъстър бухал със сребърни крила", tag: "owl" },
    createdAt: Date.now(),
    until: Date.now() + 1800000,
  });
  await page.route("**/api/duels", (r) =>
    r.fulfill({ json: { yours: [1, 2, 3, 4].map(challenge), theirs: [], played: [], playedAll: 0 } }),
  );
  await page.goto("/friends");
  const rows = page.locator(".duels-open .duel-row");
  // Both the sender's and the receiver's unfinished turn can be resumed, even with other invitations waiting.
  await expect(rows.locator(".duel-card-go")).toHaveText(["Продължи", "Продължи", "Играй"]);
  await expect(rows.nth(1).getByRole("link", { name: /^Продължи дуела/ })).toHaveAttribute("href", "/duel/2");
  await expect(rows.first().locator(".friend-day")).toHaveText("по-малко от час");
  await expect(rows.last()).toContainText("по-малко от час за първия");
  for (const width of [320, 390, 568, 920]) {
    await page.setViewportSize({ width, height: 640 });
    for (const size of [100, 150, 200]) {
      await page.evaluate(async (percent) => {
        document.documentElement.style.fontSize = `${percent}%`;
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }, size);
      const widths = await rows
        .locator(".duel-card-go")
        .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().width));
      expect(new Set(widths).size, `button widths at ${width} px, ${size}%`).toBe(1);
      const covered = await rows.evaluateAll((items) =>
        items.flatMap((row) => {
          const button = row.querySelector(".duel-card-go")?.getBoundingClientRect();
          if (!button) return ["missing action"];
          return Array.from(row.querySelectorAll(".friend-day > *")).flatMap((line) => {
            const text = document.createRange();
            text.selectNodeContents(line);
            return Array.from(text.getClientRects()).some(
              (r) => r.right > button.left && r.left < button.right && r.bottom > button.top && r.top < button.bottom,
            )
              ? [line.textContent]
              : [];
          });
        }),
      );
      expect(covered, `${width} px at ${size}%`).toEqual([]);
    }
  }
});

function playedDuels(from: number, n: number) {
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
  return Array.from({ length: n }, (_, i) => duel(from - i));
}

test("a result arriving while Приятели is open is seen as soon as the list refreshes", async ({ page }) => {
  await page.clock.install();
  await page.request.post("/api/guest", { data: {} });
  let seen = 0;
  let news = false;
  await page.route("**/api/friends/news", (r) => r.fulfill({ json: { news, waiting: 0 } }));
  await page.route("**/api/friends/seen", (r) => {
    seen++;
    news = false;
    return r.fulfill({ json: { ok: true } });
  });
  const played = playedDuels(1, 1);
  await page.route("**/api/duels", (r) =>
    r.fulfill({ json: { yours: [], theirs: [], played, playedAll: played.length } }),
  );
  await page.goto("/friends");
  await expect(page.locator(".duel-card")).toHaveCount(1);
  await expect.poll(() => seen).toBe(1);

  // A new name on the same result shouldn't mark it again.
  for (const duel of played) duel.opponent.name = "Сова 101";
  await page.clock.fastForward(15_000);
  await expect(page.locator(".duel-card")).toContainText("Сова 101");
  expect(seen).toBe(1);
  // The list refreshes before the next check for the dot on Приятели.
  news = true;
  played.unshift(...playedDuels(2, 1));
  await page.clock.fastForward(15_000);
  await expect(page.locator(".duel-card")).toHaveCount(2);
  await expect.poll(() => seen).toBe(2);
});

test("refreshing friends keeps the selected duel in place and focused when its data is unchanged", async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.request.post("/api/guest", { data: {} });
  const played = playedDuels(1, 1);
  const friend = { id: 2, name: "Мечка 52", tag: "bear52", avatar: "bear", won: 5, lost: 5, drawn: 0 };
  await page.route("**/api/friends", (r) => r.fulfill({ json: { friends: [friend], requests: { in: [], out: [] } } }));
  await page.route("**/api/duels", (r) => r.fulfill({ json: { yours: [], theirs: [], played, playedAll: 1 } }));
  await page.route("**/api/me/news", (r) => r.fulfill({ json: {} }));
  await page.goto("/friends?duel=1");
  const card = page.locator(".duel-card.landed");
  const open = card.getByRole("button");
  await expect(card).toHaveClass(/\blit\b/);
  await page.evaluate(() => document.fonts.ready);
  await open.focus();
  await expect(open).toBeFocused();
  const before = await card.boundingBox();
  // The new name tells us the refresh has been applied. The duel itself is identical.
  friend.name = "Мечка 53";
  await page.clock.fastForward(15_000);
  await expect(page.locator(".friend-name")).toContainText(friend.name);
  await expect(open).toBeFocused();
  expect(await card.boundingBox()).toEqual(before);

  // The friend's row itself is replaced. Keep its action, even if the player changed their name.
  const challenge = page.locator(".friend .friend-act");
  await challenge.focus();
  friend.name = "Мечка 54";
  await page.clock.fastForward(15_000);
  await expect(page.locator(".friend-name")).toContainText(friend.name);
  await expect(challenge).toBeFocused();
});

test("a perfect draw leaves room for both names even in a narrow column", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const played = playedDuels(1, 1).map((duel) => ({
    ...duel,
    state: "draw",
    you: { ...duel.you, points: 1000 },
    opponent: { ...duel.opponent, name: "Бухал", points: 1000 },
  }));
  await page.route("**/api/duels", (r) => r.fulfill({ json: { yours: [], theirs: [], played, playedAll: 1 } }));
  await page.goto("/friends");
  const card = page.locator(".duel-card");
  await expect(card.locator(".duel-card-score")).toHaveText("1000:1000");
  for (const width of [320, 900, 1024, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    for (const size of [100, 150, 200]) {
      await page.evaluate(async (percent) => {
        document.documentElement.style.fontSize = `${percent}%`;
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }, size);
      const fit = await card.evaluate((el) => {
        const mid = el.querySelector(".duel-card-mid");
        const names = Array.from(el.querySelectorAll(".duel-card-name"), (name) =>
          Math.round(name.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(name).lineHeight)),
        );
        return { score: mid && mid.scrollWidth <= mid.clientWidth + 1, names };
      });
      expect(fit, `${width}px, ${size}%`).toEqual({ score: true, names: [1, 1] });
    }
  }
});

test("the friends and played duels lists have the same space below their headings", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const friend = { id: 2, name: "Мечка 52", tag: "bear52", avatar: "bear", won: 5, lost: 5, drawn: 0 };
  await page.route("**/api/friends", (r) => r.fulfill({ json: { friends: [friend], requests: { in: [], out: [] } } }));
  await page.route("**/api/duels", (r) =>
    r.fulfill({ json: { yours: [], theirs: [], played: playedDuels(23, 10), playedAll: 23 } }),
  );
  await page.goto("/friends");
  const remove = page.getByRole("button", { name: "Премахни приятел", exact: true });
  await expect(remove).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const field = page.getByPlaceholder("@име или имейл");
  await field.fill("@owl");
  await field.blur();
  for (const [width, percent, columns] of [
    [320, 100, 1],
    [390, 100, 1],
    [900, 100, 2],
    [900, 150, 1],
    [1024, 150, 1],
    [1200, 150, 2],
    [1200, 200, 1],
    [1366, 187.5, 2],
    [1366, 200, 1],
    [1366, 100, 2],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;
    }, percent);
    await expect(page.locator(".friends-side")).toHaveCount(columns === 2 ? 1 : 0);
    await expect(field).toHaveValue("@owl");
    if (width >= 900) {
      const [bar, content] = await page.locator(".bar, .friends-page").evaluateAll((els) =>
        els.map((el) => {
          const { left, right } = el.getBoundingClientRect();
          return [left, right];
        }),
      );
      expect(content, `${width}px, ${percent}%`).toEqual(bar);
    }
    const lists = await page.locator(".friends h2, .duels-played h2").evaluateAll((titles) =>
      titles.map((title) => {
        const top = title.closest("section")?.querySelector("ol, ul")?.getBoundingClientRect().top ?? 0;
        const { fontFamily, fontSize, fontWeight, lineHeight } = getComputedStyle(title);
        return {
          font: [fontFamily, fontSize, fontWeight, lineHeight],
          top,
          gap: top - title.getBoundingClientRect().bottom,
        };
      }),
    );
    expect(lists.map((list) => Math.round(list.gap))).toEqual([12, 12]);
    expect(lists[0]?.font).toEqual(lists[1]?.font);
    if (columns === 2) expect(lists[0]?.top, `${width}px, ${percent}%`).toBe(lists[1]?.top);
  }
  // With larger type the action sits on a second line. „Готово“ mustn't pull the list up.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator(".friends-side")).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  await expect(page.locator("html")).toHaveClass(/\btight\b/);
  const before = await remove.boundingBox();
  expect(before?.height).toBeGreaterThanOrEqual(44);
  await remove.click();
  expect(await page.getByRole("button", { name: "Готово", exact: true }).boundingBox()).toEqual(before);
  // Going from the narrowest layout back to a desktop window must use the new gutters.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "150%";
  });
  await expect(page.locator("html")).toHaveClass(/\btighter\b/);
  await page.setViewportSize({ width: 1024, height: 844 });
  await expect(page.locator("html")).not.toHaveClass(/\btight\b/);
  await expect(page.locator(".friends-side")).toHaveCount(0);
});

test("every duel played, beyond the ten listed, in a dialog a page at a time", async ({ page }) => {
  // The server's answers made here: 23 played, the ten latest listed, the rest a page of ten at a time.
  await page.goto("/");
  expect((await page.request.post("/api/guest", { data: {} })).ok()).toBe(true);
  await page.route("**/api/duels", (r) =>
    r.fulfill({ json: { yours: [], theirs: [], played: playedDuels(23, 10), playedAll: 23 } }),
  );
  await page.route("**/api/duels/played?page=*", (r) => {
    const n = Number(new URL(r.request().url()).searchParams.get("page"));
    return r.fulfill({ json: { duels: playedDuels(23 - (n - 1) * 10, n === 3 ? 3 : 10), page: n, pages: 3 } });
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
  // A card there as in the list: the whole of it its questions, no name a link.
  await expect(box.locator(".duel-card").first().getByRole("link")).toHaveCount(0);
  const review = box.locator(".duel-card").first().locator(".duel-card-open");
  await expect(review).toHaveAccessibleName("Въпросите от дуела с Мария 13");
  await page.route("**/api/runs/13/review", (r) => r.fulfill({ json: { questions: [] } }));
  await review.press("Enter");
  await expect(page.locator(".review-sheet .review-of")).toContainText("Мария 13");
  await page.goBack();
  await expect(review).toBeFocused();
  await expect(box.locator(".pages-at")).toHaveText("Страница 2\u00a0от\u00a03");
  await box.locator(".sheet-head").getByRole("button", { name: "Затвори" }).click();
  await expect(box).toHaveCount(0);
});

test("a duel that is gone is said to be gone, to a guest too: not a sign-in", async ({ page }) => {
  await page.goto("/");
  expect((await page.request.post("/api/guest", { data: {} })).ok()).toBe(true);
  await page.goto("/duel/999999");
  await expect(page.getByRole("heading", { name: "Няма такава страница" })).toBeVisible();
});
