// Playing a run: a question, its answer, and on by itself to the next, to the end. The server keeps the clock and
// the score; this shows them. What's behind each answer („Знаеше ли?“) and a word about a question wait for the
// end, so that the game flows.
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
import { beforeLeaving, hold, release } from "../lib/router.ts";
import { play, playAnswer, playCount } from "../lib/sound.ts";
import { issueOf } from "../lib/words.ts";
import { cover, playingWhile } from "../state.ts";
import {
  avatar,
  chapterName,
  chip,
  dayMasthead,
  fact,
  failure,
  filed,
  glyph,
  leaf,
  pictureCredit,
  type VerdictKind,
  verdict,
  verdictSays,
} from "../ui.ts";
import { answering, countdown, liveRegion, type Say, spokenVerdict } from "./answering.ts";
import { bigLine, dareWords, goWords, type LinkDare, linkFact, scoreWords, sharer } from "./link.ts";
import {
  answered,
  answerWords,
  beats,
  creditsWords,
  crowdLine,
  picture,
  picturesIn,
  type Stage,
  wholeWords,
} from "./questions.ts";
import type { Answer, Mark, Result, Reveal, Shown, State, View } from "./types.ts";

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
  if (left && !initial.done && !initial.question) screen.show(() => givenUp(left, initial.total, () => at(initial)));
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
function runHeat(s: State, n: number): Heat {
  return s.kind === "recall" ? "pen" : heatOf(n, s.total);
}

/** A question given up by leaving, as the run comes back: what it asked, its answer marked, the fact behind it, and
 * the way on. No points: it's what was missed. */
function givenUp(g: GivenUp, total: number, on: () => void): Child {
  onStage(heatOf(g.n, total));
  const go = h("button", { class: "btn primary big", type: "button", onclick: on }, "Напред");
  requestAnimationFrame(() => {
    if (go.isConnected) go.focus({ preventScroll: true });
  });
  return h(
    "article",
    { class: "question given-up" },
    h("p", { class: "kicker" }, `Въпрос ${g.n + 1} от ${total} · ${chapterName(g.chapter)}`),
    h("p", { class: "muted" }, "Излезе, без да отговориш. Ето верния отговор."),
    h("h1", { class: "ask" }, wholeWords(g.view.text, true)),
    picture(g.view),
    answered(g.view, g.reveal, null),
    fact(g.reveal.fact, g.reveal.day),
    go,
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
  if (leftMs <= 0) return `Следва въпрос ${at + 1} от ${total}.`;
  const left = countdown(leftMs);
  return () => {
    const s = left();
    if (s <= 0) return `Времето на въпрос ${at + 1} изтече.`;
    return `Времето на въпрос ${at + 1} тече: ${s === 1 ? "остава" : "остават"} ${s} с.`;
  };
}

/** The seconds before a start, big, in a ring that runs out with them (in CSS, over the same time, like a question's
 * time bar): before a run. `ms` is the time to the start, `left` the whole seconds
 * still to go. */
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

/** A run that couldn't take its next step: in its own frame (the head with its arrow out, the pips), what went wrong
 * and „Опитай пак“, tried again by itself as the line comes back. */
function stuckAt(s: State, err: unknown, retry: () => void): Child {
  onStage(runHeat(s, s.at));
  return h(
    "article",
    { class: "question run-question" },
    h("div", { class: "question-top" }, questionHead(s.at, s.total, ""), trail(s.trail, s.total, s.at)),
    failure(err, retry, wayOut(err)),
  );
}

/** Where a run that can't go on leads: a day's run past its day (play.ErrDayOver), to Днес and today's questions;
 * otherwise nowhere but the run's own arrow out. */
function wayOut(err: unknown): [href: string, label: string] | null {
  return (err as ApiError).code === "day_over" ? ["/", "Към Днес"] : null;
}

/** A run's progress: a pip for each question, marked by how it went (and the one being asked, if any, in its chapter's
 * colour: `tone`, or the run's where it's in one). */
export function trail(marks: Mark[], total: number, now = -1, tone = ""): HTMLElement {
  const words: Record<string, string> = { right: "вярно", partial: "близо", wrong: "грешно", void: "не се брои" };
  return h(
    "ol",
    { class: tone ? `trail ch-${tone}` : "trail", "aria-label": `${marks.length} от ${total} въпроса` },
    Array.from({ length: total }, (_, i) => {
      const m = marks[i];
      const how = !m ? (i === now ? "now" : "") : m.void ? "void" : m.right ? "right" : m.close ? "partial" : "wrong";
      return h("li", { class: how || undefined, title: how && how !== "now" ? `${i + 1}: ${words[how]}` : null });
    }),
  );
}

/** While leaving would cost the player something (`costs`: a question with its time running),
 * every way out (a link, back, the game's arrow) first asks, in a sheet over the game at the screen's foot: what it
 * costs (`text`), „Остани“ (gold: playing on is the one right answer) and „Излез“, which does `leave` (given the way
 * on) and goes. Esc stays too. The clock runs on meanwhile, in sight above the sheet. */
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
  // Esc asks too, as the game's arrow out does (a way out a keyboard has), and closes the asking again.
  listen(document, "keydown", (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.repeat || e.defaultPrevented) return; // held down: once, not open-shut-open
    if (asking()) keep();
    else if (now()) layer.parentElement?.querySelector<HTMLElement>(".game-leave")?.click();
  });
  return layer;
}

