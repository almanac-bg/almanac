// What the whole app shares: who's playing, and the chapters. The server puts both in the page (lib/boot.ts); who's
// playing is kept true to the session's cookie by fresh.ts.

import { api, forget } from "./lib/api.ts";
import { boot } from "./lib/boot.ts";
import { effect, onCleanup, signal, untracked } from "./lib/dom.ts";
import { path } from "./lib/router.ts";
import { play } from "./lib/sound.ts";

export interface User {
  id: number;
  name: string;
  /** The player's tag, without the @: how friends find them. */
  tag: string;
  email?: string;
  admin?: boolean;
  /** Still the name drawn for them (an animal and three digits): asked for one of their own (screens/name.ts). */
  drawn?: boolean;
}

export interface Chapter {
  id: string;
  name: string;
}

export const user = signal<User | null>(boot.user ?? null);
/** The last question given up on this device (game/run.ts), forgotten with its player. */
export const givenUpKey = "almanac.givenUp";
// What the server answered for one player isn't another's to draw: a sign-in, a sign-out, a game brought here forget it
// (api.ts, lastOf).
let whose = user.peek()?.id ?? 0;
effect(() => {
  const id = user()?.id ?? 0;
  if (id !== whose) {
    forget();
    try {
      localStorage.removeItem(givenUpKey);
    } catch {
      // No storage here.
    }
  }
  whose = id;
});
export const chapters: Chapter[] = boot.chapters ?? [];
/** Every chapter at once (play.MixChapter): what a duel draws from, and a game of all of them kept from before. */
const mix: Chapter = { id: "mix", name: "Всички теми" };
/** Every chapter a game can be of, the bank's and every chapter at once: for naming a game's chapter. */
export const chaptersAndMix: Chapter[] = [...chapters, mix];
/** The key browsers subscribe to notifications with ("": none here). */
export const pushKey = boot.push ?? "";

/** A guest on its way: one, however many ask for the player meanwhile (a double tap on a first „Започни“). */
let making: Promise<User> | null = null;

/** The player, made a guest first if they have no account yet (the first time they play). */
export function player(): Promise<User> {
  const u = user.peek();
  if (u) return Promise.resolve(u);
  making ??= api<{ user: User }>("POST", "/api/guest", {})
    .then((r) => {
      user.set(r.user);
      return r.user;
    })
    .finally(() => {
      making = null;
    });
  return making;
}

/** The animals a new player is given one of, by their id (play.Starters): their avatar until they choose one; and
 * the one shown for someone without one of their own, by their name (ui.ts, avatar). */
export const starters = ["fox", "bear", "cat", "hare", "hedgehog", "dog", "deer", "stork", "frog"];

/** The player's avatar as the server last said it (the page's, a sign-in's, a choice made since: screens/avatar.ts),
 * or "", and whose it is: a sign-in, a sign-out, a game brought here make the player another, whose it isn't. */
const avatarSaid = signal({ id: boot.user?.id ?? 0, avatar: boot.avatar ?? "" });

/** The player's avatar, as the corner of every page shows it: as the server said for this player, or the one a new
 * player is given; never the player's before. */
export const look = (): string => {
  const said = avatarSaid();
  const u = user();
  if (!u) return "";
  return (said.id === u.id && said.avatar) || starters[u.id % starters.length] || "";
};

/** The player's avatar, chosen just now, or said by the server as they signed in (`id`: whose). */
export const setLook = (avatar: string, id = user.peek()?.id ?? 0) => avatarSaid.set({ id, avatar });

/** Днес is a new visitor's cover (the day alone, before any game begun: screens/today.ts): the frame's places step
 * aside. */
export const cover = signal(false);

/** What became of the profile just now, said once where the player lands, on Днес or Профил: deleted (Настройки), a
 * game brought from another browser (screens/keep.ts), a profile signed in to (screens/signin.ts, signInPage). */
export const notice = signal("");

/** Whether something has come to Приятели since the player last looked there, on any device (play.FriendsNews): a
 * friend request, a duel sent to them, a result of one of their duels. The dot on Приятели: news, not what waits there. */
export const friendsNews = signal(false);

