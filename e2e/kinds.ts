// Every kind of question, as the tests' bank has it at its longest (the sample's, and beside them the real bank's
// longest orders, pairs and choices where the real bank is here: bank.ts), answered as a test wants it (right, wrong or
// close), and what a question's screen must never do whatever its size (layout.spec.ts, answer.spec.ts).
import { expect, type Page } from "@playwright/test";
import { bankQuestions, portrait, type Q, sampleIds, words } from "./bank.ts";

export type { Q };

/** How a question is answered: right, wrong, or close (a number near, or some items in place). */
export type How = "right" | "wrong" | "close";

/** Whether a kind of question can earn points without a right answer. */
export const closeable = (q: Q) => ["number", "order", "match", "split"].includes(q.type);

/** One question of each kind, the longest the sample has: a choice, a choice of pictures, a choice under a picture,
 * „Вярно или невярно“, an order, pairs, groups, clues and a number; a choice under a portrait (the picture at its
 * tallest), where the sample has one; and of an order and of pairs, the one with the longest question too, where
 * that's another (a sheet of five lines over the rows); each named. Then, where the real bank is here, the longest of
 * each kind it adds (bank.ts, named so: „order-real“): a run here covers all that a run on CI (the sample alone)
 * does, and the real bank's extremes besides. */
export function kinds(): { name: string; q: Q }[] {
  const all = bankQuestions().filter((q) => !q.retired);
  const sample = sampleIds();
  const own = longestOf(all.filter((q) => sample.has(q.id)));
  const seen = new Set(own.map((k) => k.q.id));
  const real = longestOf(
    all.filter((q) => !sample.has(q.id)),
    "-real",
  ).filter((k) => !seen.has(k.q.id));
  return [...own, ...real];
}

/** The longest of each kind among `qs`, each named (`suffix` after the name): every kind must be there, but for the
 * real bank's additions (`suffix`), which are of a few kinds only. */
function longestOf(qs: Q[], suffix = ""): { name: string; q: Q }[] {
  const out: { name: string; q: Q }[] = [];
  const longest = (f: (q: Q) => boolean, size = words) => {
    const q = qs.filter(f).sort((a, b) => size(b) - size(a))[0];
    if (!q && !suffix) throw new Error("the bank has no such question");
    return q;
  };
  const add = (name: string, q: Q | undefined) => {
    if (q && !out.some((k) => k.q.id === q.id)) out.push({ name: `${name}${suffix}`, q });
  };
  const plain = (type: string) => (q: Q) => q.type === type && !q.image && !q.pictures;
  const asked = (q: Q) => q.text.length;
  add("choice", longest(plain("choice")));
  add(
    "pictures",
    longest((q) => !!q.pictures),
  );
  add(
    "picture",
    longest((q) => q.type === "choice" && !!q.image),
  );
  add("portrait", qs.filter(portrait).sort((a, b) => words(b) - words(a))[0]);
  add("truefalse", longest(plain("truefalse")));
  add("order", longest(plain("order")));
  add("order-asked", longest(plain("order"), asked));
  add("match", longest(plain("match")));
  add("match-asked", longest(plain("match"), asked));
  add("split", longest(plain("split")));
  add("clues", longest(plain("clues")));
  add("number", longest(plain("number")));
  return out;
}

/** A cell's words as a player reads them (the soft hyphens a long word may break at left out, a no-break space a space). */
const bare = (s: string | null) => (s ?? "").replaceAll("­", "").replaceAll("\u00a0", " ").trim();

/** Taps what `cells` shows `text` in (its words, its letter or key aside), by a click that needs no room on the
 * screen: at twice the text „Готово“ may be over it, as it is over what scrolls under it. */
async function tapText(page: Page, cells: string, text: string, part = ":scope > span:nth-child(2)"): Promise<void> {
  const all = page.locator(cells);
  const i = await all.evaluateAll(
    (els, [text, part]) =>
      els.findIndex(
        (e) => (e.querySelector(part)?.textContent ?? "").replaceAll("­", "").replaceAll("\u00a0", " ").trim() === text,
      ),
    [bare(text), part] as const,
  );
  if (i < 0) throw new Error(`no „${text}“ in ${cells}`);
  await all.nth(i).dispatchEvent("click");
}

