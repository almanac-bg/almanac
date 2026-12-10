// Another player's profile, by their tag (/players/tag), laid out as Профил is (screens/me.ts: one column, on a big
// screen too): the same head (their avatar, their name and tag, and their streak as it is now under them, never an
// ended one's), a card of how you stand with
// them under it (friends, or the request either way), and the same „Оценки“ (ui.ts:
// profileHead, sealsSection). Nothing that's only theirs (play/profile.go: no week's forgiving), and nothing that's
// only one's own (Смени, Настройки). One's own, opened by its tag, is Профил: the page goes there (ui.ts, profileHref,
// links there already).

import { api, errorText } from "../lib/api.ts";
import { type Child, h, lifetime, signal } from "../lib/dom.ts";
import { go, title } from "../lib/router.ts";
import { checkNews, user } from "../state.ts";
import { avatar, type ChapterRank, isOwnTag, nameWords, profileHead, sealsSection } from "../ui.ts";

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
  // One's own: Профил, the page with what's one's own on it.
  if (isOwnTag(tag ?? "")) {
    go("/me", true);
    return null;
  }
  title(`@${tag}`);
  const profile = signal<Profile | null>(null);
  const error = signal("");
  // The page gone, a profile still on its way does nothing: never Профил in place of the page gone to meanwhile.
  const life = lifetime();
  const load = () =>
    api<Profile>("GET", `/api/players/${tag}`).then(
      (p) => {
        if (life.aborted) return;
        // One's own by another spelling of it (the server's word): Профил too.
        if (p.me) return go("/me", true);
        profile.set(p);
        title(p.name);
      },
      (err) => error.set(errorText(err)),
    );
  load();
  return h("section", { class: "screen me" }, (): Child => {
    const p = profile();
    if (error() && !p) {
      return [
        h("h1", null, "Няма такъв профил"),
        h("p", { class: "lead" }, error()),
        h("a", { class: "btn primary", href: "/friends" }, "Към Приятели"),
      ];
    }
    if (!p) return h("p", { class: "muted" }, "…");
    return h(
      "div",
      { class: "me-intro" },
      profileHead(
        h("span", { class: "me-avatar" }, avatar(p.face, { size: "l", name: p.name })),
        nameWords(p.name),
        p.tag,
        () => p.streak,
      ),
      relation(p, load),
      sealsSection(p.ranks, h("p", { class: "seals-none" }, "Още няма оценка.")),
    );
  });
}

/** How the viewer stands with them, a card under the head: a kicker that names it („Приятели“, or the request); as
 * friends, that you see each other's day; else ask to be friends, or answer their asking. */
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
    { class: "player-actions" },
    h("h2", { class: "kicker" }, kicker),
    body,
    actions ? h("div", { class: "player-buttons" }, actions) : null,
    () => {
      const n = note();
      return n && h("p", { class: n.bad ? "bad" : "muted", role: n.bad ? "alert" : "status" }, n.text);
    },
  );
}
