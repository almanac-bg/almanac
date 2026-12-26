import { answer, dayAs, givenUp, moveOn, openGame, playedFair, playRun, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("the issue's topics can be read on a phone and stay open on a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const topics = page.getByRole("button", { name: "Темите в броя" });
  const list = page.locator(".contents-list");
  await expect(list).toBeHidden();
  await topics.click();
  await expect(topics).toHaveAttribute("aria-expanded", "true");
  await expect(list).toBeVisible();
  await expect(list.locator("li")).toHaveCount(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await topics.click();
  await expect(list).toBeHidden();
  const strip = page.getByRole("button", { name: "Към списъка с теми" });
  await expect(page.locator(".issue-words")).toContainText("един опит на ден");
  await strip.press("Enter");
  await expect(topics).toBeFocused();
  await expect(list.locator("li").last()).toBeInViewport();
  await topics.press("Space");
  await expect(list).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(topics).toBeHidden();
  await expect(strip).toBeHidden();
  await expect(list).toBeVisible();
});

test("the day board has keyboard tabs and a failed review can be retried in place", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  // The result asks for the review once itself. The dialog's own first request fails too.
  await page.route(
    `**/api/runs/${run.id}/review`,
    (r) => r.fulfill({ status: 503, json: { message: "Опитай отново." } }),
    { times: 2 },
  );
  const initial = page.waitForResponse((r) => r.url().endsWith("/review"));
  await page.goto("/");
  await initial;
  const board = page.locator(".day-board");
  const everyone = board.getByRole("tab", { name: "Всички" });
  const friends = board.getByRole("tab", { name: "Приятели" });
  await everyone.press("End");
  await expect(friends).toBeFocused();
  await expect(friends).toHaveAttribute("aria-selected", "true");
  await expect(everyone).toHaveAttribute("tabindex", "-1");
  await friends.press("ArrowRight");
  await expect(everyone).toBeFocused();
  await expect(everyone).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  const dialog = page.getByRole("dialog", { name: "Въпросите" });
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: "Опитай пак" }).click();
  await expect(dialog.locator(".reviewed")).toHaveCount(10);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});

test("the day: ten questions, the result, the review, and one try only", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Десет въпроса за днес" })).toBeVisible();
  // A new visitor's cover is the day alone: no places, no chapters.
  await expect(page.locator(".places-foot")).toBeHidden();
  await expect(page.getByRole("link", { name: /История/ })).toHaveCount(0);
  await startDay(page);
  await playRun(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/\d+\s?точк[аи]/);
  // A first result is quiet: its points, no XP, level or goals (the game has none).
  await expect(page.locator(".screen")).not.toContainText(/XP|[Нн]иво \d|Цели за деня/);
  // The questions, then the board, then the first reminder, in reading and keyboard order too.
  await expect(page.locator(".result-main > :is(.result-score, .day-news) + button")).toBeVisible();
  await expect(page.locator(".result-main + .result-side + .result-first")).toBeVisible();
  // The questions gone over, in their dialog: by the button, each question with its answers.
  const review = page.getByRole("dialog", { name: "Въпросите" });
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await expect(review.locator(".reviewed")).toHaveCount(10);
  await expect(review.locator(".review-of")).toHaveText(/^Брой\s\d+ · \d+ \S+ · \d+ точк[аи]$/);
  await expect(review.locator(".lit")).toHaveCount(0);
  // Shown, not answered: no answer, row or key in it is a stop for the keyboard (they do nothing).
  const stops = await review.evaluate(
    (d) =>
      [...d.querySelectorAll<HTMLElement>("button, a[href], input, [tabindex]")].filter(
        (e) =>
          e.tabIndex >= 0 && e.closest(".options, .tf-options, .sortable-list, .match, .split, .split-board, .keypad"),
      ).length,
  );
  expect(stops, "the answers gone over as stops for the keyboard").toBe(0);
  await review.getByRole("button", { name: "Затвори" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator(".result .reviewed")).toHaveCount(0);
  // By a tap on the score's card: the same dialog, from its top.
  await page.locator(".result-score .score").click();
  await expect(review.locator(".reviewed")).toHaveCount(10);
  await expect(review.locator(".reviewed").first()).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  // By a tile: at its question, right under the dialog's head, marked for a moment.
  await page.getByRole("button", { name: /^7\. / }).click();
  const seventh = review.locator(".reviewed").nth(6);
  await expect(seventh).toHaveClass(/\blit\b/);
  await expect(seventh.locator(".reviewed-n")).toHaveText("7");
  await expect(seventh.locator(".ask")).toBeFocused();
  await expect(seventh.locator(".reviewed-head .chip")).toBeVisible();
  const [head, at] = [await review.locator(".sheet-head").boundingBox(), await seventh.boundingBox()];
  expect(Math.abs((at?.y ?? 0) - ((head?.y ?? 0) + (head?.height ?? 0)))).toBeLessThan(32);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".result")).toBeVisible();
  await expect(page.getByRole("button", { name: "Започни" })).toHaveCount(0);
  await expect(page.locator(".places-foot")).toBeVisible();
  // The result says nothing of tomorrow.
  await expect(page.locator(".summary")).not.toContainText("Утре");
  // The day's board on the result: of friends (none yet), and of all България, where it opens, the player on it.
  await expect(page.locator(".day-board").getByRole("tab")).toHaveText(["Всички", "Приятели"]);
  await expect(page.locator(".day-board").getByRole("tab", { name: "Всички" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".day-board .rank-row.me")).toContainText(/\d\sточк[аи]$/);
  // A row is the place, the name and the score: no level, no title.
  await expect(page.locator(".day-board .lv, .day-board .who-title")).toHaveCount(0);
  await page.goto("/me");
  await expect(page.locator(".me-seals")).toBeVisible();
  // The seals one list, a row a chapter with a rank; none on the avatar.
  await expect(page.locator(".avatar .seal")).toHaveCount(0);
  if (await page.locator(".me-seals .seal-row").count()) {
    await expect(page.locator(".me-seals .seal-row").first().locator(".standing-bar")).toBeVisible();
  }

  await openGame(page, "/play/history");
  await playRun(page);
  await expect(page.locator(".summary")).toBeVisible();
});

