import { answer, dayAs, daysPlayed, mailedCode, playRun, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

/** What the page sent to the share sheet and to the clipboard, each stood in for (`sheet`: whether there is a share
 * sheet at all). */
async function standIn(page: Page, sheet: boolean): Promise<void> {
  await page.addInitScript((sheet) => {
    const w = window as unknown as { sent: string[]; copied: string[] };
    w.sent = [];
    w.copied = [];
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: sheet ? async (d: ShareData) => void w.sent.push(d.text ?? "") : undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (t: string) => void w.copied.push(t) },
    });
  }, sheet);
}

// On a national day its date and name come after the issue (any test day may be one: 8 декември was).
const shape =
  /^АЛМАНАХ · Брой \d+(?: · \d{1,2} [а-я]+ · [^·\n]+)? · (\d+)\/10( · серия \d+ дни)?\n[■◩□]{10}\nhttps?:\/\/\S+(\/d\/\d+-[a-z2-9]{8})$/;

test("the day shared: its score and shape and a link, which brings another to the same ten", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await standIn(page, true);
  await page.goto("/");
  // Not the first day (whose result's action is keeping the game): its action is sharing it.
  await daysPlayed(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  // The day's card as it goes, on the result (the link's preview, drawn as the server draws it): the question the
  // link carries on paper, and, too few to say how many know it, the sharer's day („Някой“: a drawn name says none).
  const card = page.locator(".day-share .share-card");
  await expect(card.locator(".sc-q")).not.toBeEmpty();
  await expect(card.locator(".sc-few")).toHaveText(/^Някой позна \d+ от 10$/);
  await expect(card.locator(".sc-me")).toHaveText("Някой го знаеше. А ти?");
  // „Изпрати“: the text and the link, by the device's share sheet.
  await page.locator(".day-share").getByRole("button", { name: "Изпрати" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sent: string[] }).sent.length)).toBe(1);
  const text = await page.evaluate(() => (window as unknown as { sent: string[] }).sent[0] ?? "");
  const m = text.match(shape);
  expect(m, text).not.toBeNull();
  const [, rights = "", , link = ""] = m ?? [];
  // The day's result says the same score.
  await expect(page.locator(".score-n")).toHaveText(rights);

  // Whoever opens the link: straight onto the question it carries (one the sharer got right: a day played has one),
  // the first of the ten, under „Някой“ (a drawn name says none); then the link's result, and the other nine
  // (link-question.spec.ts goes over it).
  const other = await browser.newContext({ ...test.info().project.use, baseURL: test.info().project.use.baseURL });
  const visitor = await other.newPage();
  await visitor.goto(link);
  await expect(visitor).toHaveURL(/\/$/);
  await expect(visitor.locator(".dare")).toHaveText("Някой го знаеше. А ти?");
  await expect(visitor.locator(".question-head")).toContainText("1 от 10");
  await answer(visitor);
  await visitor.getByRole("button", { name: "Играй останалите 9" }).click();
  // Played, with no friends yet: whoever sent the link is the day's rival (named as the link names them: nobody
  // here), the ten side by side, and the way to ask them.
  await playRun(visitor, 1);
  const board = visitor.locator(".rivals");
  const rival = board.locator(".match-list > li");
  await expect(rival.locator(".m-name")).toHaveText("Някой");
  await expect(rival.locator(".m-score")).toHaveText(new RegExp(`^\\d+:${rights}$`));
  await expect(rival.locator(".lane")).toHaveCount(2);
  await board.getByRole("button", { name: "Покани човека, който ти прати връзката" }).click();
  await expect(board.getByRole("status")).toHaveText(
    "Поканата е изпратена. Ако я приеме, ще се появи в приятелите ти.",
  );
  // Signed in right after to a profile of their own from elsewhere, Днес drawn again as theirs: the request stays sent,
  // not offered again.
  const email = `by-link-${test.info().project.name}-${Date.now()}@example.com`;
  const elsewhere = await browser.newContext({ ...test.info().project.use, baseURL: test.info().project.use.baseURL });
  await elsewhere.request.post("/api/auth/code", { data: { email } });
  await expect.poll(() => mailedCode(email)).not.toBe("");
  await elsewhere.request.post("/api/auth/verify", { data: { email, code: mailedCode(email) } });
  await elsewhere.close();
  const first = mailedCode(email);
  const asks = visitor.locator(".result-action .asks");
  await asks.getByLabel("Имейл").fill(email);
  await asks.getByRole("button", { name: "Напомняй ми по имейл" }).click();
  await expect.poll(() => mailedCode(email)).not.toBe(first);
  await asks.getByLabel("Код").fill(mailedCode(email));
  await asks.getByRole("button", { name: "Потвърди" }).click();
  await expect(visitor.locator(".said-line")).toContainText("Влезе като");
  await expect(board.getByRole("status")).toHaveText(
    "Поканата е изпратена. Ако я приеме, ще се появи в приятелите ти.",
  );
  await expect(board.getByRole("button", { name: "Покани човека, който ти прати връзката" })).toHaveCount(0);
  await other.close();
  // The one who shared it sees the request, with the link's issue.
  const issue = link.match(/\/d\/(\d+)-/)?.[1] ?? "";
  await page.goto("/friends");
  await expect(page.locator(".invitation")).toContainText(`Иска да сте приятели. По връзката ти от Брой ${issue}.`);
  // Opened by its sharer: their own result, which says nothing of their own link and asks nobody.
  await page.goto(link);
  await expect(page.locator(".rivals")).toContainText("Още нямаш приятели.");
  await expect(page.getByRole("button", { name: "Покани човека, който ти прати връзката" })).toHaveCount(0);
  await expect(page.locator(".score-shared")).toHaveCount(0);
  await page.goto("/");
  await expect(page.locator(".score-n")).toHaveText(rights);

  // A link that isn't is a page that isn't.
  const missing = await page.goto("/d/1-abcdefgh");
  expect(missing?.status()).toBe(404);
});

