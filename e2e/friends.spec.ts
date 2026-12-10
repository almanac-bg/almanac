import { aGuest, befriend, linkedNames, own, playedBefore, playedFair, playRun, readText, startDay } from "./play.ts";
import { expect, type Locator, test } from "./test.ts";

test("friends on the day: who has played it, and how each went", async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();

  // Ana plays the day with no friends yet: her rivals say she has none, with the way to Приятели to add some.
  await a.goto("/");
  await startDay(a);
  await playRun(a);
  await playedFair(a);
  await a.reload();
  const alone = a.locator(".rivals");
  await expect(alone).toContainText("Още нямаш приятели.");
  await expect(alone.getByRole("link", { name: "Добави приятели" })).toHaveAttribute("href", "/friends");
  const ana = await a.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);

  // Bo asks her by her username, and she says yes. Днес is the day alone: the rivals come with his result.
  await befriend(a, b);
  await b.goto("/");
  await expect(b.locator(".rivals")).toHaveCount(0);

  // He plays the day: one gold action, and under his result his rival: Ana, by her first name and face, his score
  // against hers and who won, opened to the ten side by side.
  await startDay(b);
  await playRun(b);
  await expect(b.locator(".summary .score-n")).toBeVisible();
  await expect(b.locator(".summary .slab")).toHaveCount(1);
  const rivals = b.locator(".rivals");
  await expect(rivals.getByRole("heading", { name: "Днешните съперници" })).toBeVisible();
  const row = rivals.locator(".match-list > li");
  await expect(row).toHaveCount(1);
  await expect(row.locator(".m-name")).toContainText(ana.split(" ")[0] ?? ana);
  await expect(row.locator(".m-score")).toHaveText(/^\d+:\d+$/);
  await expect(row.locator(".m-word")).toHaveText(/^(Победа|Загуба|Равно)/);
  await expect(row.locator(".lane")).toHaveCount(2);
  await expect(row.locator(".lane").first().locator("i")).toHaveCount(10);
  // A face and a name, no seal (the owner, 2026-11-22).
  await expect(row.locator(".avatar")).toHaveCount(1);
  await expect(row.locator(".seal")).toHaveCount(0);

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
    await expect(on.locator(".q-side")).toHaveCount(1);
    await expect(on.locator(".q-side")).toContainText(ana);
    await expect(on.locator(".q-side.right")).toHaveCount(mark === "right" ? 1 : 0);
  }
  await review.getByRole("button", { name: "Затвори" }).click();

  // With many friends (as the server would send them), each question is two rows, those who got it and those who
  // didn't, each a few faces and names that opens to the whole list.
  await b.route("**/api/runs/*/friends", (route) =>
    route.fulfill({
      json: {
        friends: ["Стоян Тодоров", "Огнян Ангелов", "Мария", "Niki", "Йордан", "Елена99"].map((name, i) => ({
          name,
          face: i,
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

  // Приятели is the people: the day's rivals aren't there.
  await b.goto("/friends");
  await expect(b.locator(".friend")).toHaveCount(1);
  await expect(b.locator(".rivals")).toHaveCount(0);
});

test("friends by tag: a name and a tag of one's own, a request, a yes", async ({ browser }, info) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const tag = `ana.p_${info.project.name.slice(0, 3)}${Date.now() % 100000}`;

  // Ana becomes a player, and takes a full name and a tag (hers alone, with a dot in it).
  await aGuest(a);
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
  await a.goto("/almanac");
  await expect(a.locator(".tp-tag")).toHaveText(`@${tag}`);
  // And in Приятели, once she has played, under the way to add one: the tag a friend adds her by, without a trip to
  // the Алманах.
  await playedBefore(a, 1);
  await a.goto("/friends");
  await expect(a.locator(".own-tag")).toHaveText(`Твоето потребителско име е @${tag}.`);

  // Bo asks her by that tag; an unknown tag is said to be unknown. A guest who hasn't finished a game is shown the
  // day first, and no field: a request is a player's.
  await aGuest(b);
  await b.goto("/friends");
  await expect(b.getByText("Първо изиграй днешните 10. После добави приятели по потребителско име.")).toBeVisible();
  await expect(b.locator(".friends .day-first")).toHaveAttribute("href", "/");
  await expect(b.getByLabel("Потребителско име или имейл на приятел")).toHaveCount(0);
  await playedBefore(b, 1);
  await b.reload();
  await expect(b.getByText("Още нямаш приятели тук. Добави някого по потребителско име или имейл.")).toBeVisible();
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
  // A name where the username goes: said how one is found.
  await b.getByLabel("Потребителско име или имейл на приятел").fill("Ана");
  await b.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(b.getByRole("alert")).toHaveText(/^Търси се по потребителско име/);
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
  await b.getByRole("button", { name: "Сподели", exact: true }).click();
  await expect
    .poll(() => b.evaluate(() => (window as unknown as { sent: string[] }).sent))
    .toEqual([expect.stringMatching(/^Играй днешния брой на АЛМАНАХ и ме добави: @\S+\nhttps?:\/\/\S+\/$/)]);
  await b
    .locator(".waiting li", { hasText: "not-a-player@example.com" })
    .getByRole("button", { name: "Отмени" })
    .click();
  await expect(b.locator(".waiting")).not.toContainText("not-a-player@example.com");
  // The groups, adding and the requests sent each a section, headed as every section of the page is.
  await expect(b.locator(".section-h")).toHaveText(["Групи", "Добави приятел", "Изпратени покани"]);
  // Its name a link as every player's name is: one rule for all of them, never underlined only in part.
  expect(await linkedNames(b)).toEqual([]);

  // Ana sees the dot on Приятели in the bar and the request there, and says yes.
  await a.goto("/");
  const bar = a.getByRole("navigation", { name: "Основна навигация" });
  await expect(bar.getByRole("link", { name: /Приятели/ })).toHaveClass(/news/);
  await bar.getByRole("link", { name: /Приятели/ }).click();
  await expect(a).toHaveURL(/\/friends$/);
  // Opened: the dot goes at once, though the request still waits for her answer.
  await expect(bar.getByRole("link", { name: /Приятели/ })).not.toHaveClass(/news/);
  // Who asks, as every row of players has them: the avatar, the name (a way to their profile), and the ask under it.
  await expect(a.locator(".invitation a.row-who .avatar")).toHaveCount(1);
  await expect(a.locator(".invitation .invitation-line")).toHaveText("Иска да сте приятели.");
  // At the page's top while it waits; answered, it goes, and the friend is on the list.
  await a.locator(".invitation").getByRole("button", { name: "Приеми" }).click();
  await expect(a.locator(".friend")).toHaveCount(1);
  await expect(a.locator(".invitation")).toHaveCount(0);
  await b.reload();
  // On the month's sheet, her full name (Днес says the first), the @username left to her profile.
  await expect.poll(() => readText(b.locator(".friend .friend-name"))).toBe(ana);
  await expect(b.locator(".friend .friend-tag")).toBeHidden();
  // The avatar level with the name, however tall the row: never centred on the row, below the name.
  const [face, name] = await Promise.all([
    b.locator(".friend .avatar").boundingBox(),
    b.locator(".friend .friend-name b").boundingBox(),
  ]);
  expect(Math.abs((face?.y ?? 0) - (name?.y ?? 99))).toBeLessThanOrEqual(6);

  // Bo hears of her yes in Приятели, once, over his friends; nothing over the day (Днес is the issue and the streak).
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

  // Her name in Приятели takes him to her page, by her tag, dot and all; and the page opens by it at once too.
  await b.goto("/friends");
  await b.locator(".friend a.friend-name").click();
  await expect(b).toHaveURL(new RegExp(`/players/${tag.replace(".", "\\.")}$`));
  await expect(b.locator(".tp-tag")).toHaveText(`@${tag}`);
  await b.reload();
  await expect(b.locator(".tp-tag")).toHaveText(`@${tag}`);
});

test("a request turned down, a friend removed", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  for (const p of [a, b]) await aGuest(p);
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
  await expect(b.getByText("Още нямаш приятели тук. Добави някого по потребителско име или имейл.")).toBeVisible();
});

test("a friend just accepted is among the day's rivals at once", async ({ browser }) => {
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
  // Ana says yes in Приятели (befriend), and Bo is her rival on her result.
  await befriend(a, b);
  await a.goto("/");
  const rows = a.locator(".rivals .match-list > li");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator(".m-name")).toContainText(bo.split(" ")[0] ?? bo);
});

// On the narrowest phone, at the usual text and at twice it, the day played: a rival's row holds the names, the
// scores and the ten side by side, nothing goes sideways, and Приятели holds the way to add a friend, still without
// one.
test("the day's rivals at 320 px: a row holds its scores and its ten, and a friend is a field away", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext({ viewport: { width: 320, height: 568 }, bypassCSP: true })).newPage();
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  // A rival with a long name, as the server would give one who played the day.
  await page.route("**/api/day", async (route) => {
    const day = await (await route.fetch()).json();
    const trail = Array.from({ length: 10 }, (_, i) => ({ right: i % 3 !== 0 }));
    day.friends = [
      { name: "Александрина Константинова", tag: "aleksandrina", rights: 7, of: 10, place: 1, face: 3, trail },
      { ...day.board.mine, me: true, place: 2 },
    ];
    await route.fulfill({ json: day });
  });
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
    // Днес by its place, so that it asks for the day (a page loaded anew has it in its HTML).
    await page.locator("nav.places-foot").getByRole("link", { name: "Днес" }).click();
    await expect(page.locator(".rivals .lane")).toHaveCount(2);
    const flaws = await page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth)
        out.push(`the page ${document.documentElement.scrollWidth}px`);
      for (const row of document.querySelectorAll(".match-list > li")) {
        const edge = row.getBoundingClientRect().right;
        for (const el of row.querySelectorAll("*"))
          if (el.getBoundingClientRect().right > edge + 1) out.push(`${el.className} past its row`);
      }
      return out;
    });
    expect(flaws, `at ${percent} %`).toEqual([]);
  }
});

