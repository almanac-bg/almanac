import {
  befriend,
  dayAs,
  givenUp,
  holdDay,
  linkedNames,
  own,
  playedBefore,
  playedFair,
  playRun,
  readText,
  showTag,
  startDay,
  tabBoxes,
} from "./play.ts";
import { expect, type Locator, test } from "./test.ts";

// On macOS WebKit visits links and buttons with Option+Tab.
const nextKey = (browser: string) => (browser === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");

test("a direct invitation shares only my tag and the game, and works without a share sheet or a clipboard", async ({
  page,
}) => {
  const me = await (await page.request.post("/api/guest", { data: {} })).json();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      value: () => Promise.reject(new DOMException("Dismissed", "AbortError")),
      configurable: true,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (s: string) => sessionStorage.setItem("copied", s) },
    });
  });
  const requests: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/friends/requests")) requests.push(req.url());
  });
  await page.goto("/friends");
  await page.getByRole("button", { name: "Сподели с приятел" }).click();
  const copied = () => page.evaluate(() => sessionStorage.getItem("copied"));
  expect(await copied()).toBeNull(); // closing the sheet left the clipboard alone
  await expect(page.locator(".add-friend input")).toHaveCount(0);
  await playedBefore(page, 1);
  await page.reload();
  await page.evaluate(() => Object.defineProperty(navigator, "share", { value: undefined }));
  await page.locator(".add-friend input").fill("elsewhere@example.com");
  const share = page.getByRole("button", { name: "Сподели покана" });
  await share.click();
  await expect(page.getByRole("status").filter({ hasText: "Поканата е копирана." })).toBeVisible();
  const text = await copied();
  expect(text).toContain(`@${me.user.tag}\n${new URL(page.url()).origin}/`);
  expect(text).not.toContain("elsewhere");
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await share.click();
  const manual = page.getByRole("textbox", { name: /Копирай поканата/ });
  await expect(manual).toHaveValue(text ?? "");
  await expect(manual).not.toBeEditable();
  await expect(page.locator(".add-friend input")).toHaveValue("elsewhere@example.com");
  expect(requests).toEqual([]);
});

