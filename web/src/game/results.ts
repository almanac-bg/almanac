// The end of a game: its moment as it lands, and its questions to go over with their answers. The questions gone over are one dialog for every game (reviewSheet): the
// day's issue, Повторение.

import { petal } from "../art/pictures.ts";
import * as feel from "../feel.ts";
import { errorText } from "../lib/api.ts";
import { type Child, h, signal } from "../lib/dom.ts";
import { calm } from "../lib/prefs.ts";
import { play } from "../lib/sound.ts";
import { avatar, chip, fact, type Look, markPetals, sheet, who } from "../ui.ts";
import { type FriendDay, fewFriends, friendsLine, groupWords, markAt, shortName } from "./knew.ts";
import { answered, crowdLine, picture } from "./questions.ts";
import { report } from "./report.ts";
import type { Answer, Reviewed, Score, View } from "./types.ts";

/** A result's card opens the game's questions: a tap anywhere on it but on a control of its own (a tile opens them at
 * its question: ui.ts, tiles; a link on the card is its own). The way by keys is the button beside it, „Прегледай
 * въпросите“, and each tile. */
export function opensReview(card: HTMLElement, open: () => void): void {
  card.classList.add("opens");
  card.addEventListener("click", (e) => {
    if (!(e.target as Element).closest("a, button")) open();
  });
}

/** What the game's feel (feel.ts) needs of the app, as it is now. */
const hands = () => ({ calm: calm.peek(), play });

/** A game's result as a moment as it ends (feel.ts: the pips, the score, the motif), once: never again on its way
 * back to the screen; the day's pips a little slower. */
