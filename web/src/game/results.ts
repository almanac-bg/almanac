// The end of a game: how it went, then what to do next (another game, the questions to go over with their answers),
// laid out the same on every result screen. The questions gone over are one dialog for every game (reviewSheet): the
// day's issue, a chapter's game, a duel.

import { perfect } from "../art/mark.ts";
import * as feel from "../feel.ts";
import { api } from "../lib/api.ts";
import { type Child, h, signal, when } from "../lib/dom.ts";
import { calm } from "../lib/prefs.ts";
import { play } from "../lib/sound.ts";
import { listWords, pointsWords } from "../lib/words.ts";
import {
  avatar,
  chapterName,
  chip,
  fact,
  failure,
  type Look,
  leaf,
  loading,
  pictureCredit,
  sheet,
  tiles,
  who,
} from "../ui.ts";
import { type FriendDay, fewFriends, friendsLine, groupWords, markAt, shortName } from "./knew.ts";
import { practice } from "./practice.ts";
import { answered, crowdLine, picture, spokenAnswer } from "./questions.ts";
import { recalled } from "./recall.ts";
import { report } from "./report.ts";
import { trail } from "./run.ts";
import type { Answer, Reviewed, Score, State, TheirMark, View } from "./types.ts";

/** Share one request among the result and its dialogs. A failed request can be retried, and a return visit
 * gets fresh answers (a question may have been corrected in the meantime). */
export function reviewFor(run: number): () => Promise<Reviewed[]> {
  let asked: Promise<Reviewed[]> | undefined;
  return () => {
    if (!asked) {
      asked = api<{ questions: Reviewed[] }>("GET", `/api/runs/${run}/review`).then((r) => r.questions);
      asked.catch(() => {
        asked = undefined;
      });
    }
    return asked;
  };
}

/** A finished run: the score as the screen's big number (its points), a line about it (the place), and the
 * marks; right under it what to do next (`next`: the gold action, then „Прегледай въпросите“ and the others, as
 * buttons, or with `quiet` as plain links in a line); then whatever the screen adds (`more`: what the game earned).
 * The questions open in their dialog (reviewSheet): by the button, by a tap on the score's card, and by a tile, at its
 * question. A chapter's game (`chapter`) is a spread on a big screen, as the day's result is: its sheet on the left
 * page, the ways on and what it wrote on the right. */
export function summary(
  s: State,
  line: Child,
  next: { main: Child; also?: Child[]; quiet?: boolean },
  more: Child[] = [],
  moment = true,
  chapter = "",
): Child {
  const load = reviewFor(s.id);
  const of = `${chapter ? `${chapterName(chapter)} · ` : ""}${pointsWords(s.points)}`;
  const open = (at?: number) => reviewSheet({ load, of, at });
  const button = h(
    "button",
    { class: "btn", type: "button", "aria-haspopup": "dialog", onclick: () => open() },
    "Прегледай въпросите",
  );
  const perfect = outOf(s) > 0 && s.rights === outOf(s);
  const hero = chapter ? chapterCard(s, chapter, open) : scoreCard(s, line);
  opensReview(hero, open);
  if (moment) land(hero, s.id, perfect, s.kind === "day");
  const steps = next.quiet
    ? [h("div", { class: "actions" }, next.main), quietSteps([button, ...(next.also ?? [])])]
    : nextSteps(next.main, [button, ...(next.also ?? [])]);
  if (chapter) {
    hero.classList.add("page-1");
    return h("section", { class: "summary spread" }, hero, h("div", { class: "page-2 stack" }, steps, more));
  }
  return h("section", { class: "summary" }, hero, steps, more);
}

/** A result's card opens the game's questions: a tap anywhere on it but on a control of its own (a tile opens them at
 * its question: ui.ts, tiles; a link on the card is its own). The way by keys is the button beside it, „Прегледай
 * въпросите“, and each tile. */