/** The top of a question: the way out, what's played (the day's issue, or the chapter: `aside`), and which one of how
 * many. A game has the whole screen, the header with it, so the way out is here: a cross to Днес, where the game is
 * played from (on Днес itself too: it opens afresh, the day waiting there). The way back (router.ts): back in the
 * history where Днес is the page before. */
export function questionHead(n: number, total: number, aside: string): Child {
  return h(
    "header",
    { class: "question-head" },
    h(
      "a",
      { class: "game-leave", href: "/", "data-back": true, "aria-label": "Към Днес", title: "Към Днес" },
      h("span", { class: "i i-close", "aria-hidden": "true" }),
    ),
    h("div", { class: "head-side" }, h("p", { class: "kicker" }, aside)),
    // „4/10“ to the eye, „4 от 10“ read aloud and in the page's words.
    h(
      "p",
      { class: "count" },
      h("b", { class: "count-n" }, String(n + 1)),
      h("span", { class: "count-of" }, h("span", { class: "num-word" }, " от "), String(total)),
    ),
  );
}

/** The time left: a bar that runs out with the seconds beside it, muted, then gold for the last ten seconds and red
 * for the last five, grey once answered. The clock is silent until the last ten seconds: then a soft tick a second,
 * and for the last five a beep a second, a step higher each (a question of ten seconds or less sounds and turns red
 * only for those five; the floors are 20 s to a minute: play/play.go, Limit). */
export function timer(leftMs: number, limitMs: number, left: () => number, locked: Signal<boolean>): Child {
  const bar = h("div", { class: "time-bar" });
  bar.style.transform = `scaleX(${leftMs / limitMs})`;
  // The bar runs from where the time is when it first can (a busy first frame starts it late, not behind), to the end.
  const end = performance.now() + leftMs;
  let run: Animation | undefined;
  requestAnimationFrame(() => {
    const rest = Math.max(0, end - performance.now());
    if (locked.peek() || !bar.animate) return;
    run = bar.animate([{ transform: `scaleX(${rest / limitMs})` }, { transform: "scaleX(0)" }], {
      duration: rest,
      easing: "linear",
      fill: "forwards",
    });
  });
  effect(() => {
    const n = left();
    if (n <= 0 || n > 10 || locked.peek() || !tickOn.peek()) return;
    if (n <= 5) play("hurry", 5 - n);
    else if (limitMs > 10_000) play("tick");
  });
  // Once answered, the bar stops where it is. Paused (and filling forwards), the animation stays on the document's
  // timeline, and with it the bar and the whole question around it: cancelled as the question goes, or every question
  // of the run would stay in memory to its end.
  const freeze = () => run?.pause();
  onCleanup(() => run?.cancel());
  return h(
    "div",
    // Quiet while there's time, as the clock's sound is; gold from the last ten seconds, red for the last five.
    {
      class: () => {
        const n = left();
        if (locked()) return "timer stopped";
        if (n <= 5) return "timer low";
        return n <= 10 && limitMs > 10_000 ? "timer soon" : "timer";
      },
    },
    h("div", { class: "track" }, bar),
    h(
      "span",
      { class: "secs", role: "timer", "aria-label": () => `${left()} ${left() === 1 ? "секунда" : "секунди"}` },
      () => String(left()),
      h("small", null, " с"),
    ),
    () => {
      if (locked()) freeze();
      return null;
    },
  );
}

/** How long an answer shows before the game moves on: longer where there's more to read. */
export function pauseFor(view: View): number {
  return view.type === "choice" || view.type === "truefalse" ? 3000 : 4500;
}