/** Answers the question showing (`q`) as `how` says. */
export async function answerAs(page: Page, q: Q, how: How, mode: "run" | "practice" = "run"): Promise<void> {
  const ask = page.locator("article.question");
  const tap = (selector: string) => ask.locator(selector).first().dispatchEvent("click");
  const right = how === "right";
  switch (q.type) {
    case "choice":
    case "clues":
      if (q.pictures) {
        const alt = q.pictures[right ? 0 : 1]?.alt ?? "";
        const i = await ask
          .locator(".pic-options .option")
          .evaluateAll((els, alt) => els.findIndex((e) => e.getAttribute("aria-label")?.endsWith(alt)), alt);
        await ask.locator(".pic-options .option").nth(i).dispatchEvent("click");
      } else await tapText(page, "article.question .choices > .option", String(right ? q.answer : q.wrong?.[0]));
      return;
    case "truefalse":
      await ask
        .getByRole("button", { name: (q.answer === true) === right ? "Вярно" : "Невярно", exact: true })
        .dispatchEvent("click");
      return;
    case "number": {
      const answer = Number(q.answer);
      const off = how === "right" ? 0 : how === "close" ? 0.5 : 3;
      const value = String(Math.round(answer - off * (q.tolerance ?? 0)));
      for (const k of value)
        await ask.locator(".keypad").getByRole("button", { name: k, exact: true }).dispatchEvent("click");
      await expect(ask.locator(".number-out .typed")).toHaveText(new RegExp(`^${[...value].join("\\s?")}$`));
      await tap(".answering .btn.primary");
      return;
    }
    case "order": {
      // Reversing all four puts none in place. Reversing just the last two leaves two in place, worth 50.
      const rows = ask.locator(".sortable-list > .option");
      await expect(rows).toHaveCount(q.items?.length ?? 4);
      const items = [...(q.items ?? [])].sort((a, b) =>
        q.direction === "desc" ? (b.value ?? 0) - (a.value ?? 0) : (a.value ?? 0) - (b.value ?? 0),
      );
      const want = items.map((i) => bare(i.text));
      if (how === "wrong") want.reverse();
      if (how === "close") want.push(...want.splice(2).reverse());
      for (const [place, text] of want.entries()) {
        const now = await rows.evaluateAll((els) =>
          els.map((e) => (e.children[1]?.textContent ?? "").replaceAll("\u00ad", "").replaceAll("\u00a0", " ")),
        );
        const at = now.indexOf(text);
        if (at === place) continue;
        await rows.nth(at).dispatchEvent("click");
        await rows.nth(place).dispatchEvent("click");
        await expect
          .poll(async () => bare(await rows.nth(place).locator(":scope > span:nth-child(2)").textContent()))
          .toBe(text);
      }
      await tap(".answering .btn.primary");
      return;
    }
    case "match": {
      const pairs = q.pairs ?? [];
      const n = pairs.length;
      for (const [i, p] of pairs.entries()) {
        // Wrong: each with the next one's pair; close: the first two right, the rest swapped.
        const j =
          how === "right" || (how === "close" && i < 2) ? i : how === "close" ? (i === n - 1 ? 2 : i + 1) : (i + 1) % n;
        await tapText(page, "article.question .match-col:first-of-type .match-item", p.left);
        await tapText(page, "article.question .match-col:last-of-type .match-item", pairs[j]?.right ?? "");
      }
      await expect(ask.locator(".match-lines line")).toHaveCount(n);
      await tap(".answering .btn.primary");
      return;
    }
    case "split": {
      const items = q.items ?? [];
      // The card waiting under the top one lays its words out as it will on top: else they jump (two lines to one)
      // as it comes up. The height of the box that holds the words, as laid out: its lines times their height, which
      // the scale the card waits at doesn't touch (measured through the scale and scaled back, WebKit and Firefox came
      // out a pixel off).
      const height = (card: string) =>
        ask.locator(`.split-card.${card} .split-text`).evaluate((words: HTMLElement) => words.offsetHeight);
      let waited = 0;
      for (let i = 0; i < items.length; i++) {
        await expect(ask.locator(".split-pips b.done")).toHaveCount(i);
        if (waited) expect(await height("top"), "the card's words as they waited under the top one").toBe(waited);
        waited = i + 1 < items.length ? await height("under") : 0;
        const text = bare(await ask.locator(".split-card.top .split-text").textContent());
        const item = items.find((x) => x.text === text);
        const group = item?.group ?? 0;
        const ok = how === "right" || (how === "close" && i < items.length / 2);
        const side = ask.locator(".split-side").nth(ok ? group : 1 - group);
        // The first card is tapped twice in the same moment (a double tap): the second tap sends nothing, the next
        // card not up yet (it would go unseen). Both in one task of the page: two calls from here can come further
        // apart, on a slow machine, than the card takes to leave, and the second would then send the next card. The
        // count above holds every tap to one card.
        if (i === 0)
          await side.evaluate((el: HTMLElement) => {
            el.click();
            el.click();
          });
        else await side.dispatchEvent("click");
      }
      // In an exercise the solution replaces the cards immediately: no request and no pending state.
      if (mode === "practice") {
        await expect(ask.locator(".split-result")).toBeVisible();
        return;
      }
      // The last card sent says so at once, the groups done with, nothing left to undo, while the answer goes.
      await expect(ask.locator(".split-sent")).toHaveCount(1);
      await expect(ask.locator(".split-side").first()).toBeDisabled();
      await expect(ask.locator(".split-pips b.done")).toHaveCount(items.length);
      return;
    }
  }
}

