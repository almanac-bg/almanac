// Playing a run: a question, its answer, and on to the next with „Напред“, to the end. The server keeps the clock and
// the score; this shows them.
//
// A question on the stage (web/DESIGN.md, „The stage“; the v7 mockup's q-* and rep-*): its head across the screen (the
// way out, a pip a question filling lime as the run goes right, the count; the clock only as a red chip in its last
// seconds, the pip being asked draining as it runs), then the question, its chapter over it, and what answers it on
// paper, at the thumb on a phone, beside the question on a laptop. Answered, everything stays in the page's flow: the
// verdict big on the stage under the question, how many in Bulgaria know it, the fact on paper (in ink, written now,
// or hatched in pencil, to come back), and „Напред“ under the answers. Nothing covers anything, at any size of text.
//
// A run is a game under way from its count to its end: it has an entry of its own in the tab's history if its page has
// none behind it in the app (router.ts, hold), so that back comes to the question's guard; at its end the entry goes
// and the page keeps its result (a reload or a back to it shows the result again, not a new count). A question's time
// runs on the server: come back to it on the device that showed it (a reload), the run goes straight back in; on
// another device (or tab), the screen waits for „Продължи“.
// A question given up by leaving shows its answer and fact once the run comes back, on this device, before the
// next one: what the player missed, without points.

import { type ApiError, api, tries } from "../lib/api.ts";
import { append, type Child, computed, effect, h, listen, onCleanup, type Signal, signal, slot } from "../lib/dom.ts";
import { type Heat, heatOf, onStage } from "../lib/heat.ts";
import { calm, tickOn } from "../lib/prefs.ts";
import { beforeLeaving, hold, go as open, release } from "../lib/router.ts";
import { play, playAnswer, playCount } from "../lib/sound.ts";
import { dateWords, issueOf } from "../lib/words.ts";
import { cover, playingWhile } from "../state.ts";
import { avatar, chapterName, dayMasthead, failure, glyph, pictureCredit, textWords, type VerdictKind } from "../ui.ts";
import {
  answering,
  type Countdown,
  countdown,
  liveRegion,
  type Problem,
  type Say,
  spokenVerdict,
} from "./answering.ts";
import { bigLine, dareWords, goWords, type LinkDare, linkFact, scoreWords, sharer } from "./link.ts";
import { percent, withOwn } from "./numbers.ts";
import {
  answerWords,
  ask,
  beats,
  creditsWords,
  numberPlot,
  picture,
  picturesIn,
  type Stage,
  spokenAnswer,
  wholeWords,
} from "./questions.ts";
import type { Answer, Crowd, Mark, Result, Reveal, Shown, State, View } from "./types.ts";

/** Where the run whose question this tab showed last is kept (this tab's, for as long as it's open). */
const showingKey = "almanac.showing";

/** Whether this tab showed the run's question last: a reload goes straight back into it, its time running; another
 * device or tab waits for a tap. */
export function shownHere(run: number): boolean {
  try {
    return sessionStorage.getItem(showingKey) === String(run);
  } catch {
    return false;
  }
}

/** The run whose question this tab showed last, if any: a game the page reloaded comes back to. */
export function tabRun(): number | null {
  try {
    return Number(sessionStorage.getItem(showingKey)) || null;
  } catch {
    return null;
  }
}

function showing(run: number): void {
  try {
    sessionStorage.setItem(showingKey, String(run));
  } catch {
    // no storage here: a reload waits for „Продължи“
  }
}

/** Plays a run from where it stands; `done` draws what comes after its last answer, and `ending` hears that answer is
 * in (while it shows: what comes after can be asked for meanwhile). Played on a page opened at a shared day's link, its answers say it (`via`, „13-k4f2m7qa“): a new
 * player's first game, ended, counts as one who came by a link, and nothing else is kept of it (server/game.go). A day's
 * run the link dealt its question first (`link`, State.first) has the dare over that question, and once it's answered
 * the link's result (link.ts) before the other nine. */