/** How long a fact takes to read, unhurried (none for no fact): a little to start, more for each letter, at most nine
 * seconds — whoever reads faster moves on with a tap. */
export function readingTime(text?: string): number {
  return text ? Math.min(9000, 1200 + 45 * text.length) : 0;
}

/** The game moving on by itself: a line that fills while the answer shows. */
export function upNext(ms: number, label: string): Child {
  const fill = h("i", { class: "up-next-fill" });
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      fill.style.transition = `transform ${ms}ms linear`;
      fill.style.transform = "scaleX(1)";
    }),
  );
  return h(
    "div",
    { class: "up-next", role: "status" },
    h("span", { class: "up-next-label" }, label),
    h("span", { class: "track" }, fill),
  );
}

/** The game held from moving on by itself (a touch of the answer's panel): its line stops where it is, and says the
 * way on instead. */
function stayOn(panel: HTMLElement): void {
  const line = panel.querySelector<HTMLElement>(".up-next");
  const fill = line?.querySelector<HTMLElement>(".up-next-fill");
  if (!line || !fill) return;
  const now = getComputedStyle(fill).transform;
  fill.style.transition = "none";
  fill.style.transform = now === "none" ? "" : now;
  line.classList.add("held");
  const label = line.querySelector(".up-next-label");
  if (label) label.textContent = "Продължаваш с „Напред“.";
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
  onStage(runHeat(s, q.n));
  const problem = slot();
  const after = h("div", { class: "after", hidden: true });
  let progress = trail(s.trail, s.total, q.n);
  let over = false; // the question's screen gone
  let leaving = false; // given up by leaving: its answer isn't shown here
  onCleanup(() => {
    over = true;
  });
  // Moving on, once the answer has shown for a while: never into a question nobody's looking at (a tab in the
  // background), as its time would run unseen.
  let due: (() => void) | null = null;
  let advance = 0;
  const shown: number[] = [];
  const moveOn = () => {
    if (!due || document.hidden) return;
    const go = due;
    due = null;
    // On its way at once, however slow the line: the answer's panel clears, „Напред“ pressed, while the next question
    // comes (it isn't asked for sooner: its time would start).
    after.classList.add("going");
    after.querySelector(".up-next-go")?.setAttribute("aria-disabled", "true");
    go();
  };
  // On by itself, unless the player has taken hold of the answer (a touch, a scroll of its panel): then it waits for
  // „Напред“.
  let waits = false;
  const onItsOwn = () => {
    if (!waits) moveOn();
  };
  document.addEventListener("visibilitychange", onItsOwn);
  onCleanup(() => {
    clearTimeout(advance);
    for (const t of shown) clearTimeout(t);
    document.removeEventListener("visibilitychange", onItsOwn);
  });

  // A step of the answer's showing, `ms` after its first; with less motion, at once.
  const at: Stage = (ms, step) => {
    if (calm.peek()) step();
    else shown.push(window.setTimeout(step, ms));
  };

  // The answer, as every game's goes (answering.ts): once, locked at the tap, sent again quietly a few times while it
  // doesn't get through (the clock running on in sight: it stops once the answer is taken, as the server takes the
  // time it came in), and only then said under the question, with „Опитай пак“ (tried again by itself as the line
  // comes back). When the time is up, whatever has been put in (or nothing) is the answer. What the player chose stays
  // chosen a moment, however quick the line, before the answer shows. Whether it was given within the question's
  // time, by this screen's clock, goes with it, as it was at the first send: the server takes one that was, should
  // the line make it late (play/late.go). The time-up's own send is within it (a timer fires a moment after).
  let held = 0;
  let inTime: boolean | undefined;
  const ans = answering<Result>({
    view: q.view,
    leftMs: q.leftMs,
    post: (answer): Promise<Result> => {
      held ||= answer === null ? 1 : performance.now() + holdMs;
      inTime ??= ans.left.ms() > -1000;
      return api<Result>(
        "POST",
        `/api/runs/${s.id}/answer`,
        via ? { n: q.n, answer, inTime, via } : { n: q.n, answer, inTime },
      );
    },
    open: () => !over,
    tries: 3,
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
      // The answer the server has: another tab's, given first, if so.
      reveal(res, res.taken === undefined ? answer : res.taken);
    },
  });
  const asked = ans.asked;
  effect(() => {
    const p = ans.problem();
    problem.show(() => (p ? failure(p.err, p.retry ?? undefined, wayOut(p.err)) : null));
  });

  // The answer shows in beats (DESIGN.md, Motion): the player's own answer judged, its sound and its pip; the right
  // one (if it wasn't theirs) and the verdict docked at the screen's foot;
  // how everyone else answered; the fact, and the way on. With less motion, all at once.
  const reveal = (res: Result, answer: Answer | null) => {
    // The question's own steps on the right answer's beat (the right one marked) are taken with the panel's, in the
    // same frame, so that the answer comes into place in one movement (settle).
    const marks: (() => void)[] = [];
    const kind = kindOf(res, answer);
    asked.reveal(
      res.reveal,
      answer,
      (ms, step) => {
        if (ms === beats.right && !calm.peek()) marks.push(step);
        else at(ms, step);
      },
      kind,
    );
    const now = trail(res.state.trail, s.total);
    now.children[q.n]?.classList.add("fresh");
    progress.replaceWith(now);
    progress = now;
    playAnswer(kind);
    if (linked) {
      at(beats.right, () => {
        for (const step of marks) step();
      });
      say(spokenVerdict(kind, q.view, res.reveal));
      at(beats.fact + linkPause, () => linked(res));
      return;
    }
    // The fact behind the answer (and on its date, what happened that day), at the moment the player most wants it:
    // time to read it, or a tap to move on. The verdict comes with all that follows it in place, still hidden, so
    // the panel opens once at its height and the answers settle once above it.
    const said = [res.reveal.day, res.reveal.fact].filter(Boolean).join(" ");
    const pause = pauseFor(q.view) + readingTime(said);
    // From the verdict on, the time it stays: the beats to the fact, then the pause.
    const lasts = pause + beats.fact - beats.right;
    let crowd: Child = null;
    let rest: Child[] = [];
    at(beats.right, () => {
      for (const step of marks) step();
      crowd = waiting(crowdLine(q.view.type, res.reveal.crowd, res.right));
      rest = [
        // Ink, said where it was written, as the server says it was (in the issue, met there first, or recalled); a
        // fact the book has in pencil after it, of the issue or a recall, that it comes back (play/recall.go).
        res.ink && res.reveal.fact ? filed(q.chapter) : null,
        res.pencil && res.reveal.fact ? pencilled(s.kind === "recall") : null,
        inkable(
          fact(res.reveal.fact, res.reveal.day),
          (s.kind === "day" || s.kind === "recall") && !!res.reveal.fact,
          !!res.ink,
        ),
        res.reveal.credit ? pictureCredit(res.reveal.credit) : null,
        res.reveal.credits?.length ? h("p", { class: "credit" }, creditsWords(res.reveal.credits)) : null,
        upNext(lasts, res.state.done ? "Резултатът идва след малко…" : `Въпрос ${q.n + 2} идва след малко…`),
        // „Напред“ on a foot of its own, opaque to the panel's edge: what scrolls in the panel never shows under it.
        h(
          "div",
          { class: "after-foot" },
          h(
            "button",
            {
              class: "btn up-next-go",
              type: "button",
              onclick: () => {
                clearTimeout(advance);
                moveOn();
              },
            },
            res.state.done ? "Към резултата" : "Напред",
          ),
        ),
      ].map(waiting);
      // The verdict is said once, in plain words, through the run's live region (not its own, made already full, nor
      // anything counting up from nothing).
      const told = verdict(kind, verdictSays(kind, q.view.type));
      if (told instanceof HTMLElement) told.removeAttribute("role");
      append(after, [told, crowd, rightSaid(q.view, res.reveal, kind), ...rest]);
      settle(page, head, after, asked.node, at, () => {
        after.hidden = false;
        page.classList.add("answered");
        // Answered, a question cut to fit its rows is whole again (answering.ts, clamp).
        ans.heading.dispatchEvent(new Event("refit"));
      });
      say(spokenVerdict(kind, q.view, res.reveal));
      advance = window.setTimeout(onItsOwn, lasts);
      // The first touch or scroll of the panel (but „Напред“'s own) holds it: the line stops, and says the way on.
      const holdIt = (e: Event) => {
        if ((e.target as Element | null)?.closest?.(".up-next-go")) return;
        for (const type of ["pointerdown", "wheel"]) after.removeEventListener(type, holdIt);
        waits = true;
        clearTimeout(advance);
        stayOn(after);
      };
      for (const type of ["pointerdown", "wheel"]) after.addEventListener(type, holdIt, { passive: true });
    });
    at(beats.crowd, () => shows(crowd));
    at(beats.fact, () => {
      for (const part of rest) shows(part);
      // Written in ink: the fact, come in the book's grey, darkens to ink once, as it shows (app.css, .inking).
      for (const part of rest)
        if (part instanceof HTMLElement && part.classList.contains("ink")) part.classList.add("inking");
      // Where answering took the focus away with it (a pad, a list, a deck gone for their answer), it goes to the way
      // on; on an answer chosen, it stays there.
      const focus = document.activeElement;
      if (!focus || focus === document.body || !focus.isConnected || (focus as HTMLElement).offsetParent === null)
        after.querySelector<HTMLElement>(".up-next-go")?.focus({ preventScroll: true });
      // A run's result sounds its own end as it lands (results.ts).
      due = res.state.done ? reload : next;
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

  // Leaving while the question's time runs would cost it, as the time runs on the server: a way out (the arrow, back,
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
    clearTimeout(advance);
    moveOn();
  });

  // On a phone the question is a column the screen's height: the head, the pips and the clock at the top, the
  // question on its chapter's sheet under them, and what answers it at the foot, under the thumb (app.css).
  const chapterWords = q.onThisDay ? `${chapterName(q.chapter)} · На този ден` : chapterName(q.chapter);
  const head = stays(
    questionHead(
      q.n,
      s.total,
      s.kind === "day" && s.day ? `Брой ${issueOf(s.day)}` : chapterName(s.chapter ?? q.chapter),
    ),
    progress,
    timer(q.leftMs, q.limitMs, ans.left, ans.stopped),
  );
  const page = h(
    "article",
    { class: `question run-question ch-${q.chapter}` },
    head.node,
    leaf(
      q.chapter,
      [
        // A shared link's dare heads its question, on its sheet (so wherever the sheet goes: beside the answers on
        // a laptop).
        dareLine,
        h(
          "div",
          { class: "q-tags" },
          chip(q.chapter, h("span", { class: "chip-name" }, chapterWords)),
          // The day ends on its hard number: said on its sheet.
          s.kind === "day" && q.n === s.total - 1 && q.view.type === "number"
            ? h("span", { class: "hard-tag" }, "Най-трудният: число")
            : null,
        ),
        glyph(q.chapter, 32, "q-mini"),
        // It takes the focus as it opens, so a screen reader reads it first (no ring for it: app.css, h1).
        ans.heading,
      ],
      "q-leaf",
    ),
    picture(q.view, true),
    h("div", { class: "answering" }, asked.node, problem),
    after,
    leaveAsk,
  );
  // The head's height as it is (smaller once stuck): what stays under it does so whole (app.css: a number's typed
  // field with large text, the sheet beside the answer on a laptop).
  const headSized = new ResizeObserver(() => page.style.setProperty("--head", `${head.node.offsetHeight}px`));
  headSized.observe(head.node);
  onCleanup(() => headSized.disconnect());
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

/** Where an element is laid out in the page (from its top), whatever it's drawn at while it moves (a transform). */
function laidTop(el: HTMLElement): number {
  let y = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) y += e.offsetTop;
  return y;
}

