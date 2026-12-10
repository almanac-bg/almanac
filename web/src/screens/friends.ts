// Приятели, one of the three places, one page with no tabs, on the day's blue (the v7 mockup): its name big, who asks
// to be friends, the month against each friend on a sheet of paper, the groups by a link, the way to add one and the
// requests that wait for an answer, in the order DESIGN.md („Places“) gives. The day among friends is on Днес's
// result (today.ts, rivals). Every state is paper rows on the stage: a visitor or a guest who hasn't played sees what
// the page will hold and the day first.

import { shortName } from "../game/knew.ts";
import { shareWordsOut } from "../game/share.ts";
import { api, errorText, lastOf, setIfNew } from "../lib/api.ts";
import { type Child, h, lifetime, onCleanup, signal, when } from "../lib/dom.ts";
import { onStage } from "../lib/heat.ts";
import { navigate, title } from "../lib/router.ts";
import { withWord } from "../lib/words.ts";
import { player, sawFriends, user } from "../state.ts";
import { avatar, emailWords, failure, formatNumber, inSight, type Look, profileHref, sheet } from "../ui.ts";

interface Friend {
  id: number;
  name: string;
  tag: string;
  face?: number;
  /** The month against them, days won and lost (play.TalliesOf); none before a day played together. */
  month?: { won: number; lost: number };
  /** Their right answers today; none before they finish the day. */
  today?: number;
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

/** A member of a group, with their month (play.Member). */
export interface Member {
  id: number;
  name: string;
  rights: number;
  days: number;
  /** Their place by the month's right answers, shared by equals; none before a right answer. */
  place?: number;
  face?: number;
}

/** A group (play.Group): on Приятели's list, how many are in it and who leads the month; on its page, its members. */
export interface Group {
  code: string;
  name: string;
  count: number;
  in: boolean;
  members?: Member[];
  leaders?: Member[];
  /** Come by its link by one who can't join yet (nobody, or a guest with no game finished): the day first. */
  playFirst?: boolean;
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

/** A friend said yes to the player's request: said once, in Приятели, on a slip of paper over the friends. */
function acceptedLine(a?: Accepted | null): Child {
  if (!a || !toldOnce(a.id)) return null;
  return h("p", { class: "notice accepted-notice", role: "status" }, `${a.name} прие поканата ти за приятелство.`);
}

interface Friends {
  friends: Friend[];
  groups: Group[];
  requests: { in: Request[]; out: Request[] };
  /** A friend said yes to the player's request: told once (play.AcceptedOf). */
  accepted?: Accepted | null;
  /** Whether the player may ask anyone: a guest who hasn't finished a game yet may not (the day first). */
  asks?: boolean;
}

/** What the page says of the month before anything else, as the mockup has it. */
const aboutMonth = "Всеки приятел, който изиграе днешните 10, ти е съперник за деня. Всеки месец започва от нула.";

export function friends(): Child {
  title("Приятели");
  // On the day's blue, as Днес's cover: the friends are the day's rivals (the v7 redesign).
  onStage("h1");
  // Opened: what has come here is seen, on every device, and the dot on Приятели goes.
  if (user.peek()) sawFriends();
  return h("section", { class: "screen friends-page" }, h("h1", { class: "page-h" }, "Приятели"), page());
}

/** The page: who asks to be friends, the month against each friend (while changing the list, removing them), the
 * groups, the one field to add more and the requests that wait for an answer. */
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
        h("button", { class: "btn primary big", type: "button", onclick: yes }, "Премахни"),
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
    () => [invitations(), friendsList(), groupsList(), adding()],
    () => h("p", { class: "body-text quiet" }, "…"),
  );

