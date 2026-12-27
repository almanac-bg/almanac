// Keeping a guest's game: asked under the day's result from the second day, at once in an app's own browser (with
// the way out to the phone's browser, the game with it); where no notification can come (as in these tests: the
// test server has no keys for them), by the reminder by mail, which asks for the email from the first day; on
// Профил from the first game; and the way in for a player with a profile elsewhere.

import { dayAs, daysPlayed, givenUp, holdDay, mailedCode, own, playRun, startDay, tabForward } from "./play.ts";
import { expect, test } from "./test.ts";

for (const control of ["field", "button"]) {
  test(`a late change to the standings keeps the draft and the reminder ${control} in place`, async ({ page }) => {
    await page.request.post("/api/guest", { data: {} });
    const run = await (await page.request.post("/api/day", { data: {} })).json();
    await givenUp(page, run.id);
    const top = [{ name: "Бухал", points: 0, me: true }];
    await dayAs(page, (day) => {
      day.board = { players: top.length, top };
    });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Основна навигация" });
    const email = page.locator(".result-first").getByLabel("Имейл");
    await expect(email).toBeVisible();
    await nav.getByRole("link", { name: "Алманах" }).click();
    await expect(page.locator(".chapter-card").first()).toBeVisible();

    // Back on Днес, the player can start writing and even tab on before the new standings arrive.
    const release = await holdDay(page);
    await nav.getByRole("link", { name: "Днес" }).click();
    const rows = page.locator(".day-board .rank-row");
    await expect(rows).toHaveCount(1);
    await email.fill("test");
    const active = control === "field" ? email : page.getByRole("button", { name: "Напомняй ми по имейл" });
    if (control === "field") await page.keyboard.press("ArrowLeft");
    else await tabForward(page);
    await expect(active).toBeFocused();
    await active.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const position = () => active.evaluate((el) => el.getBoundingClientRect().top);
    const before = await position();
    top.unshift({ name: "Лисица", points: 900, me: false });
    release();
    await expect(rows).toHaveCount(2);
    await expect(active).toBeFocused();
    expect(Math.abs((await position()) - before)).toBeLessThanOrEqual(1);
    if (control === "field") await page.keyboard.type("X");
    await expect(email).toHaveValue(control === "field" ? "tesXt" : "test");
  });
}