export function playRun(
  initial: State,
  done: (s: State) => Child,
  ending: () => void = () => {},
  via = "",
  link?: LinkDare & { guest: boolean },
): Child {
  const screen = slot();
  hold();

  // A step of the run that doesn't get through (no line, the server restarting) is tried again quietly, a few times;
  // then it says so in the run's own frame (its head, its arrow out, its pips), and goes on as the line comes back.
  // Once the run's screen is gone, a step on its way (a reply come late, a retry as the line comes back) does nothing:
  // it would draw into a screen nobody sees, or take the history's entry of another page.
  let last = initial;
  const stuck = (err: unknown, retry: () => void) => {
    if (!gone) screen.show(() => stuckAt(last, err, retry));
  };
  const next = async () => {
    if (gone) return;
    try {
      at(await tries(() => api<State>("POST", `/api/runs/${initial.id}/show`, {})));
    } catch (err) {
      stuck(err, next);
    }
  };
  // A question with pictures waits for them, its time with it (the server starts it by itself if they take too long):
  // it shows once they're in, its time starting then.
  const start = async (q: Shown) => {
    await picturesIn(q.view, q.startsMs ?? 0);
    if (gone) return;
    try {
      at(await tries(() => api<State>("POST", `/api/runs/${initial.id}/start`, { n: q.n })));
    } catch (err) {
      stuck(err, () => start(q));
    }
  };
  const reload = async () => {
    if (gone) return;
    try {
      at(await tries(() => api<State>("GET", `/api/runs/${initial.id}`)));
    } catch (err) {
      stuck(err, reload);
    }
  };
  // A question opens only while the page is in view: its time would otherwise run unseen.
  let seen: (() => void) | null = null;
  const whenSeen = (fn: () => void) => {
    if (!document.hidden) return fn();
    seen = () => {
      if (document.hidden || !seen) return;
      document.removeEventListener("visibilitychange", seen);
      seen = null;
      fn();
    };
    document.addEventListener("visibilitychange", seen);
  };
  let gone = false;
  onCleanup(() => {
    gone = true;
    if (seen) document.removeEventListener("visibilitychange", seen);
  });
  // Under way until its end shows.
  const over = signal(initial.done);
  // The link's result is a page between questions, under the frame (the v7 mockup's: the mark, „Влез“ for a guest, the
  // masthead): the run steps out of the way while it shows.
  const between = signal(false);
  playingWhile(() => !over() && !between());

  // Where the run stands: its end, a question waiting for its pictures, a question showing, or between questions
  // (the next one opens at once). A question and the end open at the top of the page, not where the answer before
  // them (its fact, „Напред“) was scrolled to.
  const at = (s: State) => {
    if (gone) return;
    last = s;
    over.set(s.done);
    between.set(false);
    if (s.done) {
      release({ result: s.id });
      screen.show(() => done(s));
      scrollTo(0, 0);
    } else if (s.question?.startsMs) {
      const q = s.question;
      whenSeen(() => start(q));
    } else if (s.question) {
      const q = s.question;
      showing(s.id);
      // The link's question, dealt first: the dare over it, and, answered, the link's result in its place.
      const linked = link && s.first === link.n && q.n === 0 ? link : undefined;
      const onLink = linked
        ? (res: Result) => {
            if (gone) return;
            const rest = s.total - (s.void ?? 0) - 1;
            between.set(true);
            screen.show(() => linkResult(linked, q, res, rest, linked.guest, () => at(last)));
            scrollTo(0, 0);
          }
        : undefined;
      screen.show(() =>
        question(
          s,
          q,
          next,
          reload,
          say,
          (now) => {
            last = now;
            if (now.done) ending();
          },
          via,
          linked ? dare(linked) : null,
          onLink,
        ),
      );
      scrollTo(0, 0);
    } else whenSeen(next);
  };

  // What a screen reader says as the run goes (an answer's verdict, a clue come out): one live region for the whole
  // run (answering.ts).
  const { node: region, say } = liveRegion();

  // Back to a run whose last question was given up by leaving: that question's answer first, then on.
  const left = takeGivenUp(initial.id);
  if (left && !initial.done && !initial.question) screen.show(() => givenUp(left, initial, () => at(initial)));
  else at(initial);
  return h("div", { class: "run" }, region, screen);
}

/** Where a question given up by leaving is kept, on this device, until its run comes back: what to show of it then. */
const givenUpKey = "almanac.givenUp";

interface GivenUp {
  run: number;
  n: number;
  chapter: string;
  view: View;
  reveal: Reveal;
}

function keepGivenUp(run: number, q: Shown, reveal: Reveal): void {
  try {
    localStorage.setItem(givenUpKey, JSON.stringify({ run, n: q.n, chapter: q.chapter, view: q.view, reveal }));
  } catch {
    // no storage here: it's in the game's review all the same
  }
}

/** The question given up in a run, if any, taken: it shows once. */
function takeGivenUp(run: number): GivenUp | null {
  try {
    const g = JSON.parse(localStorage.getItem(givenUpKey) ?? "null") as GivenUp | null;
    if (g?.run !== run) return null;
    localStorage.removeItem(givenUpKey);
    return g;
  } catch {
    return null;
  }
}

/** The stage a run's question `n` is on: the day's climb (heatOf); a recall's quiet grey, pencil's, throughout. */
function runHeat(s: { kind: State["kind"]; total: number }, n: number): Heat {
  return s.kind === "recall" ? "pen" : heatOf(n, s.total);
}

/** A question given up by leaving, as the run comes back: in the run's own frame (its head, its pips), what it asked,
 * its answer marked as not given (a choice's right one lime, a list's rows the right ones on plain paper), the fact
 * behind it in pencil, and the way on. No points: it's what was missed. */
function givenUp(g: GivenUp, s: State, on: () => void): Child {
  onStage(runHeat(s, g.n));
  const asked = ask(g.view, () => {}, signal(true));
  asked.reveal(g.reveal, null, undefined, "time");
  const go = h("button", { class: "paper slab q-next", type: "button", onclick: on }, "Напред");
  requestAnimationFrame(() => {
    if (go.isConnected) go.focus({ preventScroll: true });
  });
  return h(
    "article",
    { class: `question qrun revealed ch-${g.chapter}` },
    h(
      "header",
      { class: "question-head q-bar" },
      leaveLink(),
      trail(s.trail, s.total, -1, null, s.kind === "recall"),
      count(g.n, s.total),
    ),
    h(
      "div",
      { class: "q-grid" },
      h(
        "div",
        { class: "q-head" },
        category(s, g.chapter),
        g.view.type === "truefalse" ? h("p", { class: "q-kind" }, "Вярно или не?") : null,
        h("h1", { class: "ask q-text" }, wholeWords(g.view.text, true)),
        picture(g.view),
      ),
      h(
        "div",
        { class: "q-verdict" },
        h(
          "div",
          { class: "q-said" },
          h("p", { class: "q-word" }, "Без отговор"),
          h("p", { class: "q-known" }, "Излезе, без да отговориш."),
        ),
        factCard(s, g.chapter, g.view, g.reveal, { right: false, pencil: true }),
      ),
      h("div", { class: "a-col" }, h("div", { class: "answering" }, asked.node), go),
    ),
  );
}

