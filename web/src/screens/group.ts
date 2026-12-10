// A group (/groups/<code>, play/groups.go): friends by a link sent to a chat, on the day's blue as Приятели. In it,
// its members ranked by the month's right answers on a sheet of paper, its link to send again, and the way out; come
// by its link, its name big, how many are in it and who leads on paper, and „Влез в групата“, which makes the player a
// friend of everyone in it. One who can't join yet (a guest with no game finished) is offered the day at once: the group waits on Днес's
// result (pendingGroup). A group gone says so, headed as a page.

import { firstNames } from "../game/knew.ts";
import { shareWordsOut } from "../game/share.ts";
import { ApiError, api, errorText } from "../lib/api.ts";
import { type Child, h, lifetime, signal } from "../lib/dom.ts";
import { onStage } from "../lib/heat.ts";
import { navigate, title } from "../lib/router.ts";
import { player, user } from "../state.ts";
import { avatar, back, failure, formatNumber, sheet } from "../ui.ts";
import { type Group, leadersLine, monthName, peopleWords } from "./friends.ts";

/** Where a group come by its link waits while its guest plays the day first. */
const pendingKey = "almanac.group";

/** How long a group waits for its guest: a week, then the link is theirs to open again. */
const pendingFor = 7 * 24 * 60 * 60 * 1000;

/** The group a guest came by and will join after the day (its code and name), if any, for a week. */
export function pendingGroup(): { code: string; name: string } | null {
  try {
    const g = JSON.parse(localStorage.getItem(pendingKey) ?? "null");
    if (!g || typeof g.code !== "string" || typeof g.name !== "string") return null;
    if (!(Date.now() - g.at < pendingFor)) {
      keepPending(null);
      return null;
    }
    return g;
  } catch {
    return null;
  }
}

function keepPending(g: { code: string; name: string } | null): void {
  try {
    if (g) localStorage.setItem(pendingKey, JSON.stringify({ code: g.code, name: g.name, at: Date.now() }));
    else localStorage.removeItem(pendingKey);
  } catch {
    // No storage: the link brings them back.
  }
}

