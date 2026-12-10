// Вечерта (/evening), the day's live hall at 21:00, on the night's stage (play/evening.go has the rules). Its moments:
// shut (when it is, and Вечерният брой), the day not played yet (the day first), the hall open (a ring of faces, the
// countdown in its middle, the friends in it), too few at 21:00, a question (the faces still in over it, its round,
// the seconds, the question and its answers as the day's run draws them), its answer, the cut (who goes on, the hall
// thinning; the final's two), and the end (the place, the winner, tomorrow). The page sits the player down by itself
// as the hall opens (after 21:00, to watch), and asks the server at each of the evening's moments, and every second
// besides; the clock is the server's.
//
// Днес carries two lines of it: on the day's result, when tonight's is (eveLine); on the next day's cover, the place
// last night (lastNight).

import {
  countdownWords,
  type Evening,
  type EveningLine,
  type EveQuestion,
  endOf,
  type HallFace,
  leftWords,
  lineWords,
  type Moment,
  momentOf,
  nextAsk,
  type Paper,
  placeWords,
  roundWords,
  untilWords,
  type Who,
} from "../game/evening.ts";
import { firstNames, shortName } from "../game/knew.ts";
import { ask as askView, wholeWords } from "../game/questions.ts";
import { shareWordsOut } from "../game/share.ts";
import type { Answer, View } from "../game/types.ts";
import { api, errorText, keepAnswer, lastOf, serverNow } from "../lib/api.ts";
import { type Child, computed, effect, h, lifetime, onCleanup, signal, untracked } from "../lib/dom.ts";
import { onStage } from "../lib/heat.ts";
import { ordinal } from "../lib/ordinal.ts";
import { title } from "../lib/router.ts";
import { formatNumber, quoted, weekday } from "../lib/words.ts";
import { playingWhile, user } from "../state.ts";
import { avatar, chip, failure, leaf } from "../ui.ts";

/** The time of day of a moment, in Bulgaria: „21:00“. */
const clockAt = (ms: number): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", minute: "2-digit" }).format(
    new Date(ms),
  );

/** The page's address, as the hall's link is shared. */
const hallLink = () => `${location.origin}/evening`;

