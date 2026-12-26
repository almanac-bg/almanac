import { readFileSync } from "node:fs";
import { mailedCode, openGame, own } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** Plays a chapter's first question in, which makes the page a guest. */
async function becomeGuest(page: Page) {
  await openGame(page, "/play/music");
  await expect(page.locator(".question-head")).toContainText("1 от 10"); // playing made a guest
}

test("a code stays with the address it was sent to and changing the address clears its errors", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/auth/code", async (r) => {
    if (r.request().postDataJSON().email === "not-an-email") return r.continue();
    await held;
    await r.fulfill({ json: { digits: 6, again: 60 } });
  });
  await page.goto("/signin");
  const email = page.getByLabel("Имейл");
  await email.fill("not-an-email");
  await email.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Провери дали имейл адресът е изписан правилно.");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await email.fill("address@example.com");
  await expect(email).toHaveAttribute("aria-invalid", "false");
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect(email).not.toBeEditable();
  release();
  await expect(page.getByText(/Пратихме код на address/)).toBeVisible();
  const code = page.getByLabel("Код");
  await expect(code).toHaveAttribute("placeholder", "6 цифри");
  await code.fill("12");
  await code.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await code.fill("123");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await code.press("Enter");
  await page.getByRole("button", { name: "Смени имейла" }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveValue("address@example.com");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a pasted full-length tag and edits during a save are kept", async ({ page }, info) => {
  await page.request.post("/api/guest");
  await page.goto("/settings");
  const tag = page.getByLabel("Потребителско име", { exact: true });
  const id = `tag_${info.project.name.slice(0, 3)}${Date.now()}`;
  expect(id.length).toBe(20);
  await tag.fill(`@${id}`);
  await expect(tag).toHaveValue(id);
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/me", async (r) => {
    if (r.request().method() !== "PATCH") return r.continue();
    const response = await r.fetch();
    await held;
    await r.fulfill({ response });
  });
  const save = page.getByRole("button", { name: "Запази", exact: true });
  await save.click();
  await expect(save).toBeDisabled();
  const name = page.getByLabel("Име", { exact: true });
  const next = own("Васил");
  await name.fill(next);
  await name.blur();
  release();
  await expect(page.getByText("Запазено.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue(next);
  await expect(tag).toHaveValue(id);
});

test("a guest keeps their game with a code by email, and can sign out", async ({ page }, info) => {
  const email = `player-${info.project.name}-${Date.now()}@example.com`;
  await becomeGuest(page);
  await page.goto("/settings");
  // Nothing typed: said in the game's words (never the browser's bubble), the cursor in the field.
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect(page.getByRole("alert")).toHaveText("Напиши имейла си.");
  await expect(page.getByLabel("Имейл")).toBeFocused();
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect(page.getByText(`Пратихме код на ${email}`)).toBeVisible();
  // A reload comes back to the step that takes the code.
  await page.reload();
  await expect(page.getByText(`Пратихме код на ${email}`)).toBeVisible();
  // Another code waits a minute, and the wait is said.
  await expect(page.getByRole("button", { name: "поискай нов код" })).toBeDisabled();
  await expect(page.getByText(/поискай нов код след \d+\sс/)).toBeVisible();
  // A code too short is said so; a wrong code says so, and counts.
  await page.getByLabel("Код").fill("123");
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByRole("alert")).toHaveText("Кодът е от 6 цифри.");
  await page.getByLabel("Код").fill("000000");
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByRole("alert")).toHaveText(/^Грешен код\./);
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
  // What came of it is said: the guest's game is kept.
  await expect(page.getByRole("status")).toHaveText(
    `Готово. Играта ти е запазена с имейла ${email}. Влизай с него на всяко устройство.`,
  );
  // With an email and notifications on no device, mail: the day's reminder only if asked for, and the player's to
  // switch.
  const mail = page.getByRole("switch", { name: "Напомняне по имейл" });
  await expect(mail).toHaveAttribute("aria-checked", "false");
  await mail.click();
  await expect(mail).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(mail).toHaveAttribute("aria-checked", "true");
  // Out of the profile everywhere else; still in here.
  await page.getByRole("button", { name: "Излез от другите устройства" }).click();
  await expect(page.getByRole("status").filter({ hasText: "всички други устройства" })).toHaveText(
    "Готово. Излезе от профила си на всички други устройства.",
  );
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
  await page.getByRole("button", { name: "Излез", exact: true }).click();
  // Signed out: said so, the way back in, and this device's own settings still here.
  await expect(page.getByText("Излезе от профила си.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Прати ми код" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Звуци" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Тиктакане" })).toBeVisible();
  // Said there, once: Днес, next, doesn't say it again.
  await page.locator("nav.places-foot").getByRole("link", { name: "Днес" }).click();
  await expect(page.locator(".issue")).toBeVisible();
  await expect(page.getByText("Излезе от профила си.")).toHaveCount(0);
});

