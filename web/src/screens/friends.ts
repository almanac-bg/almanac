// Приятели, one of the three places, one page with no tabs (both in sight at once): requests, the
// duels to play, the friends and the way to add one, the duels sent (waiting for a friend), the duels finished, in
// that order. On a big screen, a spread: who asks, the friends and the way to add one on the left page, the duels on
// the right (to play, sent, finished). Each duel is its card (screens/duelcards.ts); one named in the address
// (`?duel=<id>`: just played, or an old link to it: screens/duel.ts) is first in its group. The day's board is on
// Днес's result (today.ts, dayBoard).

import { news } from "../game/news.ts";
import { shareWordsOut } from "../game/share.ts";
import { type ApiError, api, errorText, lastOf, setIfNew } from "../lib/api.ts";
import { type Child, h, lifetime, onCleanup, type Signal, signal, when } from "../lib/dom.ts";
import { onResize } from "../lib/prefs.ts";
import { go, refreshRows, title } from "../lib/router.ts";
import { withWord } from "../lib/words.ts";
import { checkNews, look, player, sawFriends, user } from "../state.ts";
import {
  avatar,
  emailWords,
  failure,
  formatNumber,
  inSight,
  type Look,
  leaf,
  loading,
  nameWords,
  playerRow,
  profileHref,
  record,
  sheet,
  switchText,
} from "../ui.ts";
import { type Accepted, acceptedLine, type Duels, type DuelView, startDuel } from "./duel.ts";
import { duelGroup } from "./duelcards.ts";
import { noEmail } from "./signin.ts";

interface Friend {
  id: number;
  name: string;
  tag: string;
  avatar?: string;
  won: number;
  lost: number;
  drawn: number;
  /** Three duels the player sent wait for them: no new one until they play one (play.Friend.Full). */
  full?: boolean;
}

/** A friend request: from someone (to you), or to someone or an email address (from you). */
interface Request {
  id: number;
  name?: string;
  tag?: string;
  /** Who asks, as they show to others (play.Look). */
  look?: Look;
  email?: string;
  /** The issue whose shared link it came by (play.AskSharer): to the one asked, said under who asks; to its sender, in
   * place of whom it went to, who stays unnamed unless they say yes. */
  via?: number;
}

interface Friends {
  friends: Friend[];
  requests: { in: Request[]; out: Request[] };
  /** A guest can share their tag and accept requests before they can send one. */
  needsGame: boolean;
  /** A friend said yes to the player's request: told once (play.AcceptedOf). */
  accepted?: Accepted | null;
}

/** Before the first duel, show how two people can play without finding a time to meet. */
function duelIntro(): Child {
  const me = look() || "fox";
  return leaf(
    "general",
    [
      h(
        "div",
        { class: "duel-pair", "aria-hidden": "true" },
        avatar(me),
        h("span", { class: "duel-flash" }),
        avatar(me === "fox" ? "bear" : "fox"),
      ),
      h("h3", null, "Десет въпроса за двама"),
      h("p", null, "В дуела получавате едни и същи въпроси. Всеки играе, когато може. Печели този с повече точки."),
    ],
    "duel-intro",
    {},
  );
}

export function friends(): Child {
  title("Приятели");
  // Opened: what has come here is seen, on every device, and the dot on Приятели goes.
  if (user.peek()) sawFriends();
  const wide = bigScreen();
  // Keep the player's lists in the same frame as the bar even when enlarged text puts them in a
  // single column. A new visitor has only the introduction.
  return h(
    "section",
    { class: () => (user() ? "screen friends-page spread" : "screen friends-page") },
    h("h1", { class: "sr" }, "Приятели"),
    page(wide),
  );
}

