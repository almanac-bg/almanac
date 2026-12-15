// The player's duels as Приятели lists them (friends.ts), in three groups. Those still open are rows, as the friends
// are: the player is in every one of them, so a row says only who the other is and what's left. Those to play
// („Чакащи дуели“), a row a friend: their avatar with how many of theirs wait on its shoulder (from two up, the pill
// Приятели's place counts with), how long the first has, and „Играй“, which plays the first challenged (the first to
// lapse); the first row's filled, the page's one action. Those the player sent („Изпратени дуели“), a row a duel, the
// last sent first: who it waits for, the player's score and its ten small squares as a board's row has them, and how
// long the friend has. Those played are cards: the two face to face (no name a link: a
// profile opens from the friends' list) with its score and end between them, how each question went for each side (two
// rows of ten small squares, as the boards draw them), one quiet line where there's more to say. Once the player's own
// game in a duel is played, a tap on its row or card opens the duel, with its review and (for friends) a rematch.
// Where there's no longer a match to show, it still opens the player's questions directly.
// The duel just played, or named by an old link to it (`top`), comes first in its own group (a result first of the
// played, one sent first of those waiting for a friend), in sight, and a result's score counts up once as it lands
// (feel.ts: duel), never again.

import * as feel from "../feel.ts";
import { markPoints } from "../game/duelstory.ts";
import { hands, reviewSheet } from "../game/results.ts";
import type { Reviewed } from "../game/types.ts";
import { api, errorText } from "../lib/api.ts";
import { type Child, h, signal } from "../lib/dom.ts";
import type { SoundName } from "../lib/sound.ts";
import { endedWords, leftWords, pointsWords, withWord } from "../lib/words.ts";
import { avatar, formatNumber, type Look, mini, nameWords, pointsOf, sheet } from "../ui.ts";
import type { DuelMark, Duels, DuelView, PlayedPage, Side } from "./duel.ts";

/** How many questions a duel has. */
const total = 10;

/** How many played duels the server lists (play.DuelsShown): with that many, the list says they're the last. */
const playedShown = 10;

/** A duel as its card shows it: a player gone since shows as nobody's, a plain tile without an animal (no avatar of
 * theirs, nor one drawn from a name that isn't theirs). */
const shown = (d: DuelView): DuelView =>
  d.opponent?.gone ? { ...d, opponent: { ...d.opponent, look: { avatar: "gone" } } } : d;

/** Small beside a row of marks: the avatar's shape. */
const bare = (s?: Side) => s?.look?.avatar?.split("/")[0];

/** A duel that has a result. */
const ended = (d: DuelView) => d.state === "won" || d.state === "lost" || d.state === "draw";

/** What a played duel's card says on one quiet line under its two sides; "" for nothing to say: why one that ran out
 * has no score (and the player's own, if they played), and that a player is gone (their game went with them). More
 * points win, the same are a draw: nothing breaks a tie. The pair's record is said once, on the friend (Приятели), not
 * on each duel. */
function noteLine(d: DuelView): string {
  const them = d.opponent;
  const mine = `Ти: ${pointsWords(d.you?.points ?? 0)}`;
  if (d.state === "expired") {
    if (d.lapsed === "they") return `${them?.name ?? "Приятелят ти"} не го изигра навреме. ${mine}.`;
    if (d.lapsed === "you") return "Не го изигра навреме.";
    return "Без резултат.";
  }
  if (them?.gone) return "Профилът на играча вече не съществува.";
  return "";
}

/** One side of a duel's card: the avatar, the name under it (the player's own: „Ти“); never a link. */
const cardSide = (name: string, look: Look, plainName: string): Child =>
  h(
    "span",
    { class: "duel-card-side" },
    avatar(look.avatar, { name: plainName }),
    h("span", { class: "duel-card-name" }, nameWords(name)),
  );

/** What stands between a played duel's two sides: its score, a heavy numeral („8:6“: each side's a number of its own,
 * for the landing to count up), over its end as a chip, told apart at a glance: a win filled in ink with its ✓ (right
 * is ink, filled), a loss outlined and quiet (never red: a loss isn't punished), a draw outlined in ink; one that ran
 * out, „Изтече“; under either, the day it ended („вчера“, „28 ноем.“: endedWords), so an old result is told from a new
 * one. */