  /** Who asks to be friends, at the page's top: rows on one sheet of paper, each their name and face (a way to
   * their page), what they ask under the name, and the two answers. */
  function invitations(): Child {
    return () => {
      const asking = data()?.requests.in ?? [];
      if (!asking.length) return null;
      return h(
        "ul",
        { class: "paper paper-rows asking" },
        asking.map((r) =>
          h(
            "li",
            { class: "invitation" },
            h(
              "a",
              { class: "row-who", href: profileHref(r.tag ?? "") },
              h("b", null, r.name ?? ""),
              avatar(r.look?.face, { size: "s", name: r.name ?? "" }),
            ),
            h(
              "p",
              { class: "invitation-line" },
              r.via ? `Иска да сте приятели. По връзката ти от Брой ${r.via}.` : "Иска да сте приятели.",
            ),
            h(
              "div",
              { class: "invitation-actions" },
              h("button", { class: "btn primary", type: "button", onclick: () => accept(r) }, "Приеми"),
              h("button", { class: "quiet-link", type: "button", onclick: () => drop(r) }, "Откажи"),
            ),
          ),
        ),
      );
    };
  }

  /** The month among friends: what it is, then the sheet, a friend a line (or what it will hold, with none yet). A
   * visitor, or a guest who hasn't played, is shown the day first. */
  function friendsList(): Child {
    return h(
      "section",
      { class: "friends" },
      yes,
      h("p", { class: "body-text quiet month-said" }, aboutMonth),
      () => {
        const d = data();
        if (!d && failed()) return failure(failed(), () => void load(), null);
        const shown = d?.friends ?? [];
        const month = monthName();
        const head = h(
          "li",
          { class: "month-head", "aria-hidden": "true" },
          h("span", null, month[0]?.toUpperCase() + month.slice(1)),
          h("span", null, "Този месец"),
          h("span", null, "Днес"),
        );
        // Not a player yet, or one who hasn't played and has no friend yet: the day comes first, the friends after it.
        if (!d || (d.asks === false && !shown.length))
          return [
            h(
              "ol",
              { class: "paper month-sheet" },
              head,
              h(
                "li",
                { class: "month-none" },
                "Първо изиграй днешните 10. После добави приятели по потребителско име.",
              ),
            ),
            h("a", { class: "slab paper day-first", href: "/" }, "Играй днешните 10"),
          ];
        if (!shown.length)
          return h(
            "ol",
            { class: "paper month-sheet" },
            head,
            h("li", { class: "month-none" }, "Още нямаш приятели тук. Добави някого по потребителско име или имейл."),
          );
        return [
          h(
            "ol",
            { class: "paper month-sheet" },
            head,
            shown.map((f) =>
              row(
                f,
                () => remove(f),
                editing,
                d.friends.some((o) => o.id !== f.id && o.name === f.name),
              ),
            ),
          ),
          h(
            "button",
            { class: "quiet-link friends-edit", type: "button", onclick: () => editing.update((e) => !e) },
            () => (editing() ? "Готово" : "Премахни приятел"),
          ),
        ];
      },
      // Outside the parts drawn again on each look (every 15 s): drawn again, its field would lose the focus mid-word.
      () => error() && errorAt() === "list" && h("p", { class: "bad", role: "alert" }, error()),
    );
  }

  /** The player's groups, each a sheet of paper that leads to its page with how many are in it and who leads the
   * month, and the way to make one: its name asked on a sheet, then its page, whose link goes to the chat. */
  function groupsList(): Child {
    return when(
      () => data()?.asks,
      () =>
        h(
          "section",
          { class: "groups" },
          h("h2", { class: "section-h" }, "Групи"),
          () =>
            (data()?.groups ?? []).map((g) =>
              h(
                "a",
                { class: "paper group-card", href: `/groups/${g.code}` },
                h("b", null, g.name),
                h("span", null, groupLine(g.count, g.leaders ?? [], user()?.id)),
                h("span", { class: "chev", "aria-hidden": "true" }, "›"),
              ),
            ),
          h(
            "button",
            { class: "ghost wide group-new", type: "button", onclick: () => newGroup() },
            "Нова група: връзка за чата",
          ),
          h("p", { class: "body-text quiet groups-said" }, "Който отвори връзката, става приятел с всички в групата."),
        ),
    );
  }