test("a late friend's result neither holds up a review nor moves the question opened from a tile", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  await dayAs(page, (day) => {
    day.befriended = true;
  });
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/runs/*/friends", async (route) => {
    await held;
    await route.fulfill({ json: { friends: [{ name: "Фен", avatar: "fox", marks: "1".repeat(10) }] } });
  });
  await page.goto("/");
  await page.locator(".result-score .tile-tap").nth(5).press("Enter");
  const question = page.locator(".reviewed").nth(5);
  const top = () => question.evaluate((el) => el.getBoundingClientRect().top);
  await expect(question.locator(".ask")).toBeFocused();
  await expect(question.locator(".ask")).toHaveCSS("outline-style", "none");
  await expect(question.locator(".friends-on")).toHaveCount(0);
  const position = await top();
  release();
  await expect(question.locator(".friends-on")).toContainText("Фен");
  await expect(question.locator(".ask")).toBeFocused();
  expect(Math.abs((await top()) - position)).toBeLessThanOrEqual(1);
});

test("friends on the day: who has played it, and how each went", async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();

  // Ana plays the day with no friends yet: the day's board on her result opens on all България; among friends it says
  // she has none, with the way to Приятели to add some.
  await a.goto("/");
  await startDay(a);
  await playRun(a);
  await playedFair(a);
  await a.reload();
  const hersBoard = a.locator(".day-board");
  await expect(hersBoard.getByRole("tab", { name: "Всички" })).toHaveAttribute("aria-selected", "true");
  await hersBoard.getByRole("tab", { name: "Приятели" }).click();
  await expect(hersBoard).toContainText("Още нямаш приятели.");
  await expect(hersBoard.getByRole("link", { name: "Добави приятели" })).toHaveAttribute("href", "/friends");
  // Her own day is on the board all the same.
  await expect(hersBoard.locator(".rank-row.me")).toHaveCount(1);
  const ana = await a.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);

  // Bo asks her by her username, and she says yes. Днес is the day alone: the day's board comes with his result.
  await befriend(a, b);
  await b.goto("/");
  await expect(b.locator(".day-board")).toHaveCount(0);

  // He plays the day: one gold action, and under his result the day's board, open among friends: both of them, in
  // places, each with their score and squares, his own row marked.
  await startDay(b);
  await playRun(b);
  await expect(b.locator(".summary .score-n")).toBeVisible();
  await expect(b.locator(".summary .btn.primary")).toHaveCount(1);
  const friends = b.locator(".day-board");
  await expect(friends.getByRole("heading", { name: "Класация" })).toBeVisible();
  await expect(friends.getByRole("tab", { name: "Приятели" })).toHaveAttribute("aria-selected", "true");
  await expect(friends.locator(".rank-row")).toHaveCount(2);
  await expect(friends.locator(".rank-row .rank-place")).toHaveCount(2);
  await expect(friends.locator(".rank-row .mini")).toHaveCount(2);
  await expect(friends.locator(".rank-row.me .rank-you")).toHaveText(" ти");
  await expect(friends.locator(".rank-row").filter({ hasText: ana }).locator(".rank-score")).toHaveText(
    /^\d+\sточк[аи]$/,
  );
  // A face and a name, no seal on either.
  const row = friends.locator(".rank-row").filter({ hasText: ana });
  await expect(row.locator(".avatar")).toHaveCount(1);
  await expect(row.locator(".seal")).toHaveCount(0);
  // All България shows the best twenty and Bo himself. On a shared test day twenty other
  // players may already have Ana's score or better (equal scores share a place, not a row).
  const score = await readText(row.locator(".rank-n"));
  const all = friends.getByRole("tab", { name: "Всички" });
  await all.click();
  await expect(all).toHaveAttribute("aria-selected", "true");
  await expect(friends.locator(".rank-row.me")).toHaveCount(1);
  if (await row.count()) {
    await expect(row.locator(".rank-n")).toHaveText(score);
  } else {
    const top = (await friends.locator(".rank-row .rank-n").allTextContents()).slice(0, 20);
    expect(top).toHaveLength(20);
    expect(Math.min(...top.map(Number))).toBeGreaterThanOrEqual(Number(score));
  }

  // His questions gone over: under how Bulgaria did with each, how his friend did, as she played it: her face, her
  // sign and her name, in ink where she got it right; a „близо“ isn't right.
  const hers = await a.evaluate(async () =>
    ((await (await fetch("/api/day")).json()).run.trail as { right: boolean; void?: boolean }[]).map((m) =>
      m.void ? "void" : m.right ? "right" : "not",
    ),
  );
  const review = b.getByRole("dialog", { name: "Въпросите" });
  await b.getByRole("button", { name: "Прегледай въпросите" }).click();
  await expect(review.locator(".reviewed")).toHaveCount(10);
  for (const [n, mark] of hers.entries()) {
    const on = review.locator(`.reviewed[data-n="${n}"] .friends-on`);
    if (mark === "void") {
      await expect(on).toHaveCount(0);
      continue;
    }
    // One friend: no line over her, her sign says it.
    await expect(on.locator(".crowd-says")).toHaveCount(0);
    await expect(on.locator(".duel-q-side")).toHaveCount(1);
    await expect(on.locator(".duel-q-side")).toContainText(ana);
    await expect(on.locator(".duel-q-side.right")).toHaveCount(mark === "right" ? 1 : 0);
  }
  await review.getByRole("button", { name: "Затвори" }).click();

  // With many friends (as the server would send them), each question is two rows, those who got it and those who
  // didn't, each a few faces and names that opens to the whole list.
  await b.route("**/api/runs/*/friends", (route) =>
    route.fulfill({
      json: {
        friends: ["Стоян Тодоров", "Огнян Ангелов", "Мария", "Niki", "Йордан", "Елена99"].map((name, i) => ({
          name,
          avatar: "fox",
          marks: (i < 2 ? "1" : i === 2 ? "2" : "0").repeat(10),
        })),
      },
    }),
  );
  await b.getByRole("button", { name: "Прегледай въпросите" }).click();
  const first = review.locator(".reviewed").first();
  await expect(first.locator(".friends-on .crowd-says")).toHaveText(
    "От 6\u00a0твои приятели го познаха само Стоян Тодоров и Огнян Ангелов.",
  );
  const [knew, not] = [first.locator(".friends-row.right"), first.locator(".friends-row:not(.right)")];
  await expect(knew).toContainText("Стоян и Огнян");
  await expect(not).toContainText("Мария, Niki и още 2");
  await expect(not.locator(".friends-faces .avatar")).toHaveCount(4);
  await expect(not).toHaveAttribute("aria-expanded", "false");
  await expect(first.locator(".friends-list").last()).toBeHidden();
  await not.click();
  await expect(not).toHaveAttribute("aria-expanded", "true");
  const list = first.locator(".friends-list:not(.right)");
  await expect(list).toBeVisible();
  await expect(list.locator(".friends-chip")).toHaveText(["◩Мария: Близо", "Niki", "Йордан", "Елена99"]);
  await review.getByRole("button", { name: "Затвори" }).click();
  await b.unroute("**/api/runs/*/friends");

  // Приятели is the people and the duels: the day's board isn't there.
  await b.goto("/friends");
  await expect(b.locator(".friend")).toHaveCount(1);
  await expect(b.locator(".day-board")).toHaveCount(0);
});

test("friends by tag: a name and a tag of one's own, a request, a yes", async ({ browser }, info) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const tag = `ana.p_${info.project.name.slice(0, 3)}${Date.now() % 100000}`;

  // Ana becomes a player, and takes a full name and a tag (hers alone, with a dot in it).
  await showTag(a);
  await a.goto("/settings");
  const ana = own("Ана Петрова");
  await a.getByLabel("Име", { exact: true }).fill(ana);
  await a.getByLabel("Потребителско име", { exact: true }).fill(`@${tag}`);
  await a.getByRole("button", { name: "Запази" }).click();
  await expect(a.getByText("Запазено.")).toBeVisible();
  // A tag the game doesn't take: its rule in the game's words (not the browser's), the last „Запазено.“ gone.
  await a.getByLabel("Потребителско име", { exact: true }).fill("мечка");
  await expect(a.getByText("Запазено.")).toHaveCount(0);
  await a.getByRole("button", { name: "Запази" }).click();
  await expect(a.locator("form .bad")).toHaveText(/^Потребителското име трябва да е от 3 до 20 знака/);
  await a.getByLabel("Потребителско име", { exact: true }).fill(`@${tag}`);
  await a.goto("/me");
  await expect(a.locator(".me-tag")).toHaveText(`@${tag}`);
  // And in Приятели, under the way to add one: the tag a friend adds her by, without a trip to Профил.
  await a.goto("/friends");
  await expect(a.locator(".own-tag")).toHaveText(`Твоето потребителско име е @${tag}.`);

  // Bo asks her by that tag; an unknown tag is said to be unknown. A guest who hasn't finished a game is told to play
  // one first: a request is a player's.
  await showTag(b);
  await expect(b.getByRole("heading", { name: "Десет въпроса за двама" })).toBeVisible();
  const share = b.getByRole("button", { name: "Сподели с приятел" });
  await expect(share).toBeFocused();
  await expect(share).toHaveAccessibleDescription(/^Твоето потребителско име е @/);
  await expect(b.getByRole("button", { name: "Добави", exact: true })).toHaveCount(0);
  await expect(b.locator(".friends").getByRole("link", { name: "Към днешния брой" })).toHaveAttribute("href", "/");
  await expect(b.locator(".friends").getByRole("link", { name: "Влез с имейл" })).toHaveAttribute("href", "/signin");
  await playedBefore(b, 1);
  await b.reload();
  // The field's hint is whole at every width: the button goes under the field before the hint is cut.
  const field = b.getByLabel("Потребителско име или имейл на приятел");
  for (const width of [320, 390, 430, 1366]) {
    await b.setViewportSize({ width, height: 800 });
    const room = await field.evaluate(async (el: HTMLInputElement) => {
      const s = getComputedStyle(el);
      const hint = getComputedStyle(el, "::placeholder");
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return 0;
      // Measured in the hint's own font: a canvas draws in a fallback (wider on Linux) until that font has loaded.
      const font = `${hint.fontWeight} ${hint.fontSize} ${hint.fontFamily}`;
      await document.fonts.load(font, el.placeholder);
      ctx.font = font;
      // From the field's own box, not clientWidth: Chromium's for an <input> already leaves its padding out.
      const edges = ["borderLeftWidth", "paddingLeft", "paddingRight", "borderRightWidth"] as const;
      const inner = el.getBoundingClientRect().width - edges.reduce((sum, edge) => sum + parseFloat(s[edge]), 0);
      return inner - ctx.measureText(el.placeholder).width;
    });
    expect(room, `the hint at ${width}px`).toBeGreaterThanOrEqual(0);
  }
  // Nothing typed: said in the game's words, the cursor in the field.
  await b.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(b.getByRole("alert")).toHaveText("Въведи потребителско име или имейл.");
  await expect(b.getByLabel("Потребителско име или имейл на приятел")).toBeFocused();
  await b.getByLabel("Потребителско име или имейл на приятел").fill("@nosuch_player_here");
  await b.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(b.getByText("Няма играч с такова потребителско име.")).toBeVisible();
  await b.getByLabel("Потребителско име или имейл на приятел").fill(`@${tag.toUpperCase()}`);
  await b.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(b.getByText(`Поканата до ${ana} е изпратена.`)).toBeVisible();
  await expect(b.locator(".waiting")).toContainText(ana);
  // By email: no letter goes, and it says so; what brings someone who doesn't play yet is today's issue and Bo's
  // username, shared.
  await b.getByLabel("Потребителско име или имейл на приятел").fill("not-a-player@example.com");
  await b.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(b.getByRole("status").filter({ hasText: "Писмо не пращаме." })).toBeVisible();
  await b.evaluate(() => {
    const w = window as unknown as { sent: string[] };
    w.sent = [];
    navigator.share = async (d?: ShareData) => void w.sent.push(d?.text ?? "");
  });
  await b.getByRole("button", { name: "Сподели покана" }).click();
  await expect
    .poll(() => b.evaluate(() => (window as unknown as { sent: string[] }).sent))
    .toEqual([
      expect.stringMatching(
        /^Кой от двама ни ще събере повече точки\?\nДобави ме в АЛМАНАХ за дуел — @\S+\nhttps?:\/\/\S+\/$/,
      ),
    ]);
  await b
    .locator(".waiting li", { hasText: "not-a-player@example.com" })
    .getByRole("button", { name: "Отмени" })
    .click();
  await expect(b.locator(".waiting")).not.toContainText("not-a-player@example.com");
  // What was said of the request goes with it: it no longer holds.
  await expect(b.locator(".add-friend")).not.toContainText("Писмо не пращаме.");
  await expect(b.getByRole("button", { name: "Сподели покана" })).toHaveCount(1);
  // Adding and the requests sent each a section, headed as every section of the page is.
  await expect(b.locator(".sect-head h2")).toContainText(["Добави приятел", "Изпратени покани (1)"]);
  // Its name a link as every player's name is: one rule for all of them, never underlined only in part.
  expect(await linkedNames(b)).toEqual([]);

  // Ana sees a number on Приятели in the bar and the request there, and says yes.
  await a.goto("/");
  const bar = a.getByRole("navigation", { name: "Основна навигация" });
  await expect(bar.getByRole("link", { name: "Приятели (едно те чака)" })).toBeVisible();
  await bar.getByRole("link", { name: /Приятели/ }).click();
  await expect(a).toHaveURL(/\/friends$/);
  // Opened: the number stays while the request waits for her answer (it counts what waits, not what's new).
  await expect(bar.getByRole("link", { name: "Приятели (едно те чака)" })).toBeVisible();
  // Who asks, as every row of players has them: the avatar, the name (a way to their profile), and the ask under it.
  await expect(a.locator(".invitation a.who .avatar")).toHaveCount(1);
  await expect(a.locator(".invitation .invitation-line")).toHaveText("Иска да сте приятели.");
  // At the page's top while it waits; answered, it goes, and the friend is on the list.
  await a.locator(".invitation").getByRole("button", { name: "Приеми" }).click();
  await expect(a.locator(".friend")).toHaveCount(1);
  await expect(a.locator(".invitation")).toHaveCount(0);
  await b.reload();
  // One friend of that name: the name alone, the @username left to her profile.
  await expect.poll(() => readText(b.locator(".friend .friend-name"))).toMatch(new RegExp(`^${ana}`));
  await expect(b.locator(".friend .friend-tag")).toBeHidden();
  // The avatar level with the name, however tall the row: never centred on the row, below the name.
  const [face, name] = await Promise.all([
    b.locator(".friend .avatar").boundingBox(),
    b.locator(".friend .friend-text").boundingBox(),
  ]);
  expect(Math.abs((face?.y ?? 0) - (name?.y ?? 99))).toBeLessThanOrEqual(6);

  // Bo hears of her yes in Приятели, once, over his friends; nothing over the day (Днес is the issue).
  const yes = b.locator(".friends .accepted-notice");
  await expect(yes).toHaveText(`${ana} прие поканата ти за приятелство.`);
  await b.reload();
  await expect(b.locator(".friend")).toHaveCount(1);
  await expect(yes).toHaveCount(0);
  // Nor on another device of his: told once is told everywhere (play.ToldAccepted).
  const other = await (await browser.newContext({ storageState: await b.context().storageState() })).newPage();
  await other.goto("/friends");
  await expect(other.locator(".friend")).toHaveCount(1);
  await expect(other.locator(".friends .accepted-notice")).toHaveCount(0);
  await other.context().close();
  await b.goto("/");
  await expect(b.locator(".day")).toBeVisible();
  await expect(b.locator(".notices")).toBeEmpty();

  // Her face and name in Приятели are one link. The duel stays a separate action.
  await b.goto("/friends");
  const friend = b.locator(".friend");
  await expect(friend.getByRole("link")).toHaveCount(1);
  await friend.locator(".avatar").click();
  await expect(b.locator(".me-tag")).toHaveText(`@${tag}`);
  await b.goBack();
  await expect(friend.getByRole("button", { name: /Дуел/ })).toBeVisible();
  // Back after using the keyboard continues at the same friend's duel, not at the top of the list.
  await friend.getByRole("link").press("Enter");
  await expect(b.locator(".me-tag")).toHaveText(`@${tag}`);
  await b.goBack();
  await expect(friend.getByRole("link")).toBeFocused();
  await b.keyboard.press(nextKey(info.project.name));
  await expect(friend.getByRole("button", { name: /Дуел/ })).toBeFocused();
  // Her name takes him to the same page, by her tag, dot and all; the address works on a reload too.
  await friend.locator(".name-words").click();
  await expect(b).toHaveURL(new RegExp(`/players/${tag.replace(".", "\\.")}$`));
  await expect(b.locator(".me-tag")).toHaveText(`@${tag}`);
  await b.reload();
  await expect(b.locator(".me-tag")).toHaveText(`@${tag}`);
});

test("a request turned down, a friend removed", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await showTag(a);
  await b.goto("/");
  await playedBefore(b, 1);
  const tag = await a.evaluate(async () => (await (await fetch("/api/me")).json()).user.tag as string);
  const ask = async () => {
    await b.goto("/friends");
    await b.getByLabel("Потребителско име или имейл на приятел").fill(`@${tag}`);
    await b.getByRole("button", { name: "Добави", exact: true }).click();
    await expect(b.getByText(/^Поканата до .+ е изпратена\.$/)).toBeVisible();
  };
  await ask();

  // Ana says no: the request is gone from both.
  await a.reload();
  await a.locator(".invitation").getByRole("button", { name: "Откажи" }).click();
  await expect(a.locator(".invitation")).toHaveCount(0);
  await b.reload();
  await expect(b.locator(".waiting")).toHaveCount(0);

  // He asks again, she says yes; then she removes him, and they're friends no more on either side.
  await ask();
  await a.reload();
  await a.locator(".invitation").getByRole("button", { name: "Приеми" }).click();
  await expect(a.locator(".friend")).toHaveCount(1);
  await a.getByRole("button", { name: "Премахни приятел" }).click();
  // Asked first: „Отказ“ leaves him there.
  await a.locator(".friend").getByRole("button", { name: "Премахни" }).click();
  const sure = a.getByRole("dialog");
  await expect(sure.getByRole("heading")).toHaveText(/^Премахваш ли .+ от приятелите си\?$/);
  await sure.getByRole("button", { name: "Отказ" }).click();
  await expect(a.getByRole("dialog")).toHaveCount(0);
  await expect(a.locator(".friend")).toHaveCount(1);
  // Said yes to, it's done at once.
  await a.locator(".friend").getByRole("button", { name: "Премахни" }).click();
  await a.getByRole("dialog").getByRole("button", { name: "Премахни" }).click();
  await expect(a.locator(".friend")).toHaveCount(0);
  await b.reload();
  await expect(b.getByRole("heading", { name: "Десет въпроса за двама" })).toBeVisible();
});

test("a friend just accepted is on the day's board at once", async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  for (const p of [a, b]) {
    await p.goto("/");
    await startDay(p);
    await playRun(p);
    await playedFair(p);
  }
  const bo = await b.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);
  // Ana says yes in Приятели (befriend), and the day's board on her result is among the two of them, Bo on it.
  await befriend(a, b);
  await a.goto("/");
  const board = a.locator(".day-board");
  await expect(board.getByRole("tab", { name: "Приятели" })).toHaveAttribute("aria-selected", "true");
  await expect(board.locator(".rank-row").filter({ hasText: bo })).toHaveCount(1);
  await expect(board.locator(".rank-row")).toHaveCount(2);
});

test("back from a player returns to the chosen board and the row opened there", async ({ page, browserName }) => {
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  const player = { name: "Лисица", avatar: "fox", tag: "reader", points: 880 };
  const top = Array.from({ length: 20 }, (_, i) =>
    i === 12 ? player : { name: `Кит ${i + 1}`, points: 1000 - 10 * i, tag: `whale${i + 1}` },
  );
  const me = { name: "Бухал", points: 0, me: true };
  await dayAs(page, (day) => {
    day.board = { ...(day.board as object), players: 21, top, mine: me, place: 21 };
    day.friends = [player, me];
  });
  await page.route("**/api/players/reader", (route) => route.fulfill({ json: { ...player, ranks: [] } }));
  await page.goto("/");
  const board = page.locator(".day-board");
  const friends = board.getByRole("tab", { name: "Приятели" });
  const all = board.getByRole("tab", { name: "Всички" });
  await expect(friends).toHaveAttribute("aria-selected", "true");
  await all.click();
  const row = board.locator(".rank-row").filter({ hasText: player.name });
  const position = () => row.evaluate((el) => el.getBoundingClientRect().top);
  // A browser can round the scroll position to a whole pixel.
  const backAt = (top: number) => expect.poll(async () => Math.abs((await position()) - top)).toBeLessThanOrEqual(0.5);
  await page.evaluate(() => document.fonts.ready);
  await row.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const before = await position();
  await row.getByRole("link").press("Enter");
  await expect(page.locator(".me-tag")).toHaveText("@reader");
  // Another player went ahead while the profile was open. The old scroll offset now points at someone else.
  top.splice(1, 0, { name: "Мечка", points: 995, tag: "bear" });
  top.pop();
  const release = await holdDay(page);
  await page.goBack();
  await expect(all).toHaveAttribute("aria-selected", "true");
  await backAt(before);
  await expect(row.getByRole("link")).toBeFocused();
  // The keyboard has already moved on when the new standings arrive.
  await page.keyboard.press(nextKey(browserName));
  const next = board.getByRole("link", { name: "Кит 14" });
  await expect(next).toBeFocused();
  await expect(next).toHaveCSS("text-decoration-line", "underline");
  await expect(next).toHaveCSS("outline-style", "none");
  release();
  await expect(row.locator(".rank-place")).toHaveText("14");
  await expect(next).toBeFocused();
  await backAt(before);

  // The shorter list kept the tabs in place. Its row stays there on Back too.
  await all.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await friends.click();
  const short = await position();
  await row.locator(".avatar").click();
  await expect(page.locator(".me-tag")).toHaveText("@reader");
  await page.goBack();
  await expect(friends).toHaveAttribute("aria-selected", "true");
  await backAt(short);
  await expect(row.getByRole("link")).not.toBeFocused();

  // Widening the window moves the board to a second column, above its old position.
  await row.locator(".avatar").click();
  await expect(page.locator(".me-tag")).toHaveText("@reader");
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goBack();
  await expect(friends).toHaveAttribute("aria-selected", "true");
  await expect(row).toBeInViewport({ ratio: 1 });

  // A fresh visit through the navigation still opens among friends.
  await all.click();
  await row.locator(".avatar").click();
  await expect(page.locator(".me-tag")).toHaveText("@reader");
  await page.getByRole("navigation", { name: "Основна навигация" }).getByRole("link", { name: "Днес" }).click();
  await expect(friends).toHaveAttribute("aria-selected", "true");
});