export function land(hero: HTMLElement, run: number, perfect: boolean, day: boolean): void {
  const key = `almanac.landed.${run}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    // no storage: the moment plays, as it would the first time
  }
  requestAnimationFrame(() => void feel.result(hero, perfect, hands(), day ? 85 : 60));
}

/** Ten of ten, the result's one big moment besides a rank risen: the game's mark drawn large beside the score (feel.ts
 * draws it in petal by petal as the result lands), „Всички верни“ under it. */
export function perfectHead(): HTMLElement {
  return h("div", { class: "perfect" }, perfectMark(), h("p", { class: "kicker perfect-words" }, "Всички верни"));
}

/** The logo's rosette, leaning (ui.ts, markPetals): four petals, drawn one by one round from the gold one, which is
 * drawn last (feel.ts, as the motif's last note), on the sheet in its ink in both themes. */
function perfectMark(): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "4 5 56 54");
  svg.setAttribute("class", "perfect-mark");
  svg.setAttribute("aria-hidden", "true");
  for (const p of [...markPetals.slice(1), markPetals[0]]) {
    if (!p) continue;
    // Turned and placed by its group, so the petal itself is free to grow (feel.ts) about the centre.
    const group = document.createElementNS(ns, "g");
    group.setAttribute("transform", p.transform);
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", petal);
    path.setAttribute("class", p.gold ? "petal gold" : "petal");
    path.style.transformOrigin = "32px 32px";
    group.append(path);
    svg.append(group);
  }
  return svg;
}

/** What a game's questions gone over are of, and how they open. */
export interface ReviewOf {
  /** The game's questions, asked for as the dialog opens. */
  load: () => Promise<Reviewed[]>;
  /** Whose questions they are, under the heading: the issue and its score, Повторение and its score. */
  of: string;
  /** The day's issue: how the player's friends who finished it did, asked for as the dialog opens (play.FriendsOn);
   * each question says it under how Bulgaria did. Without them (none came), the questions as they are. */
  friends?: () => Promise<FriendDay[]>;
  /** The question to open at (its place, from 0), marked for a moment: the tile tapped. */
  at?: number;
}

/** A game's questions gone over, the one dialog for every game (the day's issue, Повторение), on the
 * game's sheet over the page: „Въпросите“ and „Затвори“ at its head, which stays as the list scrolls under it, whose
 * they are under it, then each question with its answers (the player's and the right one) and its fact (reviewed). Opened at a question (`at`), that one is at the top and tinted in its
 * chapter's colour for a moment (app.css, .lit). Esc, „Затвори“ or a tap beside it puts it away. */
export function reviewSheet(o: ReviewOf): void {
  const all = signal<Reviewed[] | null>(null);
  let friends: FriendDay[] = [];
  const error = signal("");
  const box = sheet({ class: "review-sheet", title: "Въпросите" }, () => [
    h("p", { class: "muted review-of" }, o.of),
    () => {
      const list = all();
      if (list) return reviewed(list, friends);
      return error() ? h("p", { class: "bad", role: "alert" }, error()) : h("p", { class: "muted" }, "…");
    },
  ]);
  // The friends with the questions, drawn once (nothing moves under the player's eye); questions without them if they
  // didn't come.
  Promise.all([o.load(), o.friends?.().catch(() => []) ?? []]).then(
    ([list, theirs]) => {
      friends = theirs;
      all.set(list);
      if (o.at === undefined) return;
      // Once the list is drawn: the question asked for right under the head, and marked. The list alone is moved
      // (scrollIntoView would move the sheet in its dialog too, off its place).
      requestAnimationFrame(() => {
        const q = box.querySelector<HTMLElement>(`[data-n="${o.at}"]`);
        const [panel, head] = [box.querySelector(".sheet-panel"), box.querySelector(".sheet-head")];
        if (!q || !panel || !head) return;
        panel.scrollTop += q.getBoundingClientRect().top - head.getBoundingClientRect().bottom - 8;
        q.classList.add("lit");
      });
    },
    (err) => error.set(errorText(err)),
  );
}

/** How a question went: its sign where it stands alone, and its word. Right is „Точно“, wrong „Грешно“, as the tiles'
 * marks say it; neither reads as a true-or-not statement's answer („Вярно“, „Невярно“). */
const verdicts = {
  void: ["–", "Не се брои"],
  right: ["✓", "Точно"],
  close: ["◩", "Близо"],
  wrong: ["✕", "Грешно"],
  missed: ["–", "Без отговор"],
} as const;

type Verdict = keyof typeof verdicts;

/** A verdict's word on a question (`view`), as the run says it (verdictSays): a number right but not spot on (near
 * enough to count) is „Вярно“, never „Точно“, which it isn't, and a number's „Вярно“ never meets true-or-not's answer.
 * Spot on is as the server has it (bank.Number.Exact: within half a step of the number `value`), known only of the
 * player's own answer (`given`); a friend's right number is „Вярно“, true either way. */
export function verdictWord(kind: Verdict, view: View, given?: Answer | null, value?: number): string {
  if (kind !== "right" || view.type !== "number") return verdicts[kind][1];
  const exact = !!given && "value" in given && Math.abs(given.value - (value ?? Number.NaN)) <= view.step / 2 + 1e-9;
  return exact ? verdicts.right[1] : "Вярно";
}

/** A game's questions gone over: each a card with its number and chapter and how it went, the question, the answers
 * as they were given with the right one, how others answered, the fact behind it, and a word about the question if
 * something's wrong with it. */
function reviewed(all: Reviewed[], friends: FriendDay[] = []): Child {
  return h(
    "section",
    { class: "review" },
    all.map((it) => {
      const kind = it.void ? "void" : it.right ? "right" : it.close ? "close" : it.given ? "wrong" : "missed";
      const word = verdictWord(kind, it.view, it.given, it.reveal.value);
      // Each fact a note of its own name among the ten („Знаеше ли? Въпрос 3“): ten of one name tell a screen reader
      // nothing apart.
      const note = fact(it.reveal.fact, it.reveal.day);
      if (note instanceof HTMLElement)
        note.setAttribute("aria-label", `${note.getAttribute("aria-label")} Въпрос ${it.n + 1}`);
      return h(
        "article",
        { class: `reviewed ${kind === "missed" ? "wrong" : kind} ch-${it.chapter}`, "data-n": it.n },
        // Its number and its chapter's chip (the glyph and the name: wherever a chapter is, its glyph is), and how
        // it went with its sign.
        h(
          "p",
          { class: "reviewed-head" },
          h("span", { class: "reviewed-at" }, h("span", { class: "reviewed-n" }, String(it.n + 1)), chip(it.chapter)),
          h(
            "span",
            { class: kind === "right" ? "reviewed-says right" : "reviewed-says" },
            h("span", { class: "q-sign", "aria-hidden": "true" }, verdicts[kind][0]),
            word,
          ),
        ),
        h("h3", { class: "ask" }, it.view.text),
        picture(it.view),
        answered(it.view, it.reveal, it.given, it.right ? "right" : it.close ? "partial" : "wrong"),
        crowdLine(it.view.type, it.reveal.crowd, it.right),
        friendsOn(friends, it.n, it.view),
        note,
        report(it.reveal.id),
      );
    }),
  );
}

/** How the player's friends who finished the day did with its question `n`, under how Bulgaria did (knew.ts says
 * the words): a line, then up to four friends each by name, their sign beside it, right in ink and the rest quieter
 * as the review's own sign is; more, and two rows, those who got it and those who didn't, each a few faces and names, which
 * opens to its whole list. Nothing for a question that counts for nobody, or with no friend finished. */
function friendsOn(friends: FriendDay[], n: number, view: View): Child {
  const played = friends.filter((f) => f.marks.length > n && markAt(f, n) !== "void");
  if (!played.length) return null;
  const knew = played.filter((f) => markAt(f, n) === "right");
  const line = friendsLine(
    knew.map((f) => f.name),
    played.length,
  );
  return h(
    "div",
    { class: "friends-on" },
    line ? h("p", { class: "crowd-says" }, line) : null,
    played.length <= fewFriends
      ? h(
          "p",
          { class: "q-sides friends-few" },
          played.map((f) => {
            const kind = markAt(f, n) as "right" | "close" | "wrong";
            const [sign, word] = [verdicts[kind][0], verdictWord(kind, view)];
            return h(
              "span",
              { class: kind === "right" ? "q-side right" : "q-side" },
              avatar(f.face, { size: "s", name: f.name }),
              h("span", { class: "q-sign", "aria-hidden": "true" }, sign),
              shortName(f.name),
              h("span", { class: "sr" }, `: ${word}`),
            );
          }),
        )
      : [
          friendsGroup(knew, true, n),
          friendsGroup(
            played.filter((f) => markAt(f, n) !== "right"),
            false,
            n,
          ),
        ],
  );
}

/** One of a question's two rows of many friends: those who got it (`knew`) or those who didn't, best first. A button:
 * up to five faces one over another, the sign, the first names and how many more; a tap opens the whole list under
 * it, each friend's face and full name (a „близо“ with its sign). */
function friendsGroup(list: FriendDay[], knew: boolean, n: number): Child {
  if (!list.length) return null;
  const open = signal(false);
  const id = `friends-${n}-${knew ? "knew" : "not"}`;
  return h(
    "div",
    { class: "friends-group" },
    h(
      "button",
      {
        class: knew ? "friends-row right" : "friends-row",
        type: "button",
        "aria-expanded": () => open(),
        "aria-controls": id,
        onclick: () => open.set(!open.peek()),
      },
      h(
        "span",
        { class: "friends-faces", "aria-hidden": "true" },
        list.slice(0, 5).map((f) => avatar(f.face, { size: "s", name: f.name })),
      ),
      h("span", { class: "q-sign", "aria-hidden": "true" }, knew ? "✓" : "✕"),
      h("span", { class: "sr" }, knew ? "Познаха: " : "Не познаха: "),
      h("span", { class: "friends-names" }, groupWords(list.map((f) => f.name))),

      h("span", { class: "i i-right friends-more", "aria-hidden": "true" }),
    ),
    h(
      "ul",
      { class: knew ? "friends-list right" : "friends-list", id, hidden: () => !open() },
      list.map((f) => {
        const close = markAt(f, n) === "close";
        return h(
          "li",
          { class: "friends-chip" },
          avatar(f.face, { size: "s", name: f.name }),
          close ? h("span", { class: "q-sign", "aria-hidden": "true" }, verdicts.close[0]) : null,
          f.name,
          close ? h("span", { class: "sr" }, `: ${verdicts.close[1]}`) : null,
        );
      }),
    ),
  );
}

/** One row of a board: the place (gold, silver, bronze for the first three), the player with their look, the
 * score. */
export function boardRow(
  place: number,
  name: string,
  score: Child,
  opts: { me?: boolean; gap?: boolean; look?: Look; tag?: string } = {},
) {
  const cls = ["row", place <= 3 && `p${place}`, opts.me && "me", opts.gap && "gap"].filter(Boolean).join(" ");
  return h(
    "li",
    { class: cls },
    h("span", { class: "place" }, String(place)),
    who(name, opts.look, opts.me ? h("span", { class: "you" }, "ти") : null, name, opts.tag),
    h("span", { class: "rights" }, score),
  );
}

/** A row's score, as its place is decided: the right answers (a tie is broken by the server: play/board.go). */
const scoreOf = (s: Score) => [String(s.rights), h("small", { class: "sub" }, ` от ${s.of}`)];

/** A board of results: the best, and the viewer among them. */
export function board(title: string, scores: Score[], place?: number, mine?: Score): Child {
  const rows = [...scores];
  return h(
    "section",
    { class: "board" },
    h("h2", null, title),
    h(
      "ol",
      null,
      rows.map((s, i) => boardRow(i + 1, s.name, scoreOf(s), { me: s.me, look: s, tag: s.tag })),
      place && mine && !rows.some((s) => s.me)
        ? boardRow(place, mine.name, scoreOf(mine), {
            me: true,
            gap: place > rows.length + 1,
            look: mine,
            tag: mine.tag,
          })
        : null,
    ),
  );
}
