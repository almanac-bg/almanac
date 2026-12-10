// Groups (play/groups.go): friends by a link sent to a chat. Made on Приятели, joined by its link (a guest who hasn't
// played plays the day first, and Днес's result brings them back), every member a friend of each, the month counted
// on Приятели and under a rival on Днес, and left with the friends kept.
import { givenUp, own, playedBefore, playedFair, playRun, readText, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** Makes the page's player (a guest, made now if there's none) one named `name`, as they'd name themself in
 * Настройки; gives the name. */
async function named(page: Page, name: string): Promise<string> {
  await page.evaluate(() => fetch("/api/guest", { method: "POST", headers: { "Content-Type": "application/json" } }));
  const r = await page.request.patch("/api/me", { data: { name } });
  expect(r.ok(), await r.text()).toBe(true);
  return name;
}

/** The month's name as the game says it, lower case („декември“), in Bulgaria's time (friends.ts, monthName). */
const monthName = () => new Intl.DateTimeFormat("bg", { month: "long", timeZone: "Europe/Sofia" }).format(new Date());

/** A group made through the API by the page's player (one who has finished a game); gives its code. */
async function madeGroup(page: Page, name: string): Promise<string> {
  const r = await page.request.post("/api/groups", { data: { name } });
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { code: string }).code;
}

test("a group: made on Приятели, joined by its link, its members friends with the month counted", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const month = monthName();

  // Ana plays the day (as a person would: playedFair), at least one right (every day has a true-or-not, played right).
  await a.goto("/");
  await startDay(a);
  await playRun(a);
  await playedFair(a);
  await named(a, own("Ана Петрова"));
  const right = ((await (await a.request.get("/api/day")).json()) as { run: { rights: number } }).run.rights;
  expect(right).toBeGreaterThan(0);
  const rightWords = right === 1 ? "1 верен" : `${right} верни`;

  // Bo plays it too, none right.
  await b.goto("/");
  await named(b, own("Борис Иванов"));
  const run = (await (await b.request.post("/api/day", { data: {} })).json()) as { id: number };
  await givenUp(b, run.id);
  await playedFair(b);

  // Ana makes „Семейство“ on Приятели: its name asked on a sheet, then its page, she in it as „Ти“, first with her
  // right answers and her one day.
  await a.goto("/friends");
  await a.getByRole("button", { name: "Нова група: връзка за чата" }).click();
  await a.getByLabel("Как се казва групата?").fill("Семейство");
  await a.getByRole("button", { name: "Направи групата" }).click();
  await expect(a).toHaveURL(/\/groups\/[a-z2-9]{8}$/);
  const code = new URL(a.url()).pathname.split("/").pop() ?? "";
  await expect(a.locator(".page-h")).toHaveText("Семейство");
  // alone in it, she leads nobody (review 2026-12-10): her month, said as hers
  await expect(a.locator(".group-said")).toHaveText(`1 човек · засега само ти, ${rightWords} през ${month}`);
  const own1 = a.locator(".group-sheet .month-row");
  await expect(own1).toHaveCount(1);
  await expect(own1).toHaveClass(/\bme\b/);
  await expect(own1.locator("b")).toHaveText("Ти");
  await expect(own1.locator(".group-place")).toHaveText("1");
  await expect(own1.locator(".month-tally")).toHaveText(String(right));
  await expect(own1.locator(".month-today")).toHaveText("1");
  await expect(a.getByRole("button", { name: "Прати връзката в чата" })).toBeVisible();

  // Bo opens its link: its name, one in it and who leads, and the way in.
  await b.goto(`/groups/${code}`);
  await expect(b.locator(".page-h")).toHaveText("Семейство");
  await expect(b.locator(".group-said")).toHaveText(`1 човек · засега само Ана, ${rightWords} през ${month}`);
  await expect(b.locator(".group-sheet")).toHaveCount(0);
  await b.getByRole("button", { name: "Влез в групата" }).click();
  // In: two, Ana first, he „Ти“ under her with none right and no place.
  await expect(b.locator(".group-said")).toHaveText(`2 души · Ана води ${month} с ${rightWords}`);
  const rows = b.locator(".group-sheet .month-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator("b")).toHaveText("Ана");
  await expect(rows.nth(1).locator("b")).toHaveText("Ти");
  await expect(rows.nth(1).locator(".group-place")).toHaveText("");
  await expect(rows.nth(1).locator(".month-tally")).toHaveText("0");
  await expect(b.getByRole("button", { name: "Влез в групата" })).toHaveCount(0);
  await expect(b.getByRole("button", { name: "Излез от групата" })).toBeVisible();

  // Now friends: Ana's Приятели has Bo on the month's sheet by his full name, the month 1 : 0 to her and his day, and the group's card
  // says she leads it.
  await a.goto("/friends");
  const friend = a.locator(".friends .month-sheet .month-row");
  await expect(friend).toHaveCount(1);
  await expect(friend.locator(".month-who b")).toHaveText(/^Борис Иванов \d+$/);
  await expect.poll(() => readText(friend.locator(".month-tally"))).toBe("1 : 0");
  await expect(friend.locator(".month-today")).toHaveText("0 от 10");
  const card = a.locator(".group-card");
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute("href", `/groups/${code}`);
  await expect(card.locator("b")).toHaveText("Семейство");
  await expect(card.locator("span").first()).toHaveText(`2 души · ти водиш ${month} с ${rightWords}`);

  // And under her rival on Днес's result, opened, the month against him.
  await a.goto("/");
  const rival = a.locator(".rivals .match-list > li");
  await expect(rival).toHaveCount(1);
  await expect(rival.locator(".m-name")).toContainText("Борис");
  await expect(rival.locator(".m-month")).toHaveText(`${month[0]?.toUpperCase()}${month.slice(1)}: 1 : 0`);
});

