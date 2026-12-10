// A shared link is a question (DECISIONS.md): opened that day by someone who hasn't begun, the question it carries is
// the first of their day, the dare over it; answered, the link's result; then the other nine, and the score shared
// on the result.
import { answer, daysPlayed, own, playRun, readText, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

test("a link opened is its question first, then the link's result, then the other nine", async ({ page, browser }) => {
  test.setTimeout(150_000);
  // One who shares, by a name of their own: the link says its first name.
  await page.goto("/");
  await page.evaluate(() => fetch("/api/guest", { method: "POST", headers: { "Content-Type": "application/json" } }));
  const named = await page.request.patch("/api/me", { data: { name: own("Мария Петрова") } });
  expect(named.ok(), await named.text()).toBe(true);
  await daysPlayed(page, 1);
  await page.reload();
  await startDay(page);
  await playRun(page);
  const rights = Number(await page.locator(".score-n").textContent());
  const day = await (await page.request.get("/api/day")).json();
  const made = await page.request.post(`/api/runs/${day.run.id}/share`);
  expect(made.ok(), await made.text()).toBe(true);
  const link: { url: string; card: string; name: string; asked: boolean } = await made.json();
  // A day played has one right (play.ts, answer): the link carries a question, and its card is the question's.
  expect([link.name, link.asked]).toEqual(["Мария", true]);
  expect(link.card).toMatch(/^\/card\/\d+-[a-z2-9]{8}-(?:\d{1,3}|x)-[0-9a-f]{6}\.png/);
  const card = await page.request.get(link.card);
  expect([card.status(), card.headers()["content-type"]]).toEqual([200, "image/png"]);
  // Its preview shows that card.
  const path = new URL(link.url).pathname;
  const preview = await (await page.request.get(path)).text();
  expect(preview).toMatch(new RegExp(`og:image" content="[^"]*${new URL(link.card, link.url).pathname}`));

  // Another, new: straight onto the question, the first of the ten, the dare over it (too few today for a number).
  const other = await browser.newContext({ ...test.info().project.use, baseURL: test.info().project.use.baseURL });
  const visitor = await other.newPage();
  await visitor.goto(path);
  await expect(visitor.locator(".dare")).toHaveText("Мария го знаеше. А ти?");
  await expect(visitor.locator(".question-head")).toContainText("1 от 10");
  await answer(visitor);

  // The link's result: got it (ink) or not (pencil), how Мария did, the way on, and no sign-in asked.
  const result = visitor.locator(".link-result");
  await expect(result).toBeVisible({ timeout: 10_000 });
  const line = await readText(result.locator("h1"));
  const hit = line === "Позна го.";
  if (!hit) expect(line).toBe("Мария го знаеше. Ти още не.");
  await expect(result.locator(".link-fact")).toHaveClass(hit ? /\bink\b/ : /\bpencil\b/);
  await expect(result.locator(".link-fact .label")).toHaveText(hit ? /^Знаеш го · .+/ : "Запомни го");
  const ask = hit || rights > 9 ? "Останалите 9 те чакат." : `Ще стигнеш ли ${rights} в другите 9?`;
  await expect.poll(() => readText(result.locator(".names").first())).toBe(`Мария изкара ${rights} от 10 днес. ${ask}`);
  await expect(result).toContainText("Без регистрация.");
  // As the cover: the frame bare, the places not yet the newcomer's (the v7 mockup's stranger).
  await expect(visitor.getByRole("navigation", { name: "Основна навигация" })).toHaveCount(0);
  await result.getByRole("button", { name: "Играй срещу Мария" }).click();

  // The other nine, from the second; on the result, with no friends yet, Мария is the day's rival, and the way to
  // ask her by her name.
  await playRun(visitor, 1);
  const rival = visitor.locator(".rivals .match-list > li");
  await expect(rival.locator(".m-name")).toHaveText("Мария");
  await expect(rival.locator(".m-score")).toHaveText(new RegExp(`^\\d+:${rights}$`));
  await expect(visitor.getByRole("button", { name: "Добави Мария в приятели" })).toBeVisible();
  // The result's dial has all ten, as many right as the score (in the issue's order: link.ts, issueMarks).
  const score = Number(await visitor.locator(".score-n").textContent());
  await expect(visitor.locator(".result-dial .seg")).toHaveCount(10);
  await expect(visitor.locator(".result-dial .seg.right")).toHaveCount(score);
  // Reloaded, opened again at /: Мария is still the rival, and the ask still there (review 2026-12-10: the page alone
  // kept her, and a reload lost her); asked, it says so over the next reload.
  await visitor.reload();
  await expect(rival.locator(".m-name")).toHaveText("Мария");
  await visitor.goto("/");
  await expect(rival.locator(".m-name")).toHaveText("Мария");
  await visitor.getByRole("button", { name: "Добави Мария в приятели" }).click();
  await expect(visitor.getByText("Поканата е изпратена. Ако Мария я приеме, ще сте приятели.")).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByText("Поканата е изпратена. Ако Мария я приеме, ще сте приятели.")).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Добави Мария в приятели" })).toHaveCount(0);
  await other.close();
});