test("without a share sheet, the day's text is copied", async ({ page }) => {
  test.setTimeout(120_000);
  await standIn(page, false);
  await page.goto("/");
  await daysPlayed(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  // No share sheet on the device: „Изпрати“ copies the text, and says so.
  const share = page.locator(".day-share");
  await share.getByRole("button", { name: "Изпрати" }).click();
  await expect(share.locator(".share-said")).toHaveText("Копирано.");
  const copied = await page.evaluate(() => (window as unknown as { copied: string[] }).copied);
  expect(copied).toHaveLength(1);
  expect(copied[0]).toMatch(shape);
  // A later visit: the result again, sent from there too, with the same link.
  await page.reload();
  await expect(page.locator(".result")).toBeVisible();
  await share.getByRole("button", { name: "Изпрати" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual(copied);
});

test("a national day: the cover names it in its masthead, and the share says it after the issue", async ({ page }) => {
  test.setTimeout(120_000);
  // Today made 3 March as the server sends it (bank.NationalName): in the page's boot and in GET /api/day.
  const name = "Освобождението";
  await dayAs(page, (day) => {
    day.national = name;
  });
  await standIn(page, false);
  await page.goto("/");
  // Its name in the issue's masthead, and „Играй“ still in sight under it.
  const line = page.locator(".issue .issue-national");
  await expect(line).toHaveText(name);
  await expect(page.getByRole("button", { name: "Играй" })).toBeInViewport({ ratio: 1 });
  await daysPlayed(page, 1);
  await page.reload();
  await expect(line).toHaveText(name);
  await startDay(page);
  await playRun(page);
  const share = page.locator(".day-share");
  await share.getByRole("button", { name: "Изпрати" }).click();
  await expect(share.locator(".share-said")).toHaveText("Копирано.");
  const [copied = ""] = await page.evaluate(() => (window as unknown as { copied: string[] }).copied);
  expect(copied).toMatch(/^АЛМАНАХ · Брой \d+ · \d{1,2} [а-я]+ · Освобождението · \d+\/10\n[■◩□]{10}\n/);
});
