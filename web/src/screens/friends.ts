// Приятели, one of the three places, one page with no tabs: requests, the friends and the way to add one, in the order
// DESIGN.md („Places“) gives. The day among friends is on Днес's result (today.ts, rivals).

import { shareWordsOut } from "../game/share.ts";
import { api, errorText, lastOf, setIfNew } from "../lib/api.ts";
import { type Child, h, lifetime, onCleanup, signal, when } from "../lib/dom.ts";
import { title } from "../lib/router.ts";
import { withWord } from "../lib/words.ts";
import { player, sawFriends, user } from "../state.ts";
import {
  emailWords,
  failure,
  formatNumber,
  inSight,
  type Look,
  nameWords,
  playerRow,
  profileHref,
  sheet,
  who,
} from "../ui.ts";

interface Friend {
  id: number;
  name: string;
  tag: string;
  face?: number;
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

/** A friend's yes to the player's request, as Приятели hears of it (play.AcceptedOf). */
interface Accepted {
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
function acceptedLine(a?: Accepted | null): Child {
  if (!a || !toldOnce(a.id)) return null;
  return h("p", { class: "notice accepted-notice", role: "status" }, `${a.name} прие поканата ти за приятелство.`);
}

interface Friends {
  friends: Friend[];
  requests: { in: Request[]; out: Request[] };
  /** A friend said yes to the player's request: told once (play.AcceptedOf). */
  accepted?: Accepted | null;
}

export function friends(): Child {
  title("Приятели");
  // Opened: what has come here is seen, on every device, and the dot on Приятели goes.
  if (user.peek()) sawFriends();
  // The place's name is the page's heading, for a screen reader: its sections are headed in sight.
  return h("section", { class: "screen" }, h("h1", { class: "sr" }, "Приятели"), page());
}

/** The page: who asks to be friends, the friends (while changing the list, removing them), the one field to add more
 * and the requests that wait for an answer. */
function page(): Child {
  // Come back to, the page as it was last shown, at once, and anew in place where it has changed (api.ts, lastOf).
  const data = signal<Friends | null>(lastOf<Friends>("/api/friends") ?? null);
  const error = signal("");
  // Where the error is said: by the list (most of what fails), or by the requests sent, whose „Отмени“ is below it.
  const errorAt = signal<"list" | "sent">("list");
  // The list that couldn't load (with nothing of it shown yet): the failure, and the way to try again.
  const failed = signal<unknown>(null);
  const editing = signal(false);
  // A friend's yes, told once over the friends: kept as it was said while the list is asked again.
  const yes = signal<Child>(null);

  // The page gone, an answer still on its way does nothing.
  const life = lifetime();
  const load = async () => {
    if (!user.peek()) return;
    try {
      const f = await api<Friends>("GET", "/api/friends");
      if (life.aborted) return;
      failed.set(null);
      // Drawn anew only when something changed: a look every quarter minute that found the same would otherwise
      // rebuild the lists under the pointer (a tooltip showing, a row hovered, gone).
      setIfNew(data, f);
      if (f.accepted && !yes.peek()) yes.set(acceptedLine(f.accepted));
    } catch (err) {
      // A look again that failed, with the list on the screen, waits for the next one quietly.
      if (!data.peek()) failed.set(err);
    }
  };
  load();
  // Friend requests come and go (someone asks, or takes it back): look again while the screen is open.
  const every = setInterval(() => {
    if (!document.hidden) load();
  }, 15_000);
  onCleanup(() => clearInterval(every));

  const act = async (fn: () => Promise<unknown>, at: "list" | "sent" = "list") => {
    error.set("");
    errorAt.set(at);
    try {
      await fn();
    } catch (err) {
      error.set(errorText(err));
    }
  };
  // A friend removed, once the player says so on a sheet over the page (play.Unfriend).
  const remove = (f: Friend) =>
    sheet({}, (close) => {
      const yes = () => {
        close();
        act(async () => {
          await api("DELETE", `/api/friends/${f.id}`);
          await load();
        });
      };
      return h(
        "div",
        { class: "card sheet-panel stack" },
        h("h2", { id: "sheet-title" }, `Премахваш ли ${f.name} от приятелите си?`),
        h("button", { class: "btn danger big", type: "button", onclick: yes }, "Премахни"),
        h("button", { class: "link tap sheet-skip", type: "button", onclick: close }, "Отказ"),
      );
    });
  const accept = (r: Request) =>
    act(async () => {
      await api("POST", `/api/friends/requests/${r.id}/accept`, {});
      await load();
    });
  const drop = (r: Request, at: "list" | "sent" = "list") =>
    act(async () => {
      await api("DELETE", `/api/friends/requests/${r.id}`);
      await load();
    }, at);
  // Made once: what it says after a request stays while the list around it is drawn again.
  const adder = addFriend(load);

  // A player's lists not here yet (the first open, a notification's tap on a slow line): „…“, then the page whole,
  // not the friends' heading alone, pushed down as the requests come above it. A new visitor's page (no player:
  // nothing to ask for) and a failure are drawn at once.
  return when(
    () => !user() || data() || failed(),
    () => [invitations(), friendsList(), adding()],
    () => h("p", { class: "muted" }, "…"),
  );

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
            who(r.name ?? "", r.look ?? {}, null, r.name ?? "", r.tag ?? ""),
            h(
              "p",
              { class: "invitation-line" },
              r.via ? `Иска да сте приятели. По връзката ти от Брой\u00a0${r.via}.` : "Иска да сте приятели.",
            ),
          ),
          h(
            "div",
            { class: "invitation-actions" },
            h("button", { class: "btn inline", type: "button", onclick: () => accept(r) }, "Приеми"),
            h("button", { class: "link tap", type: "button", onclick: () => drop(r) }, "Откажи"),
          ),
        ),
      );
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
                  () => (editing() ? "Готово" : "Премахни приятел"),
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
          // Not a player yet: friends are added once they are.
          return user()
            ? null
            : [
                h(
                  "p",
                  { class: "muted friends-none" },
                  "Добави приятели, за да виждате всеки ден как сте изиграли днешния брой.",
                ),
                h(
                  "button",
                  {
                    class: "btn",
                    type: "button",
                    onclick: () =>
                      act(async () => {
                        await player();
                        await load();
                      }),
                  },
                  "Добави приятел",
                ),
              ];
        }
        const shown = d.friends;
        return shown.length
          ? h(
              "ol",
              { class: "rows friend-list" },
              shown.map((f) =>
                row(
                  f,
                  () => remove(f),
                  editing,
                  d.friends.some((o) => o.id !== f.id && o.name === f.name),
                ),
              ),
            )
          : h(
              "p",
              { class: "muted friends-none" },
              "Още нямаш приятели тук. С приятел всеки ден ще виждате как сте изиграли днешния брой. Добави приятел по потребителско име или имейл.",
            );
      },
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
        h("div", { class: "sect-head" }, h("h2", null, "Добави приятел")),
        adder,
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
                        ? h("span", null, `Който ти прати връзката към Брой\u00a0${r.via}`)
                        : h("a", { href: profileHref(r.tag ?? "") }, nameWords(r.name ?? "")),
                    h("button", { class: "link muted tap", type: "button", onclick: () => drop(r, "sent") }, "Отмени"),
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