export function opensReview(card: HTMLElement, open: () => void): void {
  card.classList.add("opens");
  card.addEventListener("click", (e) => {
    if (!(e.target as Element).closest("a, button")) open();
  });
}

/** A finished game's score, as its result has it: its points big, „точки“ beside them, a line about it, and the
 * marks. Ten of ten is every answer right (a number near enough, clues by any of them), whatever the points. */
export function scoreCard(s: State, line: Child) {
  const perfect = outOf(s) > 0 && s.rights === outOf(s);
  return h(
    "div",
    { class: "card hero" },
    // Ten of ten: the mark drawn large beside the score, and the words.
    perfect ? perfectHead() : null,
    h(
      "div",
      { class: "score-row" },
      h(
        "h1",
        { class: "score" },
        h("b", { class: "score-n" }, String(s.points)),
        h("span", { class: "score-of" }, h("span", { class: "num-word" }, pointsNoun(s.points))),
      ),
    ),
    scoreCount(s),
    line,
    trail(s.trail, s.total),
  );
}

/** A chapter's game, as its result has it: on the chapter's sheet, its chip (the glyph and the name), its points
 * big, and the tiles in its colour, each a way to its question gone over (`open`). */
export function chapterCard(s: State, chapter: string, open?: (at: number) => void): HTMLElement {
  const perfect = outOf(s) > 0 && s.rights === outOf(s);
  return leaf(
    chapter,
    [
      perfect ? perfectHead() : null,
      h("div", { class: "score-kicker" }, chip(chapter)),
      h(
        "h1",
        { class: "score" },
        h("b", { class: "score-n" }, String(s.points)),
        h("span", { class: "score-of" }, pointsNoun(s.points)),
      ),
      scoreCount(s),
      tiles(
        s.trail,
        Array.from({ length: s.total }, () => chapter),
        s.total,
        "Как мина играта",
        open,
      ),
    ],
    "result-score score-leaf chapter-score",
  );
}

/** How many questions a game is of: all but those that count for nobody (Mark.void). */
export const outOf = (s: State) => s.total - (s.void ?? 0);

/** „Всички верни“ can still be short of 1000. Explain only the exceptions, beside the score.
 * Group the same explanation when several estimates in a chapter earned half points. */
function perfectNotes(s: State): Child {
  const groups = new Map<string, string[]>();
  s.trail.forEach((m, i) => {
    let note = "";
    if (!m.void) {
      if (!m.right || !m.points || m.points >= 100) return;
      note = pointsWords(m.points).replace(" ", " ");
      if (m.questionType === "clues" && m.points === 50) note += " с втората подсказка";
      if (m.questionType === "clues" && m.points === 25) note += " с третата подсказка";
      if (m.questionType === "number") note += " за почти точно число";
    }
    groups.set(note, [...(groups.get(note) ?? []), String(i + 1)]);
  });
  if (!groups.size) return null;
  return h(
    "p",
    { class: "score-count score-notes" },
    Array.from(groups, ([note, numbers]) => {
      const many = numbers.length > 1;
      const which = `${many ? "Въпроси" : "Въпрос"} ${listWords(numbers)}`;
      return h("span", null, which, note ? ` · ${many ? "по " : ""}${note}` : many ? " не се броят" : " не се брои");
    }),
  );
}

/** Points alone don't say how many were right. A near answer earns points of its own. */
export function scoreCount(s: State): Child {
  const of = outOf(s);
  if (!of) return null;
  if (s.rights === of) return perfectNotes(s);
  const near = s.trail.filter((m) => !m.void && m.close).length;
  return h(
    "p",
    { class: "score-count" },
    h("span", null, "Верни отговори ", h("b", null, `${s.rights} от ${of}`)),
    near ? h("span", { class: "score-near" }, "Близо ", h("b", null, String(near))) : null,
  );
}

/** The word beside a score's numeral: „точки“, „точка“ for one. */
export const pointsNoun = (n: number) => (n === 1 ? "точка" : "точки");

