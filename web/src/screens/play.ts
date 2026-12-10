// Повторение (/recall), the one game of the player's own beside the day's ten: its run, and its result.

import { news } from "../game/news.ts";
import { reviewSheet } from "../game/results.ts";
import { getReady, playRun, starting, startScreen, tabRun } from "../game/run.ts";
import type { Reviewed, State } from "../game/types.ts";
import { ApiError, api, errorText } from "../lib/api.ts";
import { type Child, h, lifetime, slot } from "../lib/dom.ts";
import { type Heat, onStage } from "../lib/heat.ts";
import { backOut, byTap, entry, go, hold, mark, title } from "../lib/router.ts";
import { player } from "../state.ts";

/** Повторение (/recall): the facts in pencil back a week after they were last met, after the day's ten, a few at a
 * time (play/recall.go). Each answered right goes into the book in ink. Its result says so, and the way on is the
 * day's own result („Виж деня си“). */
export function recall() {
  title("Повторение");
  // On pencil's grey from its first moment: its start too, opened directly.
  onStage("pen");
  return run({
    kind: "recall",
    heat: "pen",
    name: "Повторение",
    chapter: "",
    home: "/",
    lead: "Фактите в молив, срещнати преди седмица или повече, се връщат. Познаеш ли ги, влизат с мастило.",
    begin: () => api<State>("POST", "/api/recall"),
    // Its facts come after the day's ten, and only those due today (play.RecallDue, in Днес's day).
    due: async () => {
      const t = await api<{ run: { done: boolean } | null; recall?: number }>("GET", "/api/day");
      if (!t.run?.done) return ["Първо изиграй днешните 10. Повторението идва след тях.", "Играй днешните 10"];
      return t.recall ? null : ["Днес няма какво да повториш.", "Към Днес"];
    },
    finished: recalled,
  });
}

/** A recall played, on pencil's grey: how many are known now, what that wrote (ink, a grade risen: news), and the way
 * on, the day's own result. Its questions a quiet tap away. */
function recalled(s: State, _again: () => void, just: boolean): Child {
  onStage("pen");
  const open = () =>
    reviewSheet({
      load: () => api<{ questions: Reviewed[] }>("GET", `/api/runs/${s.id}/review`).then((r) => r.questions),
      of: `Повторение · ${s.rights} от ${s.total}`,
    });
  return h(
    "section",
    { class: "screen recall-end" },
    h("p", { class: "kicker" }, "Повторение"),
    h(
      "h1",
      { class: "score" },
      h("b", { class: "score-n" }, String(s.rights)),
      h("span", { class: "score-of" }, `от ${s.total}`),
    ),
    h("p", { class: "recall-end-said" }, recalledLine(s.rights, s.total)),
    just ? news(s.id) : null,
    h("a", { class: "btn primary big", href: "/" }, "Виж деня си"),
    h("button", { class: "link tap", type: "button", "aria-haspopup": "dialog", onclick: open }, "Прегледай въпросите"),
  );
}

/** What a recall wrote: the facts known now in ink, those missed back in a week. A recall is a few (play.RecallMost),
 * so its counts are said in words: „Два факта вече са с мастило. Един остава в молив и ще се върне след седмица.“ */
export function recalledLine(right: number, total: number): string {
  const words = ["", "Един", "Два", "Три"];
  const say = (n: number) => words[n] ?? String(n);
  const missed = total - right;
  const inked = right === 1 ? "Един факт вече е с мастило." : right ? `${say(right)} факта вече са с мастило.` : "";
  const back =
    missed === 1
      ? `${right ? "Един остава" : "Остава"} в молив и ще се върне след седмица.`
      : missed
        ? `${right ? say(missed) : missed === 2 ? "И двата" : missed === 3 ? "И трите" : "Всички"} остават в молив и ще се върнат след седмица.`
        : "";
  return [inked, back].filter(Boolean).join(" ");
}

/** A run of the player's own, as its screen plays it: what it's called and is (`name`, `lead`), how a new one starts
 * (`begin`), and what its end draws (`finished`: `again` plays another, `just` says it was played this moment, so its
 * news is told). */