test("from the second day, where no notification comes, the reminder by mail asks for the email and keeps the game", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const email = `remind-${info.project.name}-${Date.now()}@example.com`;
  await page.goto("/");
  await daysPlayed(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  const asks = page.locator(".asks");
  await expect(asks).toContainText("Играта ти е само на това устройство.");
  await expect(asks).toContainText("Да ти пишем, ако броят още те чака?");
  await expect(asks).not.toContainText("Всеки ден излизат");
  // One ask for the email, not two.
  await expect(asks.getByRole("button", { name: "Запази я с имейл" })).toHaveCount(0);
  await asks.getByLabel("Имейл").fill(email);
  await asks.getByRole("button", { name: "Напомняй ми по имейл" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await asks.getByLabel("Код").fill(mailedCode(email));
  await asks.getByRole("button", { name: "Потвърди" }).click();
  await expect(asks.getByRole("status")).toHaveText(
    `Готово. Играта ти е запазена с имейла ${email}. Влизай с него на всяко устройство. Ще ти напомняме по имейл, ако броят още те чака.`,
  );
  await expect(asks).not.toContainText("само на това устройство");
  // Asked and on: not asked again.
  await page.reload();
  await expect(page.locator(".summary .score-n")).toBeVisible();
  await expect(page.locator(".summary")).not.toContainText("Да ти пишем");
  // Настройки has it on, the player's to switch off.
  await page.goto("/settings");
  await expect(page.getByRole("switch", { name: "Напомняне по имейл" })).toHaveAttribute("aria-checked", "true");
});

test("a guest who signs in to another profile from the reminder under the result: Днес is theirs at once", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120_000);
  // Ана, with a profile of her own, kept on another device.
  const email = `elsewhere-${info.project.name}-${Date.now()}@example.com`;
  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await daysPlayed(other, 1);
  const ana = own("Ана");
  await other.request.patch("/api/me", { data: { name: ana } });
  await other.goto("/settings");
  await other.getByLabel("Имейл").fill(email);
  await other.getByRole("button", { name: "Прати ми код" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await other.getByLabel("Код").fill(mailedCode(email));
  await other.getByRole("button", { name: "Потвърди" }).click();
  await expect(other.getByText(`Играта ти е запазена с имейла ${email}`)).toBeVisible();
  await other.context().close();

  // Here, as a guest, the day played; the reminder's ask takes her email, and its code signs her in.
  await page.goto("/");
  await daysPlayed(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  const guest = (await (await page.request.get("/api/me")).json()).user.name as string;
  const asks = page.locator(".asks");
  // The mail file holds Ана's code from the other device till the new one comes: waited for past it, or the old code,
  // used already, is typed (main went red 2026-12-10).
  const before = mailedCode(email);
  await asks.getByLabel("Имейл").fill(email);
  await asks.getByRole("button", { name: "Напомняй ми по имейл" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe(before);
  await asks.getByLabel("Код").fill(mailedCode(email));
  await asks.getByRole("button", { name: "Потвърди" }).click();
  // Днес drawn again as hers (bug hunt 2026-11-23: the guest's row stayed on the board till a reload), and what came
  // of it said once, over it: yesterday's issue, which both played, stays hers (play.DaysLeft), today's comes along.
  await expect(page.locator(".notice")).toHaveText(
    `Влезе като ${ana}. Добавихме играта ти към профила. За един брой запазихме играта, която вече беше в профила. Ще ти напомняме по имейл, ако броят още те чака.`,
  );
  await expect(page.locator(".summary .score-n")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(guest);
});

test("a player with a profile is asked under the result to be reminded while it's off, never as a second action", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const email = `profile-remind-${info.project.name}-${Date.now()}@example.com`;
  await page.goto("/");
  await daysPlayed(page, 1);
  // The game kept with an email in Настройки, no reminder asked for.
  await page.goto("/settings");
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByText(`Играта ти е запазена с имейла ${email}`)).toBeVisible();
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  const asks = page.locator(".asks");
  await expect(asks).toContainText(`Да ти пишем на ${email}, ако броят още те чака?`);
  // The result's one action is „Сподели“; the ask is a plain button under the result.
  await expect(page.locator(".result-first")).toHaveCount(0);
  await expect(asks.getByRole("button", { name: "Напомняй ми по имейл" })).not.toHaveClass(/primary/);
  await asks.getByRole("button", { name: "Не сега" }).click();
  await expect(page.locator(".summary")).not.toContainText("Да ти пишем");
  // Once a day: not again today.
  await page.reload();
  await expect(page.locator(".summary .score-n")).toBeVisible();
  await expect(page.locator(".summary")).not.toContainText("Да ти пишем");
});

test("a first day asks for the reminder only, not yet to keep the game; „Не сега“ holds for the day", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  const primary = page.locator(".result-main .btn.primary");
  await expect(primary).toHaveText("Прегледай въпросите");
  const ask = page.locator(".result-share.result-first");
  // A newcomer may not know yet that the ten are new every day: said first.
  await expect(ask).toContainText("Всеки ден излиза нов брой с десет въпроса. Да ти пишем, ако броят още те чака?");
  await expect(ask).not.toContainText("само на това устройство");
  const board = page.locator(".day-board");
  await expect(board).toBeVisible();
  const email = ask.getByLabel("Имейл");
  await email.fill("test");
  for (const width of [320, 390, 1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const list = await board.boundingBox();
    const form = await ask.boundingBox();
    const main = await page.locator(".result-main").boundingBox();
    if (!list || !form || !main) throw new Error("Missing result, board or reminder");
    if (width < 900) {
      expect(list.y).toBeGreaterThan(main.y + main.height);
      expect(form.y).toBeGreaterThan(list.y + list.height);
    } else {
      expect(list.x).toBeGreaterThan(form.x + form.width);
      expect(form.y - main.y - main.height).toBeCloseTo(24, 0);
    }
  }
  await board.getByRole("tab", { name: "Приятели" }).click();
  await expect(email).toHaveValue("test");
  // Sharing stays, a quiet link beside the tiles.
  await expect(page.locator(".score-leaf .result-share-link")).toBeVisible();
  await ask.getByRole("button", { name: "Не сега" }).click();
  await expect(primary).toHaveClass(/result-share-go/);
  await expect(page.locator(".summary")).not.toContainText("Да ти пишем");
  await page.reload();
  await expect(page.locator(".summary .score-n")).toBeVisible();
  await expect(page.locator(".summary")).not.toContainText("Да ти пишем");
});

test("„Не сега“ to the reminder by mail is one to the email: the line to keep the game waits for another day", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await daysPlayed(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  const asks = page.locator(".asks");
  await expect(asks).toContainText("Да ти пишем, ако броят още те чака?");
  await asks.getByRole("button", { name: "Не сега" }).click();
  await expect(asks).not.toContainText("Да ти пишем");
  await expect(asks.getByRole("button", { name: "Запази я с имейл" })).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".summary .score-n")).toBeVisible();
  await expect(page.locator(".summary").getByRole("button", { name: "Запази я с имейл" })).toHaveCount(0);
});

test("the reminder by mail turned on from Настройки says the game is kept, and its switch is on", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  const email = `settings-remind-${info.project.name}-${Date.now()}@example.com`;
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", body: "{}" }));
  // The reminder turned on a moment after the email is in: what Настройки asks of the mail meanwhile is older.
  await page.route("**/api/mail/prefs", async (r) => {
    if (r.request().method() === "PATCH") await new Promise((done) => setTimeout(done, 800));
    await r.continue();
  });
  await page.goto("/settings");
  const mail = page.locator("section:has(> h2:text-is('Известия'))");
  await mail.getByRole("button", { name: "Напомняй ми по имейл" }).click();
  await mail.getByLabel("Имейл").fill(email);
  await mail.getByRole("button", { name: "Напомняй ми по имейл" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await mail.getByLabel("Код").fill(mailedCode(email));
  await mail.getByRole("button", { name: "Потвърди" }).click();
  await expect(mail.getByRole("status")).toHaveText(
    `Готово. Играта ти е запазена с имейла ${email}. Влизай с него на всяко устройство. Ще ти напомняме по имейл, ако броят още те чака.`,
  );
  await expect(mail.getByRole("switch", { name: "Напомняне по имейл" })).toHaveAttribute("aria-checked", "true");
  // Switched off again: the switch says how it is, and the words that it's on go.
  await mail.getByRole("switch", { name: "Напомняне по имейл" }).click();
  await expect(mail.getByRole("switch", { name: "Напомняне по имейл" })).toHaveAttribute("aria-checked", "false");
  await expect(mail.getByText("Ще ти напомняме по имейл")).toHaveCount(0);
});

const messengerOnAndroid =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/480.0.0.0;]";
const safariOnIPhone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 13_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.2 Mobile/15E148 Safari/604.1";
const chromeOnAndroid =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";

test.describe("in Messenger's own browser on an iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/480.0.0.0]",
  });

  // No link opens Safari from there: the cover names the app's menu, and has no button that would do nothing.
  test("the cover names the way to Safari, without a button", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".issue-exit")).toHaveText("Имаш игра в браузъра? Отвори я там: ··· → Отвори в Safari");
    await expect(page.locator(".issue-exit button")).toHaveCount(0);
  });
});