/** A verdict's word with what the answer was worth, where it's worth something: „Близо · 75 точки“. */
const worthWord = (word: string, kind: Verdict, points?: number) =>
  kind === "right" || kind === "close" ? `${word} · ${pointsWords(points ?? (kind === "right" ? 100 : 0))}` : word;

/** What the game's feel (feel.ts) needs of the app, as it is now. */
export const hands = () => ({ calm: calm.peek(), play, format: (n: number) => String(n) });

/** A game's result as a moment as it ends (feel.ts: the pips, the score, the motif), once: never again on its way
 * back to the screen; the day's pips a little slower. */
export function land(hero: HTMLElement, run: number, perfect: boolean, day: boolean): void {
  const key = "almanac.landed";
  try {
    const seen: number[] = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    if (seen.includes(run)) return;
    sessionStorage.setItem(key, JSON.stringify([...seen, run].slice(-40)));
  } catch {
    // no storage: the moment plays, as it would the first time
  }
  requestAnimationFrame(() => feel.result(hero, perfect, hands(), day ? 85 : 60));
}

/** Ten of ten, the result's one big moment besides a rank risen: the game's mark drawn large beside the score (feel.ts
 * draws it in petal by petal as the result lands), „Всички верни“ under it. */
export function perfectHead(): HTMLElement {
  return h("div", { class: "perfect" }, perfectMark(), h("p", { class: "kicker perfect-words" }, "Всички верни"));
}

/** The logo's rosette: four petals, the gold one last, on the sheet in its ink. */
function perfectMark(): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "-18 -18 136 136");
  svg.setAttribute("class", "perfect-mark");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = perfect;
  return svg;
}

/** The ways on after a game's one action, as quiet links in a line (a button among them drawn as a link). */
function quietSteps(ways: Child[]): Child {
  for (const w of ways) if (w instanceof HTMLElement && w.classList.contains("btn")) w.className = "link tap";
  return h("p", { class: "result-links" }, ways);
}

/** What to do after a game, right under its result: the one gold action, then the others, plain and the same size,
 * side by side where they fit. */
export function nextSteps(main: Child, others: Child[]): Child {
  const rest = others.filter(Boolean);
  return h("div", { class: "actions" }, main, rest.length ? h("div", { class: "result-actions" }, rest) : null);
}

/** What a game's questions gone over are of, and how they open. */
export interface ReviewOf {
  /** The game's questions, asked for as the dialog opens. */
  load: () => Promise<Reviewed[]>;
  /** Whose questions they are, under the heading: the issue and its score, the chapter, a duel's two. */
  of: string;
  /** A duel's two sides: each question says how it went for both. */
  versus?: Versus;
  /** The day's issue: how the player's friends who finished it did, asked for as the dialog opens (play.FriendsOn);
   * each question says it under how Bulgaria did. Without them (none came), the questions as they are. */
  friends?: () => Promise<FriendDay[]>;
  /** The question to open at (its place, from 0), marked for a moment: the tile tapped. */
  at?: number;
}

/** A game's questions gone over, the one dialog for every game (the day's issue, a chapter's game, a duel), on the
 * game's sheet over the page: „Въпросите“ and „Затвори“ at its head, which stays as the list scrolls under it, whose
 * they are under it, then each question with its answers (the player's and the right one; in a duel how it went for
 * the other side too) and its fact (reviewed). Opened at a question (`at`), that one is at the top and marked in its
 * chapter's colour for a moment (app.css, .lit). Esc, „Затвори“ or a tap beside it puts it away. */