/** What a question's screen does wrong, as it is now: each a line a failing test reads. */
export async function flaws(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth + 0.5) out.push(`${root.scrollWidth}px wide`);
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
    };
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()}.${[...e.classList].join(".")} „${(e.textContent ?? "").replaceAll("­", "").trim().slice(0, 30)}“`;

    // Nothing of the question off the screen's side (where a box that cuts what overflows it would hide it).
    for (const e of document.querySelectorAll("article.question :is(.option, .btn, .link, .split-arrow, .split-label)"))
      if (shown(e)) {
        const r = e.getBoundingClientRect();
        if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`off the screen's side: ${name(e)}`);
        // Cut by a box that hides what overflows it (an answer does).
        if (getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1)
          out.push(`its words cut: ${name(e)}`);
        const box = e.closest(".option");
        if (box && box !== e) {
          const b = box.getBoundingClientRect();
          if (r.left < b.left - 0.5 || r.right > b.right + 0.5) out.push(`out of its answer: ${name(e)}`);
        }
      }

    // A row's sign (✓, ✕) and its value never on a line of their own: each beside something else of its row (the
    // words, the letter, the value, what's with it at the row's end: .row-end), or set in its corner.
    for (const mark of document.querySelectorAll(".option .sign, .option > .value, .option .row-end > .value")) {
      const set = (e: Element | null) => !!e && getComputedStyle(e).position === "absolute";
      if (!shown(mark) || set(mark) || (mark.parentElement?.matches(".row-end") && set(mark.parentElement))) continue;
      const r = mark.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      const near = (box: Element | null | undefined, not: Element): DOMRect[] =>
        [...(box?.children ?? [])].filter((e) => e !== not && shown(e)).map((e) => e.getBoundingClientRect());
      let others = near(mark.parentElement, mark);
      const end = mark.parentElement?.matches(".row-end") ? mark.parentElement : null;
      // Alone at the row's end: beside the row's own parts, then; in a choice's words (after them, questions.ts,
      // rowEnd), beside a line of the words themselves, which the box they're in always is.
      if (!others.length && end?.parentElement?.matches(".option-words")) {
        const words = document.createTreeWalker(end.parentElement, NodeFilter.SHOW_TEXT);
        for (let t = words.nextNode(); t; t = words.nextNode()) {
          if (end.contains(t)) continue;
          const range = document.createRange();
          range.selectNodeContents(t);
          others.push(...range.getClientRects());
        }
      } else if (!others.length && end) others = near(mark.closest(".option"), end);
      if (!others.some((o) => o.top <= mid && mid <= o.bottom))
        out.push(`on a line of its own: ${name(mark)} in ${name(mark.closest(".option") ?? mark)}`);
    }

    // A row's letter on its well as far from the row's top and foot as from its left edge, wherever the row is one
    // line no taller than the letter (a taller row centres it). A letter without its well is only a column.
    for (const letter of document.querySelectorAll(".option:not(.match-item, .pic-option) > .letter")) {
      const row = letter.parentElement as Element;
      if (!shown(letter) || getComputedStyle(letter).backgroundColor === "rgba(0, 0, 0, 0)") continue;
      const [a, b] = [row.getBoundingClientRect(), letter.getBoundingClientRect()];
      const parts = [...row.children].filter(
        (e) => e !== letter && shown(e) && getComputedStyle(e).position !== "absolute",
      );
      if (
        parts.some(
          (e) => e.getBoundingClientRect().height > b.height + 0.5 || e.getBoundingClientRect().top >= b.bottom,
        )
      )
        continue;
      const side = b.left - a.left;
      if (Math.abs(b.top - a.top - side) > 1 || Math.abs(a.bottom - b.bottom - side) > 1)
        out.push(`a letter closer to its row's top or foot than to its side: ${name(row)}`);
    }

    // A punctuation mark never starts a line: it goes with the word before it („революционер?“, never „?“ alone).
    const texts = ".ask, .option, .clue, .split-card.top, .right-said, .match-pair, .split-pair";
    for (const box of document.querySelectorAll(texts)) {
      if (!shown(box)) continue;
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      let before: { node: Text; at: number } | null = null;
      for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
        const s = node.data;
        for (let i = 0; i < s.length; i++) {
          const c = s.charAt(i);
          if (/\s|­/.test(c)) {
            if (/\s/.test(c)) before = null;
            continue;
          }
          if (/[?!.,:;…“»)]/.test(c) && before) {
            const top = (n: Text, k: number) => {
              const range = document.createRange();
              range.setStart(n, k);
              range.setEnd(n, k + 1);
              const rects = [...range.getClientRects()].filter((x) => x.width);
              return rects.length ? Math.round(rects[rects.length - 1]?.top ?? 0) : null;
            };
            const a = top(before.node, before.at);
            const b = top(node, i);
            if (a !== null && b !== null && Math.abs(a - b) > 4) out.push(`„${c}“ alone on a line in ${name(box)}`);
          }
          before = { node, at: i };
        }
      }
    }
    return out;
  });
}