test.describe("in Messenger's own browser", () => {
  test.use({ userAgent: messengerOnAndroid });

  test("the cover has a line for a game kept in the phone's browser", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".issue-exit")).toHaveText("Имаш игра в браузъра? Отвори я там");
  });

  test("the result's action takes the game to the phone's browser; both keep it", async ({ page, browser }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await startDay(page);
    await playRun(page);
    const action = page.locator(".result-share");
    await expect(action).toContainText("Играта ти е само тук, в Messenger.");
    await expect(action.getByRole("button", { name: "Отвори в браузъра" })).toBeVisible();
    // No email or code is asked for in Meta's browsers, here nor on Профил.
    await expect(action.getByRole("button", { name: "Или я запази с имейл" })).toHaveCount(0);
    await expect(action).not.toContainText("число");
    // The link's token is in the address, its fragment, while the way out is offered: the app's „Open in browser“
    // takes it along. Nothing else in the page says it.
    await expect(page).toHaveURL(/\/#hand=[A-Za-z0-9_-]{43}$/);
    const url = page.url();
    const rights = await page.locator(".summary .score-n").textContent();
    const name = await page.evaluate(
      async () => ((await (await fetch("/api/me")).json()) as { user: { name: string } }).user.name,
    );

    // The phone's browser, on the same phone: one tap that names the game, then the day's result, whose action is the
    // ask.
    const phone = await browser.newContext({ userAgent: chromeOnAndroid });
    const there = await phone.newPage();
    await there.goto(url);
    await expect(there.locator(".hand-take")).toContainText(`Тази връзка пренася тук играта на ${name}.`);
    await there.getByRole("button", { name: "Продължи тук" }).click();
    await expect(there.getByRole("status").filter({ hasText: "Готово: играта ти е тук." })).toBeVisible();
    await expect(there).toHaveURL(/\/$/);
    await expect(there.locator(".score-n")).toHaveText(rights ?? "");
    await expect(there.locator(".result-share")).toContainText("Да ти пишем, ако броят още те чака?");
    // Messenger's browser keeps the game too: the same player.
    const still = await page.evaluate(
      async () => ((await (await fetch("/api/me")).json()) as { user: { name: string } | null }).user?.name,
    );
    expect(still).toBe(name);
    // Used once.
    const late = await (await browser.newContext({ userAgent: chromeOnAndroid })).newPage();
    await late.goto(url);
    await expect(late.locator(".notice")).toContainText("Тази връзка вече не работи");
    await late.context().close();

    // Another link, made as the page comes back: opened elsewhere, it names the game, and „Отказ“ takes nothing.
    await page.reload();
    await expect(page).toHaveURL(/\/#hand=[A-Za-z0-9_-]{43}$/);
    const other = page.url();
    expect(other).not.toBe(url);
    const laptop = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    });
    const desk = await laptop.newPage();
    await desk.goto(other);
    await expect(desk.locator(".hand-take")).toContainText(`Тази връзка пренася тук играта на ${name}.`);
    await desk.getByRole("button", { name: "Отказ" }).click();
    await expect(desk.locator(".hand-take")).toHaveCount(0);
    expect(
      await desk.evaluate(async () => ((await (await fetch("/api/me")).json()) as { user: unknown }).user ?? null),
    ).toBeNull();
    await phone.close();
    await laptop.close();
  });

  test("Профил and Настройки offer no email here: the way is the phone's browser, said once", async ({ page }) => {
    await page.goto("/");
    await daysPlayed(page, 1);
    for (const path of ["/me", "/settings"]) {
      await page.goto(path);
      await expect(page.getByText("Тук не може да се влиза с имейл")).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Запази я с имейл" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Имаш профил? Влез" })).toHaveCount(0);
      await expect(page.getByText(/Добави имейл|Влез с имейл/)).toHaveCount(0);
      await expect(page.getByLabel("Имейл")).toHaveCount(0);
    }
  });
});