test("where the player stands in all България: one line under the rivals, from two players", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  // The day as the server says it, with 53 played it or the player alone, high or low, with none right or some;
  // Днес opened again from another place, so that it asks for the day.
  for (const [players, place, said] of [
    [53, 20, /^В България: 20\S+ място от 53$/],
    [53, 53, /^В България: 53\S+ място от 53$/],
    [1, 1, null],
  ] as const) {
    await page.route("**/api/day", async (route) => {
      const day = await (await route.fetch()).json();
      day.board = { ...day.board, players, place };
      await route.fulfill({ json: day });
    });
    await page.locator("nav.places-foot").getByRole("link", { name: "Алманах" }).click();
    await page.locator("nav.places-foot").getByRole("link", { name: "Днес" }).click();
    await expect(page.locator(".rivals")).toBeVisible();
    if (said) await expect(page.locator(".place-line")).toHaveText(said);
    else await expect(page.locator(".place-line")).toHaveCount(0);
    await page.unroute("**/api/day");
  }
});

// The first open on a slow line (a notification's tap, cold): „…“ until the lists come, then the page whole, never the
// friends' heading alone, pushed down as the requests come above it. A new visitor's page is there at once.
test("Приятели's first open waits for its lists whole; a new visitor's page is there at once", async ({ page }) => {
  await page.goto("/friends");
  await expect(page.locator(".friends .day-first")).toBeVisible();
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  await playedBefore(page, 1);
  let come = () => {};
  const held = new Promise<void>((done) => {
    come = done;
  });
  await page.route("**/api/friends", async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(page.locator(".screen").getByText("…", { exact: true })).toBeVisible();
  await expect(page.locator(".friends")).toHaveCount(0);
  come();
  await expect(page.locator(".friends .month-sheet")).toBeVisible();
  await expect(page.getByLabel("Потребителско име или имейл на приятел")).toBeVisible();
  await expect(page.locator(".screen").getByText("…", { exact: true })).toHaveCount(0);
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
    await aGuest(page);
    await playedBefore(page, 1);
    await page.reload();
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