/** Keep the reading and tab order of the layout in sight, including when only the text size changes. */
function bigScreen(): Signal<boolean> {
  const query = typeof matchMedia === "function" ? matchMedia("(min-width: 56.25rem)") : null;
  const fits = () => {
    if (!query?.matches) return false;
    // The spread has 40px at each edge and between the pages. Give each page at least 20rem:
    // „Последните 10 завършени дуела“ takes a little over 19rem on some systems. Below that,
    // keep the phone order, with the duels waiting to be played above the friends list.
    const root = document.documentElement;
    const style = getComputedStyle(root);
    const gap = 40;
    const page = Math.min(
      root.getBoundingClientRect().width - 2 * gap,
      Number.parseFloat(style.getPropertyValue("--page")),
    );
    return (page - gap) / 2 >= 20 * Number.parseFloat(style.fontSize);
  };
  const wide = signal(fits());
  const changed = () => wide.set(fits());
  query?.addEventListener("change", changed);
  onCleanup(() => query?.removeEventListener("change", changed));
  onResize(changed);
  return wide;
}

/** The page: who asks to be friends, the duels to play, the friends (each with their day and the duels between you, a
 * duel a tap away; while changing the list, removing them), the one field to add more and the requests that wait for
 * an answer, then the duels sent and the duels played. On a big screen (`wide`), the friends on the left page, the
 * duels on the right. */
