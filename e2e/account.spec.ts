import { readFileSync } from "node:fs";
import { mailedCode, own, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** Plays the day's first question in, which makes the page a guest. */
async function becomeGuest(page: Page) {
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10"); // playing made a guest
}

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
  // With an email and notifications on no device, mail: the day's reminder only if asked for, a streak's end on, and
  // both the player's to switch.
  await expect(page.getByRole("switch", { name: "Напомняне по имейл" })).toHaveAttribute("aria-checked", "false");
  const mail = page.getByRole("switch", { name: "Писмо, когато серията ти прекъсне" });
  await expect(mail).toHaveAttribute("aria-checked", "true");
  await mail.click();
  await expect(mail).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(mail).toHaveAttribute("aria-checked", "false");
  // Out of the profile everywhere else; still in here.
  await page.getByRole("button", { name: "Излез от другите устройства" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Профилът ти вече" })).toHaveText(
    "Готово. Профилът ти вече е отворен само на това устройство.",
  );
  await expect(page.getByText(`Влизаш с ${email}`)).toBeVisible();
  await page.getByRole("button", { name: "Излез", exact: true }).click();
  // Signed out: said so, the way back in, and this device's own settings still here.
  await expect(page.getByText("Излезе от профила си.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Прати ми код" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Звуци" })).toBeVisible();
  // Said there, once: Днес, next, doesn't say it again.
  await page.locator("nav.places-foot").getByRole("link", { name: "Днес" }).click();
  await expect(page.locator(".issue")).toBeVisible();
  await expect(page.getByText("Излезе от профила си.")).toHaveCount(0);
});

test("signed out by „Излез от другите устройства“ elsewhere: said once on Днес, with the way back in", async ({
  page,
  browser,
}, info) => {
  const email = `others-${info.project.name}-${Date.now()}@example.com`;
  const signIn = async (p: Page) => {
    const before = mailedCode(email);
    await p.request.post("/api/auth/code", { data: { email } });
    await expect.poll(() => mailedCode(email)).not.toBe(before);
    expect((await p.request.post("/api/auth/verify", { data: { email, code: mailedCode(email) } })).ok()).toBe(true);
  };
  await signIn(page);
  const other = await (await browser.newContext()).newPage();
  await signIn(other);
  // This device has the book open; the other signs out everywhere else.
  await page.goto("/almanac");
  await expect(page.locator(".bar-me")).toBeVisible();
  expect((await other.request.post("/api/auth/signout-others", { data: {} })).ok()).toBe(true);
  // Днес, next: not a new guest's cover without a word (review 2026-12-10), but what happened and the way back in.
  await page.locator("nav.places-foot").getByRole("link", { name: "Днес" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Тук вече не си в профила си: излизането беше от друго устройство. Влез пак с имейла си.",
  );
  await expect(page.getByRole("heading", { name: "Влез в профила си" })).toBeVisible();
  await expect(page.locator(".bar-me")).toHaveCount(0);
  // Once: loaded again, the day as anyone's.
  await page.reload();
  await expect(page.locator(".issue")).toBeVisible();
  await expect(page.getByText("Тук вече не си в профила си")).toHaveCount(0);
  await other.context().close();
});

test("a browser that keeps no cookies is told so, and makes no guest a tap", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "cookieEnabled", { get: () => false }));
  let guests = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/guest")) guests++;
  });
  await page.goto("/");
  for (let tap = 0; tap < 2; tap++) {
    await startDay(page);
    await expect(
      page.getByText(/^Браузърът ти не пази бисквитки, а без тях играта не помни кой играе\./),
    ).toBeVisible();
  }
  expect(guests).toBe(0);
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
  // The way on is a new code, not a minute's wait.
  await page.getByRole("button", { name: "Прати нов код" }).click();
  await expect(page.getByRole("button", { name: "Потвърди" })).toBeVisible();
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

test("a name takes no more than the rule says, and one too short is refused in words", async ({ page }) => {
  await becomeGuest(page);
  const was = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);
  await page.goto("/settings");
  // The field stops at the rule's 30, as the words under it say (review 2026-12-10: it took 60, and said „2 до 30“
  // only after): what it took is in sight before it's saved.
  const long = "Константинова Христозова Петрова"; // 32 letters and spaces
  await page.getByLabel("Име", { exact: true }).fill(long);
  await expect(page.getByLabel("Име", { exact: true })).toHaveValue(long.slice(0, 30));
  await page.getByLabel("Име", { exact: true }).fill("К");
  await page.getByRole("button", { name: "Запази" }).click();
  await expect(page.getByRole("alert")).toContainText("от 2 до 30 знака");
  const now = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.name as string);
  expect(now).toBe(was);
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
    [5, "На iPhone и iPad известията идват, щом добавиш АЛМАНАХ към началния екран"],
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
  await page.getByRole("link", { name: "Влез", exact: true }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await bare();
  await expect(page.getByRole("heading", { name: "Вход", level: 1 })).toBeVisible();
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
  await page.getByRole("link", { name: "Влез", exact: true }).click();
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect(page.getByText(`Пратихме код на ${email}`)).toBeVisible();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page).toHaveURL(/\/$/);
  // An email with no profile: the sign-in made one, and says so with the email (a slip in it isn't a lost book).
  await expect(page.getByRole("status").filter({ hasText: /^Нов профил: / })).toContainText(
    `С имейла ${email} досега нямаше профил.`,
  );
  await expect(page.locator(".bar-me")).toBeVisible();
  // Signed in, the sign-in page is the book.
  await page.goto("/signin");
  await expect(page).toHaveURL(/\/almanac$/);
  // From another page, signed out: back there once in.
  const other = `signin-2-${info.project.name}-${Date.now()}@example.com`;
  await page.context().clearCookies();
  await page.goto("/almanac");
  await page.getByRole("link", { name: "Влез", exact: true }).click();
  await page.getByLabel("Имейл").fill(other);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect.poll(() => mailedCode(other)).not.toBe("");
  await page.getByLabel("Код").fill(mailedCode(other));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page).toHaveURL(/\/almanac$/);
  await expect(page.locator(".bar-me")).toBeVisible();
});

test("/me, gone, with nobody on the device is the book as it starts", async ({ page }) => {
  await page.goto("/me");
  await expect(page).toHaveURL(/\/almanac$/);
  await expect(page.getByRole("heading", { level: 1, name: "Алманахът ти" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Изиграй днешния брой" })).toBeVisible();
});