export function evening(): Child {
  title("Вечерта");
  onStage("night");
  const life = lifetime();
  const st = signal<Evening | null>(lastOf<Evening>("/api/evening") ?? null);
  const now = signal(serverNow());
  const problem = signal<unknown>(null);
  // A seat that couldn't be taken: why, said on the page, and when to try again (sooner first, then less often).
  const seatTrouble = signal<unknown>(null);
  let seatAgain = 0;
  let seatWait = 5000;
  let timer = 0;
  let asking = false;
  const look = async () => {
    window.clearTimeout(timer);
    if (asking) return;
    asking = true;
    try {
      let e = await api<Evening>("GET", "/api/evening");
      if (life.aborted) return;
      // In the hall by itself: the day played, the hall open or the game on (after 21:00, to watch).
      const m = momentOf(e, serverNow()).is;
      const free = m === "open" || m === "question" || m === "closing" || m === "answer" || m === "cut";
      if (user.peek() && e.played && !e.me?.seat && free && Date.now() >= seatAgain) {
        try {
          e = await api<Evening>("POST", "/api/evening/seat", {});
          seatTrouble.set(null);
          seatWait = 5000;
        } catch (err) {
          if (life.aborted) return;
          seatTrouble.set(err);
          seatAgain = Date.now() + seatWait;
          seatWait = Math.min(seatWait * 2, 60_000);
        }
        if (life.aborted) return;
      }
      keepAnswer("/api/evening", e);
      st.set(e);
      problem.set(null);
    } catch (err) {
      if (!life.aborted) problem.set(err);
    } finally {
      asking = false;
      ahead();
    }
  };
  // The next look: at the evening's next moment, and meanwhile every second while the hall waits or plays (its
  // faces, a clock gone astray), once a minute while it's shut.
  const ahead = () => {
    if (life.aborted) return;
    const e = st.peek();
    const t = serverNow();
    const m = e ? momentOf(e, t).is : "closed";
    const every = problem.peek() ? 3000 : ["closed", "first", "few", "end", "off"].includes(m) ? 60_000 : 1000;
    const next = e ? nextAsk(e, t) - t : every;
    timer = window.setTimeout(look, Math.max(150, Math.min(next, every)));
  };
  const tick = window.setInterval(() => now.set(serverNow()), 250);
  onCleanup(() => {
    window.clearTimeout(timer);
    window.clearInterval(tick);
  });
  const seen = () => {
    if (!document.hidden) look();
  };
  document.addEventListener("visibilitychange", seen);
  onCleanup(() => document.removeEventListener("visibilitychange", seen));
  look();

  const moment = computed<Moment | null>(() => {
    const e = st();
    return e ? momentOf(e, now()) : null;
  });
  // The screen is drawn anew only as the moment changes (a step's question, its clock out and its answer are one
  // screen); within it, what counts down or comes from the server follows them. A step whose question hasn't come yet
  // (a cut whose outcome hasn't) keeps the screen before it, for the moment it takes to come.
  let held: { key: string; m: Moment | null } = { key: "", m: null };
  const scene = computed(() => {
    const m = moment();
    const e = st();
    if (!m || !e) {
      held = { key: problem() ? "problem" : "", m: null };
      return held;
    }
    let key: string = m.is;
    if ("k" in m) {
      const q = e.q?.n === m.k ? e.q : undefined;
      const ready = m.is === "cut" ? q?.out !== undefined : !!q;
      if (!ready) {
        // A screen drawn before stays the moment it takes; with none (come back mid-game, the page's last answer an
        // older step's), a wait, drawn again as the question comes.
        if (held.m) return held;
        key = `wait ${m.k}`;
        if (key !== held.key) held = { key, m: null };
        return held;
      }
      key = m.is === "cut" ? `cut ${m.k}` : `step ${m.k}`;
    }
    if (key === held.key) return held;
    held = { key, m };
    return held;
  });
  return h(
    "div",
    { class: "eve-page" },
    () => {
      const err = seatTrouble();
      return err ? h("p", { class: "eve-note eve-trouble", role: "status" }, `${errorText(err)} Опитваме пак.`) : null;
    },
    () => {
      const { m } = scene();
      return untracked(() => {
        const e = st.peek();
        if (!e || !m) return problem() ? failure(problem(), look) : h("p", { class: "muted eve-wait" }, "…");
        if (!("k" in m)) return lobby(e, m, now, st);
        // A question has the screen to itself; the cut between them is the hall's page again, under the frame.
        if (m.is === "cut") return cut(e, m.k);
        playingWhile();
        return step(e, m.k, moment, st, now);
      });
    },
  );
}

/** The masthead over the hall: live while the hall is open or the game on (its dot red), and when („Неделя, 21:00“),
 * or the round; plain when nothing is live (shut, too few, called off, over), the day alone: the page says the time
 * once, where it counts. */
function masthead(e: Evening, right?: Child, live = true): HTMLElement {
  return h(
    "p",
    { class: "masthead eve-mast" },
    live ? h("span", null, h("i", { class: "live", "aria-hidden": "true" }), "Игра на живо") : null,
    h("span", null, right ?? (live ? `${weekday(e.day)}, ${clockAt(e.starts)}` : weekday(e.day))),
  );
}

/** Where the i-th of n faces sits round the ring, as a share of the turn: the golden step round it, so that the
 * first few of any number are spread all round (those still in come first: a cut thins the hall evenly, never in one
 * arc), the first at the top. */
export function seatAt(i: number, n: number): number {
  if (n < 2) return 0;
  let step = Math.round(n * 0.381966);
  while (gcd(step, n) !== 1) step++;
  return ((i * step) % n) / n;
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** The faces of a hall, the player's own first (if they're in it). */
function facesOf(e: Evening, mine: number | undefined): HallFace[] {
  const faces: HallFace[] = [...e.ring];
  if (mine === undefined) return faces;
  const at = faces.findIndex((f) => f.face === mine);
  const me = at >= 0 ? faces.splice(at, 1)[0] : { face: mine, out: e.me?.out };
  if (at < 0) faces.pop();
  return me ? [me, ...faces] : faces;
}

