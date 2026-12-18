// The Арена (/arena): its own page beside the game's, for players with a profile. One signs in on the way, sits down to
// a match the server deals, answers a question against the clock, sees the answer, and leaves; the front page then
// says what leaving cost, and the player's page and the board count the match.
import AxeBuilder from "@axe-core/playwright";
import { mailedCode, own } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

// People who come at once share a room: the specs here take turns, or one's match would take in another's player (the
// engines run them each against a server of their own on CI; run them one engine at a time here too).
test.describe.configure({ mode: "serial" });

// The Арена plays music and sounds; WebKit has no switch to keep them off the speakers, so the page's own is used.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("arena-sound", "off"));
});

let made = 0;
/** The page's browser signed in to a profile of its own (a new email). */
async function signedIn(page: Page) {
  const email = `arena-${test.info().project.name}-${Date.now()}-${made++}@example.com`;
  await page.request.post("/api/auth/code", { data: { email } });
  await expect.poll(() => mailedCode(email)).not.toBe("");
  const r = await page.request.post("/api/auth/verify", { data: { email, code: mailedCode(email) } });
  expect(r.ok()).toBe(true);
}

async function front(page: Page) {
  await signedIn(page);
  await page.goto("/arena");
  await expect(page.locator(".lobby .brand")).toHaveText("АРЕНА");
  await expect(page.getByRole("button", { name: "ИГРАЙ" })).toBeVisible();
}

