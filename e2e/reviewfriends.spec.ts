import { dayAs, playRun, startDay } from "./play.ts";
import { expect, test } from "./test.ts";

// A question's two lists of friends are drawn as they open: with a hundred friends, all twenty at once were some
// 23 000 elements in one task, hidden.
test("the review draws a question's friends only once their list opens", async ({ page }) => {
  test.setTimeout(120_000);
  const friends = Array.from({ length: 100 }, (_, i) => ({
    name: `Мария ${i}`,
    avatar: "fox",
    marks: (i % 2 ? "0" : "1").repeat(10),
  }));
  await page.route("**/api/runs/*/friends", (route) => route.fulfill({ json: { friends } }));
  await dayAs(page, (day) => {
    day.befriended = true;
  });
  await page.goto("/");
  await startDay(page);
  await playRun(page);
  await page.getByRole("button", { name: "Прегледай въпросите" }).click();
  const review = page.getByRole("dialog", { name: "Въпросите" });
  const rows = review.locator(".friends-row");
  await expect(rows.first()).toBeVisible();
  expect(await review.locator(".friends-chip").count()).toBe(0);
  await rows.first().click();
  await expect(review.locator(".friends-chip")).toHaveCount(50);
  await rows.first().click();
  await expect(review.locator(".friends-list").first()).toBeHidden();
});
