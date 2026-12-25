// Playing a run: a question, its answer, and on by itself to the next, to the end. The server keeps the clock and
// the score; this shows them. What's behind each answer („Знаеше ли?“) and a word about a question wait for the
// end, so that the game flows.
//
// A run is a game under way from its count to its end: it has an entry of its own in the tab's history if its page has
// none behind it in the app (router.ts, hold), so that back comes to the question's guard; at its end the entry goes
// and the page keeps its result (a reload or a back to it shows the result again, not a new count). A question's time
// runs on the server: come back to it on the device that showed it (a reload), the run goes straight back in; on
// another device (or tab), the screen waits for „Продължи“. A chapter's game goes on only in the tab that played it
// (tabRun): left for another page, it's over, and the chapter starts a new one.
// A question given up by leaving shows its answer and fact once the run comes back, on this device, before the
// next one: what the player missed, without points.

import { statementCards, sticker } from "../art/picture.ts";
import { type ApiError, api, tries } from "../lib/api.ts";
import { append, type Child, computed, effect, h, listen, onCleanup, type Signal, signal, slot } from "../lib/dom.ts";
import { autoNext, calm, onResize, tickOn } from "../lib/prefs.ts";
import { beforeLeaving, hold, release } from "../lib/router.ts";
import { play, playAnswer, playCount } from "../lib/sound.ts";
import { issueOf, pointsWords } from "../lib/words.ts";
import { givenUpKey, playingWhile, user } from "../state.ts";
import {
  chapterName,
  chip,
  fact,
  failure,
  filed,
  glyph,
  inSight,
  leaf,
  loading,
  pictureCredit,
  type VerdictKind,
  verdict,
  verdictSays,
} from "../ui.ts";
import { answering, countdown, liveRegion, type Say, spokenVerdict } from "./answering.ts";
import { controlIcon, soundButton } from "./controls.ts";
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
import type { Answer, Mark, Result, Reveal, Shown, State, TheirMark, View } from "./types.ts";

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

/** The run whose question this tab showed last, if any: a chapter's game the page reloaded comes back to. */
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
 * in (while it shows: what comes after can be asked for meanwhile). A duel is named over each question as its page
 * names it (`versus`: „Дуел с Мария“); played second (the run's
 * `against`), how the other's answer went (`them`, their name) shows once the player's own is in, never when they gave
 * it: a duel isn't a race. Played on a page opened at a shared day's link, its answers say it (`via`, „13-k4f2m7qa“): a new
 * player's first game, ended, counts as one who came by a link, and nothing else is kept of it (server/game.go). */
export function playRun(
  initial: State,
  done: (s: State) => Child,
  versus = "",
  them = "",
  ending: () => void = () => {},
  via = "",
): Child {
  const screen = slot();
  hold();

  // A step of the run that doesn't get through (no line, the server restarting) is tried again quietly, a few times;
  // then it says so in the run's own frame (its head, its arrow out, its pips), and goes on as the line comes back.
  // Once the run's screen is gone, a step on its way (a reply come late, a retry as the line comes back) does nothing:
  // it would draw into a screen nobody sees, or take the history's entry of another page.
  let last = initial;
  // The line can come back while the page is out of view: the step waits for the player then, as every one does.
  const stuck = (err: unknown, retry: () => void) => {
    if (gone) return;
    // The line may come back just as „Опитай пак“ is pressed. Both retry the same step, once.
    let tried = false;
    screen.show(() =>
      stuckAt(last, err, () => {
        if (tried) return;
        tried = true;
        whenSeen(retry);
      }),
    );
  };
  // Each attempt can start the clock, even a quiet retry or the start after a slow picture. The player may
  // have switched tabs or left the run during that wait.
  const show = async (n?: number) => {
    try {
      const now = await tries(async () => {
        if (!gone && document.hidden) await new Promise<void>(whenSeen);
        if (gone) return;
        return n === undefined
          ? api<State>("POST", `/api/runs/${initial.id}/show`, {})
          : api<State>("POST", `/api/runs/${initial.id}/start`, { n });
      });
      if (now) at(now);
    } catch (err) {
      stuck(err, () => show(n));
    }
  };
  const next = () => show();
  // A question with pictures waits for them, its time with it (the server starts it by itself if they take too long).
  const start = async (q: Shown) => {
    await picturesIn(q.view, q.startsMs ?? 0);
    await show(q.n);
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
    // Left for another page, its question is no longer the one this tab shows (a reload never gets here): a chapter's
    // game is over, and Днес waits for „Продължи“, never straight back into a question „Излез“ has just left, its
    // answer or its giving up not in yet.
    if (tabRun() === initial.id) {
      try {
        sessionStorage.removeItem(showingKey);
      } catch {
        // no storage here: nothing kept to come back to
      }
    }
  });
  // Under way until its end shows.
  const over = signal(initial.done);
  playingWhile(() => !over());

  // Where the run stands: its end, a question waiting for its pictures, a question showing, or between questions
  // (the next one opens at once). A question and the end open at the top of the page, not where the answer before
  // them (its fact, „Напред“) was scrolled to.
  const at = (s: State) => {
    if (gone) return;
    last = s;
    over.set(s.done);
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
      screen.show(() =>
        question(
          s,
          q,
          next,
          reload,
          versus,
          say,
          them,
          (now) => {
            last = now;
            if (now.done) ending();
          },
          via,
        ),
      );
      scrollTo(0, 0);
    } else whenSeen(next);
  };

  // What a screen reader says as the run goes (an answer's verdict, a clue come out): one live region for the whole
  // run (answering.ts).
  const { node: region, say } = liveRegion();

  // Back to a run whose last question was given up by leaving: that question's answer first, then on.
  const left = takeGivenUp(initial);
  if (left && !initial.done && !initial.question) screen.show(() => givenUp(left, initial.total, () => at(initial)));
  else at(initial);
  return h("div", { class: "run" }, region, screen);
}