test("a day with none right opens its questions and their facts under the score, and praises nothing", async ({
  page,
}) => {
  await page.goto("/");
  // The ten given up, one by one (no answer: none right).
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  for (let n = 0; n < 10; n++) {
    await page.request.post(`/api/runs/${run.id}/show`, { data: {} });
    await page.request.post(`/api/runs/${run.id}/start`, { data: { n } });
    expect((await page.request.post(`/api/runs/${run.id}/answer`, { data: { n, answer: null } })).ok()).toBe(true);
  }
  await page.goto("/");
  await expect(page.locator(".score-n")).toHaveText("0");
  // Right under the score: the first four, each with its fact, and the way to the rest.
  await expect(page.locator(".result-score + .missed-day .miss")).toHaveCount(4);
  await expect(page.locator(".missed-day .sect-note")).toHaveText("1–4 от 10");
  // Each with its right answer (an order's, a match's, a split's in lines); the ten whole in their dialog, by the one
  // button under the four: never a second way to them beside it.
  await expect(page.locator(".missed-day .miss .miss-a")).toHaveCount(4);
  await expect(page.locator(".reviewed")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Въпросите", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Прегледай въпросите" })).toHaveCount(1);
  await page.locator(".missed-day").getByRole("button", { name: "Прегледай въпросите" }).click();
  await expect(page.getByRole("dialog", { name: "Въпросите" }).locator(".reviewed")).toHaveCount(10);
  await page.keyboard.press("Escape");
  await expect(page.locator(".screen")).not.toContainText(/[Бб]раво|[Пп]оздрав|[Сс]упер|[Оо]тлично/);
});

test("all right: explain a shortfall at the score, only when there is one", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  const trail = Array.from({ length: 10 }, () => ({ right: true, points: 100, questionType: "", void: false }));
  await dayAs(page, (day) => {
    Object.assign(day.run as object, {
      trail,
      points: trail.reduce((n, m) => n + m.points, 0),
      rights: trail.filter((m) => m.right).length,
      void: trail.filter((m) => m.void).length,
    });
  });
  await page.goto("/");
  const notes = page.locator(".result-score .score-notes");
  await expect(page.locator(".score-n")).toHaveText("1000");
  await expect(notes).toHaveCount(0);
  Object.assign(trail[5], { points: 50, questionType: "clues" });
  await page.reload();
  await expect(page.locator(".perfect-words")).toHaveText("Всички верни");
  await expect(page.locator(".score-n")).toHaveText("950");
  await expect(notes).toHaveText("Въпрос 6 · 50 точки с втората подсказка");
  Object.assign(trail[5], { points: 25 });
  Object.assign(trail[9], { points: 50, questionType: "number" });
  Object.assign(trail[1], { right: false, void: true, points: 0 });
  await page.reload();
  await expect(notes.locator("span")).toHaveText([
    "Въпрос 2 не се брои",
    "Въпрос 6 · 25 точки с третата подсказка",
    "Въпрос 10 · 50 точки за почти точно число",
  ]);
  Object.assign(trail[3], { points: 50, questionType: "number" });
  await page.reload();
  await expect(notes).toContainText("Въпроси 4 и 10 · по 50 точки за почти точно число");
});