test("only with a profile: one without is sent to sign in, and comes back to the Арена signed in", async ({ page }) => {
  await page.goto("/arena");
  await expect(page).toHaveURL(/\/signin\?to=arena$/);
  // a guest of the day's issue is no player of the Арена's either
  await page.request.post("/api/guest");
  expect((await page.request.get("/api/arena")).status()).toBe(403);
  const email = `arena-in-${test.info().project.name}-${Date.now()}@example.com`;
  await page.getByLabel("Имейл").fill(email);
  await page.getByRole("button", { name: "Прати ми код" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await page.getByLabel("Код").fill(mailedCode(email));
  await page.getByRole("button", { name: "Потвърди" }).click();
  await expect(page).toHaveURL(/\/arena$/);
  await expect(page.getByRole("button", { name: "ИГРАЙ" })).toBeVisible();
});

test("the front page: the arena's own, with the player the game's", async ({ page }) => {
  await front(page);
  await expect(page).toHaveTitle("Арена · Алманах");
  await expect(page.getByRole("heading", { name: "АРЕНА", exact: true })).toBeVisible();
  await expect(page.locator(".rank-btn svg")).toBeVisible();
  // nobody else has played in the last minutes: the line that would count them keeps its place, unseen
  await expect(page.locator(".lobby .online")).toBeHidden();
  // the player is the game's: the same player on its pages
  const me = await page.request.get("/api/me");
  expect(me.ok()).toBe(true);
  await page.getByRole("button", { name: "Ти" }).click();
  await expect(page.locator(".me-rank svg")).toBeVisible();
});

test("the arena header fits a long name and the empty boards are usable with a keyboard", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signedIn(page);
  const name = own("КалиннаМихайловаЯнковаТеодора").replace(" ", "");
  expect((await page.request.patch("/api/me", { data: { name } })).ok()).toBe(true);
  await page.route("**/api/arena/board", (r) =>
    r.fulfill({
      json: { players: 0, top: [], me: null, around: [], friends: [{ name, face: 1, exp: 1000, you: true }] },
    }),
  );
  await page.goto("/arena");
  const me = page.getByRole("button", { name: /^Ти / });
  await expect(me).toContainText(name);
  await expect(page.getByRole("button", { name: "Звук" })).toHaveAttribute("aria-pressed", "false");
  const text = await me.locator(".me-lines b").boundingBox();
  const rank = await page.locator(".rank-btn").boundingBox();
  expect(text && rank && text.x + text.width <= rank.x).toBe(true);
  // Not in Firefox, whose page crashes once a button's reflected aria-labelledby (ariaLabelledByElements: the
  // player's button has one) has been read both by Playwright, in its own world (a role's name), and by axe, in the
  // page's (Firefox 159 with Playwright 1.65 and axe-core 4.14, December 2026). Chromium and WebKit ask the same page.
  const axe = async () => {
    if (browserName === "firefox") return;
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
  };
  await axe();
  await me.click();
  await expect(page.getByRole("dialog").locator("h1")).toHaveText(name);
  expect(await page.getByRole("dialog").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole("button", { name: "Затвори" }).click();
  await page.getByRole("button", { name: "Класация" }).click();
  await expect(page.getByText(/^Още няма класирани/)).toBeVisible();
  const bg = page.getByRole("tab", { name: "България" });
  await bg.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Приятели", selected: true })).toBeFocused();
  await expect(page.getByRole("link", { name: "Към Приятели" })).toHaveAttribute("href", "/friends");
  await expect(page.locator(".podium")).toHaveCount(0);
  await axe();
  await page.keyboard.press("Home");
  await expect(bg).toBeFocused();
  await expect(bg).toHaveAttribute("aria-selected", "true");
});

test("the arena chart can be read one point at a time with the keyboard", async ({ page }) => {
  await page.route(
    (url) => url.pathname === "/api/arena",
    async (route) => {
      const response = await route.fetch();
      const home = await response.json();
      home.me.games = 3;
      home.stats.places = [5, 6, 7];
      home.stats.log = [7, 6, 5].map((place, i) => ({
        place,
        at: Date.now() - (2 - i) * 60000,
        exp: 1480 + 10 * i,
        d: 10,
        rank: place,
      }));
      await route.fulfill({ response, json: home });
    },
  );
  await front(page);
  await page.locator(".me-btn").click();
  const chart = page.getByRole("slider", { name: "Опит след всеки мач" });
  await expect(chart).toHaveAttribute("aria-valuenow", "3");
  await chart.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuetext", /1490 опит/);
  await chart.press("Home");
  await expect(chart).toHaveAttribute("aria-valuenow", "1");
  await chart.press("End");
  await expect(chart).toHaveAttribute("aria-valuenow", "3");
});

test("the arena board can retry and shares places on and below the podium", async ({ page }) => {
  await front(page);
  const top = [1, 1, 3, 3].map((place, i) => ({
    place,
    name: `Играч ${i + 1}`,
    face: i + 1,
    exp: 1003 - place,
    you: i === 1,
  }));
  await page.route("**/api/arena/board", (r) =>
    r.fulfill({ json: { players: 4, top, me: null, around: [], friends: top } }),
  );
  await page.route("**/api/arena/board", (r) => r.fulfill({ status: 503, json: { message: "Няма връзка." } }), {
    times: 3,
  });
  await page.getByRole("button", { name: "Класация" }).click();
  await expect(page.getByRole("status")).toHaveText("Зареждаме класацията…");
  await expect(page.getByRole("alert")).toHaveText("Няма връзка.");
  await page.getByRole("button", { name: "Опитай пак" }).click();
  const check = async () => {
    await expect(page.locator(".pod-step")).toHaveText(["1", "1", "3"]);
    await expect(page.locator(".list .n")).toHaveText("3");
  };
  await check();
  await page.getByRole("tab", { name: "Приятели" }).click();
  await expect(page.getByText("Делиш първото място.")).toBeVisible();
  await check();
});

test("a match: a question answered against the clock, its answer, and leaving it costs the last place", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await front(page);
  await page.getByRole("button", { name: "ИГРАЙ" }).click();
  await expect(page.locator(".mbar-l")).toContainText(/Събираме играчи|Започваме/);
  // alone, the player starts it (with another engine's test in the room, it starts by itself a little later)
  const now = page.getByRole("button", { name: "Почни веднага" });
  await expect(now).not.toHaveClass(/off/);
  await now.click();
  await expect(page.locator(".guests .guest:not(.empty)")).toHaveCount(20, { timeout: 15_000 });
  // the first question, four answers or true and false
  const opts = page.locator(".opts .opt");
  await expect(opts.first()).toBeVisible({ timeout: 15_000 });
  expect([2, 4]).toContain(await opts.count());
  await opts.first().click();
  await expect(page.locator(".opts .opt.mine")).toHaveCount(1);
  // the answer comes once the clock has run (15 s) or everyone answered
  await expect(page.locator(".opts.reveal")).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".opts .opt.right")).toHaveCount(1);
  // leaving asks first, saying the cost; the second tap leaves
  const leave = page.getByRole("button", { name: "Напусни" });
  await leave.click();
  await expect(leave).toContainText("Напускаш ли?");
  await page.waitForTimeout(500);
  await leave.click();
  await expect(page.locator(".lobby .brand")).toBeVisible();
  // the front page says once what leaving came to, and the place shows in the last places
  await expect(page.locator(".my-matches .form-dot")).toHaveCount(1);
  // the player's page counts the match
  await page.getByRole("button", { name: "Ти" }).click();
  await expect(page.locator(".page")).toBeVisible();
  await page.getByRole("button", { name: "Затвори" }).first().click();
  // and the board has the player on it
  await page.getByRole("button", { name: "Класация" }).click();
  await expect(page.locator(".page .pod-you")).toContainText("Ти");
});