function page(wide: () => boolean): Child {
  const asked = new URLSearchParams(location.search);
  // The duel named in the address (just played, or an old link to its page): first in its group, where its result
  // lands once (duelcards.ts), with what its game brought under it, asked for once (game/news.ts: it marks the game
  // as told). One that isn't among those listed (older than the last ten) is asked for by itself.
  const named = Number(asked.get("duel")) || 0;
  // Come back to (or come to from a duel's game, which asked for them as it ended: screens/duel.ts), the page as it
  // was last shown, at once, the duel named first in its group, and anew in place where it has changed (api.ts,
  // lastOf).
  const data = signal<Friends | null>(lastOf<Friends>("/api/friends") ?? null);
  const duels = signal<Duels | null>(lastOf<Duels>("/api/duels") ?? null);
  const findNamed = (d: Duels) => [...d.yours, ...d.theirs, ...d.played].find((o) => o.id === named);
  const had = duels.peek();
  const landing = (named && had && findNamed(had)) || null;
  const top = signal<DuelView | null>(landing);
  let brought: Child = landing?.runId && landing.state !== "yours" ? news(landing.runId) : null;
  // Brought into sight once this visit, as the page opens (duelcards.ts).
  const sight = { done: false };
  const error = signal("");
  // Where the error is said: by the list (most of what fails), or by the requests sent, whose „Отмени“ is below it.
  const errorAt = signal<"list" | "sent">("list");
  // The list that couldn't load (with nothing of it shown yet): the failure, and the way to try again.
  const failed = signal<unknown>(null);
  const editing = signal(false);
  // A friend's yes, told once over the friends: kept as it was said while the list is asked again.
  const yes = signal<Child>(null);

  // The page gone, an answer still on its way does nothing (news marks what it brings as told).
  const life = lifetime();
  let latest = 0;
  const load = async () => {
    if (!user.peek()) return;
    const request = ++latest;
    try {
      const [f, d] = await Promise.all([api<Friends>("GET", "/api/friends"), api<Duels>("GET", "/api/duels")]);
      if (life.aborted || request !== latest) return;
      if (named) {
        const first =
          findNamed(d) ??
          top.peek() ??
          (await api<{ duel: DuelView }>("GET", `/api/duels/${named}`).then(
            (r) => r.duel,
            () => null,
          ));
        if (life.aborted || request !== latest) return;
        if (first?.runId && first.state !== "yours" && !brought) brought = news(first.runId);
        // The game has already fetched this duel on its last answer. Replacing the same card on
        // the next fetch loses focus and can undo the scroll to the result in WebKit.
        setIfNew(top, first);
      }
      failed.set(null);
      // The newest result comes first. Check for news now so it pings and counts as seen
      // while the player is still here, even if the next check for the dot is minutes away.
      const newest = d.played[0];
      if (request > 1 && newest && newest.id !== duels.peek()?.played[0]?.id) checkNews();
      // Drawn anew only when something changed: a look every quarter minute that found the same would otherwise
      // rebuild the lists under the pointer (a tooltip showing, a row hovered, gone).
      refreshRows(() => {
        setIfNew(data, f);
        setIfNew(duels, d);
        if (f.accepted && !yes.peek()) yes.set(acceptedLine(f.accepted));
      });
    } catch (err) {
      // A look again that failed, with the list on the screen, waits for the next one quietly.
      if (!life.aborted && request === latest && !data.peek()) failed.set(err);
    }
  };
  load();
  // Friend requests and duels come and go (someone asks, or takes it back; a friend plays): look again while the
  // screen is open.
  const every = setInterval(() => {
    if (!document.hidden) load();
  }, 15_000);
  onCleanup(() => clearInterval(every));

  const acting = signal(false);
  const act = async (fn: () => Promise<unknown>, at: "list" | "sent" = "list") => {
    if (acting.peek()) return;
    acting.set(true);
    error.set("");
    errorAt.set(at);
    try {
      await fn();
    } catch (err) {
      error.set(errorText(err));
    } finally {
      acting.set(false);
    }
  };
  // A friend removed, once the player says so on a sheet over the page: at once, the duels open between them ending
  // with it (play.Unfriend).
  const remove = (f: Friend) =>
    sheet({}, (close) => {
      const yes = () => {
        close();
        act(async () => {
          await api("DELETE", `/api/friends/${f.id}`);
          checkNews(); // their duels ended: the number on Приятели counts them no more
          await load();
        });
      };
      return h(
        "div",
        { class: "card sheet-panel stack" },
        h("h2", { id: "sheet-title" }, `Премахваш ли ${f.name} от приятелите си?`),
        h("p", { class: "muted" }, "Всички незавършени дуели между вас ще приключат."),
        h("button", { class: "btn danger big", type: "button", onclick: yes }, "Премахни"),
        h("button", { class: "link tap sheet-skip", type: "button", onclick: close }, "Отказ"),
      );
    });
  const accept = (r: Request) =>
    act(async () => {
      await api("POST", `/api/friends/requests/${r.id}/accept`, {});
      checkNews(); // answered: the number on Приятели counts it no more
      await load();
    });
  const drop = (r: Request, at: "list" | "sent" = "list") =>
    act(async () => {
      await api("DELETE", `/api/friends/requests/${r.id}`);
      if (at === "list") checkNews(); // said no to: counted no more
      if (at === "sent") adder.quiet();
      await load();
    }, at);
  // A duel with a friend: started (theirs to play once the player has), and played on its page.
  const challenge = (f: Friend) =>
    act(async () => {
      const d = await startDuel(f.id);
      if (d && !life.aborted) go(`/duel/${d.id}`);
    });
  // Made once: what it says after a request stays while the list around it is drawn again.
  const needsGame = () => data()?.needsGame === true;
  const adder = addFriend(load, needsGame);

  // A group of duels, drawn once the duels are in (duelcards.ts).
  const group = (which: "open" | "sent" | "played") => () => {
    const d = duels();
    return d ? duelGroup(which, d, top(), brought, sight) : null;
  };

  // A player's lists not here yet (the first open, a notification's tap on a slow line): a wait, then the page whole,
  // not the friends' heading alone, pushed down as the requests and duels come above it. A new visitor's page (no
  // player: nothing to ask for) and a failure are drawn at once.
  return when(
    () => !user() || data() || failed(),
    () =>
      when(
        () => wide() && user(),
        () => [
          h("div", { class: "friends-side page-1" }, invitations(), friendsList(), adding()),
          h("div", { class: "friends-duels page-2" }, group("open"), group("sent"), group("played"), noDuels()),
        ],
        () => [invitations(), group("open"), friendsList(), adding(), group("sent"), group("played")],
      ),
    () => loading(),
  );

  /** The right page of a big screen with no duel on it yet: what a duel is, and where one starts, in place of an
   * empty page beside the friends. */
  function noDuels(): Child {
    return () => {
      const d = duels();
      if (!d || top() || d.yours.length || d.theirs.length || d.played.length) return null;
      return h(
        "section",
        { class: "sect duels-none" },
        h("div", { class: "sect-head" }, h("h2", null, "Дуели")),
        duelIntro(),
        data()?.friends.length
          ? h("p", { class: "muted" }, "За да започнеш, избери „Дуел“ до името на приятел.")
          : null,
      );
    };
  }

  /** Who asks to be friends, at the page's top: each as every row of players has them (their avatar and name, a way
   * to their profile), what they ask on a line of its own under the name, and the two answers. */
  function invitations(): Child {
    return () =>
      (data()?.requests.in ?? []).map((r) =>
        h(
          "div",
          { class: "invitation" },
          h(
            "div",
            { class: "invitation-who" },
            h(
              r.tag ? "a" : "span",
              { class: "who", href: r.tag ? profileHref(r.tag) : undefined },
              avatar(r.look?.avatar, { size: "s", name: r.name ?? "" }),
              nameWords(r.name ?? ""),
            ),
            h(
              "p",
              { class: "invitation-line" },
              r.via
                ? `Иска да сте приятели. Поканата идва от връзката ти към брой\u00a0${r.via}.`
                : "Иска да сте приятели.",
            ),
          ),
          h(
            "div",
            { class: "invitation-actions" },
            h("button", { class: "btn inline", type: "button", disabled: acting, onclick: () => accept(r) }, "Приеми"),
            h("button", { class: "link tap", type: "button", disabled: acting, onclick: () => drop(r) }, "Откажи"),
          ),
        ),
      );
  }

  function firstGame(): Child {
    return [
      h(
        "p",
        null,
        "За да изпратиш покана, първо завърши една игра",
        noEmail ? null : [" или ", h("a", { class: "link", href: "/signin" }, "влез с имейл")],
        ".",
      ),
      h("a", { class: "btn primary", href: "/" }, "Към днешния брой"),
    ];
  }

  function friendsList(): Child {
    return h(
      "section",
      { class: "sect friends" },
      h(
        "div",
        { class: "sect-head" },
        h("h2", null, () => {
          const n = data()?.friends.length ?? 0;
          return n ? `Приятели (${formatNumber(n)})` : "Приятели";
        }),
        () => {
          const n = data()?.friends.length ?? 0;
          return n
            ? h(
                "span",
                { class: "sect-note" },
                h(
                  "button",
                  { class: "link muted tap", type: "button", onclick: () => editing.update((e) => !e) },
                  switchText(editing, "Премахни приятел", "Готово"),
                ),
              )
            : null;
        },
      ),
      yes,
      () => {
        const d = data();
        if (!d && failed()) return failure(failed(), () => void load(), null);
        if (!d) {
          // Don't create a guest just for opening the page. A tag is available as soon as they ask for it.
          return user()
            ? null
            : [
                duelIntro(),
                firstGame(),
                h(
                  "button",
                  {
                    class: "btn",
                    type: "button",
                    disabled: acting,
                    onclick: () =>
                      act(async () => {
                        await player();
                        await load();
                        if (life.aborted) return;
                        adder.invite.querySelector("button")?.focus({ preventScroll: true });
                        const section = adder.invite.closest(".friends-add");
                        if (section) inSight(section);
                      }),
                  },
                  "Как да ме добавят?",
                ),
              ];
        }
        const shown = d.friends;
        if (!shown.length && wide() && d.needsGame) return null;
        return shown.length
          ? h(
              "ol",
              { class: "rows friend-list" },
              shown.map((f) =>
                row(
                  f,
                  () => remove(f),
                  () => challenge(f),
                  editing,
                  acting,
                  d.friends.some((o) => o.id !== f.id && o.name === f.name),
                ),
              ),
            )
          : wide()
            ? h(
                "p",
                { class: "muted friends-none" },
                "Добави приятел, за да играете дуели и да сравнявате резултатите си от броя на деня.",
              )
            : duelIntro();
      },
      when(needsGame, firstGame),
      // Outside the parts drawn again on each look (every 15 s): drawn again, its field would lose the focus mid-word.
      () => error() && errorAt() === "list" && h("p", { class: "bad", role: "alert" }, error()),
    );
  }

  /** Adding a friend, a section of its own headed as every other („Добави приятел“), and under it the requests sent
   * that wait for an answer („Изпратени покани (2)“), each with „Отмени“. */
  function adding(): Child {
    return when(data, () => [
      h(
        "section",
        { class: "sect friends-add" },
        h(
          "div",
          { class: "sect-head" },
          h("h2", null, () => (needsGame() ? "Как да те добавят" : "Добави приятел")),
        ),
        when(
          needsGame,
          () => ownTag,
          () => adder.form,
        ),
        adder.invite,
      ),
      () => {
        const out = data()?.requests.out ?? [];
        return out.length
          ? h(
              "section",
              { class: "sect waiting-for" },
              h("div", { class: "sect-head" }, h("h2", null, `Изпратени покани (${formatNumber(out.length)})`)),
              h(
                "ul",
                { class: "rows waiting" },
                out.map((r) =>
                  h(
                    "li",
                    null,
                    r.email
                      ? h("span", null, emailWords(r.email))
                      : r.via
                        ? h("span", null, `Човекът, който ти прати връзката към брой\u00a0${r.via}`)
                        : h("a", { href: profileHref(r.tag ?? "") }, nameWords(r.name ?? "")),
                    h(
                      "button",
                      { class: "link muted tap", type: "button", disabled: acting, onclick: () => drop(r, "sent") },
                      "Отмени",
                    ),
                  ),
                ),
              ),
            )
          : null;
      },
      () => error() && errorAt() === "sent" && h("p", { class: "bad", role: "alert" }, error()),
    ]);
  }
}