/** What of a question's answering can't be seen whole at the page's top as it opens: an answer (or a key, a cell,
 * a group, a card) off the screen, under the head, or under the action at its foot („Готово“, „Отговори“). */
export async function unseenAnswers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const head = document.querySelector(".question-top")?.getBoundingClientRect().bottom ?? 0;
    const action = document.querySelector(".answering .btn.primary")?.getBoundingClientRect();
    if (action && (action.top < head - 1 || action.bottom > innerHeight + 0.5)) out.push("the action off the screen");
    const parts = `article.question :is(.choices > .option, .pic-options > .option, .tf-options > .option, .keypad .key,
      .sortable-list > .option, .match-item, .split-side, .split-card.top, .split-back:not([hidden]), .clue)`;
    for (const e of document.querySelectorAll(parts)) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const what = `${e.className} „${(e.textContent ?? "").replaceAll("­", "").trim().slice(0, 24)}“`;
      if (r.top < head - 1 || r.bottom > innerHeight + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5)
        out.push(`off the screen: ${what} [${Math.round(r.top)}–${Math.round(r.bottom)}]`);
      else if (
        action &&
        r.bottom > action.top + 1 &&
        r.top < action.bottom - 1 &&
        r.right > action.left &&
        r.left < action.right
      )
        out.push(`under the action: ${what}`);
    }
    return out;
  });
}

/** What's wrong with an answer's panel: „Напред“ (or „Към резултата“) not whole on the screen; anything of the
 * panel showing under it or beside it, between it and the panel's foot. */
