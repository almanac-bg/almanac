// Another player's Алманах, by their tag (/players/tag), on the book's night blue: „‹ Приятели“, their book's title
// page (their face, „Алманахът на“, their name and @username, what their book knows and their days in a row as they
// are now, never an ended streak's), how you stand with them on a paper strip under it (friends, or the request
// either way), and their contents, read only: a line a chapter, its seal, name, grade and ink (screens/almanac.ts,
// titlePage and contentsLine). Nothing that's only theirs (play/profile.go: no pencil, no week's forgiving, no
// entries), nothing that's only one's own (another face, Настройки). One's own, opened by its tag, is one's own book:
// the page goes there (ui.ts, profileHref, links there already). A tag nobody has is said so; a page that couldn't
// load is said so too, with „Опитай пак“, never as a tag nobody has.

import { ApiError, api, errorText } from "../lib/api.ts";
import { type Child, h, lifetime, signal } from "../lib/dom.ts";
import { onStage } from "../lib/heat.ts";
import { go, title } from "../lib/router.ts";
import { chapters, checkNews, user } from "../state.ts";
import { avatar, back, type ChapterRank, failure, isOwnTag } from "../ui.ts";
import { contentsLine, titlePage } from "./almanac.ts";

interface Profile {
  name: string;
  tag: string;
  me?: boolean;
  face: number;
  ranks: ChapterRank[];
  // The streak as it is now (none: none runs).
  streak?: number;
  friend?: "yes" | "asked" | "asks";
  request?: number;
}

export function playerProfile([tag]: string[]): Child {
  // One's own: one's own book, the page with what's one's own on it.
  if (isOwnTag(tag ?? "")) {
    go("/almanac", true);
    return null;
  }
  title(`@${tag}`);
  onStage("book");
  const profile = signal<Profile | null>(null);
  const failed = signal<unknown>(null);
  // The page gone, a profile still on its way does nothing: never one's own book in place of the page gone to meanwhile.
  const life = lifetime();
  const load = () => {
    failed.set(null);
    return api<Profile>("GET", `/api/players/${tag}`).then(
      (p) => {
        if (life.aborted) return;
        // One's own by another spelling of it (the server's word): one's own book too.
        if (p.me) return go("/almanac", true);
        profile.set(p);
        title(p.name);
      },
      (err) => {
        if (life.aborted) return;
        if (err instanceof ApiError && err.status === 404) title("Няма такъв профил");
        failed.set(err);
      },
    );
  };
  void load();
  return h("section", { class: "screen book player-book" }, back("/friends", "Приятели"), (): Child => {
    const p = profile();
    const err = failed();
    if (err && !p) {
      if (err instanceof ApiError && err.status === 404)
        return h(
          "div",
          { class: "stage-says" },
          h("h1", { class: "page-h" }, "Няма такъв профил"),
          h("p", { class: "lead" }, "Никой не играе с това потребителско име. Може би връзката е стара."),
          h("a", { class: "btn primary", href: "/friends" }, "Към Приятели"),
        );
      return h(
        "div",
        { class: "paper slip" },
        failure(err, () => void load(), ["/friends", "Към Приятели"]),
      );
    }
    if (!p) return null;
    const ink = p.ranks.reduce((n, r) => n + r.ink, 0);
    const rankOf = (id: string) => p.ranks.find((r) => r.chapter === id);
    return h(
      "div",
      { class: "player-spread" },
      h(
        "div",
        { class: "book-leaf player-title" },
        titlePage(avatar(p.face, { size: "l", name: p.name }), p.name, p.tag, { ink, streak: p.streak }),
      ),
      relation(p, load),
      h(
        "div",
        { class: "book-leaf player-toc" },
        h("h2", { class: "book-h" }, "Съдържание"),
        h(
          "ol",
          { class: "toc", "aria-label": "Съдържание" },
          chapters.map((c) => contentsLine(c.id, rankOf(c.id)?.level ?? 0, rankOf(c.id)?.ink ?? 0)),
        ),
      ),
    );
  });
}

/** How the viewer stands with them, a paper strip under their title page: its label („Приятели“, the request, „Не
 * сте приятели“); as friends, that you see each other's day; else ask to be friends, or answer their asking. */
function relation(p: Profile, reload: () => Promise<unknown>): Child {
  const busy = signal(false);
  const note = signal<{ text: string; bad?: boolean } | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    busy.set(true);
    note.set(null);
    try {
      await fn();
    } catch (err) {
      note.set({ text: errorText(err), bad: true });
    } finally {
      busy.set(false);
    }
  };
  const button = (label: string, cls: string, fn: () => Promise<unknown>) =>
    h("button", { class: `btn ${cls}`, type: "button", disabled: busy, onclick: () => act(fn) }, label);
  const line = (text: string) => h("p", { class: "player-relation" }, text);

  let kicker: string;
  let body: Child;
  let actions: Child;
  if (p.friend === "yes") {
    kicker = "Приятели";
    body = line("Виждате резултатите си всеки ден.");
    actions = null;
  } else if (p.friend === "asks") {
    kicker = "Покана за приятелство";
    body = line(`${p.name} иска да сте приятели.`);
    actions = [
      button("Приеми", "primary", async () => {
        await api("POST", `/api/friends/requests/${p.request}/accept`, {});
        checkNews();
        await reload();
      }),
      button("Откажи", "", async () => {
        await api("DELETE", `/api/friends/requests/${p.request}`);
        checkNews();
        await reload();
      }),
    ];
  } else if (p.friend === "asked") {
    kicker = "Покана за приятелство";
    body = line(`Чака отговор от ${p.name}.`);
    actions = button("Отмени поканата", "", async () => {
      await api("DELETE", `/api/friends/requests/${p.request}`);
      await reload();
    });
  } else if (!user.peek()) {
    // Nobody yet on this device: a request is a player's, never a guest made for the asking (a guest with no game
    // finished is told so by the server).
    kicker = "Приятели";
    body = line("За да добавяш приятели, първо изиграй една игра или влез с имейл.");
    actions = [
      h("a", { class: "btn primary", href: "/" }, "Към днешния брой"),
      h("a", { class: "btn", href: "/signin" }, "Влез"),
    ];
  } else {
    kicker = "Не сте приятели";
    body = line("Приятелите виждат резултатите си всеки ден.");
    actions = button("Добави приятел", "primary", async () => {
      const r = await api<{ friends?: boolean; name?: string }>("POST", "/api/friends/requests", { to: p.tag });
      await reload();
      if (!r.friends) note.set({ text: `Поканата до ${p.name} е изпратена.` });
    });
  }
  return h(
    "section",
    { class: "paper strip player-actions" },
    h("h2", { class: "label" }, kicker),
    body,
    actions ? h("div", { class: "player-buttons" }, actions) : null,
    () => {
      const n = note();
      return n && h("p", { class: n.bad ? "bad" : "muted", role: n.bad ? "alert" : "status" }, n.text);
    },
  );
}