test("a sign-out the server didn't hear says so, and the player is still in", async ({ page }, info) => {
  const email = `signout-${info.project.name}-${Date.now()}@example.com`;
  await becomeGuest(page);
  await page.goto("/settings");
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect(page.getByText(`Пратихме код на ${email}`)).toBeVisible();
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
  // No line as „Излез“ is tapped: why not is said, and the page never says the player is out.
  await page.route("**/api/auth/signout", (r) => r.abort());
  await page.getByRole("button", { name: "Излез", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(/^Няма връзка със сървъра\./);
  await expect(page.getByText("Излезе от профила си.")).toHaveCount(0);
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
  // The line back, the session the server kept is still the page's; „Излез“ again does sign out.
  await page.unroute("**/api/auth/signout");
  await page.reload();
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
  await page.getByRole("button", { name: "Излез", exact: true }).click();
  await expect(page.getByText("Излезе от профила си.")).toBeVisible();
  await page.reload();
  await expect(page.getByText(`Влизаш с ${email}`)).toHaveCount(0);
});

test("a code tried too often is dead, and a new one goes at once", async ({ page }, info) => {
  const email = `tries-${info.project.name}-${Date.now()}@example.com`;
  await page.goto("/settings");
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect(page.getByText(`Пратихме код на ${email}`)).toBeVisible();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  const first = mailedCode(email);
  const wrong = first === "000000" ? "111111" : "000000";
  for (const said of [/^Грешен код\.$/, /^Грешен код\.$/, /Остават ти още 2 опита/, /Остава ти още 1 опит/]) {
    await page.getByLabel("Код").fill(wrong);
    await page.getByRole("button", { name: "Потвърди" }).click();
    await expect(page.getByRole("alert")).toHaveText(said);
  }
  await page.getByLabel("Код").fill(wrong);
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByRole("alert")).toHaveText("Твърде много опити. Поискай нов код.");
  await expect(page.getByLabel("Код")).toBeDisabled();
  // The way on is a new code, not a minute's wait.
  await page.getByRole("button", { name: "Прати нов код" }).click();
  await expect(page.getByRole("button", { name: "Потвърди" })).toBeVisible();
  await expect(page.getByLabel("Код")).toBeFocused();
  await expect.poll(() => mailedCode(email)).not.toBe(first);
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
});

/** The last long code mailed to `email`, as the mail has it (in fours). */
function longCode(email: string): string {
  try {
    return /\b(\d{4} \d{4} \d{4})\b/.exec(readFileSync(`test-results/mail/${email}.txt`, "utf8"))?.[1] ?? "";
  } catch {
    return "";
  }
}

test("past ten wrong codes for an address its code is longer, and still signs in", async ({ page }, info) => {
  const email = `long-${info.project.name}-${Date.now()}@example.com`;
  await page.goto("/settings");
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  // Two codes' tries, all wrong: ten for the address (account.Misses), whoever gave them.
  let last = "";
  for (const _ of [1, 2]) {
    await expect.poll(() => mailedCode(email)).not.toBe(last);
    last = mailedCode(email);
    for (let i = 0; i < 5; i++) {
      await page.getByLabel("Код").fill(last === "000000" ? "111111" : "000000");
      await page.getByRole("button", { name: "Потвърди" }).click();
      await expect(page.getByRole("alert")).toHaveText(/Грешен код|Твърде много опити/);
    }
    await expect(page.getByRole("alert")).toHaveText("Твърде много опити. Поискай нов код.");
    await page.getByRole("button", { name: "Прати нов код" }).click();
    await expect(page.getByRole("button", { name: "Потвърди" })).toBeVisible(); // sent: the field is cleared for it
  }
  // The next is twelve digits, in fours in the mail: pasted as it is, it signs in.
  await expect.poll(() => longCode(email)).not.toBe("");
  await page.getByLabel("Код").fill(longCode(email));
  await expect(page.getByLabel("Код")).toHaveValue(longCode(email).replaceAll(" ", ""));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
});

test("a name changed in Настройки is kept on leaving, and a deleted profile ends on Днес", async ({ page }) => {
  await becomeGuest(page);
  await page.goto("/settings");
  const name = own("Светулка");
  await page.getByLabel("Име", { exact: true }).fill(name);
  // Left without „Запази“: kept all the same. Saved as the press takes the field's focus, and the name back before the
  // press is let go (a slow tap, a mouse): the link pressed is still there to be followed.
  const box = await page.locator(".bar-me").boundingBox();
  if (!box) throw new Error("no avatar in the bar");
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/api/me"));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await saved;
  await page.mouse.up();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Изтрий профила" }).click();
  await page.getByRole("button", { name: "Изтрий профила" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("status").filter({ hasText: "Профилът е изтрит." })).toBeVisible();
});

test("a name another player has is refused in words, in another case and spacing too", async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  await becomeGuest(other);
  const name = own("Ива Петрова");
  expect((await other.request.patch("/api/me", { data: { name } })).ok()).toBe(true);
  await becomeGuest(page);
  const was = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);
  await page.goto("/settings");
  await page.getByLabel("Име", { exact: true }).fill(name.toUpperCase().replace(" ", "  "));
  await page.getByRole("button", { name: "Запази" }).click();
  await expect(page.getByRole("alert")).toContainText("Това име е заето. Избери друго.");
  await expect(page.getByLabel("Име", { exact: true })).toBeFocused();
  const now = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);
  expect(now).toBe(was);
  await other.context().close();
});