/** Before a run: three seconds to settle in, a ring running out around them, with a way back out (also Esc) and
 * a way to start at once. Each second beeps; the start an octave higher. The game has the whole screen from here (on
 * a phone, the header and the bar of places step aside), and keeps it while its first question comes (starting, in
 * its place): should none come (it failed to start), the screen is given back with what shows instead. */
export function getReady(what: string, start: () => void, cancel: () => void, heat: Heat = "h1"): Child {
  onStage(heat);
  const seconds = 3;
  const left = signal(seconds);
  let gone = false;
  const leave = (fn: () => void) => {
    if (gone) return;
    gone = true;
    clearInterval(tick);
    fn();
  };
  const begin = () =>
    leave(() => {
      play("go");
      start();
    });
  const tick = setInterval(() => {
    left.update((n) => n - 1);
    if (left.peek() <= 0) begin();
    else playCount(left.peek());
  }, 1000);
  playingWhile();
  onCleanup(() => clearInterval(tick));
  playCount(seconds);
  listen(document, "keydown", (e) => {
    if (e.key === "Escape") leave(cancel);
    // Enter starts, unless it's pressing a button of its own.
    else if (e.key === "Enter" && !(e.target as Element).closest?.("button:enabled, a")) begin();
  });

  return h(
    "div",
    { class: "screen get-ready" },
    h("div", { class: "intro" }, h("p", { class: "kicker" }, what), h("h1", null, "Приготви се")),
    readyClock(seconds * 1000, left),
    h(
      "div",
      { class: "actions" },
      h("button", { class: "btn primary big", onclick: begin }, "Веднага"),
      h("button", { class: "btn", onclick: () => leave(cancel) }, "Отказ"),
    ),
  );
}

/** A game's first question on its way, once its count has run (its run being made, the player first if need be): the
 * game keeps the whole screen meanwhile (playingWhile), and gives it back if what shows next isn't the game. */
export function starting(heat: Heat = "h1"): Child {
  // Between the count and the first question, still on the stage: the page doesn't drop back for the moment.
  onStage(heat);
  playingWhile();
  return h("p", { class: "muted" }, "…");
}

/** A game come to without a tap (a reload, back or forward, a link from outside): nothing starts by itself. What it is
 * (`what`, `lead`), where it stopped if it was left half-way (`left`: its pips, and the next question), and the gold
 * button that starts it (its count) or goes on with it (`button`, if it says another word). */
export function startScreen(
  what: string,
  lead: string,
  left: { at: number; total: number; marks?: Mark[]; leftMs?: number } | null,
  start: () => void,
  button = left ? "Продължи" : "Започни",
): Child {
  const go = h("button", { class: "btn primary big", type: "button", onclick: start }, button);
  const words = [
    h("h1", null, what),
    h("p", { class: "lead" }, left ? leftLine(left.at, left.total, left.leftMs) : lead),
  ];
  return h(
    "div",
    { class: "screen get-ready start-screen" },
    h("div", { class: "intro" }, words),
    left?.marks ? trail(left.marks, left.total, left.at) : null,
    h("div", { class: "actions" }, go),
  );
}

/** Where a game left half-way stands, in a line: the question that comes next, or, while its time runs (shown on
 * another device or tab, or left: the clock is the server's), that it does and how long it has, counting down, so
 * that „Продължи“ comes as no surprise: „Времето на въпрос 8 тече: остават 5 с.“ */
export function leftLine(at: number, total: number, leftMs = 0): Child {
  if (leftMs <= 0) return `Следва въпрос ${at + 1} от ${total}.`;
  const left = countdown(leftMs);
  return () => {
    const s = left();
    if (s <= 0) return `Времето на въпрос ${at + 1} изтече.`;
    return `Времето на въпрос ${at + 1} тече: ${s === 1 ? "остава" : "остават"} ${s} с.`;
  };
}

/** The seconds before a start, big, in a ring that runs out with them (in CSS, over the same time): before a run.
 * `ms` is the time to the start, `left` the whole seconds still to go. */
export function readyClock(ms: number, left: () => number): Child {
  const ring = svg("svg", { class: "ready-ring", viewBox: "0 0 120 120", "aria-hidden": "true" });
  const circle = (cls: string) => svg("circle", { class: cls, cx: 60, cy: 60, r: 52, pathLength: 100 });
  ring.append(circle("ready-track"), circle("ready-arc"));
  ring.style.setProperty("--ready", `${ms}ms`);
  return h(
    "div",
    { class: "ready-clock", role: "timer", "aria-label": () => `Започва след ${Math.max(1, left())} с` },
    ring,
    h("b", { class: "ready-n" }, () => String(Math.max(1, left()))),
  );
}

