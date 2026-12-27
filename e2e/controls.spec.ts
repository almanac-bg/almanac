// Help and local settings are available before a first play, including to a guest. A pause is only for reading.
import AxeBuilder from "@axe-core/playwright";
import { answerAs, kinds } from "./kinds.ts";
import { answer, dealt, moveOn, startDay } from "./play.ts";
import { expect, type Page, test } from "./test.ts";

async function hidden(page: Page, away: boolean) {
  await page.evaluate((away) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: away });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: away ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  }, away);
}

test("muting and hiding the game both disconnect even the notes already scheduled", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { audio: { connected: number; disconnected: number } };
    w.audio = { connected: 0, disconnected: 0 };
    const original = AudioContext.prototype.createDynamicsCompressor;
    AudioContext.prototype.createDynamicsCompressor = function () {
      const output = original.call(this);
      w.audio.connected++;
      const detach = output.disconnect.bind(output);
      output.disconnect = () => {
        w.audio.disconnected++;
        detach();
      };
      return output;
    };
  });
  const audio = () => page.evaluate(() => (window as unknown as { audio: object }).audio);
  await page.goto("/");
  const sound = page.getByRole("button", { name: "Звук", exact: true });
  await sound.click(); // off
  await sound.click(); // on, with a pluck
  await expect.poll(audio).toEqual({ connected: 1, disconnected: 0 });
  await sound.click();
  await expect.poll(audio).toEqual({ connected: 1, disconnected: 1 });
  await sound.click();
  await hidden(page, true);
  await expect.poll(audio).toEqual({ connected: 2, disconnected: 2 });
  await hidden(page, false);
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  expect(await audio()).toEqual({ connected: 2, disconnected: 2 });
});

test("Back closes the guide on the first page, and a reload over it leaves the next game guarded", async ({ page }) => {
  await page.goto("/");
  const help = page.getByRole("button", { name: "Как се играе" });
  const guide = page.getByRole("dialog", { name: "Как се играе" });
  await help.press("Enter");
  await expect(guide).toBeVisible();
  await page.goBack();
  await expect(help).toBeFocused();
  await page.goForward();
  await expect(guide).toBeVisible();
  await page.reload();
  await expect(help).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await startDay(page);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await page.goBack();
  await page.getByRole("button", { name: "Остани" }).click();
  await expect(page.locator(".question-head")).toContainText("1 от 10");
});

test("the guide costs no attempt, and sound and reading preferences follow a guest into the game", async ({ page }) => {
  await page.clock.install();
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST") writes.push(new URL(req.url()).pathname);
  });
  await page.goto("/");
  const sound = page.getByRole("button", { name: "Звук", exact: true });
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  const help = page.getByRole("button", { name: "Как се играе" });
  await help.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".guide-intro")).toContainText("В днешния брой имаш един опит.");
  await expect(dialog.locator(".guide-intro")).toContainText("По тема можеш да играеш колкото пъти искаш.");
  await expect(dialog).toContainText("упражниш пропуснатото без часовник");
  await dialog.locator("summary").click();
  await expect(dialog).toContainText("100 точки");
  await expect(dialog.getByRole("switch", { name: "Тиктакане" })).toBeDisabled();
  const auto = page.getByRole("switch", { name: "Автоматично напред" });
  const labelFirst = () =>
    page
      .locator(".switch-text")
      .first()
      .evaluate((el) => {
        const label = el.querySelector("b");
        const description = el.querySelector(".muted");
        return label && description && label.getBoundingClientRect().bottom <= description.getBoundingClientRect().top;
      });
  expect(await labelFirst()).toBe(true);
  await auto.click();
  await expect(auto).toHaveAttribute("aria-checked", "false");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();
  expect(writes).toEqual([]);
  await page.reload();
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await startDay(page);
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".read-pause")).toHaveCount(0);
  await answer(page);
  await expect(page.locator(".up-next-label")).toHaveText("Продължаваш с „Напред“.");
  await expect(page.locator(".read-pause, .up-next-fill")).toHaveCount(0);
  await page.clock.runFor(16_000);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 10");
  await page.goto("/settings");
  await expect(auto).toHaveAttribute("aria-checked", "false");
  expect(await labelFirst()).toBe(true);
  await expect(page.getByRole("switch", { name: "Звуци" })).toHaveAttribute("aria-checked", "true");
});