test.describe("in Messenger's own browser on an older iPhone, with no clipboard to write to", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 13_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/300.0.0.0]",
  });

  test("the action is a button that copies the link (shown to copy by hand), the app's menu named under it", async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      Object.defineProperty(window, "ClipboardItem", { configurable: true, value: undefined });
    });
    await page.goto("/");
    await startDay(page);
    await playRun(page);
    const action = page.locator(".result-share");
    await expect(action.locator(".exit-menu")).toHaveText("Или от менюто на приложението: ··· → Отвори в Safari");
    await expect(page).toHaveURL(/\/#hand=[A-Za-z0-9_-]{43}$/);
    await action.getByRole("button", { name: "Копирай връзката за Safari" }).click();
    await expect(action.locator(".keep-said")).toContainText("/#hand=");
    // Pasted into Safari, the link names the game and takes it with a tap.
    const url = page.url();
    const safari = await browser.newContext({ userAgent: safariOnIPhone });
    const there = await safari.newPage();
    await there.goto(url);
    await expect(there.locator(".hand-take")).toContainText("Тази връзка пренася тук играта на ");
    await there.getByRole("button", { name: "Продължи тук" }).click();
    await expect(there.getByRole("status").filter({ hasText: "Готово: играта ти е тук." })).toBeVisible();
    await safari.close();
  });
});

