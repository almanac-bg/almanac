// The Арена (/arena): its own page beside the game's, for players with a profile. One signs in on the way, sits down to
// a match the server deals, answers a question against the clock, sees the answer, and leaves; the front page then
// says what leaving cost, and the player's page and the board count the match.
import { mailedCode } from "./play.ts";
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
  // nobody else has played in the last minutes: the line that would count them keeps its place, unseen
  await expect(page.locator(".lobby .online")).toBeHidden();
  // the player is the game's: the same player on its pages
  const me = await page.request.get("/api/me");
  expect(me.ok()).toBe(true);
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
  await expect(leave).toContainText("Напусни?");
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

test("an answer the line drops is sent again while the question takes it; one that never got there says so", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await front(page);
  // The line drops under the first answer twice (the browser none the wiser), then lets it through; under the second,
  // for good.
  let dropped = 0;
  let through = 0;
  let first: number | undefined;
  await page.route(/\/api\/arena\/matches\/[^/]+\/answer$/, async (route) => {
    const n = route.request().postDataJSON()?.n;
    first ??= n;
    if (n === first && dropped < 2) {
      dropped++;
      return route.abort("connectionrefused");
    }
    if (n !== first) return route.abort("connectionrefused");
    through++;
    return route.continue();
  });
  await page.getByRole("button", { name: "ИГРАЙ" }).click();
  const now = page.getByRole("button", { name: "Почни веднага" });
  await expect(now).not.toHaveClass(/off/);
  await now.click();
  const opts = page.locator(".opts .opt");
  await expect(opts.first()).toBeVisible({ timeout: 15_000 });
  await opts.first().click();
  await expect(page.locator(".opts.reveal")).toBeVisible({ timeout: 25_000 });
  expect(dropped).toBe(2);
  expect(through).toBe(1);
  await expect(page.locator(".foot .verdict")).not.toHaveClass(/late/);
  // The second question: the answer never gets there, and the verdict says so.
  await expect(page.locator(".opts:not(.reveal) .opt").first()).toBeVisible({ timeout: 30_000 });
  await page.locator(".opts:not(.reveal) .opt").first().click();
  await expect(page.locator(".opts.reveal")).toBeVisible({ timeout: 25_000 });
  await expect(page.locator(".foot .verdict")).toContainText("Без отговор");
  await expect(page.locator(".foot .verdict")).toContainText("отговорът ти не стигна до нас навреме");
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