test("a folded question can be read in full with a keyboard", async ({ page }) => {
  const q = kinds().find(({ name }) => name === "match-asked")?.q ?? kinds().find(({ name }) => name === "match")?.q;
  if (!q) throw new Error("the sample needs a match");
  await page.setViewportSize({ width: 375, height: 435 });
  await page.goto("/");
  await dealt(page, "history", [q.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  const full = page.getByRole("button", { name: "Покажи целия въпрос" });
  await expect(full).toBeVisible();
  await full.press("Enter");
  const shown = page.getByRole("button", { name: "Съкрати въпроса" });
  await expect(shown).toBeFocused();
  await expect(shown).toHaveAttribute("aria-expanded", "true");
  const words = await shown.textContent();
  const plain = (s: string) => s.replaceAll("\u00ad", "").replace(/\s+/g, " ").trim();
  expect(plain(words ?? "")).toEqual(plain(q.text));
  await shown.press("Space");
  await expect(full).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".ask-expand")).toHaveCount(0);
  await expect(page.locator(".question-head")).toContainText("1 от 1");
});

test("a question opening on a slow phone doesn't take the focus back from its own button", async ({ page }) => {
  const q = kinds().find(({ name }) => name === "match-asked")?.q ?? kinds().find(({ name }) => name === "match")?.q;
  if (!q) throw new Error("the sample needs a match");
  // The page's frames, held while `held`: the question's words can be cut (its fonts in) before its first frame.
  await page.addInitScript(() => {
    const w = window as unknown as { held: boolean; go: () => void };
    const frame = window.requestAnimationFrame.bind(window);
    const waiting: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (fn) => (w.held ? waiting.push(fn) : frame(fn));
    w.go = () => {
      w.held = false;
      for (const fn of waiting.splice(0)) frame(fn);
    };
  });
  await page.setViewportSize({ width: 375, height: 435 });
  await page.goto("/");
  await dealt(page, "history", [q.id]);
  await page.goto("/play/history");
  await expect(page.getByRole("button", { name: "Продължи" })).toBeVisible();
  await page.evaluate(() => Object.assign(window, { held: true }));
  await startDay(page, "Продължи");
  await page.getByRole("button", { name: "Покажи целия въпрос" }).press("Enter");
  const shown = page.getByRole("button", { name: "Съкрати въпроса" });
  await expect(shown).toBeFocused();
  await page.evaluate(() => (window as unknown as { go: () => void }).go());
  await page.waitForTimeout(300);
  await expect(shown).toBeFocused();
});

test("the count waits for a visible page and can be silenced without starting the game", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Започни", exact: true }).click();
  const clock = page.locator(".ready-clock");
  await expect(clock).toBeVisible();
  await expect(page.locator(".frame")).toBeHidden();
  await page.getByRole("button", { name: "Звук", exact: true }).click();
  await hidden(page, true);
  const at = (await clock.textContent()) ?? "";
  await page.clock.runFor(6000);
  await expect(clock).toHaveText(at);
  await hidden(page, false);
  await page.clock.runFor(3100);
  await expect(page.locator(".question-head")).toContainText("1 от 10");
  await expect(page.locator(".question-head .sound-button")).toHaveAttribute("aria-pressed", "false");
});