test("the day board tabs stay under the pointer when the other list is shorter", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  const me = { name: "Бухал", points: 400, me: true };
  const top = Array.from({ length: 20 }, (_, i) => ({ name: `Кит ${i + 1}`, points: 1000 - 10 * i }));
  await dayAs(page, (day) => {
    day.board = { ...(day.board as object), players: 21, top, mine: me, place: 21 };
    day.friends = [me];
  });
  await page.goto("/");
  const tabs = page.getByRole("tablist", { name: "Класация сред" });
  const friends = tabs.getByRole("tab", { name: "Приятели", exact: true });
  await expect(friends).toHaveAttribute("aria-selected", "true");
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await tabs.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const short = await tabBoxes(tabs);
    const height = () => page.evaluate(() => document.documentElement.scrollHeight);
    const initial = await height();
    await tabs.getByRole("tab", { name: "Всички", exact: true }).click();
    await expect(page.locator(".day-board .rank-row")).toHaveCount(21);
    expect(await tabBoxes(tabs)).toEqual(short);
    // On a phone, bring the tabs near the top. The short list would now end halfway up the screen.
    await tabs.evaluate((el) => scrollBy({ top: el.getBoundingClientRect().top - 100, behavior: "instant" }));
    const long = await tabBoxes(tabs);
    await friends.click();
    await expect(page.locator(".day-board .rank-row")).toHaveCount(1);
    expect(await tabBoxes(tabs)).toEqual(long);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await expect.poll(height).toBe(initial);
  }
});