/** A choice missed (or let run out): the right answer in words in the panel, „Вярно е: Съединението.“, besides its
 * row outlined above (a number says „Отговорът: …“ on its scale; an order, pairs or groups, in their rows). */
function rightSaid(view: View, reveal: Reveal, kind: VerdictKind): Child {
  if (kind !== "wrong" && kind !== "time") return null;
  if (view.type !== "choice" && view.type !== "clues") return null;
  // A choice of pictures names each under it; a question that names its answer has said it.
  if (view.type === "choice" && view.pictures?.length) return null;
  const name = answerWords(view, reveal);
  return name && !names(view.text, name) ? h("p", { class: "right-said" }, "Вярно е: ", h("b", null, name), ".") : null;
}

/** Whether a question's words name an answer, a whole word or words of it („Кое е знамето на Литва?“: „Литва“). */
function names(text: string, answer: string): boolean {
  const word = answer.replaceAll("\u00ad", "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, "iu").test(text.replaceAll("\u00ad", ""));
}

/** A fact in pencil after the answer (Result.pencil): it comes back a week after this meeting (play.RecallAfter),
 * after the day's ten, a few a day, the longest waiting first; so a week, never a date it might miss. */
function pencilled(again: boolean): Child {
  return h("p", { class: "filed pencilled" }, `${again ? "Остава в молив" : "В молив"} · ще се върне след седмица`);
}

/** A fact of the day's issue as the book has it: in grey where the answer wrote nothing (a miss, a fact met before),
 * and where it wrote it in ink, marked to darken to ink as it shows (`inking`). Other games' facts are as they are. */

function inkable(part: Child, day: boolean, ink: boolean): Child {
  if (day && part instanceof HTMLElement) part.classList.add(ink ? "ink" : "grey");
  return part;
}

/** How long what the player chose stays chosen before the answer shows, however quick the line. */
const holdMs = 280;

/** A part of the answer's panel, in its place but not shown yet; and shown. */
function waiting<T extends Child>(part: T): T {
  if (part instanceof HTMLElement) part.classList.add("unseen");
  return part;
}

function shows(part: Child): void {
  if (part instanceof HTMLElement) part.classList.remove("unseen");
}

/** How the answer comes into place: the panel's and the page's one movement (DESIGN.md, Motion). */
const settling = { duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

/** Brings the answer into place, its panel shown by `show`, in one movement. The panel comes under the answers (on a
 * phone at the screen's foot, edge to edge; on a laptop beside the question, under what answered it: app.css), and
 * the page moves once, as little as it can: on a laptop just enough to show the panel whole, short of the right answer
 * going under the head; elsewhere just enough to show the verdict over „Напред“ (which stays at the screen's foot
 * while the panel goes on under it; under an order's rows, the fact's first line too), and the fact's first two lines
 * where that leaves the player's row and the right one (an order's rows: their top) clear of the head. Moved, the head's foot falls between two
 * parts, never across one. Where everything ends is worked out first, the page already in its last state and the
 * head at the size it will have there (it stays so meanwhile: a head that changed size as the page moved made it
 * jump), and the page goes there at once; then what moved glides from where it was (a head made smaller, its parts
 * too, from their size then), the panel rising with it. The right answer brought up from out of sight pops once it's
 * there. With less motion, it's all simply there. */
function settle(page: HTMLElement, head: Head, after: HTMLElement, answers: Child, at: Stage, show: () => void): void {
  const parts = [...page.children].filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && el !== head.node && el !== after && getComputedStyle(el).display !== "none",
  );
  const first = parts.map((el) => el.getBoundingClientRect().top);
  // The head's own parts, where they are: stuck, it's smaller, and they go there in the same movement.
  const headParts = [...head.node.querySelectorAll<HTMLElement>(".game-leave, .count, .trail")];
  const headWas = headParts.map((el) => el.getBoundingClientRect());
  const was = scrollY;
  const right = answers instanceof Element ? answers.querySelector("button.option.right") : null;
  // The player's own wrong answer stays in sight with the right one.
  const mine = answers instanceof Element ? answers.querySelector("button.option.wrong") : null;
  const key = right ?? (answers instanceof Element ? answers : after);
  const keyWas = key.getBoundingClientRect().top;
  // The question's sheet, which on a phone shrinks to the question alone: its height as it was.
  const leafEl = page.querySelector<HTMLElement>(":scope > .q-leaf");
  const leafWas = leafEl?.getBoundingClientRect().height ?? 0;
  // What has to stay in sight: the right answer, and the player's own beside it.
  const keyBox = () => {
    const a = key.getBoundingClientRect();
    const b = mine?.getBoundingClientRect();
    return b ? { top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) } : a;
  };
  show();
  // Beside the question: in the right page of a laptop's spread, past the sheet's edge.
  const sheet = page.querySelector(":scope > .q-leaf")?.getBoundingClientRect();
  const beside = !!sheet && after.getBoundingClientRect().left >= sheet.right;
  // Where the panel's parts are on the screen as laid out, not as drawn coming in (app.css: .after > *, enter).
  const onScreen = (el: HTMLElement) => laidTop(el) - scrollY;
  const verdict = after.firstElementChild instanceof HTMLElement ? after.firstElementChild : after;
  // The verdict, or the fact's first `lines` past it.
  const fact = after.querySelector<HTMLElement>(".fact p:last-child");
  const told = (lines: number) =>
    fact && lines
      ? onScreen(fact) + lines * (Number.parseFloat(getComputedStyle(fact).lineHeight) || 24)
      : onScreen(verdict) + verdict.offsetHeight;
  // „Напред“'s foot, with its fade, where it stays at the screen's foot (on a phone on its side it's on the verdict's
  // row: app.css).
  const foot = after.querySelector<HTMLElement>(".after-foot");
  const footing = foot && getComputedStyle(foot).position === "sticky" ? foot.offsetHeight : 0;
  // Whether the fact's first line fits over „Напред“ with the verdict (by says); large text (app.css, `tight`).
  let fits = true;
  const large = () => document.documentElement.classList.contains("tight");
  // How far the page moves down (or up) for it, the head's foot where it'll be.
  const by = (headFoot: number) => {
    const clear = (top: number) => top - headFoot - 12;
    const box = keyBox();
    if (beside) {
      const over = onScreen(after) + after.offsetHeight - (innerHeight - 16);
      const up = clear(box.top);
      return over > 0 ? Math.max(0, right ? Math.min(over, up) : over) : Math.min(0, Math.max(up, over));
    }
    const over = (y: number) => y + footing + 8 - innerHeight;
    let must = over(told(0));
    // Over an order's rows (all of them the answer), and with large text (the rows can't all show with the panel),
    // the fact's first line too, ahead of the rows: whole over „Напред“, or, where the verdict leaves it no room, the
    // fact whole under it, a scroll away.
    if (fact?.parentElement && (!right || large())) {
      fits = over(told(1)) <= clear(onScreen(verdict));
      must = fits ? over(told(1)) : Math.min(clear(onScreen(verdict)), over(onScreen(fact.parentElement) - 8));
      if (!fits) return Math.max(over(told(0)), must);
    }
    return Math.max(must, Math.min(Math.max(0, over(told(2))), clear(box.top)));
  };
  const most = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  const to = (d: number) => Math.round(Math.min(Math.max(was + d, 0), most));
  head.hold(true);
  // The head's foot where it is, while it isn't stuck (it moves with the page); if the page moves past it, it's
  // stuck, and smaller, and its foot is the bottom of what's left of it at the screen's top.
  let y = to(by(head.node.getBoundingClientRect().bottom));
  if (head.stuckAt(y - was)) {
    head.stick(true);
    y = to(by(head.node.offsetHeight - 1));
  }
  head.stick(head.stuckAt(y - was));
  if (y !== was) scrollTo({ top: y, behavior: "instant" });
  // Moved, the head's foot falls between two parts, never across one: what it would cut there (the sheet's foot, the
  // picture's, a row, a clue) goes whole under it, the page made a little longer where it ends short of that, the
  // room over the panel (app.css, --past); or, where the fact is to stay whole under „Напред“, comes back whole from
  // under the head.
  if (y > 0) {
    const edge = head.node.getBoundingClientRect().bottom;
    let cut = 0;
    // (Under the answers, the panel first: the right answer itself goes whole under the head too.)
    for (const el of page.querySelectorAll(
      ":scope > .q-leaf, :scope > .picture, .answering :is(.hint, .option, .options > *, .clues > *, .clues-next)",
    )) {
      const r = el.getBoundingClientRect();
      if (r.height && r.top < edge - 1 && r.bottom > edge + 1)
        cut = fits ? Math.max(cut, r.bottom - edge) : Math.min(cut, r.top - edge);
    }
    if (cut < 0) {
      y = Math.max(0, y + Math.floor(cut));
      scrollTo({ top: y, behavior: "instant" });
    }
    if (cut > 0) {
      const want = y + Math.ceil(cut);
      const short = want - (document.documentElement.scrollHeight - innerHeight);
      if (short > 0) page.style.setProperty("--past", `${short}px`);
      y = Math.min(want, Math.max(0, document.documentElement.scrollHeight - innerHeight));
      scrollTo({ top: y, behavior: "instant" });
    }
  }
  // Where the right answer ends, taken before anything glides: once it does, its box is where it's drawn on the way.
  const keyAt = key.getBoundingClientRect();
  at(settling.duration, () => head.hold(false));
  if (calm.peek()) return;
  // From where it was, each part that moved glides to where it is; the panel, new, rises with the answers (from a
  // little below its place if they didn't move).
  let rise = 0;
  parts.forEach((el, i) => {
    const dy = (first[i] ?? 0) - el.getBoundingClientRect().top;
    rise = Math.max(rise, dy);
    if (Math.abs(dy) >= 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], settling);
  });
  // The sheet made smaller (a phone's: the question alone) shrinks in the same movement, never in one frame: its
  // colour, drawn behind it from its height then to its height now (app.css, .leaf-ghost), as the answers come up
  // under it. Nothing is laid out anew meanwhile: the page stays where it was put.
  const leafNow = leafEl?.getBoundingClientRect().height ?? 0;
  if (leafEl && leafWas - leafNow >= 1) {
    const ghost = h("span", { class: "leaf-ghost", "aria-hidden": "true" });
    leafEl.classList.add("shrinking");
    leafEl.prepend(ghost);
    const shrink = ghost.animate([{ height: `${leafWas}px` }, { height: `${leafNow}px` }], settling);
    const done = () => {
      ghost.remove();
      leafEl.classList.remove("shrinking");
    };
    shrink.onfinish = done;
    shrink.oncancel = done;
  }
  // A head made smaller (stuck) has its count, pips and arrow go from where they were, at their size then.
  headParts.forEach((el, i) => {
    const [a, b] = [headWas[i], el.getBoundingClientRect()];
    if (!a || !b.width || !b.height) return;
    const [dx, dy, sx, sy] = [a.left - b.left, a.top - b.top, a.width / b.width, a.height / b.height];
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
    const from = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
    el.animate(
      [
        { transform: from, transformOrigin: "0 0" },
        { transform: "none", transformOrigin: "0 0" },
      ],
      settling,
    );
  });
  after.animate([{ transform: `translateY(${beside ? 16 : Math.max(24, rise)}px)` }, { transform: "none" }], settling);
  // The right answer's pop waits for it to arrive where it shows, when it comes from far.
  if (Math.abs(keyWas - keyAt.top) > keyAt.height / 2) {
    const pops = key.getAnimations().filter((a) => a instanceof CSSAnimation && a.animationName === "pop");
    for (const a of pops) a.pause();
    at(settling.duration, () => {
      for (const a of pops) a.play();
    });
  }
}