function cardMiddle(d: DuelView): Child {
  // When it ended, the day alone, quiet under its end.
  const when = d.endedAt ? h("span", { class: "duel-card-when" }, endedWords(d.endedAt)) : null;
  if (d.state === "expired") return [h("strong", { class: "duel-card-state" }, "Изтече"), when];
  const score = (n: number) => h("span", { class: "duel-score", "data-n": n }, formatNumber(n));
  return [
    d.opponent?.gone
      ? null
      : h("b", { class: "duel-card-score" }, score(d.you?.points ?? 0), ":", score(d.opponent?.points ?? 0)),
    h(
      "strong",
      { class: `duel-chip ${d.state}` },
      d.state === "won" ? "✓ Победа" : d.state === "lost" ? "Загуба" : "Равенство",
    ),
    when,
  ];
}

/** The duel question by question: the player's row of marks over the other's, each ten small squares in ink as the
 * boards draw them (ui.ts, mini: right filled, близо half, wrong hollow), whose it is before it (the small avatar; in
 * words for a screen reader). A row only of a game played to its end (where the duel ran out, the player's own alone);
 * none of a player gone since. Time never counts, so no mark says how long
 * an answer took or who was quicker. */
export function marksRows(d: DuelView, at?: number): Child {
  const decisive =
    at === undefined
      ? undefined
      : markPoints(d.you?.marks?.[at]) > markPoints(d.opponent?.marks?.[at])
        ? d.you
        : d.opponent;
  const row = (s: Side | undefined, label: string) => {
    const marks = s?.marks ?? [];
    if (!s?.done || !marks.length || s.gone) return null;
    // A game that ended short of its ten (its time up half-way): what wasn't answered wasn't right.
    const ten: DuelMark[] = Array.from({ length: total }, (_, i) => marks[i] ?? { right: false });
    const squares = mini(ten);
    if (at !== undefined && s === decisive) squares.children[at]?.classList.add("deciding");
    return h(
      "span",
      { class: "duel-card-row" },
      avatar(bare(s), { size: "s", name: s.name }),
      h("span", { class: "sr" }, `${label}: `),
      squares,
    );
  };
  const rows = [row(d.you, "Ти"), ended(d) ? row(d.opponent, d.opponent?.name ?? "Съперникът") : null].filter(Boolean);
  return rows.length ? h("span", { class: "duel-card-marks" }, rows) : null;
}

/** Whose questions a duel's dialog goes over, under its heading: who it's with, and its score. */
function sheetOf(d: DuelView): string {
  const whose = `Дуел ${withWord(d.opponent?.name ?? "")}`;
  return ended(d) && !d.opponent?.gone
    ? `${whose} · ${formatNumber(d.you?.points ?? 0)}:${formatNumber(d.opponent?.points ?? 0)}`
    : whose;
}

/** A duel's questions in the game's one dialog for them („Въпросите“: results.ts, reviewSheet), on any day: each
 * question, how it went for the two side by side, the answers and the fact. */
export function duelQuestions(d: DuelView, at?: number): void {
  reviewSheet({
    at,
    load: () => api<{ questions: Reviewed[] }>("GET", `/api/runs/${d.runId}/review`).then((r) => r.questions),
    of: sheetOf(d),
    versus: {
      mine: bare(d.you),
      theirs: bare(d.opponent),
      name: d.opponent?.name ?? "Съперникът",
      // Nothing of a duel that ran out, nor of a player gone since: the player's own game alone.
      marks: !ended(d) || d.opponent?.gone ? [] : (d.opponent?.marks ?? []),
    },
  });
}

/** The whole card opens the duel. An expired duel or a player gone has only the player's own review left. */
function openDuel(d: DuelView): Child {
  const name = withWord(d.opponent?.name ?? "");
  if (!d.opponent?.gone && (d.state === "theirs" || ended(d)))
    return h("a", { class: "duel-card-open", href: `/duel/${d.id}` }, h("span", { class: "sr" }, `Виж дуела ${name}`));
  if (!d.you?.done || !d.runId) return null;
  return h(
    "button",
    { class: "duel-card-open", type: "button", "aria-haspopup": "dialog", onclick: () => duelQuestions(d) },
    h("span", { class: "sr" }, `Въпросите от дуела ${name}`),
  );
}

/** Who an open duel's row is with: their avatar (a player gone since, a plain tile: shown), and, where `count` of
 * theirs wait (from two up), the number on its shoulder, as the pill Приятели's place counts with. */