/** A run's number can be used again after its player is gone. Keep the answer only for that player. */
interface GivenUp {
  owner: number;
  run: number;
  n: number;
  chapter: string;
  view: View;
  reveal: Reveal;
}

function keepGivenUp(owner: number, run: number, q: Shown, reveal: Reveal): void {
  if (owner !== user.peek()?.id) return;
  try {
    localStorage.setItem(givenUpKey, JSON.stringify({ owner, run, n: q.n, chapter: q.chapter, view: q.view, reveal }));
  } catch {
    // no storage here: it's in the game's review all the same
  }
}

/** The question given up in a run, if any, taken: it shows once. */
function takeGivenUp(run: State): GivenUp | null {
  try {
    const g = JSON.parse(localStorage.getItem(givenUpKey) ?? "null") as GivenUp | null;
    if (g?.run !== run.id) return null;
    localStorage.removeItem(givenUpKey);
    return g.owner === user.peek()?.id && g.n < run.at ? g : null;
  } catch {
    return null;
  }
}

/** A question given up by leaving, as the run comes back: what it asked, its answer marked, the fact behind it, and
 * the way on. No points: it's what was missed. */
function givenUp(g: GivenUp, total: number, on: () => void): Child {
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
    g.reveal.credit ? pictureCredit(g.reveal.credit) : null,
    go,
  );
}

/** Before a run: three seconds to settle in, a ring running out around them, with a way back out (also Esc) and
 * a way to start at once. Each second beeps; the start an octave higher. The game has the whole screen from here (on
 * a phone, the header and the bar of places step aside), and keeps it while its first question comes (starting, in
 * its place): should none come (it failed to start), the screen is given back with what shows instead. */
