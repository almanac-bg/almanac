// Answering a question, the same in every game (run.ts). The question's widget is questions.ts's; this is what's
// around it:
//
// - The question takes the focus as it opens, so that a screen reader reads it first, and what's said as it goes (a
//   clue come out, an answer's verdict) is said in one live region (liveRegion), there from the run's start.
// - The options lock at the tap, and the clock stops there: the answer is given. It goes once: never a second while
//   one is on its way or in.
// - An answer that doesn't get through (no line, the server restarting, a phone between masts: whether the browser
//   knows it or not) is sent again by itself, the same, every second or two, for as long as the server takes it as
//   given in time (lateGraceMs past the question's time: play/late.go), and after that less often, until its reply
//   comes: what became of it. A moment in, what's wrong is said under the answers, truthfully: no line, or the
//   server's, or, past that time, that the answer didn't reach the server in time. The server takes an answer sent
//   again, its reply lost, as the first.
// - It's in once the server says so, by its reply.
// - Refused (a „no“ of the server's, not that it's too late): said, and the options are free again while the question
//   has time. Too late: said, and that's that.
// - The time is the server's: the clock follows it as the server's view says otherwise (a question shown again after
//   a restart), and what's been put in when it runs out is the answer.

import { ApiError, errorText, tries } from "../lib/api.ts";
import { append, effect, h, lifetime, listen, onCleanup, type Signal, signal, untracked } from "../lib/dom.ts";
import { type VerdictKind, verdictSays } from "../ui.ts";
import { type Asked, ask, pictureFloor, spokenAnswer, wholeWords } from "./questions.ts";
import type { Answer, Reveal, View } from "./types.ts";

/** Says something to a screen reader, in a game's live region. */
export type Say = (text: string) => void;

/** One live region for a whole game, there from its start and empty until it speaks: screen readers reliably read
 * only such a one. `say` puts a line in it (the same line again is said again). */
export function liveRegion(): { node: HTMLElement; say: Say } {
  const node = h("p", { class: "sr", role: "status" });
  let speaking = 0;
  onCleanup(() => clearTimeout(speaking));
  return {
    node,
    say(text) {
      node.textContent = "";
      clearTimeout(speaking);
      speaking = window.setTimeout(() => {
        node.textContent = text;
      }, 60);
    },
  };
}

/** A verdict as a screen reader says it, in the game's live region: „Не е това. Верният отговор е Бийтълс.“,
 * „Вярно!“ */
export function spokenVerdict(kind: VerdictKind, view: View, reveal: Reveal): string {
  const answer = kind === "right" || kind === "exact" ? "" : spokenAnswer(view, reveal);
  return [verdictSays(kind, view.type), answer].filter(Boolean).join(" ");
}

/** A question's seconds left, counting down with the clock: each second is worked out from when the time ends, so
 * that a busy page (a slow phone, a picture coming in) never leaves them behind it, as a tick every 1000 ms would.
 * `out` runs once, when the time is up; once `stopped`, they stop where they are. */
export interface Countdown {
  /** The whole seconds left (tracked). */
  (): number;
  /** The seconds left, untracked. */
  peek(): number;
  /** Sets the time left (ms) to the server's, when it says otherwise (a question shown again after a restart). */
  sync(ms: number): void;
  /** The ms left by this screen's clock, untracked: below zero once the time is up. */
  ms(): number;
}

export function countdown(ms: number, out?: () => void, stopped?: () => boolean): Countdown {
  let end = performance.now() + ms;
  const left = signal(Math.max(0, Math.ceil(ms / 1000)));
  let t = 0;
  let done = false;
  const next = (rest: number) => {
    t = window.setTimeout(step, rest > 0 ? rest % 1000 || 1000 : 0);
  };
  const step = () => {
    if (stopped?.()) return;
    const rest = end - performance.now();
    left.set(Math.max(0, Math.ceil(rest / 1000)));
    if (rest > 0) next(rest);
    else if (!done) {
      done = true;
      out?.();
    }
  };
  next(ms);
  onCleanup(() => clearTimeout(t));
  const c = (() => left()) as Countdown;
  c.peek = () => left.peek();
  c.ms = () => end - performance.now();
  c.sync = (rest: number) => {
    end = performance.now() + rest;
    clearTimeout(t);
    left.set(Math.max(0, Math.ceil(rest / 1000)));
    if (rest > 0) done = false; // the question shown again, with time: it can run out again
    if (!done) next(rest);
  };
  return c;
}