  /** Asks a new group's name on a sheet, makes it, and goes to its page. */
  function newGroup(): void {
    sheet({}, (close) => {
      const name = signal("");
      const bad = signal("");
      const busy = signal(false);
      const make = async (e: Event) => {
        e.preventDefault();
        if (busy.peek()) return;
        busy.set(true);
        bad.set("");
        try {
          await player();
          const r = await api<{ code: string }>("POST", "/api/groups", { name: name.peek() });
          close();
          navigate(`/groups/${r.code}`);
        } catch (err) {
          bad.set(errorText(err));
        } finally {
          busy.set(false);
        }
      };
      return h(
        "form",
        { class: "card sheet-panel stack", onsubmit: make },
        h("h2", { id: "sheet-title" }, "Нова група"),
        h("label", { for: "group-name" }, "Как се казва групата?"),
        h("input", {
          id: "group-name",
          maxlength: 24,
          autocomplete: "off",
          oninput: (e: Event) => name.set((e.target as HTMLInputElement).value),
        }),
        () => bad() && h("p", { class: "bad", role: "alert" }, bad()),
        h("button", { class: "btn primary big", type: "submit", disabled: busy }, "Направи групата"),
        h("button", { class: "link tap sheet-skip", type: "button", onclick: close }, "Отказ"),
      );
    });
  }

  /** Adding a friend, a section of its own, and under it the requests sent that wait for an answer, rows on paper,
   * each with „Отмени“. */
  function adding(): Child {
    return when(
      () => data()?.asks,
      () => [
        h("section", { class: "friends-add" }, h("h2", { class: "section-h" }, "Добави приятел"), adder),
        () => {
          const out = data()?.requests.out ?? [];
          return out.length
            ? h(
                "section",
                { class: "waiting-for" },
                h("h2", { class: "section-h" }, "Изпратени покани"),
                h(
                  "ul",
                  { class: "paper paper-rows waiting" },
                  out.map((r) =>
                    h(
                      "li",
                      null,
                      r.email
                        ? h("span", { class: "row-who" }, emailWords(r.email))
                        : r.via
                          ? h("span", { class: "row-who" }, `Който ти прати връзката към Брой ${r.via}`)
                          : h("a", { class: "row-who", href: profileHref(r.tag ?? "") }, h("b", null, r.name ?? "")),
                      h("button", { class: "quiet-link", type: "button", onclick: () => drop(r, "sent") }, "Отмени"),
                    ),
                  ),
                ),
              )
            : null;
        },
        () => error() && errorAt() === "sent" && h("p", { class: "bad", role: "alert" }, error()),
      ],
    );
  }
}

/** Asking someone to be friends: by their tag (@tag) or their email, on a line, „Добави“ beside it; under it what
 * came of it, then the player's own tag, for a friend to add them by. A request by email is seen only by a player with
 * that address, in the game: no letter goes to it (privacy: one player can't have the game mail a stranger). So it
 * says so, and offers what does bring someone who doesn't play yet: today's issue and the player's username, shared. */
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
          const r = await api<{ friends?: boolean; now?: boolean; waiting?: boolean; name?: string }>(
            "POST",
            "/api/friends/requests",
            { to: who },
          );
          const byEmail = who.includes("@") && !who.startsWith("@");
          sent.set("");
          note.set(
            r.friends
              ? {
                  text: r.now
                    ? `Сега сте приятели ${withWord(r.name ?? "")}.`
                    : `Вече сте приятели ${withWord(r.name ?? "")}.`,
                }
              : byEmail
                ? {
                    text: "Ако има играч с този имейл, ще види поканата в играта. Писмо не пращаме. Ако още не играе, сподели днешния брой и потребителското си име.",
                    invite: true,
                  }
                : {
                    text: r.waiting ? `Поканата до ${r.name} още чака отговор.` : `Поканата до ${r.name} е изпратена.`,
                  },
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
      { class: "add-friend-row" },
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
      h("button", { class: "ghost", disabled: busy }, "Добави"),
    ),
    // What came of it, right under the field it's about.
    () => {
      const n = note();
      if (!n) return null;
      const said = h(
        "p",
        { class: n.bad ? "bad" : "body-text", role: n.bad ? "alert" : "status", ref: inSight },
        n.text,
      );
      if (!n.invite) return said;
      return [
        said,
        h("button", { class: "ghost add-friend-invite", type: "button", onclick: invite }, "Сподели"),
        () => sent() && h("p", { class: "body-text quiet", role: "status" }, sent()),
      ];
    },
    // One's own, for a friend to add: the one way in is a name or an email, and asked „как те намирам?“, the answer
    // was two pages away (the Алманах, Настройки).
    () => {
      const tag = user()?.tag;
      return tag
        ? h("p", { class: "body-text quiet own-tag" }, ["Твоето потребителско име е ", h("b", null, `@${tag}`), "."])
        : null;
    },
  );
}

