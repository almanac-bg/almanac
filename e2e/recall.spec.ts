// Повторение: the facts a player has in pencil, back a week after they last met them, once the day's ten are played
// (play/recall.go): the day's result's action, the recall on pencil's grey, and a fact answered right in ink.
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { bankQuestions } from "./bank.ts";
import { answer, knows, moveOn, playedBefore, playRun, readText, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

const week = 8 * 24 * 60 * 60 * 1000;

/** The sample's true-or-not questions with a fact (each answered by its words: „Вярно“ or „Невярно“). */
const trueOrNot = bankQuestions().filter((q) => q.type === "truefalse" && /^[a-z]{3}-9\d\d$/.test(q.id));

/** The questions the player of `page` has answered, in any game (the day's ten just played). */
async function answered(page: Page): Promise<Set<string>> {
  const me = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.id as number);
  const db = new DatabaseSync(resolve(import.meta.dirname, "..", process.env.E2E_DB || "test-results/e2e.db"));
  try {
    const rows = db
      .prepare("SELECT a.question_id AS id FROM runs r JOIN answers a ON a.run_id = r.id WHERE r.user_id = ?")
      .all(me) as { id: string }[];
    return new Set(rows.map((r) => r.id));
  } finally {
    db.close();
  }
}

const plain = (s: string) => s.replaceAll("­", "").replace(/\s+/g, " ").trim();