// On the narrowest phone, at the usual text and at twice it, the day played: the day's board's rows hold their score
// and small squares on both its tabs, nothing goes sideways, and Приятели holds the way to add a friend, still without
// one.
test("the day's board at 320 px, the day played: the rows hold their squares, and a friend is a field away", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext({ viewport: { width: 320, height: 568 }, bypassCSP: true })).newPage();
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  for (const percent of [100, 200]) {
    // Twice the text from the page's start, as a phone set to large text gives it (CSP lets the test add a style).
    if (percent !== 100)
      await page.addInitScript((p) => {
        const style = document.createElement("style");
        style.textContent = `html { font-size: ${p}% !important; }`;
        new MutationObserver(() => document.head && !style.isConnected && document.head.append(style)).observe(
          document,
          { childList: true, subtree: true },
        );
      }, percent);
    await page.goto("/friends");
    if (percent !== 100) {
      await expect(page.locator("html")).toHaveCSS("font-size", `${(16 * percent) / 100}px`);
      await expect(page.locator("html")).toHaveClass(/\btight\b/);
    }
    await expect(page.locator(".add-friend").getByRole("textbox")).toBeVisible();
    await expect(page.getByRole("tab")).toHaveCount(0);
    await page.goto("/");
    for (const tab of ["Приятели", "Всички"]) {
      await page.locator(".day-board").getByRole("tab", { name: tab }).click();
      const rows = page.locator(".day-board .rank-row");
      await expect(rows.first().locator(".mini")).toBeVisible();
      const flaws = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth)
          out.push(`the page ${document.documentElement.scrollWidth}px`);
        for (const row of document.querySelectorAll(".day-board .rank-row")) {
          const edge = row.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(row).paddingRight);
          for (const el of row.querySelectorAll("*"))
            if (el.getBoundingClientRect().right > edge + 1) out.push(`${el.className} past its row`);
        }
        return out;
      });
      expect(flaws, `${tab} at ${percent} %`).toEqual([]);
    }
  }
});