/** How someone else can add this player, even before the first game. */
function ownTag(): Child {
  const tag = user()?.tag;
  return tag
    ? h("p", { class: "muted own-tag", id: "own-tag" }, "Твоето потребителско име е ", h("b", null, `@${tag}`), ".")
    : null;
}

/** Asking someone to be friends: by their tag (@tag) or their email, on a line, „Добави“ beside it; under it, the
 * player's own tag, for a friend to add them by. A request by email is seen only by a player with that address, in
 * the game: no letter goes to it (privacy: one player can't have the game mail a stranger). Sharing a player's own
 * tag and the game is possible from the start, without entering anything about the friend. */
function addFriend(reload: () => Promise<void>, needsGame: () => boolean) {
  const to = signal("");
  const busy = signal(false);
  const note = signal<{ text: string; bad?: boolean; play?: boolean } | null>(null);
  const sharing = signal(false);
  const copied = signal(false);
  const manual = signal("");
  const invite = async () => {
    if (sharing.peek()) return;
    const tag = user.peek()?.tag;
    sharing.set(true);
    copied.set(false);
    manual.set("");
    try {
      const r = await shareWordsOut(
        `${tag ? `Кой от двама ни ще събере повече точки?\nДобави ме в АЛМАНАХ за дуел — @${tag}` : "Играй днешния брой на АЛМАНАХ"}\n${location.origin}/`,
      );
      copied.set(r === "copied");
      if (typeof r === "object") manual.set(r.text);
    } finally {
      sharing.set(false);
    }
  };
  const quiet = () => {
    note.set(null);
    copied.set(false);
    manual.set("");
  };
  let field: HTMLInputElement | undefined;
  const form = h(
    "form",
    {
      class: "add-friend",
      onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
        if (busy.peek()) return;
        const who = to.peek().trim();
        // Said the game's way, not in the browser's bubble.
        if (!who) {
          note.set({ text: "Въведи потребителско име или имейл.", bad: true });
          field?.focus();
          return;
        }
        busy.set(true);
        note.set(null);
        try {
          const r = await api<{ friends?: boolean; name?: string }>("POST", "/api/friends/requests", { to: who });
          const byEmail = who.includes("@") && !who.startsWith("@");
          note.set(
            r.friends
              ? { text: `Вече сте приятели ${withWord(r.name ?? "")}.` }
              : byEmail
                ? {
                    text: "Ако приятелят ти има профил с този имейл, ще види поканата в играта. Писмо не пращаме. Ако още няма профил, изпрати му връзка към днешния брой и потребителското си име.",
                  }
                : { text: `Поканата до ${r.name} е изпратена.` },
          );
          to.set("");
          await reload();
        } catch (err) {
          note.set({ text: errorText(err), bad: true, play: (err as ApiError).code === "play_first" });
        } finally {
          busy.set(false);
        }
      },
    },
    h(
      "span",
      { class: "add-friend-row join" },
      h("input", {
        name: "to",
        "aria-label": "Потребителско име или имейл на приятел",
        placeholder: "@име или имейл",
        readonly: busy,
        autocomplete: "off",
        autocapitalize: "none",
        spellcheck: false,
        maxlength: 254,
        value: to,
        oninput: (e: Event) => {
          to.set((e.target as HTMLInputElement).value);
          quiet();
        },
        ref: (el) => {
          field = el as HTMLInputElement;
        },
      }),
      h("button", { class: "btn inline", disabled: busy }, "Добави"),
    ),
    ownTag,
    () => {
      const n = note();
      if (!n) return null;
      const said = h("p", { class: n.bad ? "bad" : "muted", role: n.bad ? "alert" : "status", ref: inSight }, n.text);
      if (n.play)
        return h(
          "div",
          { class: "stack", ref: inSight },
          said,
          h("a", { class: "btn", href: "/" }, "Към днешния брой"),
          noEmail ? null : h("a", { class: "link tap", href: "/signin" }, "Влез с имейл"),
        );
      return said;
    },
  );
  const share = h(
    "div",
    { class: "friend-invite" },
    h(
      "button",
      {
        class: "btn inline",
        type: "button",
        onclick: invite,
        disabled: sharing,
        // A guest arrives on this button by asking how to be added. Read the tag on focus as well.
        "aria-describedby": () => (user()?.tag ? "own-tag" : null),
      },
      h("span", { class: "i i-share", "aria-hidden": "true" }),
      () => (needsGame() ? "Сподели с приятел" : "Сподели покана"),
    ),
    h("span", { class: "muted", role: "status" }, () =>
      copied() ? h("span", { ref: inSight }, "Поканата е копирана.") : null,
    ),
    () =>
      manual() &&
      h(
        "label",
        { ref: inSight },
        "Копирай поканата и я изпрати на приятел.",
        h("textarea", {
          readonly: true,
          rows: 6,
          value: manual,
          onfocus: (e: FocusEvent) => (e.target as HTMLTextAreaElement).select(),
        }),
      ),
  );
  return { form, invite: share, quiet };
}