/** How many things in Приятели wait for the player (play.FriendsWaiting): friend requests to answer, and friends' duels
 * to play. The number on Приятели: unlike the dot, a look doesn't clear it; only an answer, or a duel played, does. */
export const friendsWaiting = signal(0);

/** How many looks at Приятели have gone to the server (sawFriends), and the last on its way: a look for news begun
 * before one doesn't count. */
let looks = 0;
let looked: Promise<unknown> = Promise.resolve();

/** The player looks at Приятели (opens it, or is on it as news comes): what has come there is seen, on every device
 * (POST /api/friends/seen), and the dot goes at once. */
export function sawFriends(): void {
  friendsNews.set(false);
  looks++;
  looked = api("POST", "/api/friends/seen", {}).catch(() => {});
}

/** How many parts of the screen hold that a game is under way (playingWhile), and whether any does. */
let holds = 0;
const held = signal(false);

/** A game is under way on the screen: nothing else asks for the player's attention then (a friend's request's ping),
 * the header and the bar of places step aside on a phone, and the page isn't loaded anew under it (fresh.ts).
 * Only read: what shows a game holds it (playingWhile). */
export const playing: (() => boolean) & { peek(): boolean } = Object.assign(() => held(), { peek: () => held.peek() });

/** Holds that a game is under way for as long as the current scope lasts and `now` says so: a game's count, the
 * moment its first question is on its way, its questions. Each part holds it for itself, and it's let
 * go once none does: a part handing the screen to the next (the count to the question) takes it again before the
 * moment is over, so the header doesn't come back between them. */
export function playingWhile(now: () => boolean = () => true): void {
  effect(() => {
    if (!now()) return;
    holds++;
    held.set(true);
    onCleanup(() => {
      holds--;
      queueMicrotask(() => {
        if (!holds) held.set(false);
      });
    });
  });
}

/** Looks again, now, whether something has come to Приятели, and how much waits there (after a request answered,
 * say). */
export function checkNews(): Promise<void> {
  return lookNow();
}
let lookNow: () => Promise<void> = async () => {};

/** How long between two looks for news in Приятели: half a minute, twice as long after each that found nothing new,
 * up to five minutes. */
const lookEvery = 30_000;
const lookAtMost = 300_000;

/** Looks, while the page is in view and no game is under way, whether something has come to Приятели since the player
 * last looked there (friendsNews): every half minute, less often while nothing changes (lookEvery); and again at once
 * each time the page comes back into view, and each time a game ends. News lights the dot with a ping (never over a
 * question), once: more news while it's lit stays quiet. On Приятели itself, news is seen as it comes. */
export function watchNews(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let quiet = 0; // looks in a row that found nothing new
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => lookNow(), Math.min(lookEvery * 2 ** quiet, lookAtMost));
  };
  lookNow = async () => {
    if (!user.peek()) {
      // Signed out, or the account deleted: its news goes with it.
      friendsNews.set(false);
      friendsWaiting.set(0);
      return;
    }
    // Hidden, or in a game (whose end looks again): no asking, nor any sound over a question.
    if (document.hidden || playing.peek()) return;
    try {
      await looked; // a look at Приятели on its way counts first
      const before = looks;
      const r = await api<{ news: boolean; waiting?: number }>("GET", "/api/friends/news");
      const waiting = r.waiting ?? 0;
      // What waits is the server's to say whatever the player has looked at: kept even when a look came meanwhile.
      const same = waiting === friendsWaiting.peek();
      friendsWaiting.set(waiting);
      if (before === looks) {
        quiet = r.news === friendsNews.peek() && same ? Math.min(quiet + 1, 4) : 0;
        if (r.news && !friendsNews.peek() && !playing.peek()) play("ping"); // never over a question
        if (r.news && path.peek() === "/friends") sawFriends();
        else friendsNews.set(r.news);
      }
    } catch {
      // Offline for a moment: the next look will tell.
    }
    later();
  };
  effect(() => {
    user();
    if (!playing()) untracked(lookNow);
  });
  document.addEventListener("visibilitychange", () => {
    quiet = 0;
    lookNow();
  });
}