test("a name longer than the rule is refused in words, never cut short and saved", async ({ page }) => {
  await becomeGuest(page);
  const was = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);
  await page.goto("/settings");
  const long = "Константинова Христозова Петрова"; // 32 letters and spaces
  await page.getByLabel("Име", { exact: true }).fill(long);
  await expect(page.getByLabel("Име", { exact: true })).toHaveValue(long);
  await page.getByRole("button", { name: "Запази" }).click();
  await expect(page.getByRole("alert")).toContainText("от 2 до 30 знака");
  const now = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);
  expect(now).toBe(was);
});

test.describe("with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("an outlined button responds on a white card without moving", async ({ page }) => {
    await page.request.post("/api/guest", { data: {} });
    await page.goto("/settings");
    const save = page.getByRole("button", { name: "Запази" });
    await save.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    const box = await save.boundingBox();
    const border = () => save.evaluate((el) => getComputedStyle(el).borderTopColor);
    const before = await border();
    await save.hover();
    await expect.poll(border).not.toBe(before);
    expect(await save.boundingBox()).toEqual(box);
  });
});

test("a field and its error both stay above the navigation on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.request.post("/api/guest", { data: {} });
  await page.goto("/settings");
  for (const [field, invalid, size] of [
    ["tag", "два", 100],
    ["name", "", 100],
    ["tag", "два", 200],
    ["name", "", 200],
  ] as const) {
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;
    }, size);
    const input = page.locator(`input[name=${field}]`);
    const original = await input.inputValue();
    await input.fill(invalid);
    await page.getByRole("button", { name: "Запази" }).click();
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute("aria-invalid", "true");
    const error = page.getByRole("alert");
    await expect(error).toHaveAttribute("id", (await input.getAttribute("aria-describedby")) ?? "");
    await expect
      .poll(() =>
        error.evaluate((el) => {
          const field = el.closest("label")?.querySelector("input")?.getBoundingClientRect();
          const foot = document.querySelector(".places-foot")?.getBoundingClientRect();
          return field && foot && field.top >= 0 && el.getBoundingClientRect().bottom <= foot.top;
        }),
      )
      .toBe(true);
    await input.fill(original);
    await expect(error).toHaveCount(0);
    await expect(input).not.toHaveAttribute("aria-invalid", "true");
  }
});

// The browser's notifications go with a deleted profile: kept, they'd come back to whoever plays here next, unasked
// (push.ts: a subscription the browser has is told to the server again).
test("a deleted profile lets go of the browser's notifications", async ({ page }) => {
  // Notifications on, as far as the page can tell: a key in the page (the test server has none), and a browser
  // subscribed. The emulated iPhone is a browser tab, where an iPhone has no notifications at all: here it's as on one
  // with the game on its home screen, the push manager and notifications there.
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace('"push":""', '"push":"BKey"') });
  });
  await page.addInitScript(() => {
    const endpoint = "https://push.example/subscription";
    const sub = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: "key", auth: "auth" } }),
      unsubscribe: async () => {
        localStorage.setItem("unsubscribed", "1");
        return true;
      },
    };
    const reg = {
      active: {},
      pushManager: { getSubscription: async () => (localStorage.getItem("unsubscribed") ? null : sub) },
    };
    // A worker's container as a browser has it: one that hears the worker's messages too (preparePush).
    const worker = Object.assign(new EventTarget(), {
      getRegistration: async () => reg,
      register: async () => reg,
      ready: Promise.resolve(reg),
      startMessages: () => {},
    });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: worker });
    for (const api of ["PushManager", "Notification"])
      if (!(api in window)) Object.defineProperty(window, api, { configurable: true, value: class {} });
  });
  await becomeGuest(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Изтрий профила" }).click();
  await page.getByRole("button", { name: "Изтрий профила" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Профилът е изтрит." })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("unsubscribed"))).toBe("1");
});

// An iPad's Safari says it's a Mac, and in a browser tab has no notifications, as an iPhone's: told how they come
// (the home screen), never that the browser can't have them. A Mac's Safari, without a touch screen, isn't.
test("an iPad's browser tab is told notifications come from the home screen", async ({ browser, baseURL }) => {
  const mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
  for (const [touch, says] of [
    [5, "На iPhone и iPad първо добави АЛМАНАХ към началния екран"],
    [0, "Този браузър не поддържа известия."],
  ] as const) {
    const context = await browser.newContext({
      baseURL,
      locale: "bg-BG",
      userAgent: mac,
      viewport: { width: 820, height: 1180 },
    });
    await context.addInitScript((touch) => {
      delete (window as { PushManager?: unknown }).PushManager;
      Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => touch });
    }, touch);
    const page = await context.newPage();
    await becomeGuest(page);
    await page.goto("/settings");
    await expect(
      page.locator("section.stack").filter({ has: page.getByRole("heading", { name: "Известия" }) }),
    ).toContainText(says);
    await context.close();
  }
});