export function reviewSheet(o: ReviewOf): void {
  const all = signal<Reviewed[] | null>(null);
  const friends = signal<FriendDay[]>([]);
  const error = signal<unknown>(null);
  const box = sheet({ class: "review-sheet", title: "Въпросите" }, () => [
    h("p", { class: "muted review-of" }, o.of),
    () => {
      const list = all();
      if (list) return [practice(list), reviewed(list, o.versus, o.friends ? friends : undefined)];
      return error() ? failure(error(), load, null) : loading();
    },
  ]);
  // The questions may already be here. A friend's results must never hold them up or rebuild the cards.
  // If the player has scrolled (or opened at a tile), keep the first part in sight exactly where it was.
  o.friends?.().then(
    (theirs) => {
      if (!box.open || !theirs.length) return;
      const panel = box.querySelector(".sheet-panel");
      if (!panel?.scrollTop) return friends.set(theirs);
      const top = box.querySelector(".sheet-head")?.getBoundingClientRect().bottom ?? 0;
      const anchor = [...panel.querySelectorAll(".reviewed > :not(.sr)")].find(
        (el) => el.getBoundingClientRect().bottom > top,
      );
      const before = anchor?.getBoundingClientRect().top ?? 0;
      friends.set(theirs);
      if (anchor) panel.scrollTop += Math.round(anchor.getBoundingClientRect().top - before);
    },
    () => {},
  );
  function load() {
    error.set(null);
    o.load().then((list) => {
      if (!box.open) return;
      all.set(list);
      if (o.at === undefined) return;
      // Once the list is drawn: the question asked for right under the head, and marked. The list alone is moved
      // (scrollIntoView would move the sheet in its dialog too, off its place).
      requestAnimationFrame(() => {
        const q = box.querySelector<HTMLElement>(`[data-n="${o.at}"]`);
        const [panel, head] = [box.querySelector(".sheet-panel"), box.querySelector(".sheet-head")];
        if (!box.open || !q || !panel || !head) return;
        panel.scrollTop += q.getBoundingClientRect().top - head.getBoundingClientRect().bottom - 8;
        q.classList.add("lit");
        q.querySelector<HTMLElement>(".ask")?.focus({ preventScroll: true });
      });
    }, error.set);
  }
  load();
}

/** A duel's two sides, for its questions gone over (reviewSheet): each one's avatar, the other's name, and how each
 * question went for the other (none: a duel that ran out, a player gone since). */
export interface Versus {
  mine?: string;
  theirs?: string;
  name: string;
  marks: TheirMark[];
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
  const exact = recalled(view, { value }, given ?? null);
  return exact ? verdicts.right[1] : "Вярно";
}

/** One side of a duel on one question: whose (the avatar; the name for a screen reader) and how it went. */
function side(name: string, look: string | undefined, kind: Verdict, word: string): Child {
  const sign = verdicts[kind][0];
  return h(
    "span",
    { class: kind === "right" ? "duel-q-side right" : "duel-q-side" },
    avatar(look, { size: "s", name }),
    h("span", { class: "sr" }, `${name}: `),
    h("span", { class: "duel-q-sign", "aria-hidden": "true" }, sign),
    word,
  );
}

/** A game's questions gone over: each a card with its number and chapter and how it went, the question, the answers
 * as they were given with the right one, how others answered, the fact behind it, and a word about the question if
 * something's wrong with it. A duel's (`versus`): how it went for the two side by side under the question, in place of
 * the one word. */