/** Where a question's answer is: none yet (or refused: free again), on its way, in, or not to be (too late). */
type Step = "" | "sending" | "taken" | "closed";

/** How long past a question's time the server still takes an answer this screen gave within it (play.LateGrace:
 * TestLateGraceIsTheClients). */
export const lateGraceMs = 15_000;

/** How long an answer is sent again quietly before what's wrong is said. */
const sayAfterMs = 2500;

/** What went wrong with the answer: the error; the way to send it again where that can help (null: none); and
 * whether it's being sent again meanwhile, by itself (`sending`: the line or the server down, for now), and if so,
 * whether the server would still take it as given in time (`inTime`). */
export interface Problem {
  err: ApiError;
  retry: (() => void) | null;
  sending?: boolean;
  inTime?: boolean;
}

export interface AnswerSpec<R> {
  /** The question as it opens, and its time left. */
  view: View;
  leftMs: number;
  /** Sends the answer once (null: none, the time up or the question given up), the `n`th time; resolves with the
   * server's reply. */
  post: (answer: Answer | null, n: number) => Promise<R>;
  /** Whether the question still takes an answer, as far as this screen knows (its screen still there). An answer that
   * doesn't get through is sent again only while it does. */
  open: () => boolean;
  /** When the time runs out with nothing put in, that's sent as no answer (its answer shows at once); else the options
   * just lock. */
  sendNone?: boolean;
  /** The answer is in, by the server's reply: what it said, and the answer. */
  taken?: (reply: R, answer: Answer | null) => void;
  /** An error the screen deals with itself (a run out of step: it loads again); true if it did. */
  handles?: (err: ApiError) => boolean;
  /** The question takes the focus as it opens (a run's). */
  focus?: boolean;
  /** The game's live region (a clue come out is said there). */
  say?: Say;
}

export interface Answering<R> {
  /** The question, as a heading (it takes the focus as the question opens, if `focus`). */
  heading: HTMLElement;
  /** The answering part (options, a pad …), under the question. */
  asked: Asked;
  /** No answer can be given now: one is on its way or in, or the time is up. The clock stops with it. */
  locked: Signal<boolean>;
  /** The answer is in (by the server's reply). */
  taken: () => boolean;
  /** The seconds left. */
  left: Countdown;
  /** What went wrong with the answer, while it's not in (null: nothing). */
  problem: () => Problem | null;
  /** Sends an answer as a tap does (and as leaving gives the question up: null), unless one is on its way or in.
   * Resolves with the reply if this send is the one taken. */
  send(answer: Answer | null): Promise<R | undefined>;
}

/** Asks a question and sees its answer through (above). */
export function answering<R>(spec: AnswerSpec<R>): Answering<R> {
  const st = { step: signal<Step>(""), problem: signal<Problem | null>(null) };
  const life = lifetime();
  const taken = () => st.step() === "taken";

  const send = (answer: Answer | null): Promise<R | undefined> => {
    if (st.step.peek() !== "") return Promise.resolve(undefined);
    return go(answer);
  };
  const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError("server", errorText(e)));
  const go = async (answer: Answer | null): Promise<R | undefined> => {
    st.step.set("sending");
    st.problem.set(null);
    const began = performance.now();
    // Whether the server would still take it as given in time, by this screen's clock.
    const inTime = () => left.ms() > -lateGraceMs;
    try {
      const reply = await tries((n) => spec.post(answer, n), {
        // Not again once the question's screen is gone.
        open: () => untracked(spec.open),
        pause: 1000,
        max: Number.POSITIVE_INFINITY,
        most: () => (inTime() ? 2000 : 8000),
        failed: (e) => {
          if (performance.now() - began >= sayAfterMs)
            st.problem.set({ err: asError(e), retry: null, sending: true, inTime: inTime() });
        },
      });
      st.step.set("taken");
      if (!life.aborted) spec.taken?.(reply, answer);
      return reply;
    } catch (e) {
      const err = asError(e);
      if (!life.aborted && spec.handles?.(err)) return undefined;
      st.problem.set({ err, retry: null });
      // Refused, while the question is there: the options are free again (while there's time). Its screen gone: not.
      st.step.set(untracked(spec.open) ? "" : "closed");
      return undefined;
    }
  };

  const locked = signal(true);
  const asked = ask(spec.view, (a) => void send(a), locked, spec.say);
  // When the time is up, whatever has been put in (a typed number, things moved into order) is the answer.
  const left = countdown(
    spec.leftMs,
    () => {
      const pending = asked.pending();
      if (pending || spec.sendNone) void send(pending);
    },
    () => untracked(taken),
  );

  effect(() => locked.set(st.step() !== "" || taken() || left() <= 0 || !spec.open()));
  // Free again after a refusal: what was picked isn't any more.
  let was = locked.peek();
  effect(() => {
    const now = locked();
    if (was && !now && asked.node instanceof Element)
      for (const b of asked.node.querySelectorAll(".picked")) b.classList.remove("picked");
    was = now;
  });

  const heading = h("h1", { class: "ask", tabindex: -1 }, wholeWords(spec.view.text, true));
  clamp(heading, spec.view.text);
  if (spec.focus)
    requestAnimationFrame(() => {
      if (heading.isConnected) heading.focus({ preventScroll: true });
    });

  const problem = () => (taken() ? null : st.problem());
  return {
    heading,
    asked,
    locked,
    taken,
    left,
    problem,
    send,
  };
}