test("a day isn't rubbed in: a place on the board of all България only in its upper half, past a first day", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  // The day as the server says it, its board as 53 played it, the player's own row with 3 right or none, high or
  // low, on a first day or past it; Днес opened again from another place, so that it asks for the day. Only a place in
  // the upper half, with some right, past a first day, is said: else how many played.
  const row = (name: string, rights: number, me = false) => ({ name, points: rights * 100, me });
  for (const [rights, place, firstDay] of [
    [3, 20, false],
    [0, 53, false],
    [3, 20, true],
    [3, 40, false],
  ] as const) {
    await page.route("**/api/day", async (route) => {
      const day = await (await route.fetch()).json();
      day.friends = [];
      day.befriended = false;
      day.firstDay = firstDay;
      day.board = {
        ...day.board,
        players: 53,
        place,
        top: [row("Ана", 9), row("Бо", 8)],
        mine: row("Аз", rights, true),
      };
      await route.fulfill({ json: day });
    });
    await page.locator("nav.places-foot").getByRole("link", { name: "Алманах" }).click();
    await page.locator("nav.places-foot").getByRole("link", { name: "Днес" }).click();
    // No friends: the board opens on all България.
    const board = page.locator(".day-board");
    await expect(board.getByRole("tab", { name: "Всички" })).toHaveAttribute("aria-selected", "true");
    await expect(board.locator(".board-note")).toHaveText(
      rights && place === 20 && !firstDay ? /^В България си на 20\S* място от 53\.$/ : "Днес играха 53 души.",
    );
    await page.unroute("**/api/day");
  }
});