/** A friend: their name (with their @username only where another friend has the same name: `same`); under it the
 * duels between the two in words, the one count kept between two players („Дуели помежду ви: печелиш 3, губиш 1“;
 * „Още нямате дуели“ before the first: the words the new duel picker had; how they did today is
 * the day's board's); while three duels the player sent wait for them (`full`), a line that says so, and „Дуел“ off
 * until they play one; and „Дуел“, a button, at its end (while changing the list, „Премахни“ instead). */
function row(
  f: Friend,
  remove: () => void,
  challenge: () => void,
  editing: () => boolean,
  acting: () => boolean,
  same = false,
): Child {
  const played = f.won + f.lost + f.drawn;
  return playerRow(
    "friend",
    f,
    f.tag,
    [nameWords(f.name), h("span", { class: same ? "friend-tag same" : "friend-tag" }, ` @${f.tag}`)],
    [
      h(
        "span",
        { class: "friend-record" },
        played ? ["Дуели помежду ви: ", h("b", null, record(f.won, f.lost, f.drawn))] : "Още нямате дуели",
      ),
      f.full
        ? h("span", { class: "friend-full" }, "Вече чакат три дуела. Можеш да започнеш нов, щом приключи някой от тях.")
        : null,
    ],
    null,
    () =>
      editing()
        ? h(
            "button",
            { class: "link muted tap friend-act", type: "button", disabled: acting, onclick: remove },
            "Премахни",
          )
        : h(
            "button",
            {
              class: "btn inline friend-act",
              type: "button",
              disabled: () => !!f.full || acting(),
              "aria-label": `Дуел ${withWord(f.name)}`,
              onclick: challenge,
            },
            "Дуел",
          ),
  );
}