/** Asking someone to be friends: by their tag (@tag) or their email, on a line, „Добави“ beside it; under it, the
 * player's own tag, for a friend to add them by. A request by email is seen only by a player with that address, in
 * the game: no letter goes to it (privacy: one player can't have the game mail a stranger). So it says so, and offers
 * what does bring someone who doesn't play yet: today's issue and the player's username, shared (invite). */
function addFriend(reload: () => Promise<void>): Child {
  const to = signal("");
  const busy = signal(false);
  const note = signal<{ text: string; bad?: boolean; invite?: boolean } | null>(null);
  // What came of sharing the invitation, said under it.
  const sent = signal("");
  const invite = async () => {
    const tag = user.peek()?.tag;
    const r = await shareWordsOut(
      `${tag ? `Играй днешния брой на АЛМАНАХ и ме добави: @${tag}` : "Играй днешния брой на АЛМАНАХ"}\n${location.origin}/`,
    );
    sent.set(r === "copied" ? "Копирано." : typeof r === "object" ? r.text : "");
  };
  let field: HTMLInputElement | undefined;
  return h(
    "form",
    {
      class: "add-friend",
      onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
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
          sent.set("");
          note.set(
            r.friends
              ? { text: `Вече сте приятели ${withWord(r.name ?? "")}.` }
              : byEmail
                ? {
                    text: "Ако има играч с този имейл, ще види поканата в играта. Писмо не пращаме. Ако още не играе, сподели днешния брой и потребителското си име.",
                    invite: true,
                  }
                : { text: `Поканата до ${r.name} е изпратена.` },
          );
          to.set("");
          await reload();
        } catch (err) {
          note.set({ text: errorText(err), bad: true });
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
        placeholder: "потребителско име или имейл",
        autocomplete: "off",
        autocapitalize: "none",
        spellcheck: false,
        maxlength: 254,
        value: to,
        oninput: (e: Event) => {
          to.set((e.target as HTMLInputElement).value);
          note.set(null);
        },
        ref: (el) => {
          field = el as HTMLInputElement;
        },
      }),
      h("button", { class: "btn inline", disabled: busy }, "Добави"),
    ),
    // One's own, for a friend to add: the one way in is a name or an email, and asked „как те намирам?“, the answer
    // was two pages away (Профил, Настройки).
    () => {
      const tag = user()?.tag;
      return tag
        ? h("p", { class: "muted own-tag" }, ["Твоето потребителско име е ", h("b", null, `@${tag}`), "."])
        : null;
    },
    () => {
      const n = note();
      if (!n) return null;
      const said = h("p", { class: n.bad ? "bad" : "muted", role: n.bad ? "alert" : "status", ref: inSight }, n.text);
      if (!n.invite) return said;
      return [
        said,
        h("button", { class: "btn inline add-friend-invite", type: "button", onclick: invite }, "Сподели"),
        () => sent() && h("p", { class: "muted", role: "status" }, sent()),
      ];
    },
  );
}

/** A friend: their name (with their @username only where another friend has the same name: `same`); while changing
 * the list, „Премахни“ at its end. */
function row(f: Friend, remove: () => void, editing: () => boolean, same = false): Child {
  return playerRow(
    "friend",
    f,
    f.tag,
    [nameWords(f.name), h("span", { class: same ? "friend-tag same" : "friend-tag" }, ` @${f.tag}`)],
    null,
    null,
    () =>
      editing()
        ? h("button", { class: "link muted tap friend-act", type: "button", onclick: remove }, "Премахни")
        : null,
  );
}