test("a group by its link to a new guest: the day first, then Днес's result leads back in", async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await (await browser.newContext()).newPage();
  const c = await (await browser.newContext()).newPage();
  const month = monthName();
  await a.goto("/");
  await named(a, own("Ана Петрова"));
  await playedBefore(a, 1);
  const code = await madeGroup(a, "Съседи");

  // A new guest opens its link: who's in it, nobody played this month yet, and at once the day first (never a way in
  // that refuses them), the group kept for after it from the moment the link opened.
  await c.goto(`/groups/${code}`);
  await expect(c.locator(".page-h")).toHaveText("Съседи");
  await expect(c.locator(".group-said")).toHaveText(`1 човек · през ${month} още няма верни отговори`);
  await expect(c.getByText("Първо изиграй днешните 10. Групата ще те чака след тях.")).toBeVisible();
  await expect(c.getByRole("button", { name: "Влез в групата" })).toHaveCount(0);
  expect(await c.evaluate(() => JSON.parse(localStorage.getItem("almanac.group") ?? "null"))).toMatchObject({
    code,
    name: "Съседи",
  });
  await c.getByRole("link", { name: "Играй днешните 10" }).click();
  await expect(c).toHaveURL(/\/$/);
  await startDay(c);
  await playRun(c);

  // The day's result: the group waiting is its action, where the action stands (over the day's card), over a reload
  // too, and nothing says there are no friends under it (review 2026-12-10); it leads to the group's page, where the
  // way in works now.
  const go = c.locator(".result-action .result-ask");
  await expect(go.locator(".label")).toHaveText("Група");
  await expect(go).toContainText("Групата „Съседи“ те чака.");
  await expect(c.getByText("Още нямаш приятели.")).toHaveCount(0);
  await c.reload();
  await expect(go).toContainText("Групата „Съседи“ те чака.");
  await expect(c.getByText("Още нямаш приятели.")).toHaveCount(0);
  await go.getByRole("link", { name: "Влез в групата" }).click();
  await expect(c).toHaveURL(new RegExp(`/groups/${code}$`));
  await c.getByRole("button", { name: "Влез в групата" }).click();
  await expect(c.locator(".group-said")).toHaveText(/^2 души · /);
  await expect(c.locator(".group-sheet .month-row")).toHaveCount(2);
  expect(await c.evaluate(() => localStorage.getItem("almanac.group"))).toBeNull();
  // Back on Днес, the action is no longer the group.
  await c.goto("/");
  await expect(c.locator(".summary .score-n")).toBeVisible();
  await expect(c.locator(".recall-go", { hasText: "Група" })).toHaveCount(0);
});

test("leaving a group: out of it, its friends kept", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await a.goto("/");
  await b.goto("/");
  await named(a, own("Ана Петрова"));
  await named(b, own("Борис Иванов"));
  await playedBefore(a, 1);
  await playedBefore(b, 1);
  const code = await madeGroup(a, "Офис");
  expect((await b.request.post(`/api/groups/${code}/join`, { data: {} })).ok()).toBe(true);

  await a.goto("/friends");
  await expect(a.locator(".group-card")).toHaveCount(1);
  await a.locator(".group-card").click();
  await expect(a.locator(".page-h")).toHaveText("Офис");
  await a.getByRole("button", { name: "Излез от групата" }).click();
  const sheet = a.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Излизаш ли от „Офис“?" })).toBeVisible();
  await sheet.getByRole("button", { name: "Излез", exact: true }).click();
  await expect(a).toHaveURL(/\/friends$/);
  await expect(a.locator(".group-card")).toHaveCount(0);
  const friend = a.locator(".friends .month-sheet .month-row");
  await expect(friend).toHaveCount(1);
  await expect(friend.locator(".month-who b")).toHaveText(/^Борис Иванов \d+$/);

  // Bo is still in it, alone now.
  await b.goto(`/groups/${code}`);
  await expect(b.locator(".group-said")).toHaveText(/^1 човек · /);
  await expect(b.locator(".group-sheet .month-row")).toHaveCount(1);

  // The last one out: the group is gone, said to whoever has its link in words for everyone.
  await b.getByRole("button", { name: "Излез от групата" }).click();
  await b.getByRole("dialog").getByRole("button", { name: "Излез", exact: true }).click();
  await expect(b).toHaveURL(/\/friends$/);
  await b.goto(`/groups/${code}`);
  await expect(b.locator(".group-out")).toHaveText("Връзката е грешна или групата вече я няма.");
  // A link to a group that never was says the same, never that everyone left it (review 2026-12-10).
  await b.goto("/groups/zzzzzzzz");
  await expect(b.locator(".page-h")).toHaveText("Няма такава група");
  await expect(b.locator(".group-out")).toHaveText("Връзката е грешна или групата вече я няма.");
});