test("a void tile is empty as on the share card, but still opens its question", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await givenUp(page, run.id);
  await dayAs(page, (day) => {
    const result = day.run as { void: number; trail: { right: boolean; void?: boolean }[] };
    result.void = 1;
    result.trail[0] = { right: false, void: true };
  });
  await page.goto("/");
  const tiles = page.locator(".result-score .tiles");
  await expect(page.locator(".score-count")).toHaveText("Верни отговори 0 от 9");
  await expect(tiles.locator(".tile.wrong .pic:visible")).toHaveCount(9);
  await expect(tiles.locator(".tile.void .pic")).toBeHidden();
  await tiles.getByRole("button", { name: /^1\. .+: не се брои$/ }).click();
  await expect(page.locator(".reviewed.lit .reviewed-n")).toHaveText("1");
});

test("the day says how its other players did with each question: under the verdict, and in the review", async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  // Another player has answered the day's first question (the browser tests count a crowd from one answer).
  const other = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  await other.post("/api/guest", { data: {} });
  const run = await (await other.post("/api/day", { data: {} })).json();
  await other.post(`/api/runs/${run.id}/show`, { data: {} });
  await other.post(`/api/runs/${run.id}/start`, { data: { n: 0 } }); // its pictures in, if it has any
  expect((await other.post(`/api/runs/${run.id}/answer`, { data: { n: 0, answer: null } })).ok()).toBe(true);
  await other.dispose();

  await page.goto("/");
  await startDay(page);
  await answer(page);
  const says = page.locator(".after .verdict + .crowd-says");
  // The other answered nothing, so this may be the first right answer: then it says so, never „0%“.
  // With the tests beside it playing the day too, it's a share („днес“ held to it by a no-break space: a pattern's
  // text isn't evened out as a string's is, so the pattern says which space).
  await expect(says).toHaveText(
    /^([А-Яа-я ]+ (\d+|под 1)\u00a0% от играчите\u00a0днес|Днес (само ти го позна|още никой не го е познал))\.$/,
  );
  await moveOn(page);
  for (let n = 1; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await answer(page);
    await moveOn(page);
  }
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await expect(page.locator(".reviewed").first().locator(".crowd-says")).toHaveText(/от играчите\u00a0днес\.$|^Днес /);
});

