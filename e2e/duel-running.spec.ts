// A duel's first question left with its time running (its tab closed, another device): „Играй“ goes straight to it.
import { befriend, givenUp, meetAs, own } from "./play.ts";
import { expect, test } from "./test.ts";

test("a duel's first question already running isn't counted down to", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await befriend(a, b);
  await a.goto("/friends");
  await a.locator(".friend").getByRole("button", { name: /^Дуел/ }).click();
  await meetAs(a, own("Ана"));
  await a.getByRole("button", { name: "Веднага" }).click();
  await expect(a.locator("article.question h1.ask")).toBeVisible();
  const again = await a.context().newPage();
  await a.close();
  await again.goto("/friends");
  await again.route("**/api/runs/*", (route) => route.abort("internetdisconnected"), { times: 1 });
  await again.locator(".duel-card-go").first().click();
  await expect(again.getByRole("alert")).toContainText("Няма връзка");
  await again.getByRole("button", { name: "Опитай пак" }).click();
  // Not „Приготви се“, three of the question's seconds gone under it.
  await expect(again).toHaveURL(/\/duel\/\d+$/);
  await expect(again.locator("main h1").first()).toHaveText(/^Дуел с/, { timeout: 2000 });
  await again.getByRole("button", { name: "Продължи" }).click();
  await expect(again.locator(".question-head")).toContainText("1 от 10", { timeout: 1500 });
});

test("a duel completed while its run loads goes to its card", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await befriend(a, b);
  const friend = (await (await b.request.get("/api/me")).json()).user.id;
  const { duel } = await (await a.request.post("/api/duels", { data: { friend } })).json();
  // The card said it was ours to play. Another tab finishes it before the run comes back.
  await a.route(
    `**/api/runs/${duel.runId}`,
    async (route) => {
      await givenUp(a, duel.runId);
      await route.continue();
    },
    { times: 1 },
  );
  await a.goto(`/duel/${duel.id}`);
  await expect(a).toHaveURL(new RegExp(`/friends\\?duel=${duel.id}$`));
  await expect(a.locator(".duels-sent .duel-row.landed")).toBeVisible();
});