/** The hall's ring: up to its count of faces round a paper disc, big and close as a crowd, the player's own first,
 * at the top, ringed in gold (if they have a seat), those out dimmed; `mid` in its middle. */
function ring(e: Evening, mid: Child, outBy = Number.POSITIVE_INFINITY, seen = new Set<number>()): HTMLElement {
  const mine = e.me?.seat && !e.me.late ? e.me.face : undefined;
  const faces = facesOf(e, mine);
  const few = faces.length <= 12;
  const hall = h("div", { class: few ? "hall few" : "hall", "aria-hidden": "true" });
  faces.forEach((f, i) => {
    const turn = seatAt(i, faces.length);
    const a = turn * 2 * Math.PI;
    // two rings, staggered, as a crowd sits (one, for a few)
    const r = few ? 42 : Math.round(turn * faces.length) % 2 === 0 ? 45 : 34;
    const out = f.out && f.out <= outBy;
    const seat = h(
      "span",
      {
        class: ["seat", f.face === mine ? "you" : "", out ? "out" : "", seen.has(f.face) ? "" : "new"]
          .filter(Boolean)
          .join(" "),
        style: {
          left: `${(50 + r * Math.sin(a)).toFixed(2)}%`,
          top: `${(50 - r * Math.cos(a)).toFixed(2)}%`,
          "animation-delay": `${Math.round((i * 500) / faces.length)}ms`,
        },
      },
      avatar(f.face),
    );
    hall.append(seat);
    seen.add(f.face);
  });
  hall.append(h("div", { class: "hall-mid" }, mid));
  return hall;
}

/** The hall before and around the game: shut, the day first, open, too few, called off, and the end. */
function lobby(e: Evening, m: Moment, now: () => number, st: { (): Evening | null; peek(): Evening | null }): Child {
  const title = h("h1", { class: "eve-h" }, "Вечерта");
  const about = h(
    "p",
    { class: "eve-sub" },
    "Цяла България, в една зала. Всеки кръг половината продължават, до финал на двама.",
  );
  const at = clockAt(e.starts);
  const seen = new Set<number>();
  // The hall as people come in, each new face sitting down; while it plays, how many are still in.
  const live = () => {
    const s = st() ?? e;
    return untracked(() =>
      ring(
        s,
        now() < s.starts || !s.dealt
          ? [
              h("b", null, () => countdownWords(s.starts - now())),
              h("span", null, () => (s.starts - now() > 0 ? "до началото" : "започваме")),
            ]
          : [h("b", null, String(s.in)), h("span", null, "играят")],
        Number.POSITIVE_INFINITY,
        seen,
      ),
    );
  };
  switch (m.is) {
    case "closed":
      return h(
        "section",
        { class: "evening" },
        masthead(e, undefined, false),
        title,
        about,
        h(
          "div",
          { class: "hall bare" },
          h("div", { class: "hall-mid" }, h("b", null, at), h("span", null, "тази вечер")),
        ),
        h(
          "p",
          { class: "eve-note" },
          () => `Залата отваря в ${clockAt(e.opens)}, след ${untilWords(e.opens - now())}.`,
        ),
        e.played ? paper(e.paper) : dayFirst(e, now),
      );
    case "first":
      return h("section", { class: "evening" }, masthead(e), title, about, live, dayFirst(e, now));
    case "open":
      return h(
        "section",
        { class: "evening" },
        masthead(e),
        title,
        about,
        live,
        () => {
          const s = st();
          const names = firstNames(s?.friends ?? []);
          if (names.length)
            return h(
              "p",
              { class: "eve-friends" },
              h("b", null, listWords(names)),
              names.length === 1 ? " е в залата" : " са в залата",
            );
          const n = s?.seats ?? 0;
          return h("p", { class: "eve-friends" }, n === 1 ? "В залата си ти." : `В залата сте ${n}.`);
        },
        paper(e.paper),
      );
    case "few":
      return few(e, at);
    case "off":
      return h(
        "section",
        { class: "evening" },
        masthead(e, undefined, false),
        title,
        h(
          "p",
          { class: "eve-sub" },
          e.ended
            ? "Тази вечер играта спря по средата. Грешката е наша."
            : "Тази вечер играта не можа да започне. Грешката е наша.",
        ),
        ring(e, [h("b", null, at), h("span", null, "утре")]),
        h("a", { class: "ghost wide eve-go", href: "/" }, "Към Днес"),
      );
    default:
      return end(e, at);
  }
}