test("two people: one waits in the ring, the other joins the same room, and both play the same question", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const open = async () => {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => localStorage.setItem("arena-sound", "off"));
    const page = await ctx.newPage();
    await front(page);
    const home = await (await page.request.get("/api/arena")).json();
    return { ctx, page, name: home.me.name as string };
  };
  const a = await open();
  const b = await open();
  try {
    await a.page.getByRole("button", { name: "ИГРАЙ" }).click();
    await expect(a.page.locator(".mbar-l")).toContainText("Събираме играчи");
    // alone in the room for now: it may start at once
    await expect(a.page.getByRole("button", { name: "Почни веднага" })).not.toHaveClass(/off/);
    // the other's front page seats the one waiting in its ring, among its faces
    await expect(b.page.locator(`.ring-seats .face[title="${a.name}"]`)).toHaveCount(1, { timeout: 15_000 });
    await b.page.getByRole("button", { name: "ИГРАЙ" }).click();
    // one room: each sees the other in it, and neither may start it for the other
    await expect(a.page.locator(".guests .guest-n", { hasText: b.name })).toHaveCount(1, { timeout: 5_000 });
    await expect(b.page.locator(".guests .guest-n", { hasText: a.name })).toHaveCount(1);
    // (the button keeps its place, unseen, so nothing in the room moves)
    await expect(a.page.getByRole("button", { name: "Почни веднага" })).toHaveClass(/off/);
    await expect(b.page.getByRole("button", { name: "Почни веднага" })).toHaveClass(/off/);
    // it starts full, by itself, without a long wait; the same question for both
    const q = (p: Page) => p.locator(".q-text");
    await expect(q(a.page)).toBeVisible({ timeout: 60_000 });
    await expect(q(b.page)).toBeVisible({ timeout: 10_000 });
    expect(await q(b.page).textContent()).toBe(await q(a.page).textContent());
    // one answers: the other sees that they did (never what)
    await a.page.locator(".opts .opt").first().click();
    await expect(b.page.locator(`.crowd-f.lit .face[title="${a.name}"]`)).toHaveCount(1, { timeout: 5_000 });
    await b.page.locator(".opts .opt").last().click();
    await expect(a.page.locator(".opts.reveal")).toBeVisible({ timeout: 25_000 });
    await expect(b.page.locator(".opts.reveal")).toBeVisible({ timeout: 5_000 });
  } finally {
    await a.ctx.close();
    await b.ctx.close();
  }
});