test("the facts in pencil come back after the day's ten: one known now in ink, one back in a week", async ({
  page,
}) => {
  // A player on their next days, the day's ten played today.
  await page.goto("/");
  await playedBefore(page, 3);
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  // Two facts in pencil, met eight days ago, of questions the day's ten didn't ask: the older comes back first.
  const met = await answered(page);
  const [right, wrong] = trueOrNot.filter((q) => !met.has(q.id));
  if (!right || !wrong) throw new Error("no two true-or-not questions left beside the day's ten");
  await knows(page, [right.id], Date.now() - week);
  await knows(page, [wrong.id], Date.now() - week + 60_000);
  expect((await (await page.request.get("/api/day")).json()).recall).toBe(2);

  // Днес's result: the recall is its action, „Изпрати“ an outline.
  await page.goto("/");
  const go = page.locator(".recall-go");
  await expect(go).toContainText("Два факта в молив се връщат.");
  await expect(page.locator(".day-share .share-go.slab")).toHaveCount(0);
  await go.getByRole("link", { name: "Повтори двата факта" }).click();
  await expect(page).toHaveURL(/\/recall$/);
  await expect(page.getByRole("heading", { name: "Приготви се" })).toBeVisible();
  await page.getByRole("button", { name: "Веднага" }).click();

  // The two on pencil's grey, the older first: right, then missed.
  for (const [n, q] of [right, wrong].entries()) {
    const ask = page.locator("article.question .ask");
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 2`);
    await expect(page.locator("html")).toHaveAttribute("data-heat", "pen");
    await expect.poll(() => readText(ask)).toBe(plain(q.text));
    const say = (q === right) === (q.answer === true) ? "Вярно" : "Невярно";
    await page.locator("article.question").getByRole("button", { name: say, exact: true }).click();
    if (q === right) {
      await expect(page.locator(".q-said .q-word")).toHaveText("Сега го знаеш!");
      await expect(page.locator(".q-said .q-known")).toHaveText("Вече е с мастило");
      await expect(page.locator(".q-fact.pencil")).toHaveCount(0);
      // In ink, its „+1“ at its corner (the v7 mockup's).
      await expect(page.locator(".q-fact.ink .q-tab")).toHaveText("+1");
      await expect(page.locator("article.question.revealed .q-next")).toHaveText("Напред");
    } else {
      await expect(page.locator(".q-said .q-word")).toHaveText("Пак не е това");
      await expect(page.locator(".q-said .q-known")).toHaveText("Остава в молив още седмица");
      // The last: no page of its own after it, the way back to the day.
      await expect(page.locator("article.question.revealed .q-next")).toHaveText("Виж деня си");
    }
    await moveOn(page);
  }

  // Its end is the day's result again.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".day-share .share-go.slab")).toBeVisible();
  await expect(page.locator(".recall-go")).toHaveCount(0);
  expect((await (await page.request.get("/api/day")).json()).recall ?? 0).toBe(0);
  // Under the dial, how it went (the v7 mockup's line).
  await expect(page.locator(".after-line")).toContainText("От повторението: 1 от 2 вече с мастило.");

  // In the book: the fact answered right in ink, written by the recall; the one missed still in pencil.
  const chapter = (id: string) =>
    ({
      gen: "general",
      geo: "geography",
      his: "history",
      lit: "literature",
      mov: "movies",
      mus: "music",
      nat: "nature",
      sci: "science",
      spo: "sports",
      tec: "technology",
    })[id.slice(0, 3)];
  await page.goto(`/almanac/${chapter(right.id)}`);
  const entry = page.locator(".entry").filter({ hasText: plain(right.text).slice(0, 30) });
  await expect(entry.locator(".entry-when")).toHaveText(/^Научих го · от Повторението,\s/);
  await page.goto(`/almanac/${chapter(wrong.id)}`);
  const missed = page.locator(".entry").filter({ hasText: plain(wrong.text).slice(0, 30) });
  await expect(missed.locator(".entry-when")).toHaveText(/^В молив от\s.*\s·\sще\sсе\sвърне\sв\sПовторение$/);
});

test("nothing comes back before the day's ten are played", async ({ page }) => {
  await page.goto("/");
  await playedBefore(page, 3);
  await knows(page, ["his-960", "geo-961"], Date.now() - week);
  expect((await (await page.request.get("/api/day")).json()).recall).toBeUndefined();
  expect((await page.request.post("/api/recall", { data: {} })).status()).toBe(409);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Играй", exact: true })).toBeVisible();
  await expect(page.locator(".recall-go")).toHaveCount(0);
  // Opened by its address, it says why, with no way to start: the day's ten first.
  await page.goto("/recall");
  await expect(page.getByText("Първо изиграй днешните 10. Повторението идва след тях.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Започни" })).toHaveCount(0);
  await page.getByRole("button", { name: "Играй днешните 10" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("with facts in pencil due, the tenth question's way on is Повторение, and its last the day's result", async ({
  page,
}) => {
  // A player on their next days, two facts in pencil due back today, of questions the day's ten don't ask.
  await page.goto("/");
  await playedBefore(page, 3);
  await page.goto("/");
  await startDay(page);
  const me = await page.evaluate(async () => (await (await fetch("/api/me")).json()).user.id as number);
  const db = new DatabaseSync(resolve(import.meta.dirname, "..", process.env.E2E_DB || "test-results/e2e.db"));
  let issue: Set<string>;
  try {
    const row = db.prepare("SELECT questions FROM runs WHERE user_id = ? AND kind = 'day'").get(me) as {
      questions: string;
    };
    issue = new Set((JSON.parse(row.questions) as { id: string }[]).map((p) => p.id));
  } finally {
    db.close();
  }
  const [one, two] = trueOrNot.filter((q) => !issue.has(q.id));
  if (!one || !two) throw new Error("no two true-or-not questions beside the day's ten");

  // The ten: the last one's way on goes straight into Повторение. The facts written half-way, once a test's quick
  // answers have made the day a script's (play/fair.go: its book is written again without it).
  for (let n = 0; n < 10; n++) {
    await expect(page.locator(".question-head")).toContainText(`${n + 1} от 10`, { timeout: 10_000 });
    if (n === 5) await knows(page, [one.id, two.id], Date.now() - week);
    await answer(page);
    if (n < 9) await moveOn(page);
  }
  const go = page.locator("article.question.revealed .q-next");
  await expect(go).toHaveText("Повторение: 2 факта");
  await go.click();
  await expect(page).toHaveURL(/\/recall$/);
  await page.getByRole("button", { name: "Веднага" }).click();
  for (const n of [1, 2]) {
    await expect(page.locator(".question-head")).toContainText(`${n} от 2`);
    await page.locator("article.question").getByRole("button", { name: "Вярно", exact: true }).click();
    await expect(page.locator("article.question.revealed .q-next")).toHaveText(n < 2 ? "Напред" : "Виж деня си");
    await moveOn(page);
  }
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".after-line")).toContainText("От повторението:");
});