export async function panelFlaws(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const after = document.querySelector<HTMLElement>(".after");
    const go = after?.querySelector<HTMLElement>(".up-next-go");
    if (!after || !go) return ["no answer's panel"];
    const g = go.getBoundingClientRect();
    if (g.top < 0 || g.bottom > innerHeight + 0.5 || g.left < 0 || g.right > innerWidth + 0.5)
      out.push(`„${go.textContent}“ off the screen [${Math.round(g.top)}–${Math.round(g.bottom)}]`);
    const p = after.getBoundingClientRect();
    const foot = Math.min(p.bottom, innerHeight) - 1;
    for (let y = g.bottom + 1; y <= foot; y += 3)
      for (const x of [p.left + 2, p.left + p.width / 2, p.right - 3]) {
        const hit = document.elementFromPoint(x, y);
        if (hit && hit !== after && !hit.closest(".after-foot") && after.contains(hit))
          out.push(`under „Напред“ at ${Math.round(y)}: ${hit.tagName.toLowerCase()}.${hit.className}`);
      }
    // At the screen's foot, edge to edge (a phone upright), its foot goes down to the screen's edge: the page moved
    // for the answer never leaves an empty panel under „Напред“ (a short fact under a picture, scrolled whole under the
    // head). Beside the question (a laptop), it ends where its parts do.
    const f = after.querySelector<HTMLElement>(".after-foot");
    const atFoot = f && p.left < 1 && p.right > innerWidth - 1 && getComputedStyle(f).position === "sticky";
    const fb = atFoot ? f.getBoundingClientRect().bottom : innerHeight;
    if (fb < innerHeight - 1) out.push(`the panel empty for ${Math.round(innerHeight - fb)}px under „Напред“`);
    return [...new Set(out)];
  });
}

/** Where the answer ended, on a laptop: on the right page, under what answered it, never over the question's sheet
 * on the left; the verdict, the fact whole and „Напред“ in sight on the screen, nothing over them. The rows a choice
 * keeps in sight (the player's, the right one) come first: moved as far as they let (run.ts, settle: at the head's
 * foot), the page shows the fact's first line, the rest a scroll away, as on a tablet. */
export async function beside(page: Page): Promise<string[]> {
  const at = await page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)?.getBoundingClientRect();
    const seen = (s: string, x: number, y: number) =>
      y >= 0 && y <= innerHeight && !!document.elementFromPoint(x, y)?.closest(s);
    const head = box(".question-top")?.bottom ?? 0;
    const kept = [...document.querySelectorAll("article.question button.option:is(.right, .wrong)")].map((r) =>
      r.getBoundingClientRect(),
    );
    const keptTop = Math.min(...kept.map((r) => r.top));
    const atHead = kept.length > 0 && keptTop >= head - 1 && keptTop <= head + 16;
    const line = document.querySelector<HTMLElement>(".after .fact p:last-child");
    const lh = line ? Number.parseFloat(getComputedStyle(line).lineHeight) || 24 : 0;
    const l = line?.getBoundingClientRect();
    const firstLine = !!l && seen(".fact", l.left + 8, l.top + 4) && seen(".fact", l.left + 8, l.top + lh - 4);
    const fact = box(".after .fact");
    const go = box(".after .up-next-go");
    const verdict = box(".after .verdict");
    const answers = box(".run-question .answering");
    const panel = box(".after");
    const sheet = box(".run-question .q-leaf");
    return {
      under:
        !!answers &&
        !!panel &&
        !!sheet &&
        panel.left >= sheet.right &&
        panel.left >= answers.left - 1 &&
        panel.top >= answers.bottom - 1,
      verdict: !!verdict && seen(".verdict", verdict.left + 8, verdict.top + verdict.height / 2),
      fact:
        !fact ||
        (seen(".fact", fact.left + 8, fact.top + 4) && seen(".fact", fact.left + 8, fact.bottom - 4)) ||
        (atHead && firstLine),
      go: !!go && seen(".up-next-go", go.left + go.width / 2, go.top + 4) && go.bottom <= innerHeight,
    };
  });
  return [
    at.under ? "" : "the answer isn't under what answered it, beside the question",
    at.verdict ? "" : "the verdict is out of sight",
    at.fact ? "" : "the fact isn't whole in sight",
    at.go ? "" : "„Напред“ is out of sight",
  ].filter(Boolean);
}