export function group([code = ""]: string[]): Child {
  title("Група");
  onStage("h1");
  const data = signal<Group | null>(null);
  const failed = signal<unknown>(null);
  const error = signal("");
  const playFirst = signal(false);
  const busy = signal(false);
  const life = lifetime();
  const load = async () => {
    try {
      const g = await api<Group>("GET", `/api/groups/${code}`);
      if (life.aborted) return;
      title(g.name);
      data.set(g);
      if (g.in && pendingGroup()?.code === code) keepPending(null);
      // One who can't join yet is offered the day at once, the group kept for after it from the moment the link
      // opened: not a way in that refuses them first (review 2026-12-10).
      if (!g.in && g.playFirst) {
        keepPending({ code, name: g.name });
        playFirst.set(true);
      }
    } catch (err) {
      // A group gone: nothing waits for it any more.
      if (err instanceof ApiError && err.code === "no_group" && pendingGroup()?.code === code) keepPending(null);
      if (!life.aborted) failed.set(err);
    }
  };
  load();

  const join = async () => {
    if (busy.peek()) return;
    busy.set(true);
    error.set("");
    try {
      await player();
      await api("POST", `/api/groups/${code}/join`, {});
      keepPending(null);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "play_first") {
        const g = data.peek();
        if (g) keepPending({ code, name: g.name });
        playFirst.set(true);
      } else if (err instanceof ApiError && err.code === "in_group") {
        keepPending(null);
        await load();
      } else {
        // A group it can't join (gone, full, or the player in too many): it waits no more on Днес.
        if (err instanceof ApiError && ["no_group", "group_full", "many_groups"].includes(err.code)) keepPending(null);
        error.set(errorText(err));
      }
    } finally {
      busy.set(false);
    }
  };

  return h(
    "section",
    { class: "screen group-page" },
    // Drawn anew as the group comes again (joined: its members), not only as it first comes.
    () => {
      const g = data();
      if (!g) {
        const err = failed();
        if (err instanceof ApiError && err.code === "no_group")
          return [
            h("h1", { class: "page-h" }, "Няма такава група"),
            h("p", { class: "paper group-out" }, "Връзката е грешна или групата вече я няма."),
            h("a", { class: "ghost wide", href: "/friends" }, "Към Приятели"),
          ];
        return err
          ? failure(err, () => void load(), ["/friends", "Към Приятели"])
          : h("p", { class: "body-text quiet" }, "…");
      }
      // The way back to Приятели for one in the group; one come by its link from a chat has nowhere back to go.
      return [
        g.in ? back("/friends", "Приятели") : null,
        h("h1", { class: "page-h" }, g.name),
        g.in ? inside(g) : outside(g),
      ];
    },
    () => error() && h("p", { class: "bad", role: "alert" }, error()),
  );

  /** Come by its link: who's in it, and the way in (or, a guest who hasn't played yet, the day first). */
  function outside(g: Group): Child {
    return [
      h(
        "div",
        { class: "paper group-out" },
        h("p", { class: "group-said" }, `${peopleWords(g.count)} · ${leadersLine(g.leaders ?? [], undefined)}`),
        h(
          "p",
          null,
          "Влезеш ли, ставаш приятел с всички в групата и всеки ден ще виждате кой как е изиграл днешните 10.",
        ),
      ),
      () =>
        playFirst()
          ? [
              h("p", { class: "body-text" }, "Първо изиграй днешните 10. Групата ще те чака след тях."),
              h("a", { class: "btn primary big", href: "/" }, "Играй днешните 10"),
            ]
          : h("button", { class: "btn primary big", type: "button", disabled: busy, onclick: join }, "Влез в групата"),
    ];
  }

  /** In it: the month's ranking, the link to send again, and the way out. */
  function inside(g: Group): Child {
    const me = user()?.id;
    const month = monthName();
    // What came of sending it: copied, said so; nothing to send it with, its words on paper to copy by hand.
    const sent = signal<Child>(null);
    const share = async () => {
      const r = await shareWordsOut(
        `Влез в групата „${g.name}“ в АЛМАНАХ: всеки ден 10 въпроса, а през месеца кой знае повече. ${location.origin}/groups/${g.code}`,
      );
      sent.set(
        r === "copied"
          ? h("p", { class: "body-text", role: "status" }, "Връзката е копирана. Постави я в чата.")
          : typeof r === "object"
            ? h(
                "div",
                { class: "paper group-share-text", role: "status" },
                h("p", { class: "label" }, "Копирай и прати в чата"),
                h("p", null, r.text),
              )
            : null,
      );
    };
    return [
      h("p", { class: "group-said" }, `${peopleWords(g.count)} · ${leadersLine(g.leaders ?? [], me)}`),
      h(
        "ol",
        { class: "paper month-sheet group-sheet" },
        h(
          "li",
          { class: "month-head", "aria-hidden": "true" },
          h("span", null, month[0]?.toUpperCase() + month.slice(1)),
          h("span", null, "Верни"),
          h("span", null, "Игри"),
        ),
        (g.members ?? []).map((m, i, all) =>
          h(
            "li",
            { class: m.id === me ? "month-row me" : "month-row" },
            h(
              "span",
              { class: "month-who" },
              h("span", { class: "group-place" }, m.place ? String(m.place) : ""),
              h("b", null, m.id === me ? "Ти" : (firstNames(all.map((o) => o.name))[i] ?? m.name)),
              avatar(m.face, { size: "s", name: m.name }),
            ),
            h("span", { class: "month-tally" }, formatNumber(m.rights)),
            h("span", { class: "month-today" }, String(m.days)),
          ),
        ),
      ),
      h("button", { class: "btn primary big", type: "button", onclick: share }, "Прати връзката в чата"),
      sent,
      h("p", { class: "body-text quiet groups-said" }, "Който отвори връзката, става приятел с всички в групата."),
      h("button", { class: "quiet-link group-leave", type: "button", onclick: () => leave(g) }, "Излез от групата"),
    ];
  }

  /** Out of the group, once the player says so on a sheet: their friends stay. */
  function leave(g: Group): void {
    sheet({}, (close) =>
      h(
        "div",
        { class: "card sheet-panel stack" },
        h("h2", { id: "sheet-title" }, `Излизаш ли от „${g.name}“?`),
        h("p", null, "Приятелите ти от групата остават."),
        h(
          "button",
          {
            class: "btn primary big",
            type: "button",
            onclick: async () => {
              close();
              try {
                await api("POST", `/api/groups/${g.code}/leave`, {});
                navigate("/friends");
              } catch (err) {
                error.set(errorText(err));
              }
            },
          },
          "Излез",
        ),
        h("button", { class: "link tap sheet-skip", type: "button", onclick: close }, "Отказ"),
      ),
    );
  }
}
