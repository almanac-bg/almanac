// Дуел: two friends on the same ten questions, each on their own time (play/duels.go): the player plays first, and the
// friend, told, plays the same ten when they can (seven days); whoever plays second sees both at once. A duel is played
// as any game is (game/run.ts), with the other's answers beside the player's once they've given theirs. It starts from
// a friend's row, their profile or a rematch. One address holds the invitation, run, wait and result, including
// when opened from Приятели or from the notification sent to the first player.

import { news } from "../game/news.ts";
import { getReady, playRun, shownHere, starting } from "../game/run.ts";
import type { State } from "../game/types.ts";
import { type ApiError, api } from "../lib/api.ts";
import { type Child, effect, h, lifetime, onCleanup, slot } from "../lib/dom.ts";
import { backOut, byTap, go, hold, title } from "../lib/router.ts";
import { withWord } from "../lib/words.ts";
import { player, user } from "../state.ts";
import { failure, type Look } from "../ui.ts";
import { duelEnd, duelStart } from "./duelpage.ts";
import { missing } from "./missing.ts";
import { nameFirst } from "./name.ts";
import { signIn } from "./signin.ts";

/** How one question of a duel went for one side: right, or close (not right), and whether nothing was given; never
 * when it was answered (play.DuelMark: a duel isn't a race). */
export interface DuelMark {
  right: boolean;
  close?: boolean;
  /** What the answer was worth, 0 to 100. */
  points?: number;
  missed?: boolean;
}

export interface Side {
  name: string;
  tag?: string;
  /** The side's score (play.DuelSide.Points): more wins, the same is a draw. */
  points: number;
  done: boolean;
  look?: Look;
  /** A player who has gone since (play.DuelSide.Gone): their game went with them, so their score isn't known. */
  gone?: boolean;
  /** How each question went, of a duel the player has played their side of: the player's own; the other's once
   * there's a result (while the player plays, the run has the other's as far as they've come: State.against). */
  marks?: DuelMark[];
}

/** A duel as the player sees it (play.DuelView): theirs to play (sent to them, or their own side not finished), sent
 * and waiting for the friend, won, lost, drawn, or expired (not played in time: `lapsed` says by whom; or, from
 * before, cut off). */
export interface DuelView {
  id: number;
  state: "yours" | "theirs" | "won" | "lost" | "draw" | "expired";
  opponent?: Side;
  you?: Side;
  /** The player played first (sent it). */
  first?: boolean;
  runId?: number;
  createdAt: number;
  endedAt?: number;
  /** When an open duel lapses. */
  until?: number;
  lapsed?: "you" | "they";
  /** All finished duels between these two players, including this one if it has a result. */
  record?: { won: number; lost: number; drawn: number };
  /** Available for a rematch only while the opponent is a friend. */
  friendId?: number;
}

/** The player's duels, as Приятели lists them (play.Duels). */
export interface Duels {
  yours: DuelView[];
  theirs: DuelView[];
  played: DuelView[];
  /** How many the player has played in all (the list holds the last ten: the rest a page at a time, play.DuelsPlayed). */
  playedAll: number;
}

/** A page of the player's duels played (play.PlayedPage). */
export interface PlayedPage {
  duels: DuelView[];
  page: number;
  pages: number;
}

/** One of the player's duels. */
const oneDuel = async (id: number) => (await api<{ duel: DuelView }>("GET", `/api/duels/${id}`)).duel;

/** Starts a duel with a friend (by their id); the player made first if need be, and asked for a name of their own if
 * they still have the one drawn for them (the friend sees it). It says the duel. */
export async function startDuel(friend: number): Promise<DuelView | null> {
  await player();
  if (!(await nameFirst())) return null;
  return (await api<{ duel: DuelView }>("POST", "/api/duels", { friend })).duel;
}

/** Where a duel's card is, in Приятели: the duel named in the address comes first in its group there. */
const cardHref = (id: number) => `/friends?duel=${id}`;

/** A friend's yes to the player's request, as Приятели hears of it (play.AcceptedOf). */
export interface Accepted {
  id: number;
  name: string;
}

/** The friends whose yes was told on this page already: Приятели drawn again doesn't say it twice. */
const toldHere = new Set<number>();

/** Tells a friend's yes once, wherever the player is signed in (the server keeps it as told, play.ToldAccepted):
 * whether it's news here. */
function toldOnce(friend: number): boolean {
  if (toldHere.has(friend)) return false;
  toldHere.add(friend);
  api("POST", `/api/friends/${friend}/told`).catch(() => {});
  return true;
}

/** A friend said yes to the player's request: said once, in Приятели, over the friends. */
export function acceptedLine(a?: Accepted | null): Child {
  if (!a || !toldOnce(a.id)) return null;
  return h("p", { class: "notice accepted-notice", role: "status" }, `${a.name} прие поканата ти за приятелство.`);
}

/** The duel isn't this player's, as far as the server can tell: signed out (another phone, another browser), or in a
 * profile kept with an email they haven't signed in with here. Signing in opens it. */
function notHere(signedIn: () => void): Child {
  const u = user.peek();
  if (u?.email)
    return h(
      "section",
      { class: "screen" },
      h(
        "div",
        { class: "intro" },
        h("p", { class: "kicker" }, "Дуел"),
        h("h1", null, "Не намираме този дуел"),
        h("p", { class: "lead" }, "Може да е в друг профил или вече да не съществува."),
      ),
      h("a", { class: "btn primary big", href: "/friends" }, "Към Приятели"),
    );
  effect(() => {
    if (user()?.email) signedIn();
  });
  return h(
    "section",
    { class: "screen" },
    h(
      "div",
      { class: "intro" },
      h("p", { class: "kicker" }, "Дуел"),
      h("h1", null, "Дуелът е в профила ти"),
      h("p", { class: "lead" }, "Влез с имейла си, за да видиш дуела."),
    ),
    h("section", { class: "card" }, signIn({ form: "duel" })),
  );
}