const rowPic = (d: DuelView, count = 1): Child =>
  h(
    "span",
    { class: "duel-row-pic" },
    avatar(d.opponent?.look?.avatar, { name: d.opponent?.name ?? "" }),
    count > 1 ? h("span", { class: "place-count duel-count", "aria-hidden": "true" }, formatNumber(count)) : null,
  );

/** The other's name, heavy as a friend's in the list; never a link (a profile opens from the friends' list). */
const rowName = (d: DuelView): Child =>
  h("div", { class: "friend-text" }, h("span", { class: "friend-name" }, nameWords(d.opponent?.name ?? "Съперник")));

/** The duels one friend has sent the player, theirs to play, as a row (`d`: the first challenged, of `n`): who sent
 * them with how many there are on the avatar's shoulder; under the name how long the first has (where there are more,
 * how many, in words), or that the player's own game in it is begun and not finished; and „Играй“ at the row's end,
 * to the first (`play`: the page's one action, filled; else outlined). `top`: the first is the duel named in the
 * address, brought into sight once. */
function openRow(d: DuelView, n: number, play: boolean, top: boolean): Child {
  const name = d.opponent?.name ?? "";
  const left = leftWords(d.until ?? 0);
  // Each part whole on its line, the line broken between them where it's narrow.
  const day = d.first
    ? [h("span", null, "Довърши своята игра"), h("span", null, left)]
    : n > 1
      ? [h("b", null, `${formatNumber(n)} дуела`), h("span", null, `${left} за първия`)]
      : h("span", null, left);
  const row = h(
    "li",
    { class: `duel-row s-yours${top ? " landed" : ""}`, id: `duel-${d.id}` },
    rowPic(d, n),
    rowName(d),
    h("span", { class: "friend-day" }, day),
    h(
      "a",
      {
        class: `btn inline${play ? " primary" : ""} friend-act duel-card-go`,
        href: `/duel/${d.id}`,
        "aria-label":
          n > 1 ? `Играй първия от ${formatNumber(n)} дуела ${withWord(name)}` : `Играй дуела ${withWord(name)}`,
      },
      "Играй",
    ),
  ) as HTMLElement;
  if (top) shownNamed(row, d);
  return row;
}

/** A duel the player played and sent, waiting for the friend, as a row: who it waits for; under the name the
 * player's score and the ten small squares of their game, as a board's row has them (a game ended short of its ten:
 * what wasn't answered wasn't right); how long the friend has at the row's end. A tap opens the waiting screen.
 * `top`: the duel named in the address (just sent), brought into sight once. */
function sentRow(d: DuelView, top: boolean): Child {
  const marks = d.you?.marks ?? [];
  const ten: DuelMark[] = Array.from({ length: total }, (_, i) => marks[i] ?? { right: false });
  const row = h(
    "li",
    { class: `duel-row s-theirs${top ? " landed" : ""}`, id: `duel-${d.id}` },
    rowPic(d),
    rowName(d),
    h(
      "span",
      { class: "friend-day" },
      h("span", { class: "rank-score" }, h("span", { class: "sr" }, "Ти: "), pointsOf(d.you?.points ?? 0)),
      marks.length ? mini(ten) : null,
    ),
    h("span", { class: "duel-row-left" }, leftWords(d.until ?? 0)),
    openDuel(d),
  ) as HTMLElement;
  if (top) shownNamed(row, d);
  return row;
}

/** A played duel as a card: the two face to face, the player on the left (no name a link), with how it ended between
 * them (cardMiddle), the duel question by question (marksRows), and what more there is to say on one quiet line
 * (noteLine). A link over the whole card opens the result (or only the review for an expired duel).
 * `top`: the duel named in the address, shown in sight, its result landing as a moment, once. */
function duelCard(d: DuelView, top = false): Child {
  const them = d.opponent;
  const note = noteLine(d);
  const card = h(
    "div",
    { class: `duel-card s-${d.state}${top ? " landed" : ""}`, id: `duel-${d.id}` },
    h(
      "span",
      { class: "duel-card-sides" },
      cardSide("Ти", d.you?.look ?? {}, d.you?.name ?? ""),
      h("span", { class: "duel-card-mid" }, cardMiddle(d)),
      cardSide(them?.name ?? "Съперник", them?.look ?? {}, them?.name ?? ""),
    ),
    marksRows(d),
    note ? h("span", { class: "duel-card-note" }, note) : null,
    openDuel(d),
  ) as HTMLElement;
  if (top) shownNamed(card, d);
  return h("li", null, card);
}

