// Вечерта (/evening), the day's live hall at 21:00 (play/evening.go), played through by three players: the day first,
// the hall open with its countdown, a round (one right, one wrong, one with no answer: the last goes out, third), the
// final of two (the faster right answer wins), and each one's place at the end. The evening's start is moved to a few
// seconds from now in the test server's database (the row keeps its start for that), and everything after it runs on
// the server's own clock.
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { playRun, startDay } from "./play.ts";
import { type Browser, expect, type Page, test } from "./test.ts";

/** Runs f on the test server's database. */
function inDB<T>(f: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(resolve(import.meta.dirname, "..", process.env.E2E_DB || "test-results/e2e.db"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    return f(db);
  } finally {
    db.close();
  }
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(Date.now());

/** The question of step k as the evening dealt it: the right option's index as shown, and how many there are. */
function dealt(k: number): { right: number; of: number } {
  const row = inDB((db) => db.prepare("SELECT deck FROM evenings WHERE day = ?").get(today())) as { deck: string };
  const card = (JSON.parse(row.deck) as { right: number; options?: string[]; tf?: boolean }[])[k];
  if (!card) throw new Error(`no question ${k} dealt`);
  return { right: card.right, of: card.tf ? 2 : (card.options?.length ?? 0) };
}

async function player(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  return page;
}

/** Answers step k's question: rightly, wrongly, or (null) not at all. */
async function answers(page: Page, k: number, right: boolean | null): Promise<void> {
  await expect(page.locator(".eve-question .masthead")).toContainText(k === 0 ? "Кръг 1 от 1" : "Финал", {
    timeout: 20_000,
  });
  if (right === null) return;
  const q = dealt(k);
  await page
    .locator(".eve-question .answering button")
    .nth(right ? q.right : (q.right + 1) % q.of)
    .click();
  await expect(page.locator(".eve-question .answering .picked")).toHaveCount(1);
}

test("three players through an evening: the hall, a round, the final and their places", async ({
  browser,
  browserName,
}) => {
  // Today's evening is one for the whole server: one engine plays it, or engines run side by side would share it.
  test.skip(browserName !== "chromium", "one evening a day on the test server");
  test.setTimeout(240_000);
  const [a, b, c] = await Promise.all([player(browser), player(browser), player(browser)]);

  // Tonight's evening in a few minutes (whatever the hour the test runs at), its hall open.
  const tonight = (starts: number) =>
    inDB((db) => {
      db.prepare("DELETE FROM evenings WHERE day = ?").run(today());
      db.prepare("INSERT INTO evenings (day, starts) VALUES (?, ?)").run(today(), starts);
    });
  tonight(Date.now() + 5 * 60_000);

  // The day first, under the hall.
  await a.goto("/evening");
  await expect(a.locator(".eve-first")).toContainText("Изиграй днешните 10 и влез.");

  await Promise.all(
    [a, b, c].map(async (p) => {
      await p.goto("/");
      await startDay(p);
      await playRun(p);
    }),
  );
  // The result says when tonight's is, and leads to it.
  await expect(a.locator(".eve-line")).toContainText("Залата е отворена");

  // Now in a few seconds.
  const starts = Date.now() + 12_000;
  tonight(starts);
  for (const p of [a, b, c]) {
    await p.goto("/evening");
    await expect(p.locator(".hall-mid")).toContainText("до началото");
  }
  await expect(a.locator(".hall .seat")).toHaveCount(3);
  await expect(a.locator(".eve-friends")).toContainText("В залата сте 3.");

  // The round: one right, one wrong, one with no answer.
  await answers(a, 0, true);
  await answers(b, 0, false);
  await answers(c, 0, null);
  // Over the question, how many play it, never that they go on before the cut (review 2026-12-10).
  await expect(a.locator(".eve-left")).toHaveText("3 играят · половината минават във финала");
  // Reloaded with the answer in: still marked, the buttons locked (review 2026-12-10: they looked live, unmarked).
  await a.reload();
  const picked = a.locator(".eve-question .answering .picked");
  await expect(picked).toHaveCount(1);
  await expect(a.locator(".eve-question .answering button").nth(dealt(0).right)).toHaveClass(/\bpicked\b/);
  await expect(a.locator(".eve-question .answering button").first()).toHaveAttribute("aria-disabled", "true");
  await expect(a.locator(".eve-said")).toHaveText("Вярно.", { timeout: 20_000 });
  await expect(b.locator(".eve-said")).toHaveText("Грешно.");
  // One leaves for Днес with the answer showing, and comes back by its line once the next question is on: the page,
  // its last look an older step's, waits for the question and draws it, to be answered.
  await b.locator(".eve-question .game-leave").click();
  await expect(b.locator(".eve-line")).toBeVisible();
  // The cut: the better half go on to the final, the one with no answer out, third.
  await expect(a.locator(".eve-cut")).toContainText("Продължаваш.", { timeout: 15_000 });
  await expect(c.locator(".eve-cut")).toContainText("Отпадна в кръг 1. 3‑то място от 3.");
  await expect(a.locator(".eve-cut h1")).toHaveText("Финал");

  // The final: the faster right answer wins; the one out watches.
  await answers(a, 1, true);
  await b.locator(".eve-line").click();
  await answers(b, 1, false);
  await expect(c.locator(".eve-said")).toHaveText("Гледаш");
  await expect(c.locator(".eve-question .answering button").first()).toHaveAttribute("aria-disabled", "true");

  // The end: each one's place.
  await expect(a.locator(".eve-place")).toHaveText("1‑во място от 3", { timeout: 30_000 });
  await expect(a.locator(".eve-end")).toContainText("Ти спечели Вечерта.");
  await expect(b.locator(".eve-place")).toHaveText("2‑ро място от 3", { timeout: 15_000 });
  await expect(c.locator(".eve-place")).toHaveText("3‑то място от 3", { timeout: 15_000 });
  await expect(c.locator(".eve-end")).toContainText("Утре в");
  expect(Date.now()).toBeGreaterThan(starts);
});