test("a guest's Профил asks to keep the game and says it's kept; the way in for a profile from elsewhere is apart", async ({
  page,
}, info) => {
  const email = `keep-${info.project.name}-${Date.now()}@example.com`;
  await page.goto("/");
  await daysPlayed(page, 1);
  await page.goto("/me");
  // The way in for a profile from elsewhere is the sign-in page, and back from it is Профил.
  for (const action of [
    page.getByRole("button", { name: "Запази я с имейл" }),
    page.getByRole("link", { name: "Имаш профил? Влез" }),
  ]) {
    expect(await action.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole("link", { name: "Имаш профил? Влез" }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByRole("heading", { name: "Влез в профила си" })).toBeVisible();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByText("Играта ти е само на това устройство.")).toBeVisible();
  await page.getByRole("button", { name: "Запази я с имейл" }).click();
  await expect(page.getByRole("heading", { name: "Запази играта си" })).toBeVisible();
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Готово. Играта ти е запазена с имейла ${email}. Влизай с него на всяко устройство.`,
  );
  await expect(page.getByRole("button", { name: "Запази я с имейл" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Имаш профил? Влез" })).toHaveCount(0);
});

test("Профил names Настройки in words, and says nothing of a name still drawn", async ({ page }) => {
  await page.goto("/");
  await daysPlayed(page, 1);
  await page.goto("/me");
  await expect(page.locator(".me-head")).not.toContainText("наслуки");
  await expect(page.locator(".me-settings strong")).toHaveText(["Статистики", "Настройки"]);
  const row = page.locator(".me-settings", { hasText: "Настройки" });
  await expect(row).not.toContainText("Изглед");
  await expect(row).toHaveAttribute("href", "/settings");
  await row.click();
  await expect(page.getByLabel("Име", { exact: true })).toBeVisible();
  // Известия are there wherever notifications can't come, and say why.
  await expect(page.locator("section.stack", { has: page.getByRole("heading", { name: "Известия" }) })).toContainText(
    /Този браузър не поддържа известия\.|към началния екран/,
  );
});

test("come from the game's mail, signed out: the way in comes first", async ({ page }) => {
  await page.goto("/?from=mail");
  await expect(page.getByRole("heading", { name: "Влез в профила си" })).toBeVisible();
  await expect(page.getByLabel("Имейл")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  // Without the mail, the way in is the cover's „Вход“ only.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Влез в профила си" })).toHaveCount(0);
  await expect(page.locator(".bar-in")).toHaveText("Вход");
});