/** The question while it's asked (app.css, `--clamp`): whole where what answers it (its rows, its pad, „Готово“) fits
 * the screen under it (or, beside it, the question's own column fits), else cut to as many lines as leave it room (two
 * at the least), at a whole word, with „…“, as the screen opens and as its size changes. A picture over it gives up its
 * room first (questions.ts, picture: down to its floor), so a question is cut only where that isn't enough. Cut, it's
 * marked `data-cut`, and a tap on it reads it all (`whole`), another cuts it again. A screen reader has it all either
 * way (its label). Answered, it's whole again. */
function clamp(heading: HTMLElement, text: string): void {
  const show = (s: string) => {
    heading.replaceChildren();
    append(heading, [wholeWords(s, true)]);
  };
  const fit = () => {
    if (!heading.isConnected) return;
    const style = getComputedStyle(heading);
    const whole = heading.classList.contains("whole");
    show(text);
    heading.removeAttribute("aria-label");
    if (!style.getPropertyValue("--clamp").trim() || whole) {
      heading.toggleAttribute("data-cut", whole);
      return;
    }
    // Whole, how far what answers it goes past the screen's foot (the page at its top, as a question opens), or where
    // it's beside the question, the question's own column; and the lines that takes off.
    const page = heading.closest("article");
    const head = heading.closest(".q-head")?.getBoundingClientRect();
    const answers = page?.querySelector(".answering")?.getBoundingClientRect();
    if (!page || !head || !answers) return;
    const beside = answers.left >= head.right - 1;
    const foot = Number.parseFloat(getComputedStyle(page).paddingBottom) || 0;
    // A picture over it gives up its room first, down to its floor (questions.ts, picture): only what that leaves is cut.
    const pic = page.querySelector(".q-head .picture")?.getBoundingClientRect().height ?? 0;
    const give = Math.max(0, pic - pictureFloor);
    const under = (beside ? head.bottom : answers.bottom) + scrollY + foot - innerHeight - give;
    if (under <= 0) {
      heading.removeAttribute("data-cut");
      return;
    }
    const line = Number.parseFloat(style.lineHeight) || 20;
    const most = Math.max(2, Math.round(heading.offsetHeight / line) - Math.ceil(under / line)) * line + 1;
    // The most words that fit in those lines with „…“ after them.
    const words = text.split(/\s+/);
    const cut = (n: number) =>
      `${words
        .slice(0, n)
        .join(" ")
        .replace(/[,;:—–-]+$/, "")}…`;
    let [lo, hi, best] = [1, words.length - 1, 1];
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      show(cut(mid));
      if (heading.offsetHeight <= most) [best, lo] = [mid, mid + 1];
      else hi = mid - 1;
    }
    show(cut(best));
    heading.setAttribute("aria-label", text);
    heading.setAttribute("data-cut", "");
  };
  heading.addEventListener("click", () => {
    if (!heading.hasAttribute("data-cut")) return;
    heading.classList.toggle("whole");
    fit();
  });
  // Once it's on the screen, its fonts in; and again as the screen changes.
  requestAnimationFrame(() => requestAnimationFrame(fit));
  document.fonts?.ready.then(fit, () => {});
  listen(window, "resize", fit);
  heading.addEventListener("refit", fit);
}