/** Every duel the player has played, in a dialog over the page, a page of ten at a time (play.DuelsPlayed), the latest
 * first, each a card as Приятели has it; under them „По-нови“ and „По-стари“ either side of where the page is
 * („Страница 2 от 4“), each off at its end. */
function allPlayed(): void {
  const page = signal<PlayedPage | null>(null);
  const error = signal("");
  const load = async (n: number) => {
    error.set("");
    try {
      page.set(await api<PlayedPage>("GET", `/api/duels/played?page=${n}`));
      box.querySelector(".sheet-panel")?.scrollTo({ top: 0 });
    } catch (err) {
      error.set(errorText(err));
    }
  };
  const go = (step: number) => () => {
    const p = page.peek();
    if (p) void load(p.page + step);
  };
  const box = sheet({ class: "duels-all", title: "Завършени дуели" }, () => () => {
    const p = page();
    if (!p) return error() ? h("p", { class: "bad", role: "alert" }, error()) : h("p", { class: "muted" }, "…");
    return [
      h(
        "ul",
        { class: "duel-cards" },
        p.duels.map((v) => duelCard(shown(v))),
      ),
      error() ? h("p", { class: "bad", role: "alert" }, error()) : null,
      p.pages > 1
        ? h(
            "nav",
            { class: "pages", "aria-label": "Страници" },
            h("button", { class: "btn inline", type: "button", disabled: p.page <= 1, onclick: go(-1) }, "По-нови"),
            h("span", { class: "pages-at" }, `Страница ${formatNumber(p.page)}\u00a0от\u00a0${formatNumber(p.pages)}`),
            h(
              "button",
              { class: "btn inline", type: "button", disabled: p.page >= p.pages, onclick: go(1) },
              "По-стари",
            ),
          )
        : null,
    ];
  });
  void load(1);
}

/** Whether the duel named in the address was brought into sight on this visit to the page (duelGroup's `sight`): once,
 * as the page opens, never as the lists are drawn anew under the player. */
let sighted: { done: boolean; at?: number } = { done: true };

/** How long a card's mark lasts (app.css, .lit). */
const litMs = 1800;

/** The duel named in the address, as its card is drawn: brought into sight once (a result may be under those
 * waiting, out of a phone's screen), then its result landing (land). */
function shownNamed(card: HTMLElement, d: DuelView): void {
  const sight = sighted;
  requestAnimationFrame(() => {
    if (!card.isConnected) return;
    if (sight.done) {
      // Drawn anew while it's still marked (the page drawn from what it showed last, then from the server's answer):
      // marked on, its fade where it was, not lost with the card it was on.
      const since = sight.at === undefined ? Number.POSITIVE_INFINITY : performance.now() - sight.at;
      if (since < litMs) {
        card.style.setProperty("--lit-from", `-${Math.round(since)}ms`);
        card.classList.add("lit");
      }
    } else {
      sight.done = true;
      sight.at = performance.now();
      // One just finished: the finished ones from their head at the screen's top, it first among them, marked for a
      // moment (as a fact the day wrote is in its chapter: app.css, .lit); one waiting, in sight.
      const finished = card.closest<HTMLElement>(".duels-played");
      const r = card.getBoundingClientRect();
      if (finished)
        scrollTo({ top: Math.max(0, finished.getBoundingClientRect().top + scrollY - 16), behavior: "instant" });
      else if (r.top < 0 || r.bottom > innerHeight * 0.8) card.scrollIntoView({ block: "center" });
      card.classList.add("lit");
    }
    if (ended(d)) land(card, d);
  });
}

/** Where the results already landed are kept, on this device: a duel's lands once, never again on a reload or a visit
 * back. */
const landedKey = "almanac.duelsLanded";

function firstTime(key: string): boolean {
  try {
    const seen: string[] = JSON.parse(localStorage.getItem(landedKey) ?? "[]");
    if (seen.includes(key)) return false;
    localStorage.setItem(landedKey, JSON.stringify([...seen, key].slice(-40)));
  } catch {
    // Storage refused (a private window): it lands each time, the lesser loss.
  }
  return true;
}

/** Animate the score and marks once per result. The sender sees their own score first, then both when settled. */
export function land(card: HTMLElement, d: DuelView): void {
  if ((!ended(d) && d.state !== "theirs") || d.opponent?.gone || !firstTime(`${d.id}:${d.state}`)) return;
  card.classList.add("duel-landing");
  const end: SoundName = d.state === "won" ? "win" : d.state === "lost" ? "lose" : "end";
  const points = (s?: Side) => (s?.marks ?? []).map(markPoints);
  void feel.duel(card, { mine: points(d.you), theirs: points(d.opponent), end }, hands());
}