test("the system palette keeps the switches, time, exit, marks and number pad legible", async ({ page }) => {
  const { q: choice } = kinds().find(({ name }) => name === "choice") ?? {};
  const { q: number } = kinds().find(({ name }) => name === "number") ?? {};
  if (!choice || !number) throw new Error("the sample needs a choice and a number");
  const palette = (colorScheme: "light" | "dark") =>
    page.emulateMedia({ forcedColors: "active", colorScheme, reducedMotion: "reduce" });
  const fill = (selector: string, pseudo = "") =>
    page.locator(selector).evaluate((el, pseudo) => getComputedStyle(el, pseudo || null).backgroundColor, pseudo);
  await palette("dark");
  await page.goto("/");
  await page.getByRole("button", { name: "Как се играе" }).click();
  const auto = page.getByRole("switch", { name: "Автоматично напред" });
  const ink = await auto.evaluate((el) => getComputedStyle(el).backgroundColor);
  const knob = auto.locator(".switch-knob");
  const paper = await knob.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(ink).not.toBe(paper);
  await auto.click();
  await expect(auto).toHaveCSS("background-color", paper);
  await expect(knob).toHaveCSS("background-color", ink);
  await page.keyboard.press("Escape");

  await dealt(page, "history", [choice.id, number.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  await expect(page.locator(".game-leave .i")).toHaveCSS("background-color", ink);
  await expect(page.locator(".timer .track")).toHaveCSS("background-color", paper);
  await expect(page.locator(".time-bar")).toHaveCSS("background-color", ink);
  await answerAs(page, choice, "wrong");
  await expect(page.locator(".up-next-go")).toHaveCSS("border-top-style", "solid");
  expect(await fill(".option.right .sign", "::before")).toBe(ink);
  expect(await fill(".option.wrong .sign", "::before")).toBe(ink);
  await moveOn(page);
  await palette("light");
  const erase = await fill(".key.erase", "::before");
  expect(erase).toBe(await fill(".game-leave .i"));
  expect(erase).not.toBe(await fill(".timer .track"));
});

test("the running score keeps partial credit, a pause can resume, switching away holds the answer", async ({
  page,
}) => {
  await page.clock.install();
  const { q: first } = kinds().find(({ name }) => name === "choice") ?? {};
  const { q: second } = kinds().find(({ name }) => name === "number") ?? {};
  if (!first || !second) throw new Error("the sample needs a choice and a number");
  await page.goto("/");
  await dealt(page, "history", [first.id, second.id]);
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  const score = page.locator(".live-score .num");
  const pause = page.getByRole("button", { name: "Пауза за четене" });
  await expect(score).toHaveText("0");
  const width = () => page.locator(".live-score").evaluate((el) => el.clientWidth);
  const before = await width();
  await answerAs(page, first, "right");
  await expect(score).toHaveText("100");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  expect(await width()).toBe(before);
  await page.clock.runFor(15_000);
  await expect(page.locator(".question-head")).toContainText("1 от 2");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await page.clock.runFor(15_000);
  await expect(page.locator(".question-head")).toContainText("2 от 2");
  await expect(score).toHaveText("100");
  await answerAs(page, second, "close");
  await expect(score).toHaveText("125");
  await expect(pause).toBeVisible();
  await hidden(page, true);
  await hidden(page, false);
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await page.clock.runFor(16_000);
  await expect(score).toHaveText("125");
  await moveOn(page);
  await expect(page.locator(".summary .score-n")).toHaveText("125");
  await expect(page.locator(".score-count > span")).toHaveText(["Верни отговори 1 от 2", "Близо 1"]);
});

test("sound and reading choices reach an open game, without starting a question in the other tab", async ({
  page,
  context,
}) => {
  const first = kinds().find(({ name }) => name === "choice")?.q;
  const last = kinds().find(({ name }) => name === "number")?.q;
  if (!first || !last) throw new Error("the sample needs a choice and a number");
  await page.clock.install();
  await page.goto("/");
  await dealt(page, "history", [first.id, last.id]);
  const other = await context.newPage();
  await other.goto("/settings");
  const sounds = other.getByRole("switch", { name: "Звуци" });
  const tick = other.getByRole("switch", { name: "Тиктакане" });
  const auto = other.getByRole("switch", { name: "Автоматично напред" });
  await page.bringToFront();
  await page.goto("/play/history");
  await startDay(page, "Продължи");
  const sound = page.locator(".question-head .sound-button");
  await tick.click();
  await sound.click();
  await expect(sounds).toHaveAttribute("aria-checked", "false");
  await expect(tick).toBeDisabled();
  await sounds.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(tick).toHaveAttribute("aria-checked", "false");
  await answerAs(page, first, "right");
  const pause = page.locator(".read-pause");
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await auto.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await auto.click();
  await page.clock.runFor(16_000);
  await expect(page.locator(".question-head")).toContainText("1 от 2");
  await moveOn(page);
  await expect(page.locator(".question-head")).toContainText("2 от 2");
  await answerAs(page, last, "right");
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await moveOn(page);
  await expect(page.locator(".summary .score-n")).toHaveText("200");
});