/** A run's head (stays). */
interface Head {
  node: HTMLElement;
  /** Holds it as it is (or lets it go): it doesn't change size while the answer comes into place. */
  hold(on: boolean): void;
  /** Makes it stuck, and smaller, or not. */
  stick(on: boolean): void;
  /** Whether the page moved by `dy` from where it is would have it stuck. */
  stuckAt(dy: number): boolean;
}

/** The top of a question (its count and chapter, the pips and the clock), kept in view at the top of the screen
 * while the question and its answer scroll, and smaller there. The room it gives up stays as a margin, so nothing
 * under it jumps. It's stuck once the page has moved a few pixels past it, and comes back only near the page's top:
 * a page moving by a pixel or two at the edge doesn't make it flicker. On a short screen (a phone on its side,
 * app.css: --small) it's small from the start, or from when the phone is turned, with no room kept. */
function stays(...parts: Child[]): Head {
  const node = h("div", { class: "question-top" }, parts);
  let held = false;
  let small = false;
  const stuck = () => node.classList.contains("stuck");
  const stick = (on: boolean) => {
    if (on === stuck() || (small && !on)) return;
    if (!on) {
      node.classList.remove("stuck");
      node.style.marginBottom = "";
      return;
    }
    // Smaller, measured with its whole height still kept below it: the page is never shorter for a moment, which
    // on a page only a little taller than the screen could pull the scroll back up, out from under the finger.
    const tall = node.offsetHeight;
    node.style.marginBottom = `${tall}px`;
    node.classList.add("stuck");
    node.style.marginBottom = small ? "" : `${tall - node.offsetHeight}px`;
  };
  // Where its top would be, were it not stuck: the question's, which nothing above moves.
  const edge = () => node.parentElement?.getBoundingClientRect().top ?? 0;
  const stuckAt = (dy: number) => small || edge() - dy < (stuck() ? -2 : -8);
  const check = () => {
    if (!held && node.isConnected) stick(stuckAt(0));
  };
  // Small or not, read again as the screen changes (a phone turned): its old size, room kept or not, let go first.
  const measure = () => {
    const was = small;
    small = node.isConnected && getComputedStyle(node).getPropertyValue("--small").trim() === "1";
    if (small !== was && stuck() && !held) {
      node.classList.remove("stuck");
      node.style.marginBottom = "";
    }
    check();
  };
  requestAnimationFrame(measure);
  listen(window, "scroll", check, { passive: true });
  listen(window, "resize", measure);
  return {
    node,
    hold: (on) => {
      held = on;
      check();
    },
    stick,
    stuckAt,
  };
}

function kindOf(r: Result, given: Answer | null): VerdictKind {
  if (r.timedOut || given === null) return "time";
  if (r.exact) return "exact";
  if (r.right) return "right";
  return r.score > 0 ? "partial" : "wrong";
}