test("a chapter, ten questions, a question reported, and ten more", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/almanac/history");
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  // A short count first, then the game starts by itself.
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveAccessibleName(/Започва след [1-3] с/);
  await playRun(page);
  // A word about a question waits for the end, in the review.
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  await page.getByRole("button", { name: "Нещо не е наред с въпроса?" }).first().click();
  // Sent empty, it's asked for in the game's words, not the browser's bubble.
  await page.getByRole("button", { name: "Прати" }).click();
  await expect(page.getByRole("alert")).toHaveText("Напиши какво не е наред.");
  await page.getByLabel("Какво не е наред?").fill("Отговорът е остарял.");
  await page.getByRole("button", { name: "Прати" }).click();
  await expect(page.getByText("Благодарим ти! Ще го прегледаме.")).toBeVisible();
  await page.keyboard.press("Escape");
  // One action; the other ways on are quiet links, the way back to its chapter among them.
  await expect(page.locator(".summary .actions .btn.primary")).toHaveCount(1);
  await expect(page.locator(".result-links").getByRole("link", { name: "Към темата" })).toHaveAttribute(
    "href",
    "/almanac/history",
  );
  // Ten more from a result start at once: the player is ready, no count.
  await page.getByRole("button", { name: "Още десет въпроса" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
});
test("ten more from a chapter's result, reloaded mid-game, go on with their question, not the last result", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Opened from its chapter (a page under the game), as a player does.
  await page.goto("/almanac/history");
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await playRun(page);
  await page.getByRole("button", { name: "Още десет въпроса" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await answer(page);
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await page.reload();
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await expect(page.locator(".summary")).toHaveCount(0);
});

test("a chapter's count can be backed out of, or cut short", async ({ page }) => {
  await page.clock.install(); // the page's timers, run on at once instead of waited for
  await page.goto("/almanac/history");
  // The page's time stands still while the count is backed out of: a runner that stalls three seconds would
  // otherwise let it run out first.
  await page.clock.pauseAt(Date.now() + 1000);
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  await page.getByRole("button", { name: "Отказ", exact: true }).click();
  await expect(page).toHaveURL(/\/almanac\/history$/);
  // Nothing started behind it, past the count's three seconds.
  await page.clock.runFor(3500);
  await expect(page).toHaveURL(/\/almanac\/history$/);

  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/almanac\/history$/);
  await page.clock.resume();

  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await page.getByRole("button", { name: "Веднага" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10", { timeout: 1500 });
});

test("the day's count can be backed out of, and nothing starts; let run, it starts by itself", async ({ page }) => {
  await page.clock.install(); // the page's timers, run on at once instead of waited for
  await page.goto("/");
  const day = page.locator(".issue");
  // The page's time stands still while the count is backed out of: a runner that stalls three seconds would
  // otherwise let it run out first.
  await page.clock.pauseAt(Date.now() + 1000);
  await page.getByRole("button", { name: "Започни", exact: true }).click();
  await expect(page.locator(".get-ready .kicker")).toHaveText("Днешният брой");
  await page.getByRole("button", { name: "Отказ", exact: true }).click();
  await expect(day).toContainText("Десет въпроса за днес");
  // Nothing started behind it, past the count's three seconds: the day is still unplayed, after a reload too.
  await page.clock.runFor(3500);
  await expect(page.locator(".question-head")).toHaveCount(0);
  await page.reload();
  const go = page.locator(".today").getByRole("button", { name: "Започни", exact: true });
  await expect(go).toBeVisible();

  await go.click();
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(day).toBeVisible();
  await page.clock.resume();

  await go.click();
  await expect(page.getByRole("timer")).toHaveAccessibleName(/Започва след [1-3] с/);
  await expect(page.locator(".question-head")).toContainText("1 от 10", { timeout: 6000 });
});

test("the day left after its third question waits on Днес, and goes on from the fourth", async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install(); // the page's timers, run on at once instead of waited for
  await page.goto("/");
  await startDay(page);
  for (let n = 0; n < 3; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await answer(page);
    if (n < 2) await moveOn(page);
  }
  // The third's answer showing, the arrow goes at once: nothing is lost between two questions.
  await expect(page.locator(".verdict")).toBeVisible();
  await page.getByRole("link", { name: "Към Днес", exact: true }).click();
  const day = page.locator(".issue");
  await expect(day).toContainText("Следва въпрос 4 от 10.");
  await expect(day.locator(".tiles .tile:is(.right, .near, .wrong)")).toHaveCount(3);
  await expect(page.locator(".places-foot")).toBeVisible();
  // The card waits: no question's time starts behind it, a reload included.
  await page.clock.runFor(4000);
  await page.reload();
  await expect(page.locator(".issue")).toContainText("Следва въпрос 4 от 10.");
  await startDay(page, "Продължи");
  for (let n = 3; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await answer(page);
    await moveOn(page);
  }
  await expect(page.locator(".summary")).toBeVisible({ timeout: 10_000 });
  // Ten answers, each given and counted: the score is the points of the ten together, and as many are right as the
  // tiles show. Never 100 for each right one: a number right but not spot on is worth 50 (the tests type 1900 for any
  // number, and the sample's 1920 is such a one: a day that ended on it failed here, CI, December 2026).
  await expect(page.locator(".summary .tiles .tile:is(.right, .near, .wrong)")).toHaveCount(10);
  const rights = await page.locator(".summary .tiles .tile.right").count();
  const { run } = await (await page.request.get("/api/day")).json();
  await expect(page.locator(".summary .score-n")).toHaveText(String(run.points));
  const { questions } = await (await page.request.get(`/api/runs/${run.id}/review`)).json();
  expect(questions.map((q: { n: number }) => q.n)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(questions.every((q: { given: unknown }) => q.given !== null)).toBe(true);
  expect(run.points).toBe(questions.reduce((sum: number, q: { points: number }) => sum + q.points, 0));
  expect(rights).toBe(questions.filter((q: { right: boolean }) => q.right).length);
});

test("a question of the day's ten left while its time runs: asked first, given up, and the day goes on after it", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await answer(page);
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  // Leaving would cost the question: back asks first, and „Остани“ plays on.
  const asked = page.getByText("Ако излезеш сега, въпросът остава без отговор.");
  await page.goBack();
  await expect(asked).toBeVisible();
  await page.getByRole("button", { name: "Остани" }).click();
  await expect(asked).toBeHidden();
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await page.goBack();
  await page.getByRole("button", { name: "Излез" }).click();
  // Днес has the day where it stopped: the same game, the question left counted unanswered, the third next.
  await expect(page.locator(".issue")).toContainText("Следва въпрос 3 от 10.");
  await startDay(page, "Продължи");
  // First, once, what the question given up was: its answer, without points; then on.
  const missed = page.locator(".given-up");
  await expect(missed).toContainText("Въпрос 2 от 10");
  await expect(missed).toContainText("Излезе, без да отговориш. Ето верния отговор.");
  await expect(missed.locator(".right").first()).toBeVisible();
  await missed.getByRole("button", { name: "Напред" }).click();
  await expect(page.locator(".question-head")).toContainText("3 от 10");
  await expect(page.locator("article.question .trail li:is(.right, .partial, .wrong)")).toHaveCount(2);
  await expect(page.locator("article.question .trail li").nth(1)).toHaveClass("wrong");
});

test("a chapter's game left is over: asked first mid-question, and the chapter starts a new one", async ({ page }) => {
  test.setTimeout(60_000);
  await openGame(page, "/play/history");
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await answer(page);
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10", { timeout: 10_000 });
  // A chapter's game is left to the Алманах, where it's played from; mid-question the arrow asks first.
  const leave = page.getByRole("link", { name: "Към Алманаха", exact: true });
  const asked = page.getByText("Ако излезеш сега, играта свършва.");
  await leave.click();
  await expect(asked).toBeVisible();
  await page.getByRole("button", { name: "Остани" }).click();
  await expect(asked).toBeHidden();
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await leave.click();
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page).toHaveURL(/\/almanac$/);
  // Nothing waits for it: the chapter's way in is a new game, from its first question.
  await expect(page.getByText(/Следва въпрос/)).toHaveCount(0);
  await page.goto("/almanac/history");
  await page.getByRole("link", { name: "Играй 10 въпроса" }).click();
  await page.getByRole("button", { name: "Веднага" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await expect(page.locator("article.question .trail li:is(.right, .partial, .wrong)")).toHaveCount(0);
});

test("the day left at its last question comes back done, with what it earned told under it, once", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await startDay(page);
  for (let n = 0; n < 9; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    await answer(page);
    await moveOn(page);
  }
  await expect(page.locator(".question-head")).toContainText("10 от 10", { timeout: 10_000 });
  await playedFair(page); // a test answers quicker than a person: its book as a person's
  await page.getByRole("link", { name: "Към Днес", exact: true }).click();
  await page.getByRole("button", { name: "Излез" }).click();
  // Its result was never on screen: Днес has it, its tenth told as given up, the same on every visit.
  await expect(page.locator(".summary")).toBeVisible();
  await expect(page.locator(".summary .tiles .tile")).toHaveCount(10);
  await page.reload();
  await expect(page.locator(".result")).toBeVisible();
  await expect(page.locator(".result .tiles .tile:is(.right, .near, .wrong)")).toHaveCount(10);
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("the keys play a chapter, and Днес takes the width", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/play/history");
    await page.getByRole("button", { name: "Започни", exact: true }).click();
    // The keys still play, unsaid (no key is drawn on a button): Enter starts at once.
    await expect(page.locator(".key-hint")).toHaveCount(0);
    await page.keyboard.press("Enter");
    // 1–4 answer by the letters' order, and so do the letters' own keys (a Bulgarian keyboard); Enter goes on at once.
    const keys = [
      { key: "2", at: 1 },
      { key: "в", at: 2 },
    ];
    let keyed = 0;
    for (let n = 0; n < 10; n++) {
      await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
      const options = page.locator("article.question .options:not(.pic-options, .sortable-list) > button.option");
      const k = keys[keyed];
      if (k && (await options.count()) === 4) {
        await expect(options.locator(".letter")).toHaveText(["А", "Б", "В", "Г"]);
        // (A letter of a Bulgarian keyboard as its keydown has it: Playwright's keyboard has only the US one.)
        if (/\d/.test(k.key)) await page.keyboard.press(k.key);
        else await page.evaluate((key) => document.dispatchEvent(new KeyboardEvent("keydown", { key })), k.key);
        await expect(options.nth(k.at)).toHaveClass(/right|wrong/);
        // Enter goes on once the way on shows (with the fact, a moment after the verdict), as a player sees it; one
        // pressed sooner is nothing, and the game would move on by itself only some ten seconds later.
        await expect(page.locator(".after .up-next-go")).toBeVisible();
        await page.keyboard.press("Enter");
        keyed++;
        continue;
      }
      await answer(page);
      await moveOn(page);
    }
    expect(keyed).toBe(keys.length);
    await expect(page.locator(".summary")).toBeVisible({ timeout: 10_000 });
    // A player's Днес is a spread: the issue, and beside it its action and its contents.
    await page.goto("/");
    const day = await page.locator(".issue").boundingBox();
    const side = await page.locator(".today-side").boundingBox();
    expect(side && day && side.x >= day.x + day.width && Math.abs(side.y - day.y) < 64).toBe(true);
    await expect(page.locator(".contents-issue li")).toHaveCount(10);
  });

  test("Днес: a new visitor's cover, and the day's result a spread at once as after a reload", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    // The cover: the mark in the middle of the bar, the issue on the left page, its action on the right; no places.
    await expect(page.locator(".issue")).toBeVisible();
    await expect(page.locator("nav.places")).toBeHidden();
    const issue = await page.locator(".issue").boundingBox();
    const go = await page.locator(".issue-go").boundingBox();
    expect(issue && go && go.x > issue.x + issue.width).toBe(true);
    await startDay(page);
    await playRun(page);
    await expect(page.locator(".summary")).toBeVisible();
    // Just played, the result is a spread (it's drawn where the game was), as it is after a reload.
    await expect(page.locator(".summary .score-n")).toBeVisible();
    // (Few have played in a test: the right page, България's, is empty, and the score has the left one.)
    const box = async () => (await page.locator(".result-main").boundingBox())?.width ?? -1;
    const just = await box();
    expect(just).toBeGreaterThan(0);
    await page.reload();
    await expect(page.locator(".result")).toBeVisible();
    expect(await box()).toBe(just);
  });
});