export function getReady(what: string, start: () => void, cancel: () => void): Child {
  const seconds = 3;
  const left = signal(seconds);
  const clock = readyClock(seconds * 1000, left);
  let gone = false;
  let tick = 0;
  let remaining = 1000;
  let due = 0;
  const leave = (fn: () => void) => {
    if (gone) return;
    gone = true;
    clearTimeout(tick);
    fn();
  };
  const begin = () =>
    leave(() => {
      play("go");
      start();
    });
  // Only the count *before* a game can wait. A question already dealt keeps the server's deadline.
  const step = () => {
    if (gone || document.hidden) return;
    left.update((n) => n - 1);
    if (left.peek() <= 0) begin();
    else {
      playCount(left.peek());
      remaining = 1000;
      schedule();
    }
  };
  const schedule = () => {
    due = performance.now() + remaining;
    tick = window.setTimeout(step, remaining);
  };
  const visibility = () => {
    clock.classList.toggle("waiting", document.hidden);
    if (document.hidden) {
      if (tick) remaining = Math.max(0, due - performance.now());
      clearTimeout(tick);
      tick = 0;
    } else if (!gone && !tick) schedule();
  };
  playingWhile();
  document.addEventListener("visibilitychange", visibility);
  onCleanup(() => {
    gone = true;
    clearTimeout(tick);
    document.removeEventListener("visibilitychange", visibility);
  });
  visibility();
  if (!document.hidden) playCount(seconds);
  listen(document, "keydown", (e) => {
    if (e.key === "Escape") leave(cancel);
    // Enter starts, unless it's pressing a button of its own.
    else if (e.key === "Enter" && !(e.target as Element).closest?.("button:enabled, a")) begin();
  });

  return h(
    "div",
    { class: "screen get-ready" },
    h("div", { class: "intro" }, h("p", { class: "kicker" }, what), h("h1", null, "Приготви се")),
    clock,
    soundButton(),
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
export function starting(): Child {
  playingWhile();
  return loading();
}

/** A game come to without a tap (a reload, back or forward, a link from outside): nothing starts by itself. What it is
 * (`what`, `lead`), where it stopped if it was left half-way (`left`: its pips, and the next question), and the gold
 * button that starts it (its count) or goes on with it (`button`, if it says another word). A chapter's game on the
 * chapter's sheet; a duel on a card, the two players' faces (`faces`) over its words, as the chapter's glyph is. */
export function startScreen(
  what: string,
  lead: string,
  left: { at: number; total: number; marks?: Mark[]; leftMs?: number } | null,
  start: () => void,
  button = left ? "Продължи" : "Започни",
  chapter = "",
  faces: Child = null,
): Child {
  const go = h("button", { class: "btn primary big", type: "button", onclick: start }, button);
  const words = [
    h("h1", null, what),
    h("p", { class: "lead" }, left ? leftLine(left.at, left.total, left.leftMs) : lead),
  ];
  return h(
    "div",
    { class: chapter ? "screen get-ready start-screen start-chapter" : "screen get-ready start-screen" },
    // A chapter's game on its sheet, with its glyph, as the chapter's page has it.
    chapter
      ? leaf(chapter, [sticker(chapter), h("div", { class: "intro" }, words)], "start-leaf")
      : faces
        ? h("div", { class: "card start-card" }, faces, h("div", { class: "intro" }, words))
        : h("div", { class: "intro" }, words),
    left?.marks ? trail(left.marks, left.total, left.at, chapter) : null,
    h("div", { class: "actions" }, go),
  );
}

/** Where a game left half-way stands, in a line: the question that comes next, or, while its time runs (shown on
 * another device or tab, or left: the clock is the server's), that it does and how long it has, counting down, so
 * that „Продължи“ comes as no surprise: „Времето за въпрос 8 тече: остават 5 с.“ */
export function leftLine(at: number, total: number, leftMs = 0): Child {
  if (leftMs <= 0) return `Следва въпрос ${at + 1} от ${total}.`;
  const left = countdown(leftMs);
  return () => {
    const s = left();
    if (s <= 0) return `Времето за въпрос ${at + 1} изтече.`;
    return `Времето за въпрос ${at + 1} тече: ${s === 1 ? "остава" : "остават"} ${s} с.`;
  };
}

/** The seconds before a start, big, in a ring that runs out with them (in CSS, over the same time, like a question's
 * time bar): before a run. `ms` is the time to the start, `left` the whole seconds
 * still to go. */
function readyClock(ms: number, left: () => number): HTMLElement {
  const ring = svg("svg", { class: "ready-ring", viewBox: "0 0 120 120", "aria-hidden": "true" });
  const circle = (cls: string) => svg("circle", { class: cls, cx: 60, cy: 60, r: 52, pathLength: 100 });
  ring.append(circle("ready-track"), circle("ready-arc"));
  ring.style.setProperty("--ready", `${ms}ms`);
  return h(
    "div",
    { class: "ready-clock", role: "timer", "aria-label": () => `Започва след ${Math.max(1, left())} с` },
    ring,
    () => h("b", { class: "ready-n" }, String(Math.max(1, left()))),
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
  return h(
    "article",
    { class: "question run-question" },
    h("div", { class: "question-top" }, questionHead(s.at, s.total, ""), trail(s.trail, s.total, s.at)),
    failure(err, retry, wayOut(err)),
  );
}

/** Where a run that can't go on leads: a day's run past its day (play.ErrDayOver), to Днес and today's questions; a
 * duel's past its time (play.ErrDuelOver), to Приятели, where the duel shows how it ended; otherwise nowhere but the
 * run's own arrow out. */
function wayOut(err: unknown): [href: string, label: string] | null {
  const code = (err as ApiError).code;
  if (code === "day_over") return ["/", "Към Днес"];
  if (code === "duel_over") return ["/friends", "Към Приятели"];
  return null;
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
  text: Child,
  costs: () => boolean,
  leave: (on: () => void) => void | Promise<void> = (on) => on(),
): Child {
  const asking = signal(false);
  const going = signal(false);
  const now = computed(costs);
  let proceed: (() => void) | null = null;
  let origin: HTMLElement | null = null;
  const stay = h("button", { class: "btn primary", type: "button", disabled: going, onclick: () => keep() }, "Остани");
  onCleanup(
    beforeLeaving((on) => {
      if (!now()) return false;
      if (!asking.peek()) origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      proceed = on;
      asking.set(true);
      requestAnimationFrame(() => {
        if (asking.peek()) stay.focus({ preventScroll: true });
      });
      return true;
    }),
  );
  const keep = () => {
    if (going.peek()) return;
    proceed = null;
    asking.set(false);
    origin?.focus({ preventScroll: true });
  };
  const go = async () => {
    const on = proceed;
    if (!on || going.peek()) return;
    going.set(true);
    await leave(on);
  };
  const shown = () => asking() && (now() || going());
  const exit = h("button", { class: "btn", type: "button", disabled: going, onclick: go }, () =>
    going() ? "Излизане…" : "Излез",
  );
  const layer = h(
    "div",
    { class: "leave-layer", hidden: () => !shown() },
    h(
      "div",
      { class: "card leave-ask", role: "alertdialog", "aria-modal": "true", "aria-label": "Излизане от играта" },
      h("p", { class: "leave-text" }, text),
      h("div", { class: "leave-actions" }, stay, exit),
    ),
  );
  // While it asks, keys are the ask's alone: the question's own (1–4, a number's digits and Enter: questions.ts, on the
  // document) never hear them. Both directions of Tab cycle between the two actions. Esc closes the ask.
  listen(
    document,
    "keydown",
    (e: KeyboardEvent) => {
      if (!shown() || e.key === "Escape") return;
      e.stopImmediatePropagation();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Tab") {
        e.preventDefault();
        (e.target === stay && !exit.disabled ? exit : stay).focus({ preventScroll: true });
        return;
      }
      if (layer.contains(e.target as Node)) return;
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

/** The top of a question: the way out, what's played (the day's issue, or the chapter: `aside`; in a duel, with whom:
 * `versus`), and which one of how many. A game has the whole screen, the header with it, so the
 * way out is here: a cross to the place the game is played from (`out`): Днес for the day's ten and a duel (on Днес
 * itself too: it opens afresh, the day waiting there), the Алманах for a chapter's game, where the
 * game left shows with the way to go on. The way back (router.ts): back in the history where that place is the page
 * before. */
export function questionHead(
  n: number,
  total: number,
  aside: string,
  versus: Child = null,
  out: [href: string, label: string] = ["/", "Към Днес"],
  score: Child = null,
): Child {
  return h(
    "header",
    { class: "question-head" },
    h(
      "a",
      { class: "game-leave", href: out[0], "data-back": true, "aria-label": out[1], title: out[1] },
      h("span", { class: "i i-close", "aria-hidden": "true" }),
    ),
    h(
      "div",
      { class: "head-side" },
      versus ? h("p", { class: "kicker versus" }, versus) : null,
      h("p", { class: "kicker" }, aside),
    ),
    score,
    soundButton(),
    // „4/10“ to the eye, „4 от 10“ read aloud and in the page's words.
    h(
      "p",
      { class: "count" },
      h("b", { class: "count-n" }, String(n + 1)),
      h("span", { class: "count-of" }, h("span", { class: "num-word" }, " от "), String(total)),
    ),
  );
}

/** The keys that work without moving the focus to an answer. Order and pairs carry their instructions with them. */
function keyHint(type: View["type"]): Child {
  const key = (n: string) => h("kbd", null, n);
  const hints =
    type === "choice" || type === "clues"
      ? ["Избери с ", key("1"), " – ", key("4")]
      : type === "truefalse"
        ? ["Вярно ", key("1"), " Невярно ", key("2")]
        : type === "number"
          ? ["Въведи число и натисни ", key("Enter")]
          : null;
  return hints ? h("span", { class: "key-hint" }, hints) : null;
}

/** The time left: a bar with the seconds beside it, heavier in the last seconds, grey once answered.
 * A soft tick a second from ten, a rising note for the last five. The server stops the clock. */
export function timer(
  leftMs: number,
  limitMs: number,
  left: () => number,
  locked: Signal<boolean>,
  sending: () => boolean,
): Child {
  // Only for a slow reply. The player has already chosen and the controls are locked, but time still runs.
  const slow = signal(false);
  effect(() => {
    if (!sending()) return slow.set(false);
    const show = setTimeout(() => slow.set(true), 700);
    onCleanup(() => clearTimeout(show));
  });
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
    {
      class: () => {
        const n = left();
        if (locked()) return "timer stopped";
        if (n <= 5) return "timer low";
        return n <= 10 && limitMs > 10_000 ? "timer soon" : "timer";
      },
    },
    h("span", { class: "sending", role: "status" }, () => (slow() ? "Изпращане…" : "")),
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

/** Only the time spent reading a marked answer can be paused. A tap or scroll holds this answer only.
 * The preference in Настройки holds every answer until the player chooses to go on. */
function upNext(ms: number, label: string, button: string, next: () => void) {
  const manual = !autoNext.peek();
  const fill = h("i", { class: "up-next-fill" });
  const words = h("span", { class: "up-next-label" }, label);
  const line = h(
    "div",
    { class: "up-next", role: "status" },
    words,
    manual ? null : h("span", { class: "track" }, fill),
  );
  let time = 0;
  let left = ms;
  let started = 0;
  let motion: Animation | undefined;
  let paused = false;
  const toggle = h("button", {
    class: "game-tool read-pause",
    type: "button",
    "aria-label": "Пауза за четене",
    onclick: () => set(!paused),
  });
  const stop = () => {
    clearTimeout(time);
    motion?.cancel();
  };
  const set = (hold: boolean) => {
    if (paused && hold) return;
    paused = hold;
    line.classList.toggle("held", hold);
    words.textContent = hold ? `Продължаваш с „${button}“.` : label;
    toggle.setAttribute("aria-pressed", String(hold));
    toggle.title = hold ? "Продължи автоматично" : "Пауза за четене";
    toggle.replaceChildren(controlIcon(hold ? "M7 4l12 8-12 8z" : "M8 5v14M16 5v14"));
    if (hold) {
      if (time) left = Math.max(0, left - (performance.now() - started));
      clearTimeout(time);
      motion?.pause();
    } else {
      if (motion) motion.play();
      else
        motion = fill.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
          duration: ms,
          fill: "forwards",
        });
      started = performance.now();
      time = window.setTimeout(next, left);
    }
  };
  return {
    line,
    toggle: manual ? null : toggle,
    start: () => set(manual || document.hidden),
    hold: () => set(true),
    stop,
  };
}

/** A question of a run, asked and answered; `taken` hears where the run stands once its answer is in. */
function question(
  s: State,
  q: Shown,
  next: () => void,
  reload: () => void,
  versus: string,
  say: Say,
  them: string,
  taken: (now: State) => void,
  via: string,
): Child {
  const problem = slot();
  const after = h("div", { class: "after", hidden: true });
  let progress = trail(s.trail, s.total, q.n);
  let over = false; // the question's screen gone
  let leaving = false; // given up by leaving: its answer isn't shown here
  onCleanup(() => {
    over = true;
  });
  // Played second: how it went for the other once the player's own answer is in (theirLine), never when they answered:
  // a duel isn't a race.

  // Moving on, once the answer has shown for a while: never into a question nobody's looking at (a tab in the
  // background), as its time would run unseen.
  let due: (() => void) | null = null;
  let advance: ReturnType<typeof upNext> | undefined;
  const shown: number[] = [];
  const moveOn = () => {
    if (!due || document.hidden) return;
    const go = due;
    due = null;
    advance?.stop();
    // On its way at once, however slow the line: the answer's panel clears, „Напред“ pressed, while the next question
    // comes (it isn't asked for sooner: its time would start).
    after.classList.add("going");
    const button = after.querySelector(".up-next-go");
    button?.setAttribute("aria-disabled", "true");
    if (button)
      shown.push(
        window.setTimeout(() => {
          button.textContent = "Зареждане…";
        }, 700),
      );
    go();
  };
  // Reading with a finger, keyboard or wheel, or switching away, leaves the answer to read on return.
  const hidden = () => {
    if (document.hidden) advance?.hold();
  };
  document.addEventListener("visibilitychange", hidden);
  onCleanup(() => document.removeEventListener("visibilitychange", hidden));
  effect(() => {
    // Switched off in another tab. Switching back on can wait for the next answer.
    if (!autoNext()) advance?.hold();
  });
  listen(document, "keydown", (e) => {
    if (e.key === " " && e.target instanceof Element && e.target.closest("button")) return;
    if (["Tab", " ", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key)) advance?.hold();
  });
  onCleanup(() => {
    advance?.stop();
    for (const t of shown) clearTimeout(t);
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
    problem.show(() => {
      if (!p) return null;
      const notice = failure(p.err, p.retry ?? undefined, wayOut(p.err));
      if (notice instanceof HTMLElement) inSight(notice);
      return notice;
    });
  });

  // The answer shows in beats: the player's own answer judged, its sound and its pip; the right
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
    updateScore(res.state.points);
    playAnswer(kind);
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
      const button = res.state.done ? (versus ? "Към дуела" : "Към резултата") : "Напред";
      const label = res.state.done
        ? versus
          ? "Към дуела след малко…"
          : "Резултатът идва след малко…"
        : `Въпрос ${q.n + 2} идва след малко…`;
      advance = upNext(lasts, label, button, moveOn);
      rest = [
        theirLine(them, res.state.against?.[q.n]),
        // Ink, said where it was written, as the server says it was (in the issue, met there first): grey isn't said.
        res.ink && res.reveal.fact ? filed(q.chapter) : null,
        inkable(fact(res.reveal.fact, res.reveal.day), s.kind === "day" && !!res.reveal.fact, !!res.ink),
        res.reveal.credit ? pictureCredit(res.reveal.credit) : null,
        res.reveal.credits?.length ? h("p", { class: "credit" }, creditsWords(res.reveal.credits)) : null,
        advance.line,
        // „Напред“ on a foot of its own, opaque to the panel's edge: what scrolls in the panel never shows under it.
        h(
          "div",
          { class: "after-foot" },
          advance.toggle,
          h("button", { class: "btn up-next-go", type: "button", onclick: moveOn }, button),
        ),
      ].map(waiting);
      // The verdict is said once, in plain words, through the run's live region (not its own, made already full, nor
      // anything counting up from nothing).
      const told = verdict(kind, verdictSays(kind, q.view.type), res.points);
      if (told instanceof HTMLElement) told.removeAttribute("role");
      append(after, [told, crowd, rightSaid(q.view, res.reveal, kind), ...rest]);
      settle(page, head, after, asked.node, at, () => {
        after.hidden = false;
        page.classList.add("answered");
        // Answered, a question cut to fit its rows is whole again (answering.ts, clamp).
        ans.heading.dispatchEvent(new Event("refit"));
      });
      say(spokenVerdict(kind, q.view, res.reveal, res.points));
      advance.start();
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
      // A run's result sounds its own end as it lands (results.ts), a duel's its verdict (screens/duelcards.ts).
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
        if (over || ans.locked.peek() || now.question?.n !== q.n) return;
        asked.update?.(now.question.view);
        if (now.question.moreMs) lookAgain(now.question.moreMs);
      } catch {
        if (!over) lookAgain(1000); // a bad moment on the line: once more, soon
      }
    }, ms);
  };
  if (q.moreMs) lookAgain(q.moreMs);
  onCleanup(() => clearTimeout(more));

  // Leaving while the question's time runs would cost it, as the time runs on the server: a way out (the arrow, back,
  // a place in the header) asks first. Leaving gives the question up, so the run waits between two questions, where
  // the player comes back to it („Продължи“). Once the answer is in, leaving costs nothing and asks nothing. A
  // chapter's game left is over (tabRun): the ask says so, and nothing is given up, as nothing comes back to it.
  const chapter = s.kind === "chapter";
  const unconfirmed = () => ans.sending() || !!ans.problem()?.retry;
  const leaveAsk = guardLeaving(
    () =>
      unconfirmed()
        ? "Ако излезеш сега, отговорът може да не се запази."
        : chapter
          ? "Ако излезеш сега, играта свършва."
          : "Ако излезеш сега, въпросът остава без отговор.",
    // A run that can't go on (its day or its duel over: wayOut) costs nothing to leave: its way out just goes.
    () => {
      const p = ans.problem();
      return unconfirmed() || (!ans.locked() && !(p && wayOut(p.err)));
    },
    async (on) => {
      leaving = true;
      if (chapter) return on();
      // Given up (unless an answer is on its way or in): its time runs out on the server all the same if this
      // doesn't get through. A line that hangs doesn't keep the player: gone in a moment, what comes later is kept.
      const owner = user.peek()?.id;
      const given = ans.send(null).then((res) => {
        // Another tab may already have answered it. Only an unanswered question was given up.
        if (owner && res && !res.taken && !res.state.done) keepGivenUp(owner, s.id, q, res.reveal);
      });
      await Promise.race([given, new Promise((late) => setTimeout(late, leaveMs))]);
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

  // On a phone the question is a column the screen's height: the head, the pips and the clock at the top, the
  // question on its chapter's sheet under them, and what answers it at the foot, under the thumb (app.css).
  const chapterWords = q.onThisDay ? `${chapterName(q.chapter)} · На този ден` : chapterName(q.chapter);
  // The server's total includes partial credit and ignores void questions. Never add up the pips here.
  const points = h("b", { class: "num" }, s.points);
  const score = h(
    "span",
    { class: "live-score", role: "img", "aria-label": pointsWords(s.points) },
    points,
    h("span", null, " т."),
  );
  const updateScore = (n: number) => {
    if (n === s.points) return;
    points.textContent = String(n);
    score.setAttribute("aria-label", pointsWords(n));
    score.classList.add("earned");
  };
  const head = stays(
    questionHead(
      q.n,
      s.total,
      s.kind === "day" && s.day ? `Брой ${issueOf(s.day)}` : chapterName(s.chapter ?? q.chapter),
      versus,
      s.kind === "chapter" && !versus ? ["/almanac", "Към Алманаха"] : undefined,
      [keyHint(q.view.type), score],
    ),
    progress,
    timer(q.leftMs, q.limitMs, ans.left, ans.stopped, ans.sending),
  );
  const page = h(
    "article",
    { class: `question run-question arriving ch-${q.chapter}`, "data-kind": q.view.type },
    head.node,
    leaf(
      q.chapter,
      [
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
        q.view.type === "truefalse" && !q.view.image ? statementCards() : null,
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
  // A second tap on „Напред“ (a double tap), or one a moment after the game went on by itself, was never meant for the
  // question that has just come in its place: a finger answers nothing till it could have been seen (app.css,
  // .arriving). The keys do: none is where „Напред“ was.
  const arrived = window.setTimeout(() => page.classList.remove("arriving"), arrivingMs);
  onCleanup(() => clearTimeout(arrived));
  page.addEventListener(
    "pointerdown",
    (e) => {
      if (!(e.target as Element).closest(".up-next-go, .read-pause, .sound-button")) advance?.hold();
    },
    { passive: true },
  );
  page.addEventListener("wheel", () => advance?.hold(), { passive: true });
  // The head's height as it is (smaller once stuck): what stays under it does so whole (app.css: a number's typed
  // field with large text, the sheet beside the answer on a laptop).
  const headSized = new ResizeObserver(() => page.style.setProperty("--head", `${head.node.offsetHeight}px`));
  headSized.observe(head.node);
  onCleanup(() => headSized.disconnect());
  return page;
}
/** Where an element is laid out in the page (from its top), whatever it's drawn at while it moves (a transform). */
function laidTop(el: HTMLElement): number {
  let y = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) y += e.offsetTop;
  return y;
}

/** How a question went for the other side of a duel, as a line under the player's verdict: „Мария: вярно“ (never how
 * long it took: time never counts). Their mark for it comes with the player's own answer (play.State.Against): none,
 * nothing to say. */
function theirLine(name: string, m: TheirMark | undefined): Child {
  if (!name || !m) return null;
  const how = m.right ? "вярно" : m.close ? "близо" : m.missed ? "без отговор" : "грешно";
  return h("p", { class: `their-line${m.right ? " right" : ""}` }, h("b", null, `${name}: `), how);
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

/** A fact of the day's issue as the book has it: in grey where the answer wrote nothing (a miss, a fact met before),
 * and where it wrote it in ink, marked to darken to ink as it shows (`inking`). Other games' facts are as they are. */
function inkable(part: Child, day: boolean, ink: boolean): Child {
  if (day && part instanceof HTMLElement) part.classList.add(ink ? "ink" : "grey");
  return part;
}

/** How long a question just come takes no finger or mouse: less than it takes to see it. */
const arrivingMs = 350;

/** How long „Излез“ waits at most for the question given up to reach the server. */
const leaveMs = 3000;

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
  const settling = {
    duration: 240,
    easing: getComputedStyle(page).getPropertyValue("--ease-settle").trim() || "ease-out",
  };
  const parts = [...page.children].filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && el !== head.node && el !== after && getComputedStyle(el).display !== "none",
  );
  const first = parts.map((el) => el.getBoundingClientRect().top);
  // The head's own parts, where they are: stuck, it's smaller, and they go there in the same movement.
  const headParts = [
    ...head.node.querySelectorAll<HTMLElement>(".game-leave, .live-score, .sound-button, .count, .trail"),
  ];
  const headWas = headParts.map((el) => el.getBoundingClientRect());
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
  // Hiding the timer and shrinking the question can already have pulled the page back up.
  // Read the scroll position in the same layout as the boxes used to place the answer.
  const was = scrollY;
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
  // On the spread, a tall screen has a margin above the page. That margin can scroll away before the head
  // sticks. Counting it as part of the fixed head cuts a long fact short under a row of pictures.
  const top = head.node.getBoundingClientRect();
  let y = to(by(beside ? Math.min(top.bottom, top.height) : top.bottom));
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
      ":scope > .q-leaf, :scope > .picture, .answering :is(.hint, .option, .options > *, .clues > *)",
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
  // Read every destination before the first animation or temporary sheet changes the layout.
  const shifts = parts.map((el, i) => ({ el, dy: (first[i] ?? 0) - el.getBoundingClientRect().top }));
  const heads = headParts.map((el, i) => ({ el, a: headWas[i], b: el.getBoundingClientRect() }));
  const leafNow = leafEl?.getBoundingClientRect().height ?? 0;
  const radius = leafEl && leafWas - leafNow >= 1 ? getComputedStyle(leafEl).borderRadius : null;
  const pops =
    Math.abs(keyWas - keyAt.top) > keyAt.height / 2
      ? key.getAnimations().filter((a) => a instanceof CSSAnimation && a.animationName === "pop")
      : [];
  // From where it was, each part that moved glides to where it is; the panel, new, rises with the answers (from a
  // little below its place if they didn't move).
  let rise = 0;
  for (const { el, dy } of shifts) {
    rise = Math.max(rise, dy);
    if (Math.abs(dy) >= 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], settling);
  }
  // The sheet made smaller (a phone's: the question alone) shrinks in the same movement, never in one frame: its
  // colour, drawn behind it from its height then to its height now (app.css, .leaf-ghost), as the answers come up
  // under it. Nothing is laid out anew meanwhile: the page stays where it was put.
  if (leafEl && radius !== null) {
    const ghost = h("span", { class: "leaf-ghost", "aria-hidden": "true" });
    // Clip a full-size sheet. Animating its height laid out the page every frame, and scaling it stretches
    // the rounded corners. The words are already in their final place.
    const crop = (bottom: number) => ({ clipPath: `inset(0px 0px ${bottom}px round ${radius})` });
    ghost.style.height = `${leafWas}px`;
    leafEl.classList.add("shrinking");
    leafEl.prepend(ghost);
    const shrink = ghost.animate([crop(0), crop(leafWas - leafNow)], settling);
    const done = () => {
      ghost.remove();
      leafEl.classList.remove("shrinking");
    };
    shrink.onfinish = done;
    shrink.oncancel = done;
  }
  // A head made smaller (stuck) has its count, pips and arrow go from where they were, at their size then.
  for (const { el, a, b } of heads) {
    if (!a || !b.width || !b.height) continue;
    const [dx, dy, sx, sy] = [a.left - b.left, a.top - b.top, a.width / b.width, a.height / b.height];
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
    const from = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
    el.animate(
      [
        { transform: from, transformOrigin: "0 0" },
        { transform: "none", transformOrigin: "0 0" },
      ],
      settling,
    );
  }
  after.animate([{ transform: `translateY(${beside ? 16 : Math.max(24, rise)}px)` }, { transform: "none" }], settling);
  // The right answer's pop waits for it to arrive where it shows, when it comes from far.
  if (pops.length) {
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
  onResize(measure);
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