/** One of the player's three groups of duels in Приятели (`which`: „Чакащи дуели“, theirs to play; „Изпратени дуели“,
 * played and sent, waiting for the friend; „Завършени дуели“), under its heading, or nothing while it's empty. The
 * one named in the address (`top`: just played, or an old link to it) is first in its own, what its game brought
 * under it (`under`: game/news.ts), its result landing once, brought into sight once a visit (`sight`: one object for
 * the visit, marked done). */
export function duelGroup(
  which: "open" | "sent" | "played",
  d: Duels,
  top: DuelView | null,
  under: Child = null,
  sight: { done: boolean; at?: number } = { done: true },
): Child {
  sighted = sight;
  const rest = (v: DuelView) => v.id !== top?.id;
  const named = top && shown(top);
  const first = (state: (v: DuelView) => boolean, list: DuelView[]) =>
    named && state(named) ? [named, ...list.filter(rest).map(shown)] : list.filter(rest).map(shown);
  const news = (v: DuelView) => (v.id === named?.id && under ? h("li", { class: "duel-news" }, under) : null);
  const card = (v: DuelView) => [duelCard(v, v.id === named?.id), news(v)];
  // What the named duel's game brought, under the rows of the open (a row of a list has room only for itself).
  const after = (list: DuelView[]) =>
    under && list.some((v) => v.id === named?.id) ? h("div", { class: "duel-news" }, under) : null;
  const group = (heading: string, items: Child[], after: Child = null, rows = false) =>
    h(
      "section",
      { class: `sect duels-${which}` },
      h("div", { class: "sect-head" }, h("h2", null, heading)),
      h("ul", { class: rows ? "rows duel-rows" : "duel-cards" }, items),
      after,
    );
  if (which === "open") {
    // The duels to play, a row a friend, in the order they were challenged: the first sent (or begun) first, the first
    // to lapse; a friend's row where their first is, „Играй“ to it. One the player began is a row of its own (its
    // game to finish, not a new one). The one named in the address heads its friend's row, the row first.
    const toPlay = first((v) => v.state === "yours", d.yours).sort((a, b) => (a.until ?? 0) - (b.until ?? 0));
    if (!toPlay.length) return null;
    const rows = new Map<string, DuelView[]>();
    for (const v of toPlay) {
      const key = v.first || !v.opponent?.tag ? `#${v.id}` : v.opponent.tag;
      rows.set(key, [...(rows.get(key) ?? []), v]);
    }
    const heads = [...rows.values()].map((l) => ({ d: l.find((v) => v.id === named?.id) ?? l[0], n: l.length }));
    heads.sort((a, b) => Number(b.d?.id === named?.id) - Number(a.d?.id === named?.id));
    return group(
      `Чакащи дуели (${formatNumber(toPlay.length)})`,
      heads.map(({ d, n }, i) => (d ? openRow(d, n, i === 0, d.id === named?.id) : null)),
      after(toPlay),
      true,
    );
  }
  if (which === "sent") {
    // The duels the player played and sent, the friend's to play: a row each (the player's score and squares, how long
    // the friend has), the last sent first (each lapses a week from when it was sent, play.DuelFor: the latest to lapse
    // is the latest sent), so a challenge played is in sight until it ends, not gone until the friend answers it.
    const latest = [...d.theirs].sort((a, b) => (b.until ?? 0) - (a.until ?? 0) || b.id - a.id);
    const sent = first((v) => v.state === "theirs", latest);
    return sent.length
      ? group(
          `Изпратени дуели (${formatNumber(sent.length)})`,
          sent.map((v) => sentRow(v, v.id === named?.id)),
          after(sent),
          true,
        )
      : null;
  }
  const played = first((v) => v.state !== "yours" && v.state !== "theirs", d.played);
  // More played than listed: a way to all of them, under the last, in a dialog a page at a time.
  const more =
    d.playedAll > d.played.length
      ? h(
          "button",
          { class: "btn duels-all-open", type: "button", "aria-haspopup": "dialog", onclick: allPlayed },
          `Всички завършени дуели (${formatNumber(d.playedAll)})`,
        )
      : null;
  return played.length
    ? group(
        d.played.length >= playedShown ? `Последните ${playedShown} завършени дуела` : "Завършени дуели",
        played.map((p) => card(p)),
        more,
      )
    : null;
}