/** A friend on the month's sheet: their name whole, then their face (a way to their page; the tag beside a name two
 * friends share), the month against them as days won : lost (yours gold, first), and today's right answers or „още
 * не“; while the list is changed, „Премахни“ in place of today's. */
function row(f: Friend, remove: () => void, editing: () => boolean, same = false): Child {
  return h(
    "li",
    { class: "friend month-row" },
    h(
      "a",
      { class: "month-who friend-name", href: profileHref(f.tag) },
      h("b", null, f.name),
      avatar(f.face, { size: "s", name: f.name }),
      same ? h("span", { class: "friend-tag same" }, `@${f.tag}`) : null,
    ),
    h(
      "span",
      {
        class: "month-tally",
        "aria-label": f.month
          ? `Този месец: ${f.month.won === 1 ? "1 победа" : `${f.month.won} победи`}, ${f.month.lost === 1 ? "1 загуба" : `${f.month.lost} загуби`}`
          : "Този месец: още нищо",
      },
      f.month ? [h("em", null, String(f.month.won)), " : ", String(f.month.lost)] : "—",
    ),
    () =>
      editing()
        ? h("button", { class: "ghost sm friend-act", type: "button", onclick: remove }, "Премахни")
        : h("span", { class: "month-today" }, f.today === undefined ? "още не" : `${f.today} от 10`),
  );
}

/** The month's name as Приятели says it, lower case („декември“), in Bulgaria's time. */
export function monthName(at = new Date()): string {
  return new Intl.DateTimeFormat("bg", { month: "long", timeZone: "Europe/Sofia" }).format(at);
}

/** Who leads a group's month, said in a line: „ти водиш декември с 47 верни“, „Мария води…“, „Мария и Иво водят…“,
 * „Мария и още 2 водят…“; before a right answer in the month, „през декември още няма верни отговори“. */
export function leadersLine(leaders: Member[], me: number | undefined, month = monthName()): string {
  const first = leaders[0];
  if (!first) return `през ${month} още няма верни отговори`;
  const right = first.rights === 1 ? "1 верен" : `${formatNumber(first.rights)} верни`;
  const mine = leaders.find((m) => m.id === me);
  if (leaders.length === 1)
    return mine ? `ти водиш ${month} ${withWord(right)}` : `${shortName(first.name)} води ${month} ${withWord(right)}`;
  // Two or more, equal: the player named first when they're one of them.
  const [a, b] = mine ? [mine, ...leaders.filter((m) => m !== mine)] : leaders;
  const named = (m: Member | undefined) => (m === mine ? "ти" : shortName(m?.name ?? ""));
  const who = leaders.length === 2 ? `${named(a)} и ${named(b)}` : `${named(a)} и още ${leaders.length - 1}`;
  return `${who} ${mine ? "водите" : "водят"} ${month} с по ${right}`;
}

/** A group in a line: how many are in it and who leads the month („6 души · мама води декември с 51 верни“); one alone
 * in it leads nobody (review 2026-12-10: „1 човек · ти водиш декември“), so their month is said as theirs: „1 човек ·
 * засега само ти, 85 верни през декември“. */
export function groupLine(count: number, leaders: Member[], me: number | undefined, month = monthName()): string {
  const one = leaders[0];
  if (count === 1 && one) {
    const right = one.rights === 1 ? "1 верен" : `${formatNumber(one.rights)} верни`;
    const who = one.id === me ? "засега само ти" : `засега само ${shortName(one.name)}`;
    return `${peopleWords(count)} · ${who}, ${right} през ${month}`;
  }
  return `${peopleWords(count)} · ${leadersLine(leaders, me, month)}`;
}

/** People counted: „1 човек“, „6 души“. */
export function peopleWords(n: number): string {
  return n === 1 ? "1 човек" : `${formatNumber(n)} души`;
}