/** What a duel is called over its game: „Дуел с Мария“. */
const duelName = (d: DuelView): string => `Дуел ${withWord(d.opponent?.name ?? "")}`;

/** Only a tap on a result counts straight into the next duel. No reload, link or trip through history starts it. */
let rematch: { duel: DuelView; heading: string } | undefined;

export function duelOne(params: string[]) {
  title("Дуел");
  const id = Number(params[0]);
  const screen = slot(() => h("p", { class: "muted" }, "…"));
  const life = lifetime();
  const next = byTap() && rematch?.duel.id === id ? rematch : undefined;
  rematch = undefined;

  const again = async (friend: number, previous: DuelView) => {
    const duel = await startDuel(friend);
    if (!duel || life.aborted) return;
    rematch = { duel, heading: previous.state === "lost" ? "Реванш" : "Още един дуел" };
    go(`/duel/${duel.id}`);
  };

  // The result can arrive while the sender is still here. Keep their review and any newly earned ink in place.
  const result = (d: DuelView): Child => {
    const poster = slot(() => {
      if (d.state !== "theirs") return duelEnd(d, (friend) => again(friend, d));
      const waiting = lifetime();
      let asking = false;
      const check = async () => {
        if (document.hidden || asking) return;
        asking = true;
        try {
          const now = await oneDuel(id);
          if (waiting.aborted || now.state === "theirs") return;
          if (now.state === "expired" || now.opponent?.gone) return go(cardHref(id), true);
          poster.show(() => duelEnd(now, (friend) => again(friend, now)));
        } catch {
          // A temporary loss of connection leaves the player's score readable.
        } finally {
          asking = false;
        }
      };
      const timer = setInterval(check, 15_000);
      document.addEventListener("visibilitychange", check, { signal: waiting });
      onCleanup(() => clearInterval(timer));
      return duelEnd(d, (friend) => again(friend, d));
    });
    return h("div", { class: "duel-finish" }, poster, d.runId ? news(d.runId) : null);
  };

  const ready = (d: DuelView, s: State | null) => {
    if (s?.question && shownHere(s.id)) return play(d, s);
    const begin = () => {
      if (s?.at || s?.question) return void start(d);
      hold();
      screen.show(() =>
        getReady(
          duelName(d),
          () => void start(d),
          () => backOut("/friends", () => ready(d, s)),
          (clock) => duelStart(d, s, clock.begin, clock, next?.heading),
        ),
      );
    };
    if (next && !s?.at && !s?.question) return begin();
    screen.show(() => duelStart(d, s, begin));
  };

  const start = async (d: DuelView) => {
    screen.show(starting);
    try {
      const now = (await api<{ duel: DuelView }>("POST", `/api/duels/${d.id}/play`, {})).duel;
      if (life.aborted) return;
      if (now.state !== "yours") return void load(Promise.resolve(now));
      const s = await api<State>("GET", `/api/runs/${now.runId}`);
      if (!life.aborted) play(now, s);
    } catch (err) {
      if (life.aborted) return;
      if ((err as ApiError).code === "duel_over") {
        // The game can have ended on another device. Between expiry and the next sweep it can still
        // be listed as playable. In that case show the reason instead of inviting the player again.
        return void load(
          oneDuel(id).then((now) => {
            if (now.state === "yours") throw err;
            return now;
          }),
        );
      }
      screen.show(() => failure(err, () => void start(d), ["/friends", "Към Приятели"]));
    }
  };

  // The server settles a duel before returning the final answer. Read its score while that answer is on screen.
  const play = (d: DuelView, s: State) => {
    let ahead: Promise<DuelView | null> | undefined;
    screen.show(() =>
      playRun(
        s,
        () => {
          void load(ahead);
          return h("p", { class: "muted" }, "Резултатът идва…");
        },
        duelName(d),
        d.opponent?.name ?? "",
        () => {
          ahead = oneDuel(id).catch(() => null);
        },
      ),
    );
  };

  const load = async (ahead?: Promise<DuelView | null>) => {
    try {
      const d = (await ahead) ?? (await oneDuel(id));
      if (life.aborted) return;
      if (d.state === "expired" || d.opponent?.gone) return go(cardHref(id), true);
      if (d.state !== "yours") return screen.show(() => result(d));
      const s = d.runId ? await api<State>("GET", `/api/runs/${d.runId}`) : null;
      if (life.aborted) return;
      if (s?.done) {
        // The last question ran out on another device, or settlement is being retried on the server.
        const now = await oneDuel(id);
        if (life.aborted) return;
        if (now.state !== "yours") return void load(Promise.resolve(now));
        return screen.show(() =>
          h(
            "div",
            { class: "stack" },
            h("p", { role: "status" }, "Изчакваме резултата."),
            h("button", { class: "btn", onclick: () => void load() }, "Обнови"),
            h("a", { class: "link", href: "/friends" }, "Към Приятели"),
          ),
        );
      }
      ready(d, s);
    } catch (err) {
      if (life.aborted) return;
      const code = (err as ApiError).code;
      if (code === "duel_gone") return screen.show(missing);
      if (code === "signed_out" || code === "no_duel") return screen.show(() => notHere(() => void load()));
      screen.show(() => failure(err, () => void load(), ["/friends", "Към Приятели"]));
    }
  };
  void load(next ? Promise.resolve(next.duel) : undefined);
  return h("div", null, screen);
}