// The first open on a slow line (a notification's tap, cold): „Зареждане…“ until the lists come, then the page whole, never the
// friends' heading alone, pushed down as the requests and duels come above it. A new visitor's page is there at once.
test("Приятели's first open waits for its lists whole; a new visitor's page is there at once", async ({ page }) => {
  await page.goto("/friends");
  const intro = page.locator(".friends");
  await expect(intro).toContainText("За да изпратиш покана, първо завърши една игра");
  await expect(intro.getByRole("link", { name: "Към днешния брой" })).toHaveAttribute("href", "/");
  await expect(intro.getByRole("link", { name: "влез с имейл" })).toHaveAttribute("href", "/signin");
  await expect(intro.getByRole("button", { name: "Добави приятел" })).toHaveCount(0);
  await expect(intro.getByRole("button", { name: "Как да ме добавят?" })).toBeVisible();
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  let come = () => {};
  const held = new Promise<void>((done) => {
    come = done;
  });
  await page.route("**/api/friends", async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(page.locator(".screen").getByText("Зареждане…", { exact: true })).toBeVisible();
  await expect(page.locator(".sect")).toHaveCount(0);
  come();
  await expect(page.locator(".sect.friends h2")).toHaveText("Приятели");
  await expect(page.locator(".own-tag")).toBeVisible();
  await expect(page.getByLabel("Потребителско име или имейл на приятел")).toHaveCount(0);
  await expect(page.locator(".screen").getByText("Зареждане…", { exact: true })).toHaveCount(0);
});

test.describe("on a 320 × 568 phone", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

  test("what a tap brings up shows above the places at the foot, never behind them", async ({ page }) => {
    test.setTimeout(90_000);
    // What came up, scrolled into sight by the one helper (ui.ts, inSight), whose margin keeps it clear of the places
    // wherever it is on the page: its foot over theirs once it has scrolled there.
    const clear = (what: string) =>
      expect
        .poll(
          () =>
            page
              .locator(what)
              .last()
              .evaluate((el) => {
                const places = document.querySelector(".places-foot")?.getBoundingClientRect();
                const top = places?.top ?? innerHeight;
                const room = Number.parseFloat(getComputedStyle(el.closest(".in-sight") ?? el).scrollMarginBottom);
                return el.getBoundingClientRect().bottom <= top && room >= (places?.height ?? 0);
              }),
          { message: what },
        )
        .toBe(true);
    // A tap as a thumb makes it: on what it taps, just over the places, where what it brings up has no room below.
    const tap = async (what: Locator) => {
      await what.evaluate((el) => {
        const foot = document.querySelector(".places-foot")?.getBoundingClientRect().top ?? innerHeight;
        scrollBy(0, el.getBoundingClientRect().bottom - foot + 4);
      });
      await what.click();
    };
    // The guest's own tag and the button below it arrive together, above the bottom navigation.
    await page.goto("/friends");
    await tap(page.getByRole("button", { name: "Как да ме добавят?" }));
    await clear(".friend-invite button");
    await expect(page.locator(".own-tag")).toBeInViewport({ ratio: 1 });
    await playedBefore(page, 1);
    await page.goto("/friends");
    // „Добави“'s answer, under the field.
    await page.getByLabel("Потребителско име или имейл на приятел").fill("@nobody_here_at_all");
    await tap(page.getByRole("button", { name: "Добави", exact: true }));
    await clear(".add-friend .bad");
    // „Изтрий профила“'s ask, at Настройки' foot.
    await page.goto("/settings");
    await tap(page.getByRole("button", { name: "Изтрий профила" }));
    await clear(".settings .btn.danger");
  });
});