function reviewed(all: Reviewed[], versus?: Versus, friends?: () => FriendDay[]): Child {
  return h(
    "section",
    { class: "review" },
    all.map((it) => {
      const kind = it.void ? "void" : it.right ? "right" : it.close ? "close" : it.given ? "wrong" : "missed";
      const word = worthWord(verdictWord(kind, it.view, it.given, it.reveal.value), kind, it.points);
      const theirs = versus?.marks[it.n];
      const theirKind =
        theirs && (theirs.right ? "right" : theirs.close ? "close" : theirs.missed ? "missed" : "wrong");
      // Each fact a note of its own name among the ten („Знаеше ли? Въпрос 3“): ten of one name tell a screen reader
      // nothing apart.
      const note = fact(it.reveal.fact, it.reveal.day);
      if (note instanceof HTMLElement)
        note.setAttribute("aria-label", `${note.getAttribute("aria-label")} Въпрос ${it.n + 1}`);
      return h(
        "article",
        { class: `reviewed ${kind === "missed" ? "wrong" : kind} ch-${it.chapter}`, "data-n": it.n },
        // Its number and its chapter's chip (the glyph and the name: wherever a chapter is, its glyph is), and how
        // it went with its sign, as a duel's sides say it.
        h(
          "p",
          { class: "reviewed-head" },
          h("span", { class: "reviewed-at" }, h("span", { class: "reviewed-n" }, String(it.n + 1)), chip(it.chapter)),
          versus
            ? null
            : h(
                "span",
                { class: kind === "right" ? "reviewed-says right" : "reviewed-says" },
                h("span", { class: "duel-q-sign", "aria-hidden": "true" }, verdicts[kind][0]),
                word,
              ),
        ),
        h("h3", { class: "ask", tabindex: -1 }, it.view.text),
        it.view.type === "choice" || it.view.type === "clues"
          ? h("p", { class: "sr" }, spokenAnswer(it.view, it.reveal))
          : null,
        versus
          ? h(
              "p",
              { class: "duel-q-sides" },
              side("Ти", versus.mine, kind, word),
              theirKind
                ? side(
                    versus.name,
                    versus.theirs,
                    theirKind,
                    worthWord(verdictWord(theirKind, it.view), theirKind, theirs?.points),
                  )
                : null,
            )
          : null,
        picture(it.view),
        answered(it.view, it.reveal, it.given, it.right ? "right" : it.close ? "partial" : "wrong"),
        crowdLine(it.view.type, it.reveal.crowd, it.right),
        friends ? () => friendsOn(friends(), it.n, it.view) : null,
        note,
        it.reveal.credit ? pictureCredit(it.reveal.credit) : null,
        report(it.reveal.id),
      );
    }),
  );
}

/** How the player's friends who finished the day did with its question `n`, under how Bulgaria did (knew.ts says
 * the words): a line, then up to four friends each by name, their sign beside it, right in ink and the rest quieter
 * as a duel's sides are; more, and two rows, those who got it and those who didn't, each a few faces and names, which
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
          { class: "duel-q-sides friends-few" },
          played.map((f) => {
            const kind = markAt(f, n) as "right" | "close" | "wrong";
            const [sign, word] = [verdicts[kind][0], verdictWord(kind, view)];
            return h(
              "span",
              { class: kind === "right" ? "duel-q-side right" : "duel-q-side" },
              avatar(f.avatar, { size: "s", name: f.name }),
              h("span", { class: "duel-q-sign", "aria-hidden": "true" }, sign),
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
        list.slice(0, 5).map((f) => avatar(f.avatar, { size: "s", name: f.name })),
      ),
      h("span", { class: "duel-q-sign", "aria-hidden": "true" }, knew ? "✓" : "✕"),
      h("span", { class: "sr" }, knew ? "Познаха: " : "Не познаха: "),
      h("span", { class: "friends-names" }, groupWords(list.map((f) => f.name))),

      h("span", { class: "i i-right friends-more", "aria-hidden": "true" }),
    ),
    h(
      "ul",
      { class: knew ? "friends-list right" : "friends-list", id, hidden: () => !open() },
      // Drawn as it opens: every friend's face in each of the ten questions' lists at once is some 240 elements a
      // friend that nobody may look at.
      when(open, () =>
        list.map((f) => {
          const close = markAt(f, n) === "close";
          return h(
            "li",
            { class: "friends-chip" },
            avatar(f.avatar, { size: "s", name: f.name }),
            close ? h("span", { class: "duel-q-sign", "aria-hidden": "true" }, verdicts.close[0]) : null,
            f.name,
            close ? h("span", { class: "sr" }, `: ${verdicts.close[1]}`) : null,
          );
        }),
      ),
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

/** A row's score, as its place is decided: its points (play/board.go). */
const scoreOf = (s: Score) => [String(s.points), h("small", { class: "sub" }, ` ${pointsNoun(s.points)}`)];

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