function svg(name: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** A ✓ or a ✕, drawn: a pip's, an answer's. */
function mark(right: boolean): SVGElement {
  const s = svg("svg", { class: "mk", viewBox: "0 0 24 24", "aria-hidden": "true" });
  s.append(
    svg("path", {
      d: right ? "M5 12.5l4.5 4.5L19 7.5" : "M6.5 6.5l11 11M17.5 6.5l-11 11",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": right ? 3.4 : 3,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }),
  );
  return s;
}

/** A run that couldn't take its next step: in its own frame (its head with the way out, its pips), what went wrong
 * and „Опитай пак“, tried again by itself as the line comes back. */
function stuckAt(s: State, err: unknown, retry: () => void): Child {
  onStage(runHeat(s, s.at));
  return h(
    "article",
    { class: "question qrun" },
    h(
      "header",
      { class: "question-head q-bar" },
      leaveLink(),
      trail(s.trail, s.total, s.at, null, s.kind === "recall"),
      count(s.at, s.total),
    ),
    h("div", { class: "q-grid q-stuck" }, failure(err, retry, wayOut(err))),
  );
}

/** Where a run that can't go on leads: a day's run past its day (play.ErrDayOver), to Днес and today's questions;
 * otherwise nowhere but the run's own arrow out. */
function wayOut(err: unknown): [href: string, label: string] | null {
  return (err as ApiError).code === "day_over" ? ["/", "Към Днес"] : null;
}

/** A run's progress: a pip for each question, lime with its ✓ where it went right, outlined with its ✕ where it didn't
 * (close: half lime), the one being asked white (`now`; draining as its time runs: `fill`, runClock), the rest
 * faint. `pen`: a recall's few, each a short one. */
export function trail(marks: Mark[], total: number, now = -1, fill: Child = null, pen = false): HTMLElement {
  const words: Record<string, string> = { right: "вярно", partial: "близо", wrong: "грешно", void: "не се брои" };
  return h(
    "ol",
    { class: pen ? "q-rail pen" : "q-rail", "aria-label": `${marks.length} от ${total} въпроса` },
    Array.from({ length: total }, (_, i) => {
      const m = marks[i];
      const how = !m ? (i === now ? "now" : "") : m.void ? "void" : m.right ? "right" : m.close ? "partial" : "wrong";
      return h(
        "li",
        { class: how || undefined, title: how && how !== "now" ? `${i + 1}: ${words[how]}` : null },
        how === "right" || how === "wrong" || how === "partial" ? mark(how === "right") : null,
        how === "now" ? fill : null,
      );
    }),
  );
}

/** While leaving would cost the player something (`costs`: a question with its time running), every way out (a
 * link, back, the game's ×) first asks, in a sheet of paper over the game (DESIGN.md, „Sheets over the page“): what it
 * costs (`text`), „Остани“ (the slab: playing on is the one right answer) and „Излез“, which does `leave` (given the
 * way on) and goes. Esc stays too. The clock runs on meanwhile. */
export function guardLeaving(
  text: string,
  costs: () => boolean,
  leave: (on: () => void) => void | Promise<void> = (on) => on(),
): Child {
  const asking = signal(false);
  const going = signal(false);
  const now = computed(costs);
  let proceed: (() => void) | null = null;
  const stay = h("button", { class: "btn primary", type: "button", onclick: () => keep() }, "Остани");
  onCleanup(
    beforeLeaving((on) => {
      if (!now()) return false;
      proceed = on;
      asking.set(true);
      requestAnimationFrame(() => stay.focus({ preventScroll: true }));
      return true;
    }),
  );
  const keep = () => {
    proceed = null;
    asking.set(false);
  };
  const go = async () => {
    const on = proceed;
    if (!on || going.peek()) return;
    going.set(true);
    await leave(on);
  };
  const shown = () => asking() && (now() || going());
  const layer = h(
    "div",
    { class: "leave-layer", hidden: () => !shown() },
    h(
      "div",
      { class: "card leave-ask", role: "alertdialog", "aria-modal": "true", "aria-label": "Излизане от играта" },
      h("p", { class: "leave-text" }, text),
      h(
        "div",
        { class: "leave-actions" },
        stay,
        h("button", { class: "btn", type: "button", disabled: going, onclick: go }, "Излез"),
      ),
    ),
  );
  // While it asks, keys are the ask's alone: the question's own (1–4, a number's digits and Enter: questions.ts, on the
  // document) never hear them, so Enter on „Остани“ stays and answers nothing behind it. A key from outside the ask
  // (Tab took the focus past „Излез“) only brings the focus back to „Остани“. Esc goes on, to close it.
  listen(
    document,
    "keydown",
    (e: KeyboardEvent) => {
      if (!shown() || e.key === "Escape") return;
      e.stopImmediatePropagation();
      if (layer.contains(e.target as Node) || e.metaKey || e.ctrlKey || e.altKey) return; // the browser's own keys pass
      e.preventDefault();
      stay.focus({ preventScroll: true });
    },
    { capture: true },
  );
  // Esc asks too, as the game's × does (a way out a keyboard has), and closes the asking again.
  listen(document, "keydown", (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.repeat || e.defaultPrevented) return; // held down: once, not open-shut-open
    if (asking()) keep();
    else if (now()) layer.parentElement?.querySelector<HTMLElement>(".game-leave")?.click();
  });
  return layer;
}

/** The way out of a game, the × at its head's start: to Днес, where the game is played from (on Днес itself too: it
 * opens afresh, the day waiting there). The way back (router.ts): back in the history where Днес is the page before. */
function leaveLink(): Child {
  return h(
    "a",
    { class: "game-leave q-x", href: "/", "data-back": true, "aria-label": "Към Днес", title: "Към Днес" },
    "×",
  );
}

/** Which question of how many, at the head's end: „3/10“ to the eye, „3 от 10“ read aloud. Hidden while the clock's
 * chip stands in its place (`late`). */
function count(n: number, total: number, late: () => boolean = () => false): Child {
  return h(
    "p",
    { class: "count q-n", hidden: late },
    h("b", { class: "count-n" }, String(n + 1)),
    h("span", { class: "count-of" }, h("span", { class: "num-word" }, " от "), String(total)),
  );
}

/** What's played and of what, over the question in the display face: „Брой 29 · География“ in the day's issue,
 * „Повторение · История“ in a recall, with the chapter's glyph; „ · На този ден“ for a question of its date. */
function category(s: State, chapter: string, onThisDay = false): Child {
  const what = s.kind === "recall" ? "Повторение" : s.kind === "day" && s.day ? `Брой ${issueOf(s.day)}` : "";
  const words = [what, chapterName(chapter), onThisDay ? "На този ден" : ""].filter(Boolean).join(" · ");
  return h("p", { class: "q-cat" }, glyph(chapter, 26), h("span", null, words));
}

/** A question's clock (the time is the server's; `left` counts it down): the pip being asked drains as it runs, white,
 * and red for its last seconds (the last ten, or five of a question of ten seconds or less), when a red chip with
 * the seconds takes the count's place. The clock is silent until the last ten seconds: then a soft tick a second,
 * and for the last five a beep a second, a step higher each. Once an answer is given (`locked`: at the tap, whatever
 * the line does after it) it stops where it is, and the count is back; refused (the options free again), it runs on
 * from where the time is. */
function runClock(
  leftMs: number,
  limitMs: number,
  left: Countdown,
  locked: Signal<boolean>,
): { fill: HTMLElement; chip: Child; late: () => boolean } {
  const soon = limitMs > 10_000 ? 10 : 5;
  const late = () => !locked() && left() <= soon;
  const fill = h("b", { class: () => (late() ? "q-drain late" : "q-drain") });
  fill.style.transform = `scaleX(${leftMs / limitMs})`;
  // It runs from where the time is when it first can (a busy first frame starts it late, not behind), to the end.
  let run: Animation | undefined;
  const drain = () => {
    const rest = Math.max(0, left.ms());
    if (locked.peek() || !fill.animate) return;
    run?.cancel();
    run = fill.animate([{ transform: `scaleX(${rest / limitMs})` }, { transform: "scaleX(0)" }], {
      duration: rest,
      easing: "linear",
      fill: "forwards",
    });
  };
  requestAnimationFrame(drain);
  effect(() => {
    const n = left();
    if (n <= 0 || n > 10 || locked.peek() || !tickOn.peek()) return;
    if (n <= 5) play("hurry", 5 - n);
    else if (limitMs > 10_000) play("tick");
  });
  // Once answered, it stops where it is; cancelled as the question goes (paused, it would keep the question in memory
  // on the document's timeline to the run's end).
  effect(() => {
    if (locked()) run?.pause();
    else if (run?.playState === "paused") drain();
  });
  onCleanup(() => run?.cancel());
  const chip = h(
    "span",
    {
      class: "q-secs",
      role: "timer",
      hidden: () => !late(),
      "aria-label": () => `${left()} ${left() === 1 ? "секунда" : "секунди"}`,
    },
    () => String(left()),
    " с",
  );
  return { fill, chip, late };
}

/** The verdict's word, big on the stage: „Точно!“ (a number near enough to count, „Вярно!“), „Близо“, „Не е това“,
 * „Времето изтече“; a recall's own: „Сега го знаеш!“, „Пак не е това“. */
export function verdictWord(kind: VerdictKind, type: View["type"], recall = false): string {
  if (kind === "time") return "Времето изтече";
  if (recall) return kind === "right" || kind === "exact" ? "Сега го знаеш!" : "Пак не е това";
  if (kind === "right") return type === "number" ? "Вярно!" : "Точно!";
  return { exact: "Точно!", partial: "Близо", wrong: "Не е това" }[kind];
}

/** Under the verdict, how many in Bulgaria know the question, the player among them (withOwn): „81 % от България го
 * знаят“; where nobody else got it, said so. Nothing while it has too few answers to say. */
export function knownLine(c: Crowd | undefined, right: boolean): string {
  if (!c) return "";
  if (c.right === 0) return right ? "Днес само ти го позна." : "Днес още никой не го е познал.";
  return `${percent(withOwn(c, -1, right).right)} от България го знаят`;
}

/** The fact behind an answer, on paper, as the book has it now (Result.ink, Result.pencil): written in ink by this
 * answer, „Знаеш го · История“ with its „+1“, in the chapter's colour; or hatched in pencil, „В молив · История“,
 * to come back a week after (play.RecallAfter: after the day's ten, a few a day, so a week, never a date it might
 * miss); a recall's in pencil says it stays there. The answer in its words heads it, where a few words hold it (not
 * where its rows or its lime slip say it: an order, a number; nor a day's miss, its right row lit above). Over the
 * fact, for a question of the day's ten dealt on its date, what happened that day. */
function factCard(
  s: { kind: State["kind"] },
  chapter: string,
  view: View,
  reveal: Reveal,
  how: { right: boolean; ink?: boolean; pencil?: boolean },
): Child {
  const recall = s.kind === "recall";
  const inked = !!how.ink || (how.right && !how.pencil);
  const name = chapterName(chapter);
  const words = view.type === "number" ? "" : answerWords(view, reveal);
  // Without a fact or a day's line, the card is the answer in words alone, where it says it (ink, Повторение).
  if (!reveal.fact && !reveal.day && !(words && (inked || recall))) return null;
  const said = [
    words && (inked || recall) ? h("p", { class: "q-w" }, words) : null,
    reveal.day ? h("p", { class: "q-day" }, h("b", null, "На този ден. "), textWords(reveal.day)) : null,
    reveal.fact ? h("p", { class: "q-f" }, textWords(reveal.fact)) : null,
  ];
  if (inked)
    return h(
      "article",
      { class: "paper q-fact ink", "aria-label": "Знаеше ли?" },
      h(
        "p",
        { class: "label q-label" },
        `Знаеш го · ${name}`,
        // „+1“ on every card in ink, as the v7 mockup has it: one more fact the book knows (a game at a script's
        // pace, which writes nothing, looks the same to its player: play/fair.go).
        h("span", { class: "q-tab" }, "+1"),
      ),
      said,
    );
  return h(
    "article",
    { class: "q-fact pencil", "aria-label": "Знаеше ли?" },
    recall
      ? h("p", { class: "label q-label" }, "В молив · Повторение след седмица")
      : h(
          "p",
          { class: "label q-label" },
          `В молив · ${name}`,
          h("span", { class: "q-back" }, "Повторение след седмица"),
        ),
    said,
  );
}

/** A question of a run, asked and answered; `taken` hears where the run stands once its answer is in. A shared link's
 * question has its `dare` over it, and, answered, goes on to the link's result (`linked`) once the answer has shown a
 * moment, without the rest of the reveal (the crowd, the fact: the link's result says them). */
function question(
  s: State,
  q: Shown,
  next: () => void,
  reload: () => void,
  say: Say,
  taken: (now: State) => void,
  via: string,
  dareLine: Child = null,
  linked?: (res: Result) => void,
): Child {
  const recall = s.kind === "recall";
  onStage(runHeat(s, q.n));
  const problem = slot();
  let over = false; // the question's screen gone
  let leaving = false; // given up by leaving: its answer isn't shown here
  onCleanup(() => {
    over = true;
  });
  // The way on, once the answer shows: „Напред“, or Enter.
  let due: (() => void) | null = null;
  const shown: number[] = [];
  // „Напред“ kept in sight for a moment after the answer (below), let go of as the page goes.
  let unwatch = () => {};
  onCleanup(() => {
    for (const t of shown) clearTimeout(t);
    unwatch();
  });
  // A step of the answer's showing, `ms` after its first; with less motion, at once.
  const at: Stage = (ms, step) => {
    if (calm.peek()) step();
    else shown.push(window.setTimeout(step, ms));
  };
  const onward = h(
    "button",
    { class: "paper slab q-next", type: "button", hidden: true, onclick: () => moveOn() },
    "Напред",
  );
  const moveOn = () => {
    if (!due) return;
    const go = due;
    due = null;
    onward.setAttribute("aria-disabled", "true");
    go();
  };

  // The answer, as every game's goes (answering.ts): once, locked at the tap, the clock stopped there, and sent again by
  // itself while it doesn't get through, a moment in said under the answers. When the time is up, whatever has been
  // put in (or nothing) is the answer. What the player chose stays chosen a moment, however quick the line, before the
  // answer shows. Whether it was given within the question's time, by this screen's clock, goes with it, as it was at
  // the first send: the server takes one that was, should the line make it late, for a while (play/late.go); one that
  // reaches it later still shows as the answer that didn't come in time (lost), never as a time run out. The
  // time-up's own send is within it (a timer fires a moment after). Each send waits a little longer for its reply
  // than the one before: a slow line's still comes.
  let held = 0;
  let inTime: boolean | undefined;
  const ans = answering<Result>({
    view: q.view,
    leftMs: q.leftMs,
    post: (answer, n): Promise<Result> => {
      held ||= answer === null ? 1 : performance.now() + holdMs;
      inTime ??= ans.left.ms() > -1000;
      return api<Result>(
        "POST",
        `/api/runs/${s.id}/answer`,
        via ? { n: q.n, answer, inTime, via } : { n: q.n, answer, inTime },
        { timeout: Math.min(15_000, 5000 * 1.5 ** (n - 1)) },
      );
    },
    open: () => !over,
    sendNone: true,
    focus: true,
    say,
    // Out of step with the server (the run moved on elsewhere): where it stands now.
    handles: (err) => {
      if (err.code !== "out_of_step") return false;
      reload();
      return true;
    },
    taken: async (res, answer) => {
      if (leaving) return;
      taken(res.state);
      const wait = held - performance.now();
      if (wait > 0 && !calm.peek()) await new Promise((on) => at(wait, () => on(null)));
      // The answer the server has: another tab's, given first, if so. One given in time that the server has none of
      // (it came past the time the server takes it in) didn't reach it in time: it shows as such, with no answer.
      const has = res.taken === undefined ? (res.timedOut ? null : answer) : res.taken;
      reveal(res, has, answer !== null && has === null && inTime === true);
    },
  });
  const asked = ans.asked;
  ans.heading.classList.add("q-text");
  effect(() => {
    const p = ans.problem();
    problem.show(() => (!p ? null : p.sending ? sendingLine(p) : failure(p.err, p.retry ?? undefined, wayOut(p.err))));
  });

  const clock = runClock(q.leftMs, q.limitMs, ans.left, ans.locked);
  let progress = trail(s.trail, s.total, q.n, clock.fill, recall);
  const head = h(
    "header",
    { class: "question-head q-bar" },
    leaveLink(),
    progress,
    count(q.n, s.total, clock.late),
    clock.chip,
  );
  const verdict = h("div", { class: "q-verdict", hidden: true });

  // The answer shows in beats (DESIGN.md, Motion): the player's own answer judged, its sound and its pip; then the
  // right one (if it wasn't theirs), the verdict on the stage, the fact on its paper and the way on. An answer given in
  // time that didn't reach the server in time (`lost`) shows as none, and says so: the time didn't run out on the
  // player.
  const reveal = (res: Result, answer: Answer | null, lost = false) => {
    // Beside the answers (a laptop, a phone on its side), the columns stay where they stood as the answer came, before
    // anything in them changes: the verdict comes under the question, and nothing under the pointer moves (app.css,
    // `--q-top`).
    const grid = verdict.parentElement;
    if (grid && getComputedStyle(grid).display === "grid")
      grid.style.setProperty("--q-top", `${grid.getBoundingClientRect().top - head.getBoundingClientRect().bottom}px`);
    const kind = kindOf(res, answer);
    asked.reveal(res.reveal, answer, at, kind);
    const now = trail(res.state.trail, s.total, -1, null, recall);
    now.children[q.n]?.classList.add("fresh");
    progress.replaceWith(now);
    progress = now;
    playAnswer(kind);
    const right = kind === "right" || kind === "exact";
    const word = lost ? "Не стигна" : verdictWord(kind, q.view.type, recall);
    if (linked) {
      say(spokenVerdict(kind, q.view, res.reveal));
      at(beats.fact + linkPause, () => linked(res));
      return;
    }
    at(beats.right, () => {
      const known = lost
        ? lostLine
        : recall
          ? right
            ? "Вече е с мастило"
            : "Остава в молив още седмица"
          : knownLine(res.reveal.crowd, right);
      const credit = res.reveal.credits?.length ? creditsWords(res.reveal.credits) : null;
      append(verdict, [
        h(
          "div",
          { class: "q-said" },
          h("p", { class: "q-word" }, word),
          known ? h("p", { class: "q-known" }, known) : null,
        ),
        factCard(s, q.chapter, q.view, res.reveal, { right, ink: res.ink, pencil: res.pencil }),
        numberPlot(q.view, res.reveal, answer, kind),
        res.reveal.credit ? pictureCredit(res.reveal.credit) : null,
        credit ? h("p", { class: "credit" }, credit) : null,
      ]);
      verdict.hidden = false;
      // The day's ten played with facts in pencil back today: its last way on is Повторение, straight away (the cover
      // said they come back after the ten); else the day's own result.
      const back = res.state.done && s.kind === "day" ? (res.recall ?? 0) : 0;
      onward.textContent = back
        ? `Повторение: ${back} ${back === 1 ? "факт" : "факта"}`
        : res.state.done
          ? "Виж деня си"
          : "Напред";
      onward.hidden = false;
      page.classList.add("revealed");
      // Answered, a question cut to fit its rows is whole again (answering.ts, clamp).
      ans.heading.dispatchEvent(new Event("refit"));
      say(right ? word : `${lost ? lostLine : `${word}.`} ${spokenAnswer(q.view, res.reveal)}`.trim());
      // A run's result sounds its own end as it lands (results.ts).
      due = back ? () => open("/recall") : res.state.done ? reload : next;
      // Where answering took the focus away with it (a pad, a list, a deck gone for their answer), it goes to the way
      // on; on an answer chosen, it stays there.
      const focus = document.activeElement;
      if (!focus || focus === document.body || !focus.isConnected || (focus as HTMLElement).offsetParent === null)
        onward.focus({ preventScroll: true });
      // „Напред“ and the answers in sight, the player never scrolling to find the way on or which answer was right: the
      // page moves up as far as „Напред“ needs (under the verdict on a phone, the verdict may go up past the screen's
      // top for it), else the verdict in sight if the page was scrolled past it. A laptop has room: nothing moves. What
      // comes in after (the fact's lines, a chart) moves it again, for a moment, until the player scrolls themselves.
      const behavior = calm.peek() ? "auto" : "smooth";
      const pad = Number.parseFloat(getComputedStyle(page).paddingBottom) || 0;
      const inSight = (first: boolean) => {
        const need = onward.getBoundingClientRect().bottom + pad - innerHeight;
        const said = verdict.getBoundingClientRect().top;
        if (need > 0.5) scrollBy({ top: need, behavior });
        else if (first && said < 0) scrollBy({ top: Math.max(said, need), behavior });
      };
      inSight(true);
      // Looked at again each frame the page is still (not on its way there), as the rows settle and the fact comes in.
      let last = -1;
      let frame = 0;
      const look = () => {
        if (scrollY === last) inSight(false);
        last = scrollY;
        frame = requestAnimationFrame(look);
      };
      frame = requestAnimationFrame(look);
      const stop = () => {
        cancelAnimationFrame(frame);
        for (const e of ["wheel", "touchstart", "keydown"]) removeEventListener(e, stop);
      };
      for (const e of ["wheel", "touchstart", "keydown"]) addEventListener(e, stop, { passive: true, once: true });
      unwatch = stop;
      shown.push(window.setTimeout(stop, beats.fact + 1500));
    });
  };

  // More of the question shows as its time runs (the next clue): the server sends it when it's due, not before.
  let more = 0;
  const lookAgain = (ms: number) => {
    more = window.setTimeout(async () => {
      if (ans.locked.peek()) return;
      try {
        const now = await api<State>("GET", `/api/runs/${s.id}`);
        if (ans.locked.peek() || now.question?.n !== q.n) return;
        asked.update?.(now.question.view);
        if (now.question.moreMs) lookAgain(now.question.moreMs);
      } catch {
        lookAgain(1000); // a bad moment on the line: once more, soon
      }
    }, ms);
  };
  if (q.moreMs) lookAgain(q.moreMs);
  onCleanup(() => clearTimeout(more));

  // Leaving while the question's time runs would cost it, as the time runs on the server: a way out (the ×, back,
  // a place in the header) asks first. Leaving gives the question up, so the run waits between two questions, where
  // the player comes back to it („Продължи“). Once the answer is in, leaving costs nothing and asks nothing.
  const leaveAsk = guardLeaving(
    "Ако излезеш сега, въпросът остава без отговор.",
    // A run that can't go on (its day over: wayOut) costs nothing to leave: its way out just goes.
    () => {
      const p = ans.problem();
      return !ans.locked() && !(p && wayOut(p.err));
    },
    async (on) => {
      leaving = true;
      // Given up (unless an answer is on its way or in): its time runs out on the server all the same if this
      // doesn't get through.
      const res = await ans.send(null);
      if (res && !res.state.done) keepGivenUp(s.id, q, res.reveal);
      on();
    },
  );

  // Enter, once the answer shows, goes on at once (keys 1–4 answer: questions.ts).
  listen(document, "keydown", (e: KeyboardEvent) => {
    const own = (e.target as Element).closest?.("button:enabled:not([aria-disabled='true']), a, input");
    if (e.key !== "Enter" || !due || e.repeat || own) return;
    e.preventDefault();
    moveOn();
  });

  // The head across the top; under it, on a phone a column the screen's height (the question at the top, what
  // answers it at the foot, under the thumb), on a laptop two columns, the question and its verdict on the left, the
  // answers and the way on on the right (app.css, .qrun).
  const page = h(
    "article",
    { class: `question qrun ch-${q.chapter}` },
    head,
    h(
      "div",
      { class: "q-grid" },
      h(
        "div",
        { class: "q-head" },
        // A shared link's dare heads its question.
        dareLine,
        category(s, q.chapter, q.onThisDay),
        q.view.type === "truefalse" ? h("p", { class: "q-kind" }, "Вярно или не?") : null,
        recall && q.pencilled ? h("p", { class: "q-pen" }, `В молив от ${dateWords(q.pencilled)}`) : null,
        // It takes the focus as it opens, so a screen reader reads it first (no ring for it: app.css).
        ans.heading,
        picture(q.view, true),
      ),
      verdict,
      h("div", { class: "a-col" }, h("div", { class: "answering" }, asked.node, problem), onward),
    ),
    leaveAsk,
  );
  return page;
}

/** How long a shared link's question shows its answer marked before the link's result takes its place. */
const linkPause = 900;

/** The dare over a shared link's question, the first of the day: „Мария го знаеше. Само 41 % го знаят. А ти?“ */
function dare(l: LinkDare): Child {
  return h(
    "p",
    { class: "dare" },
    l.name ? avatar(l.face, { size: "s", name: l.name }) : null,
    h("span", null, h("b", null, sharer(l)), dareWords(l)),
  );
}

/** The link's result, on the stage once its question is answered (`res`; `q` as it was shown): the line big; its
 * answer and fact as the book has them now, as the server says (linkFact: in ink, in pencil, or neither); how whoever
 * shared it did, and what's left (`rest`, the questions that count after this one); and the way on (`go`), with
 * „Без регистрация.“ under it for a guest. */
function linkResult(l: LinkDare, q: Shown, res: Result, rest: number, guest: boolean, go: () => void): Child {
  onStage("h3");
  const hit = res.right;
  const word = answerWords(q.view, res.reveal);
  const said = [res.reveal.day, res.reveal.fact].filter(Boolean).join(" ");
  const button = h("button", { class: "btn primary big link-go", type: "button", onclick: go }, goWords(l, rest));
  requestAnimationFrame(() => {
    if (button.isConnected) button.focus({ preventScroll: true });
  });
  // Under the frame, as a guest's cover has it: the mark and „Влез“ (cover), for as long as it shows.
  if (guest) {
    cover.set(true);
    onCleanup(() => cover.set(false));
  }
  return h(
    "section",
    { class: `screen link-result ch-${q.chapter}`, role: "status" },
    l.day ? dayMasthead(l.day, l.national) : null,
    h("h1", { class: "big-line" }, bigLine(l, hit)),
    word || said
      ? h(
          "article",
          { class: `link-fact ${linkFact(res)}` },
          h("p", { class: "label" }, hit ? `Знаеш го · ${chapterName(q.chapter)}` : "Запомни го"),
          word ? h("p", { class: "link-word" }, word) : null,
          said ? h("p", { class: "link-said" }, said) : null,
        )
      : null,
    h("p", { class: "names" }, h("b", null, sharer(l)), scoreWords(l, hit, rest)),
    button,
    guest ? h("p", { class: "names quiet" }, "Без регистрация.") : null,
  );
}

/** How long what the player chose stays chosen before the answer shows, however quick the line. */
const holdMs = 280;

/** Under „Не стигна“: an answer given in time that reached the server past the time it takes one in. */
const lostLine = "Отговорът ти не стигна до нас навреме.";

/** Under the answers while the answer is being sent again by itself (answering.ts), what's wrong, as it is: no line,
 * the server's trouble (never the player's line for that), or, past the time the server takes it in, that it didn't
 * reach the server in time (it's still sent, for what became of it). */
function sendingLine(p: Problem): Child {
  const words = !p.inTime
    ? lostLine
    : p.err.status >= 500
      ? "При нас има прекъсване. Пращаме отговора ти пак…"
      : "Няма връзка със сървъра. Пращаме отговора ти пак…";
  return h("div", { class: "stack failure" }, h("p", { role: "alert" }, words));
}

function kindOf(r: Result, given: Answer | null): VerdictKind {
  if (r.timedOut || given === null) return "time";
  if (r.exact) return "exact";
  if (r.right) return "right";
  return r.score > 0 ? "partial" : "wrong";
}