test("„Вход“ is a page of its own: the form alone, back where it was come from, and signed in there", async ({
  page,
}, info) => {
  const email = `signin-${info.project.name}-${Date.now()}@example.com`;
  const bare = async () => {
    await expect(page.locator(".brand")).toBeVisible();
    await expect(page.locator(".bar .places")).toBeHidden();
    await expect(page.locator(".places-foot")).toBeHidden();
    await expect(page.locator(".bar-in, .bar-me")).toHaveCount(0);
  };
  // Where the email is asked for, what's kept and why is a tap away, and back from it.
  await page.goto("/signin");
  await page.getByRole("link", { name: "Какво пазим и защо" }).click();
  await expect(page).toHaveURL(/\/privacy\?from=signin$/);
  await page.locator("a.back").click();
  await expect(page).toHaveURL(/\/signin$/);
  // Opened by its address: back is Днес.
  await page.goto("/signin");
  await bare();
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".issue")).toBeVisible();
  // From the cover: back to it, then in, and on the cover again, signed in.
  await page.getByRole("link", { name: "Вход", exact: true }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await bare();
  await expect(page.getByRole("heading", { name: "Влез в профила си", level: 1 })).toBeVisible();
  // The page is for the email alone: its field has the focus.
  await expect(page.getByLabel("Имейл")).toBeFocused();
  // Back to the cover, the frame stays bare all the way: the places never flash in while the day loads.
  await page.evaluate(() => {
    const w = window as unknown as { flashed: boolean };
    w.flashed = false;
    new MutationObserver(() => {
      if (!document.documentElement.classList.contains("bare")) w.flashed = true;
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  });
  await page.getByRole("link", { name: "Назад" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".issue")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { flashed: boolean }).flashed)).toBe(false);
  await page.getByRole("link", { name: "Вход", exact: true }).click();
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect(page.getByText(`Пратихме код на ${email}`)).toBeVisible();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("status").filter({ hasText: /^Влезе като / })).toBeVisible();
  await expect(page.locator(".bar-me")).toBeVisible();
  // Signed in, the sign-in page is Профил.
  await page.goto("/signin");
  await expect(page).toHaveURL(/\/me$/);
  // From another page, signed out: back there once in.
  const other = `signin-2-${info.project.name}-${Date.now()}@example.com`;
  await page.context().clearCookies();
  await page.goto("/almanac");
  await page.getByRole("link", { name: "Вход", exact: true }).click();
  await page.getByLabel("Имейл").fill(other);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect.poll(() => mailedCode(other)).not.toBe("");
  await page.getByLabel("Код").fill(mailedCode(other));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page).toHaveURL(/\/almanac$/);
  await expect(page.locator(".bar-me")).toBeVisible();
});

test("Профил with nobody on the device is the sign-in page", async ({ page }) => {
  await page.goto("/me");
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByLabel("Имейл")).toBeVisible();
});

test("muting sounds suspends ticking and preserves its own setting", async ({ page }) => {
  await page.goto("/settings");
  const sound = page.getByRole("switch", { name: "Звуци" });
  const tick = page.getByRole("switch", { name: "Тиктакане" });
  await expect(tick).toBeChecked();
  await sound.click();
  await expect(tick).toBeDisabled();
  await expect(tick).not.toBeChecked();
  await page.reload();
  await expect(tick).toBeDisabled();
  await sound.click();
  await expect(tick).toBeEnabled();
  await expect(tick).toBeChecked();
  await tick.click();
  await sound.click();
  await sound.click();
  await expect(tick).not.toBeChecked();
});