interface Run {
  /** What kind of game it is: a reload goes on with the one this tab was playing only if it's of this kind. */
  kind: "recall";
  /** The stage its count and its first moment are on (a recall's pencil grey). */
  heat?: Heat;
  name: string;
  /** The chapter it's of ("": none, of every chapter): its start on the chapter's sheet. */
  chapter: string;
  lead: string;
  /** Where „Отказ“ on the count goes back to, if not where the game was opened from. */
  home: string;
  begin: () => Promise<State>;
  /** Why there's nothing to start, and the way on's words (null: there is): asked before „Започни“ is offered. */
  due?: () => Promise<[why: string, way: string] | null>;
  finished: (s: State, again: () => void, just: boolean) => Child;
}

/** Plays a run of the player's own. Opened by a tap, a new one starts after a short count, which the player can cut short or
 * back out of (back where they came from, or to its start come from outside); come to otherwise (a reload, back or
 * forward, a link from outside), nothing starts by itself: the screen says what it is, with „Започни“. A game finished
 * here shows its result again. The game this tab was playing, reloaded, goes on (tabRun): straight back to its
 * question, its time running, or, between two, where it stopped, with „Продължи“. Any other left is over. */
function run(r: Run): Child {
  const screen = slot(() => h("p", { class: "muted" }, "…"));
  // What „Отказ“ on the count comes back to in a game opened from outside (its own entry held over Днес): the
  // screen's start, in place (router.ts, backOut).
  let startHere = async () => {};
  const ready = (go = start) => {
    hold();
    screen.show(() => getReady(r.name, go, () => backOut(r.home, () => void startHere()), r.heat));
  };
  // Another from a result starts at once: the player is ready.
  const again = () => {
    hold();
    start();
  };
  const play = (s: State) => screen.show(() => playRun(s, (end) => r.finished(end, again, true)));
  // What comes back once the screen is gone (another page opened meanwhile) does nothing: a game's entry held over
  // that page, or its entry marked, would be another page's.
  const life = lifetime();
  const start = async () => {
    screen.show(() => starting(r.heat));
    try {
      await player();
      const s = await r.begin();
      if (!life.aborted) play(s);
    } catch (err) {
      if (life.aborted) return;
      // Nothing to play that trying again would change (today's recall played, or the day's ten not yet): said so,
      // with the way to Днес.
      const over = err instanceof ApiError && err.code === "no_recall";
      screen.show(() =>
        h(
          "div",
          { class: "stack" },
          h("p", { role: "alert" }, errorText(err)),
          over
            ? h("a", { class: "btn primary", href: "/" }, "Към Днес")
            : h("button", { class: "btn primary", onclick: start }, "Опитай пак"),
        ),
      );
    }
  };
  const tap = byTap();
  const kept = entry().result;
  (async () => {
    if (kept) {
      const s = await api<State>("GET", `/api/runs/${kept}`).catch(() => null);
      if (life.aborted) return;
      if (s?.done) return screen.show(() => r.finished(s, again, false));
      mark({ result: undefined });
    }
    // Come to by a tap, a new game; else the one this tab was playing, if it's of this kind and not over.
    const id = tap ? null : tabRun();
    const s = id ? await api<State>("GET", `/api/runs/${id}`).catch(() => null) : null;
    if (life.aborted) return;
    const left = s && !s.done && s.kind === r.kind && (s.chapter ?? "") === r.chapter ? s : null;
    if (left?.question) return play(left);
    // Between two questions, the next opens after the count, as a new game's first does.
    const goOn = async () => {
      screen.show(() => starting(r.heat));
      const now = await api<State>("GET", `/api/runs/${left?.id}`).catch(() => null);
      if (life.aborted) return;
      if (now?.done) screen.show(() => r.finished(now, again, false));
      else if (now) play(now);
      else start();
    };
    // Nothing to start (the day's ten not played yet, or nothing due): said so at once, with the way to Днес, never
    // „Започни“ that leads to a count and then to „nothing“ (r.due).
    const nothing = left ? null : await r.due?.().catch(() => null);
    if (life.aborted) return;
    startHere = async () => {
      screen.show(() =>
        nothing
          ? startScreen(r.name, nothing[0], null, () => go("/"), nothing[1])
          : startScreen(r.name, r.lead, left ? { at: left.at, total: left.total, marks: left.trail } : null, () =>
              left ? ready(goOn) : ready(),
            ),
      );
    };
    if (tap) return ready();
    await startHere();
  })();
  return h("div", null, screen);
}
