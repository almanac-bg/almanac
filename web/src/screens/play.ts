// A chapter's game: its questions, as many as you like, shaped by how well you know the chapter. Everyone plays
// the same game. It's started from its chapter in the Алманах („Играй 10 въпроса“); a run of one is /play/<chapter>, whose
// result has one action (the day's ten while they wait, else ten more at once) and the rest as quiet links: ten more,
// its questions gone over, the way back to its chapter.

import { news } from "../game/news.ts";
import { reviewSheet, summary } from "../game/results.ts";
import { getReady, playRun, starting, startScreen, tabRun } from "../game/run.ts";
import type { Reviewed, State } from "../game/types.ts";
import { ApiError, api, errorText } from "../lib/api.ts";
import { type Child, h, lifetime, signal, slot } from "../lib/dom.ts";
import { type Heat, onStage } from "../lib/heat.ts";
import { backOut, byTap, entry, hold, mark, title } from "../lib/router.ts";
import { chapters, player, user } from "../state.ts";
import { stakeLine } from "../ui.ts";
import { missing } from "./missing.ts";

export function chapter([id = ""]: string[]) {
  const name = chapters.find((c) => c.id === id)?.name;
  // A chapter the game doesn't have (an old link, a chapter renamed): said so, with the way to the day's ten.
  if (name === undefined) return missing();
  title(name);
  // While the day's ten wait, a chapter's result points to them (the habit comes first), with the streak at stake.
  // Asked as the screen opens and as each game starts (a new player is a player only then), so it's in long before
  // the game ends.
  const day = signal<DayWaits | null>(null);
  const ask = () =>
    dayWaits().then(
      (d) => day.set(d),
      () => {},
    );
  if (user.peek()) ask();
  return run({
    kind: "chapter",
    name,
    chapter: id,
    home: `/almanac/${id}`,
    lead: "Десет въпроса от темата, от лесен към труден.",
    begin: async () => {
      const s = await api<State>("POST", "/api/chapter", { chapter: id });
      ask();
      return s;
    },
    finished: (s, again, just) =>
      h(
        "div",
        { class: "screen" },
        // What was played, where the day's result has its date: every result laid out the same. (The day's state is
        // in long before a game ends: as it was then, never drawing the result again.)
        // The chapter's sheet: its chip, the score and its tiles; under it where the game wrote, with no number (it
        // wrote in pencil, which counts toward no grade: DECISIONS.md).
        summary(
          s,
          null,
          {
            main: () => nextOf(day(), again, id).main,
            also: [() => nextOf(day(), again, id).also],
            quiet: true,
          },
          [h("p", { class: "news-met" }, "Фактите от играта са в твоя Алманах, в молив."), just ? news(s.id) : null],
          just,
          id,
        ),
      ),
  });
}

/** Повторение (/recall): the facts in pencil back a week after they were last met, after the day's ten, a few at a
 * time (play/recall.go). Each answered right goes into the book in ink. Its result says so, and the way on is the
 * day's own result („Виж деня си“). */
export function recall() {
  title("Повторение");
  return run({
    kind: "recall",
    heat: "pen",
    name: "Повторение",
    chapter: "",
    home: "/",
    lead: "Фактите в молив, срещнати преди седмица или повече, се връщат. Познаеш ли ги, влизат с мастило.",
    begin: () => api<State>("POST", "/api/recall"),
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

/** A chapter game's result's ways on. While the day's ten wait, the way to them is the one action (the habit comes
 * first), the streak at stake under it, and „Още десет въпроса“ a quiet link beside the way back; once the day is
 * played, „Още десет въпроса“ is the action, and the way back is to the chapter. */
function nextOf(d: DayWaits | null, again: () => void, chapter: string): { main: Child; also: Child[] } {
  const book = h("a", { class: "link tap", href: `/almanac/${chapter}` }, "Към темата");
  if (!d) return { main: h("button", { class: "btn primary big", onclick: again }, "Още десет въпроса"), also: [book] };
  return {
    main: [h("a", { class: "btn primary big", href: "/" }, "Към днешния брой"), stakeLine(d.streak, d.spare)],
    also: [h("button", { class: "link tap", onclick: again }, "Още десет въпроса"), book],
  };
}

/** The day's ten, while they wait for the player: the streak (to yesterday) and whether the week would forgive a day
 * missed. */
interface DayWaits {
  streak: number;
  spare: boolean;
}

/** Whether the day's ten still wait for the player (null once played), from Днес's state. */
async function dayWaits(): Promise<DayWaits | null> {
  const t = await api<{ streak: number; spare?: boolean; run: State | null }>("GET", "/api/day");
  return t.run?.done ? null : { streak: t.streak, spare: t.spare ?? true };
}

/** A run of the player's own, as its screen plays it: what it's called and is (`name`, `lead`), how a new one starts
 * (`begin`), and what its end draws (`finished`: `again` plays another, `just` says it was played this moment, so its
 * news is told). */
interface Run {
  /** What kind of game it is: a reload goes on with the one this tab was playing only if it's of this kind. */
  kind: "chapter" | "recall";
  /** The stage its count and its first moment are on (a recall's pencil grey; a chapter's the day's first blue). */
  heat?: Heat;
  name: string;
  /** The chapter it's of (Микс, България too): its start on the chapter's sheet. */
  chapter: string;
  lead: string;
  /** Where „Отказ“ on the count goes back to, if not where the game was opened from: its chapter. */
  home: string;
  begin: () => Promise<State>;
  finished: (s: State, again: () => void, just: boolean) => Child;
}

/** Plays a chapter's run. Opened by a tap, a new one starts after a short count, which the player can cut short or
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
    // Come to by a tap, a new game; else the one this tab was playing, if it's this chapter's and not over.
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
    startHere = async () => {
      screen.show(() =>
        startScreen(
          r.name,
          r.lead,
          left ? { at: left.at, total: left.total, marks: left.trail } : null,
          () => (left ? ready(goOn) : ready()),
          undefined,
          r.chapter,
        ),
      );
    };
    if (tap) return ready();
    await startHere();
  })();
  return h("div", null, screen);
}