test("Продължи goes to the result when the day finished elsewhere", async ({ page }) => {
  await page.request.post("/api/guest", { data: {} });
  const run = await (await page.request.post("/api/day", { data: {} })).json();
  await page.request.post(`/api/runs/${run.id}/show`, { data: {} });
  await page.goto("/");
  await expect(page.locator(".issue-go")).toBeVisible();
  await givenUp(page, run.id);
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.locator(".issue-go").click();
  // The clock is paused: no countdown can finish.
  await expect(page.locator(".summary")).toBeVisible();
});

test("leaving a second tab doesn't turn an answer given in the first into a question given up", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".issue")).toContainText("Времето за въпрос 1 тече");
  await other.getByRole("button", { name: "Продължи", exact: true }).click();
  await expect(other.locator(".question-head")).toContainText("1 от 10");
  await page.bringToFront();
  await answer(page);
  await expect(page.locator(".verdict")).toBeVisible();
  await page.close();
  await other.locator(".game-leave").click();
  await other.getByRole("button", { name: "Излез" }).click();
  await expect(other.locator(".issue")).toContainText("Следва въпрос 2 от 10.");
  await startDay(other, "Продължи");
  await expect(other.locator(".question")).toBeVisible();
  await expect(other.locator(".given-up")).toHaveCount(0);
});

test("a new player never sees an answer left behind by a deleted profile", async ({ page }) => {
  await page.goto("/");
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await page.locator(".game-leave").click();
  await page.getByRole("button", { name: "Излез" }).click();
  await expect(page.locator(".issue")).toContainText("Следва въпрос 2 от 10.");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("almanac.givenUp"))).toBeTruthy();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Изтрий профила" }).click();
  await page.getByRole("button", { name: "Изтрий профила" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Профилът е изтрит." })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("almanac.givenUp"))).toBeNull();
  await startDay(page);
  await expect(page.locator(".question")).toBeVisible();
  await expect(page.locator(".given-up")).toHaveCount(0);
});