/** Names in a line: „Мария“, „Мария и Калин“, „Мария, Калин и Деси“; past four, „и още N“. */
function listWords(names: string[]): string {
  if (names.length > 4) return `${names.slice(0, 3).join(", ")} и още ${names.length - 3}`;
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} и ${names[names.length - 1]}`;
}

/** The day first: the hall is for one who has played it, said by the time (before the hall opens, with it open,
 * the game on), and the day's ten one tap away. */
function dayFirst(e: Evening, now: () => number): Child {
  return h(
    "div",
    { class: "eve-first" },
    h("p", { class: "body-text" }, () => {
      const t = now();
      // The time is in the disc over it: said once.
      if (t < e.opens) return "Залата е за изигралите деня. Първо днешните 10.";
      if (t < e.starts) return "Залата е за изигралите деня. Изиграй днешните 10 и влез.";
      return "Играе се сега. Изиграй днешните 10 и гледай до края.";
    }),
    h("a", { class: "slab paper", href: "/" }, "Играй днешните 10"),
    h("p", { class: "eve-note" }, "Вечерният брой се вижда, след като изиграеш деня."),
  );
}

/** Вечерният брой: the day's question that tripped Bulgaria up, how few knew it, the wrong answer most gave, the
 * right one. */
function paper(p: Paper | undefined): Child {
  if (!p) return null;
  const right =
    p.truth !== undefined
      ? p.truth
        ? "Твърдението е вярно."
        : "Твърдението не е вярно."
      : `Вярно: ${p.number !== undefined ? formatNumber(p.number) + (p.unit ? ` ${p.unit}` : "") : (p.right ?? "")}.`;
  return h(
    "section",
    { class: "paper eve-paper" },
    h("p", { class: "label" }, "Вечерният брой"),
    h("h2", null, "Въпросът, който спъна България днес"),
    h("p", { class: "eq" }, wholeWords(p.text)),
    h(
      "p",
      null,
      p.known === 0 ? "Никой не го знаеше." : `${p.known < 50 ? "Само " : ""}${p.known} % го знаеха.`,
      p.wrong ? ` ${p.wrongShare} % казаха ${quoted(p.wrong)}.` : "",
      ` ${right}`,
    ),
  );
}

/** Too few at 21:00: no game, said as it is, the faces that came, and the hall's link to bring someone tomorrow. */
function few(e: Evening, at: string): Child {
  const said = signal("");
  const mine = e.me?.seat && !e.me.late;
  const words =
    e.seats === 1 && mine
      ? `Тази вечер в залата си само ти. Утре в ${at} — доведи приятел.`
      : e.seats === 0
        ? `Тази вечер никой не влезе в залата. Утре в ${at} — доведи приятел.`
        : `Тази вечер в залата беше само един човек. Утре в ${at} — доведи приятел.`;
  return h(
    "section",
    { class: "evening" },
    masthead(e, undefined, false),
    h("h1", { class: "eve-h" }, "Вечерта"),
    h("p", { class: "eve-sub" }, words),
    ring(e, [h("b", null, String(e.seats)), h("span", null, "в залата")]),
    h(
      "button",
      {
        class: "slab paper",
        type: "button",
        onclick: async () => {
          const r = await shareWordsOut(
            `Вечерта в АЛМАНАХ: цяла България в една зала, всеки ден в ${at}. ${hallLink()}`,
          );
          said.set(r === "copied" ? "Връзката е копирана." : typeof r === "object" ? r.text : "");
        },
      },
      "Сподели залата",
    ),
    h("p", { class: "eve-note", role: "status" }, said),
  );
}

/** The end: the player's place, big, of how many, under it their own face; who won, by name and face (the winner
 * themself in gold, a moment of their own); tomorrow. */
function end(e: Evening, at: string): Child {
  const me = e.me;
  const winners = e.winners ?? [];
  const mine = me?.seat && !me.late ? me.face : undefined;
  const won = !!me?.place && me.place === 1 && winners.some((w) => w.face === mine);
  const others = winners.filter((w) => w.face !== mine);
  const named = others.filter((w) => w.name).map((w) => shortName(w.name));
  return h(
    "section",
    { class: won ? "evening eve-end won" : "evening eve-end" },
    masthead(e, undefined, false),
    me?.place && mine !== undefined
      ? [
          h(
            "h1",
            { class: "eve-place" },
            h("b", null, ordinal(me.place, "n")),
            h("span", null, ` място от ${e.of ?? e.seats}`),
          ),
          h("div", { class: "eve-me", "aria-hidden": "true" }, avatar(mine, { size: "l" })),
          won && !others.length ? h("p", { class: "eve-won" }, "Ти спечели Вечерта.") : null,
        ]
      : h("h1", { class: "eve-h" }, "Вечерта"),
    others.length
      ? h(
          "div",
          { class: "eve-winner" },
          h(
            "div",
            { class: "eve-winner-faces", "aria-hidden": "true" },
            others.map((w) => avatar(w.face)),
          ),
          h(
            "p",
            null,
            won
              ? `Първи сте ти и ${named[0] ?? "още някой"}.`
              : others.length > 1
                ? named.length
                  ? `Първи са ${listWords(named)}.`
                  : "Финалът завърши наравно."
                : named[0]
                  ? ["Спечели ", h("b", null, named[0]), "."]
                  : "Вечерта има победител.",
          ),
        )
      : null,
    h("p", { class: "eve-when" }, `Утре в ${at}`),
    h("a", { class: "ghost wide eve-go", href: "/" }, "Към Днес"),
  );
}

/** Whether the player is still in the game at step k (a seat taken by 21:00, not out before it). */
const inAt = (e: Evening, k: number) => !!e.me?.seat && !e.me.late && (!e.me.out || e.me.out > k);

/** A step: the faces still in over it, its round and seconds (or that the player is watching), the question and its
 * answers; once the clock is out, locked; once settled, the answer, as the day's run marks it. */
function step(
  e: Evening,
  k: number,
  moment: () => Moment | null,
  st: { (): Evening | null; peek(): Evening | null },
  now: () => number,
): Child {
  const q = e.q?.n === k ? e.q : undefined;
  if (!q) return h("p", { class: "muted" }, "…");
  const playing = inAt(e, k);
  const shown = performance.now();
  const mine = signal<number | undefined>(e.me?.pick);
  const sent = signal("");
  const open = () => {
    const m = moment();
    return m?.is === "question" && m.k === k;
  };
  const locked = signal(true);
  effect(() => locked.set(!playing || mine() !== undefined || !open()));
  const view: View =
    q.type === "truefalse" ? { type: "truefalse", text: q.text } : { type: "choice", text: q.text, choices: q.choices };
  const submit = (a: Answer) => {
    if (locked.peek()) return;
    const pick = "pick" in a ? a.pick : "truth" in a ? (a.truth ? 0 : 1) : -1;
    mine.set(pick);
    const at = Math.round(performance.now() - shown);
    const send = (left: number): Promise<void> =>
      api("POST", "/api/evening/answer", { n: k, pick, at }).then(
        () => {},
        (err) => {
          if (left > 0 && open()) return send(left - 1);
          sent.set(errorText(err));
        },
      );
    send(2);
  };
  const asked = askView(view, submit, locked);
  // Answered before the page came again (a reload): the answer marked as the tap marked it, the rest locked
  // (review 2026-12-10: the buttons looked live, and nothing said the answer was in).
  const given = mine.peek();
  if (playing && given !== undefined && asked.node instanceof Element)
    asked.node.querySelectorAll(".option")[given]?.classList.add("picked");
  // The answer, once the server has settled it: marked as the day's run marks it, the player's own with it.
  let revealed = false;
  effect(() => {
    const s = st();
    const now = s?.q?.n === k ? s.q : undefined;
    if (revealed || now?.right === undefined) return;
    revealed = true;
    const given = mine.peek() ?? s?.me?.pick;
    const answer: Answer | null =
      given === undefined ? null : q.type === "truefalse" ? { truth: given === 0 } : { pick: given };
    asked.reveal(q.type === "truefalse" ? { id: "", truth: now.right === 0 } : { id: "", pick: now.right }, answer);
  });
  const secs = () => Math.max(0, Math.ceil((e.starts + k * e.step + e.clock - now()) / 1000));
  // The faces still in, the player's own first in gold (as the hall has them).
  const inNow = facesOf(e, playing ? e.me?.face : undefined).filter((f) => !f.out || f.out > k);
  const two = q.round === 0 && e.two?.length === 2 ? e.two : null;
  return h(
    "article",
    { class: `question eve-question ch-${q.chapter}${playing ? "" : " watching"}` },
    h(
      "div",
      { class: "eve-bar" },
      h(
        "a",
        { class: "game-leave", href: "/", "aria-label": "Към Днес", title: "Към Днес" },
        h("span", { class: "i i-close", "aria-hidden": "true" }),
      ),
      h(
        "p",
        { class: "masthead eve-mast" },
        h("span", null, h("i", { class: "live", "aria-hidden": "true" }), "Вечерта"),
        h("span", null, roundWords(q, e.rounds)),
      ),
      // The clock for everyone in the hall; one watching is told so by the answers, which are not theirs to tap.
      h("span", { class: "eve-secs", role: "timer" }, () => `${secs()} с`),
    ),
    two
      ? h(
          "div",
          { class: "eve-two" },
          two.map((w) => face(w, e)),
        )
      : h(
          "div",
          { class: "eve-strip", "aria-hidden": "true" },
          inNow
            .slice(0, 24)
            .map((f) => h("span", { class: playing && f.face === e.me?.face ? "you" : "" }, avatar(f.face))),
        ),
    h("p", { class: "eve-left" }, two ? "Финал · по-бързият верен отговор печели" : leftWords(q)),
    // The question on the left and its answers on the right on a big screen; one under the other on a phone, the
    // answers at the foot.
    h(
      "div",
      { class: "eve-q-grid" },
      leaf(q.chapter, [chip(q.chapter), h("h1", { class: "ask" }, wholeWords(q.text, true))], "q-leaf"),
      h(
        "div",
        { class: "eve-a-col" },
        h("div", { class: "answering" }, asked.node),
        h("p", { class: "eve-said", role: "status" }, () => {
          if (sent()) return sent();
          const s = st();
          const done = s?.q?.n === k && s.q.right !== undefined;
          if (!playing) return "Гледаш";
          if (!done)
            return moment()?.is === "question" ? "" : mine() === undefined ? "Времето изтече." : "Чакаме останалите…";
          const right = s?.me?.right;
          return mine() === undefined && s?.me?.pick === undefined ? "Без отговор." : right ? "Вярно." : "Грешно.";
        }),
      ),
    ),
  );
}

/** One of the final's two: their face and first name („ти“ for the player). */
function face(w: Who, e: Evening): HTMLElement {
  const you = w.face === e.me?.face;
  return h(
    "span",
    { class: you ? "eve-one you" : "eve-one" },
    avatar(w.face, { size: "l" }),
    h("b", null, you ? "ти" : shortName(w.name)),
  );
}

/** The cut after a round: who goes on, the hall thinning (or the final's two), and where the player stands. */
function cut(e: Evening, k: number): Child {
  const q: EveQuestion | undefined = e.q?.n === k ? e.q : undefined;
  if (!q || q.out === undefined) return h("p", { class: "muted" }, "…");
  const on = q.left - q.out;
  const next = on <= 2 ? "Следва финалът." : `Следва кръг ${k + 2}.`;
  const out = `${q.out === 1 ? "Отпадна" : "Отпаднаха"} ${q.out}.`;
  const me = e.me;
  const said =
    me?.seat && !me.late && me.out === k + 1
      ? h(
          "span",
          null,
          h("b", null, `Отпадна в кръг ${k + 1}.`),
          me.place ? ` ${placeWords(me.place, e.of ?? e.seats)}.` : "",
        )
      : inAt(e, k + 1)
        ? h("span", null, h("b", null, "Продължаваш."), ` ${out} ${next}`)
        : `${out} ${next}`;
  const two = on === 2 && e.two?.length === 2 ? e.two : null;
  return h(
    "section",
    { class: "evening eve-cut" },
    masthead(e, roundWords(q, e.rounds)),
    h("h1", { class: "eve-h" }, two ? "Финал" : "Вечерта"),
    h("p", { class: "eve-sub" }, said),
    two
      ? h(
          "div",
          { class: "eve-two big" },
          two.map((w) => face(w, e)),
        )
      : ring(
          e,
          [h("b", null, String(on)), h("span", null, "продължават")],
          k + 1,
          new Set(e.ring.map((f) => f.face).concat(e.me?.face ?? [])),
        ),
  );
}

/** The evening on the day's result, under the rivals: when tonight's is, the hall open, playing now; the way to it.
 * Once it's over, nothing: the result says nothing of tomorrow, and the place comes on the next day's cover. */
export function eveLine(l: EveningLine | undefined): Child {
  if (!l) return null;
  const life = lifetime();
  const t = signal(serverNow());
  const ends = signal(l.ends);
  const every = window.setInterval(() => t.set(serverNow()), 30_000);
  // When it ends is known for sure only once it's dealt (at 21:00, by the seats then) and once it has: asked again at
  // each, the line goes when the evening does.
  let again = 0;
  const ask = async () => {
    try {
      const e = await api<Evening>("GET", "/api/evening");
      if (life.aborted) return;
      ends.set(endOf(e, ends.peek()));
      t.set(serverNow());
      if (e.ended === undefined || e.ended === null) later(ends.peek() + 1500);
    } catch {
      // the line keeps the end it had
    }
  };
  const later = (at: number) => {
    window.clearTimeout(again);
    if (!life.aborted) again = window.setTimeout(ask, Math.max(1000, at - serverNow()));
  };
  if (serverNow() < l.ends) later(l.starts + 1500);
  onCleanup(() => {
    window.clearInterval(every);
    window.clearTimeout(again);
  });
  return () =>
    t() >= ends()
      ? null
      : untracked(() =>
          h(
            "a",
            { class: "eve-line", href: "/evening" },
            () => (t() >= l.starts ? h("i", { class: "live", "aria-hidden": "true" }) : null),
            h(
              "span",
              { class: "eve-line-words" },
              h("b", null, "Вечерта"),
              h("span", { class: "when" }, () => lineWords(l, t(), clockAt(l.starts))),
            ),
            h("span", { class: "chev", "aria-hidden": "true" }, "›"),
          ),
        );
}

/** Last night's place, on the next day's cover, for a player who had one: a line of what waits there (today.ts,
 * waiting), a way to the hall; a win said as one („Снощи спечели Вечерта.“). Nothing live in it: no red dot. */
export function lastNight(l: EveningLine | undefined): Child {
  if (!l?.last) return null;
  return h(
    "li",
    null,
    h("span", { class: "w-mark" }),
    h(
      "a",
      { class: "eve-last", href: "/evening" },
      l.last.place === 1
        ? "Снощи спечели Вечерта."
        : ["Снощи във Вечерта: ", h("b", null, placeWords(l.last.place, l.last.of)), "."],
    ),
  );
}
