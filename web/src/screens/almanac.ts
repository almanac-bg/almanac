// Алманах, one of the three places: the player's book (DESIGN.md, Places), on the stage's night blue, and their own
// page: the face in the bar's corner opens it (/me comes here: internal/server/pages.go, gone). Its title page (the
// face, a tap on it for another nobody has; whose book, the @username, what it knows, what's in pencil, the days in a
// row; a guest's way to keep the game; Настройки, quiet) and its contents, a line a chapter: the chapter's seal (its
// grade, wax in its colour), its name, dots, the grade in words and its facts in ink. Beside them (under them on a
// phone) the chapter last written in, its latest few entries; a book with nothing in it yet, its first blank page, the
// way to the day's ten. A chapter (/almanac/<chapter>) is a leaf of the book: its head (the seal, the grade, what it
// knows and has in pencil, what's left to the next grade), and its entries, ink („Знам го“, „Научих го“) and pencil
// („В молив“), the latest first, a page at a time, found by their words. Another player's book is theirs to read
// (screens/player.ts): its title page and contents, the same pieces (titlePage, contentsLine).

import { takeAnother } from "../art/face.ts";
import type { Credit, Picture } from "../game/types.ts";
import { ApiError, api, errorText, lastOf, setIfNew } from "../lib/api.ts";
import { dayInBulgaria } from "../lib/day.ts";
import { type Child, h, lifetime, onCleanup, type Signal, signal } from "../lib/dom.ts";
import { onStage } from "../lib/heat.ts";
import { go, rename, title } from "../lib/router.ts";
import { count, dateWords, searchWords } from "../lib/words.ts";
import { rankName } from "../seal.ts";
import { chapters, myFace, notice, user } from "../state.ts";
import {
  avatar,
  back,
  chapterName,
  failure,
  formatNumber,
  type Look,
  nameWords,
  pictureCredit,
  seal,
  sheet,
  textWords,
} from "../ui.ts";
import { keepGame } from "./keep.ts";
import { missing } from "./missing.ts";
import { loadStats } from "./stats.ts";

/** A chapter's rank, as kept (play.ChapterRank): level 0 is none yet. */
export interface Rank {
  chapter: string;
  level: number;
  name: string;
  /** The ink its grade starts at. */
  from: number;
  ink: number;
  next: string;
  nextAt: number;
}

interface Learned {
  id: string;
  chapter: string;
  /** The question; none for a statement to judge, whose answer is the statement itself. */
  question?: string;
  answer: string;
  /** An answer of parts (an order, a match, a split): a line each, listed rather than set as one headword. */
  lines?: string[];
  /** A statement that isn't so: its answer is the statement, said untrue. */
  untrue?: boolean;
  fact: string;
  /** Written in ink (right in its issue, met there first, or right in Повторение), else in pencil (play/ink.go). */
  ink?: boolean;
  at: number;
  /** Where it was met: the day's ten (its issue), or Повторение; none for a game of before (play.Learned.Kind). */
  kind?: "day" | "recall";
  issue?: number;
  /** A picture question's picture (a choice of pictures', its answer's), as the play screen has it, and whose it is. */
  image?: Picture;
  credit?: Credit;
}

/** A page of the book (play.Almanac): its facts, how many the chapter (and the search) lists, each chapter's ink and
 * pencil; with the first page, each chapter's grade, the day the book began and the player's days in a row. */
interface Page {
  facts: Learned[];
  /** Which page this is, from 0: the one asked for, or the one that holds the fact asked for. */
  page?: number;
  found: number;
  ink: Record<string, number>;
  pencil?: Record<string, number>;
  ranks?: Rank[];
  since?: string;
  streak?: number;
}

/** How many facts a page shows (play.AlmanacPage). */
const perPage = 30;

/** How many facts a chapter has before it offers to search them: fewer are read at a glance. */
const searchFrom = 10;

/** How many of its entries the chapter last written in shows on the book's right leaf. */
const rightLeaf = 4;

/** The book's chapters, in the bank's order. */
const chapterIds = () => chapters.map((t) => t.id);
const nameOf = (id: string) => chapterName(id) || id;

/** Алманах: the book's title page and contents, and the chapter last written in. */
export function almanac(): Child {
  title("Алманах");
  onStage("book");
  // Not a player yet: the book as it starts, its first page the way to the day's ten.
  if (!user.peek()) return book({ facts: [], found: 0, ink: {} });
  // A game just kept here (keepGame), a profile signed in to from here (signInPage), a face that couldn't change:
  // said once, at the head of the title page.
  const said = signal(notice.peek());
  notice.set("");
  // Come back to, the book as it was last shown, at once, and anew in place if it has changed (api.ts, lastOf).
  const page = signal<Page | null>(lastOf<Page>("/api/almanac") ?? null);
  const failed = signal<unknown>(null);
  // What the week forgives, for a pointer resting on the streak (DESIGN.md: the streak's title).
  const why = signal<string | undefined>(undefined);
  const load = () => {
    failed.set(null);
    api<Page>("GET", "/api/almanac").then(
      (p) => setIfNew(page, p),
      (err) => {
        if (!page.peek()) failed.set(err);
      },
    );
  };
  load();
  loadStats().then(
    (s) => why.set(forgives(s.streak, s.spare)),
    () => {},
  );
  return () => {
    // The player gone from this device meanwhile (signed out on another page): the book as it starts.
    if (!user()) return book({ facts: [], found: 0, ink: {} });
    const p = page();
    if (p) return book(p, said, why);
    // Not in yet: the book drawn at once, its name and its chapters, its numbers as they come (never a bare „…“).
    return failed()
      ? h("section", { class: "screen book" }, h("div", { class: "paper slip" }, failure(failed(), load)))
      : book(null, said, why);
  };
}

const sum = (by: Record<string, number> | undefined) => Object.values(by ?? {}).reduce((a, b) => a + b, 0);

/** A seal for the eye only, where the words beside it say its grade; before the grade is known, a blank of its size
 * (never the empty ring, which says „no grade yet“). */
function quietSeal(id: string, level: number | null, size: number): Element {
  if (level === null)
    return h("span", { class: "seal-blank", style: { "--size": `${size}px` }, "aria-hidden": "true" });
  const s = seal(id, level, size);
  s.removeAttribute("role");
  s.removeAttribute("aria-label");
  s.setAttribute("aria-hidden", "true");
  return s;
}

/** The days in a row, after their number: „59 дни поред“, as a title page says them. */
export const inARow = (n: number) => (n === 1 ? "ден поред" : "дни поред");

/** What the week forgives, while a streak runs: two days missed, or that it has forgiven all it can. */
function forgives(streak: number, spare: boolean): string | undefined {
  if (!streak) return undefined;
  return spare
    ? "До два пропуснати дни в седмицата не прекъсват серията."
    : "Тази седмица простените дни са използвани: следващият пропуснат ден прекъсва серията.";
}

/** A book's title page (the player's own; another's: screens/player.ts): the face (`face`: one's own a button for
 * another), „Алманахът на“, the name, the @username, and its numbers, each only once it isn't zero (DESIGN.md, Copy):
 * „знам“, „в молив“, the days in a row (`why`: what the week forgives, the streak's title). `more`: what follows on
 * it (a guest's way to keep the game, Настройки). */
export function titlePage(
  face: Child,
  name: string,
  tag: string | undefined,
  nums: { ink: number; pencil?: number; streak?: number; why?: () => string | undefined } | null,
  more: Child = null,
): HTMLElement {
  const num = (n: number, words: string, cls?: string, why?: () => string | undefined) =>
    h("p", { class: cls, title: why }, h("b", { class: "num" }, formatNumber(n)), h("span", null, words));
  return h(
    "header",
    { class: "title-page" },
    face,
    h("p", { class: "label" }, "Алманахът на"),
    h("h1", null, nameWords(name)),
    tag ? h("p", { class: "tp-tag" }, `@${tag}`) : null,
    nums && (nums.ink || nums.pencil || nums.streak)
      ? h(
          "div",
          { class: "tp-nums" },
          nums.ink ? num(nums.ink, "знам") : null,
          nums.pencil ? num(nums.pencil, "в молив", "pen") : null,
          nums.streak ? num(nums.streak, inARow(nums.streak), undefined, nums.why) : null,
        )
      : null,
    more,
  );
}

/** A line of a book's contents: the chapter's seal, its name with its dots, its grade in words and its ink (null:
 * not known yet, none drawn). A link to the chapter in one's own book (`href`); read only in another's. */
export function contentsLine(id: string, level: number | null, ink: number | null, href?: string): Child {
  const parts = [
    quietSeal(id, level, 40),
    h(
      "span",
      { class: "toc-line" },
      h("span", { class: "toc-name" }, textWords(nameOf(id))),
      h("span", { class: "toc-dots", "aria-hidden": "true" }),
    ),
    h("span", { class: "toc-grade" }, level ? rankName(level) : ""),
    ink === null
      ? h("b", { class: "toc-n num" })
      : h("b", { class: "toc-n num", "aria-label": count(ink, "факт", "факта") }, formatNumber(ink)),
  ];
  return h("li", null, h(href ? "a" : "div", { class: `toc-row ch-${id}`, href }, parts));
}

/** The book (null: its numbers not in yet): its title page and its contents on the left leaf, and on the right the
 * chapter last written in, as far as the page has its entries, or, with nothing written yet, its first blank page
 * (a phone has the two one under the other). */
function book(p: Page | null, said?: Signal<string>, why?: () => string | undefined): Child {
  const me = user.peek();
  const rankOf = (id: string) => p?.ranks?.find((r) => r.chapter === id);
  const head = me
    ? titlePage(
        faceButton(),
        me.name,
        me.tag,
        p ? { ink: sum(p.ink), pencil: sum(p.pencil), streak: p.streak, why } : null,
        h(
          "div",
          { class: "tp-own" },
          // A guest keeps their game with an email, or signs in to a profile they have elsewhere: one quiet slip.
          // Either way in, the book again, as the profile has it.
          () =>
            user() && !user()?.email
              ? h(
                  "div",
                  { class: "keep-slip" },
                  keepGame(() => go("/almanac", true)),
                )
              : null,
          h("a", { class: "tp-settings", href: "/settings" }, "Настройки"),
        ),
      )
    : h("header", { class: "title-page" }, h("h1", null, "Алманахът ти"));
  // The chapters in their numbers' order, always the same: a book's contents, never resorted.
  const contents = h(
    "ol",
    { class: "toc", "aria-label": "Съдържание" },
    chapterIds().map((id) =>
      contentsLine(id, p ? (rankOf(id)?.level ?? 0) : null, p ? (p.ink[id] ?? 0) : null, `/almanac/${id}`),
    ),
  );
  const latest = p?.facts[0]?.chapter;
  return h(
    "section",
    { class: "screen book" },
    h(
      "div",
      { class: "book-spread" },
      h(
        "div",
        { class: "book-leaf left" },
        () => (said?.() ? h("p", { class: "tp-said", role: "status" }, said()) : null),
        head,
        h("h2", { class: "book-h" }, textWords("Съдържание")),
        contents,
      ),
      p && latest ? lastWritten(latest, p, rankOf(latest)) : p ? firstPage() : null,
    ),
  );
}

/** A book with nothing written in it yet: its first page, blank but for how it's written, and the way to the day's
 * ten. */
function firstPage(): Child {
  return h(
    "div",
    { class: "book-leaf right first-page" },
    h("p", { class: "deck" }, "Всеки верен отговор в броя на деня записва един факт с мастило в твоя Алманах."),
    h("a", { class: "btn primary", href: "/" }, "Изиграй днешния брой"),
  );
}

/** The player's face on their title page, and the way to another: a tap gives another nobody has, at once (↻ on its
 * corner says so: on a phone always, on a big screen as the pointer comes over it, with the tooltip). */
function faceButton(): Child {
  const busy = signal(false);
  // Another face fades in; the one there as the page opens is simply there.
  let fresh = false;
  return h(
    "button",
    {
      class: "tp-face",
      type: "button",
      "aria-label": "Друго лице",
      title: "Друго лице",
      "aria-busy": () => busy(),
      onclick: () => {
        fresh = true;
        void nextFace(busy);
      },
    },
    () => {
      const face = avatar(myFace(), { size: "l", name: user.peek()?.name });
      if (fresh) face.classList.add("fresh");
      return face;
    },
    h("span", { class: "tp-face-again", "aria-hidden": "true" }, "↻"),
  );
}

/** Another face for the player, one nobody has (art/face.ts, takeAnother): the server says whether it's free, the next
 * tried if it isn't; the bar's face and this one change once it's theirs. A tap while one is asked for waits. */
async function nextFace(busy: Signal<boolean>): Promise<void> {
  const was = myFace();
  if (busy.peek() || was === undefined) return;
  busy.set(true);
  try {
    const face = await takeAnother(
      was,
      [],
      async (n) => (await api<Look>("PATCH", "/api/me/face", { face: n })).face ?? n,
      (e) => e instanceof ApiError && e.status === 409,
    );
    const u = user.peek();
    if (u && u.face !== face) user.set({ ...u, face });
  } catch (e) {
    notice.set(errorText(e));
    go("/almanac", true);
  } finally {
    busy.set(false);
  }
}

/** The chapter last written in, on the book's right leaf: its head and its latest few entries (asked for apart: the
 * book's page has the latest of all its chapters), the way to the rest, and the book's fore-edge down its side, a band
 * a chapter as thick as its ink. */
function lastWritten(id: string, p: Page, r: Rank | undefined): Child {
  const ask = `/api/almanac?${new URLSearchParams({ chapter: id })}`;
  const facts = signal<Learned[]>((lastOf<Page>(ask) ?? p).facts.filter((f) => f.chapter === id));
  const life = lifetime();
  api<Page>("GET", ask).then(
    (c) => {
      if (!life.aborted) setIfNew(facts, c.facts);
    },
    () => {},
  );
  return h(
    "div",
    { class: "book-leaf right" },
    chapterHead(id, r?.level ?? 0, p.ink[id] ?? 0, p.pencil?.[id] ?? 0, "h2"),
    h("ol", { class: "entries" }, () =>
      facts()
        .slice(0, rightLeaf)
        .map((f) => entry(f, [])),
    ),
    h("a", { class: "book-more", href: `/almanac/${id}` }, "Цялата глава ›"),
    h(
      "div",
      { class: "fore-edge", "aria-hidden": "true" },
      chapterIds().map((c) => h("i", { class: `ch-${c}`, style: { "flex-grow": String(Math.max(p.ink[c] ?? 0, 1)) } })),
    ),
  );
}

/** A chapter's head on its leaf: its seal, „Глава“, its name, and its grade, what it knows and what it has in pencil
 * („Много добър 5 · 50 знам · 2 в молив“), each only once it isn't zero. Before its numbers are in (`known` false),
 * none of them, and a blank where the seal goes. */
function chapterHead(id: string, level: number, ink: number, pencil: number, tag: "h1" | "h2", known = true): Child {
  const said = known
    ? [
        level ? rankName(level) : null,
        ink ? `${formatNumber(ink)} знам` : null,
        pencil ? `${formatNumber(pencil)} в молив` : null,
      ].filter(Boolean)
    : [];
  return h(
    "header",
    { class: "ch-head" },
    quietSeal(id, known ? level : null, 64),
    h(
      "div",
      null,
      h("p", { class: "label" }, "Глава"),
      h(tag, { class: "ch-name" }, textWords(nameOf(id))),
      said.length ? h("p", { class: "ch-sub" }, said.join(" · ")) : null,
    ),
  );
}

/** A chapter of the book (/almanac/<chapter>): its head on its sheet, and its facts as entries, the
 * latest first, a page at a time, found by their words. Its page and search are in the address (?page=2&q=…), so back
 * to it, or a reload, opens the same. Opened at facts (?fact=<id>, one for each: the day's result's, of the facts the
 * day wrote), it opens on the page that holds them, the first of them in sight, each tinted in the chapter's colour
 * for a moment (app.css, .lit); they're read from the address once, and it becomes the page's own. */
export function chapter([id = ""]: string[]): Child {
  // A chapter the book doesn't have: the page that isn't there, not an empty chapter by that name.
  if (!chapterIds().includes(id)) return missing();
  const name = nameOf(id);
  // Come to by a turn of this chapter's pages: the facts stay in sight once they're in.
  let toFacts = turned;
  turned = false;
  title(name);
  onStage("book");
  const at = new URLSearchParams(location.search);
  // The facts to open at, and mark: the latest of them (the last named) is the highest on its page.
  let marked = at.getAll("fact");
  const page = signal(Math.max(0, (Number(at.get("page")) || 1) - 1));
  const query = signal(at.get("q") ?? "");
  // Come back to (not to facts to mark), the chapter as it was last shown, at once, and anew in place if it has changed
  // (api.ts, lastOf).
  const opening = new URLSearchParams({ chapter: id, page: String(page.peek()) });
  if (query.peek().trim()) opening.set("q", query.peek().trim());
  const before = marked.length ? undefined : lastOf<Page>(`/api/almanac?${opening}`);
  const data = signal<Page | null>(before ?? null);
  const first = signal<Page | null>(
    before?.ranks ? before : (lastOf<Page>(`/api/almanac?${new URLSearchParams({ chapter: id })}`) ?? null),
  );
  const failed = signal<unknown>(null);
  // The chapter's facts in all, unsearched: the search shows from `searchFrom` of them.
  const total = signal(first.peek()?.found ?? 0);
  let asked = "";
  // The chapter gone, a page still on its way does nothing: renamed, the entry of the screen after would take its
  // address.
  const life = lifetime();
  // The words the page shown was found by, marked in its entries (none unsearched).
  let find: string[] = [];
  /** The chapter's first page, which has its rank: asked for apart when the chapter opens on another. */
  const loadFirst = () =>
    api<Page>("GET", `/api/almanac?${new URLSearchParams({ chapter: id })}`).then(
      (p) => {
        setIfNew(first, p);
        total.set(p.found);
      },
      () => {},
    );
  /** The address as the chapter shows now: its page and its search, so that back to it opens it as it was. */
  const named = () => {
    const shown = new URLSearchParams();
    if (page.peek()) shown.set("page", String(page.peek() + 1));
    if (query.peek().trim()) shown.set("q", query.peek().trim());
    rename(`/almanac/${id}${shown.toString() ? `?${shown}` : ""}`);
  };
  const load = () => {
    const q = new URLSearchParams({ chapter: id, page: String(page.peek()) });
    if (query.peek().trim()) q.set("q", query.peek().trim());
    // Opened at facts: the page that holds the latest of them, whichever it is (play.AlmanacQuery.Fact).
    const mark = marked;
    marked = [];
    if (mark.length) q.set("fact", mark.at(-1) ?? "");
    const ask = q.toString();
    asked = ask;
    failed.set(null);
    api<Page>("GET", `/api/almanac?${ask}`).then(
      (p) => {
        if (asked !== ask || life.aborted) return; // an older answer, come late, or the chapter gone
        // A page past the last (an old link, a number typed in): the last page, in its place.
        const last = Math.max(0, Math.ceil(p.found / perPage) - 1);
        if (!p.facts.length && page.peek() > last) {
          page.set(last);
          load();
          return;
        }
        find = searchWords(q.get("q") ?? "");
        if (mark.length && p.page) {
          page.set(p.page);
          named();
          void loadFirst();
        }
        setIfNew(data, p);
        if (p.ranks) setIfNew(first, p);
        if (!ask.includes("q=")) total.set(p.found);
        if (toFacts) requestAnimationFrame(() => document.querySelector(".chapter-facts")?.scrollIntoView());
        toFacts = false;
        // The facts asked for, once they're drawn: marked, the first of them in sight.
        if (mark.length)
          requestAnimationFrame(() => {
            const lit = [...document.querySelectorAll<HTMLElement>(".entry[data-fact]")].filter((e) =>
              mark.includes(e.dataset.fact ?? ""),
            );
            for (const e of lit) e.classList.add("lit");
            lit[0]?.scrollIntoView({ block: "center" });
          });
      },
      (err) => {
        if (asked === ask) failed.set(err);
      },
    );
    named();
  };
  if (user.peek()) {
    // The first page has the chapter's rank: asked for once, apart, when the chapter opens on another page.
    if (page.peek() || query.peek()) void loadFirst();
    load();
  }
  let typing = 0;
  onCleanup(() => clearTimeout(typing));
  const search = (text: string) => {
    query.set(text);
    clearTimeout(typing);
    typing = window.setTimeout(() => {
      page.set(0);
      load();
    }, 300);
  };
  // Each page of the chapter is an entry of the history: back from page 3 comes to page 2, not out of the chapter.
  const pageHref = (to: number) => {
    const shown = new URLSearchParams();
    if (to) shown.set("page", String(to + 1));
    if (query.peek().trim()) shown.set("q", query.peek().trim());
    return `/almanac/${id}${shown.toString() ? `?${shown}` : ""}`;
  };
  // The search, a ruled line on the leaf: what it found said beside it.
  const finder = user.peek()
    ? h(
        "label",
        { class: "search" },
        h("input", {
          type: "search",
          "aria-label": "Търси във фактите",
          placeholder: "Търси факт",
          maxlength: 60,
          autocomplete: "off",
          enterkeyhint: "search",
          value: query,
          oninput: (e: Event) => search((e.target as HTMLInputElement).value),
        }),
        () => {
          const p = data();
          return p && query().trim()
            ? h("span", { class: "search-found" }, `намерени: ${formatNumber(p.found)}`)
            : null;
        },
      )
    : null;
  // A chapter with nothing in it yet, a player's or a visitor's: how it's written, and the way to the day's ten.
  const none = () => [
    h("p", { class: "entries-none" }, "Тук още няма факти. Всеки верен отговор в броя на деня записва един."),
    h("a", { class: "btn primary", href: "/" }, "Към днешния брой"),
  ];
  return h(
    "section",
    { class: `screen book chapter-book ch-${id}` },
    back("/almanac", "Съдържание"),
    h(
      "div",
      { class: "book-leaf single" },
      // Nothing of where it stands until its numbers have come: drawn before them, it said „no ink yet“ for a moment,
      // right after a day's „+1 с мастило“ led here.
      () => {
        const f = first();
        if (!f) return chapterHead(id, 0, 0, 0, "h1", !user());
        const r = f?.ranks?.find((r) => r.chapter === id);
        const ink = f?.ink[id] ?? 0;
        return [chapterHead(id, r?.level ?? 0, ink, f?.pencil?.[id] ?? 0, "h1"), r ? nextGrade(r, ink) : null];
      },
      h(
        "section",
        { class: "chapter-facts", "aria-label": "Фактите" },
        // The search, once the chapter has facts enough to look through (or comes searched).
        () => (finder && (total() >= searchFrom || query.peek().trim()) ? finder : null),
        (): Child => {
          if (!user()) return none();
          const p = data();
          if (!p) return failed() ? failure(failed(), load, null) : null;
          if (!p.facts.length)
            return query().trim()
              ? h("p", { class: "entries-none" }, "Нищо не е намерено. Опитай с друга дума.")
              : none();
          return [
            h(
              "ol",
              { class: "entries" },
              p.facts.map((f) => entry(f, find)),
            ),
            pager(page(), Math.ceil(p.found / perPage), pageHref),
          ];
        },
      ),
    ),
  );
}

/** What's left to the chapter's next grade, in facts in ink („Още 13 факта с мастило до Добър 4.“); before a first, what
 * writes them; nothing at Отличен. */
function nextGrade({ level, nextAt }: Rank, ink: number): Child {
  if (!nextAt) return null;
  // Never none: the next grade's ink reached waits for the day's count (play.StepOf).
  const left = Math.max(1, nextAt - ink);
  return h(
    "p",
    { class: "ch-next" },
    level
      ? `Още ${count(left, "факт", "факта")} с мастило до ${rankName(level + 1)}.`
      : `Още ${count(left, "факт", "факта")} с мастило до първата оценка, ${rankName(1)}. Всеки верен отговор в броя на деня записва един.`,
  );
}

/** The day a fact was met, in words: „днес“, else its date, the month whole („29 ноември“). */
function dayOf(f: Learned): string {
  const day = dayInBulgaria(new Date(f.at));
  return day === dayInBulgaria() ? "днес" : dateWords(day);
}

/** An entry's dateline: known in its issue, „Знам го · 29 ноември“; learned in Повторение, „Научих го · от
 * Повторението, 6 декември“; in pencil, since when, and that it comes back („В молив от 1 декември · ще се върне в
 * Повторение“: never a date it might miss, DECISIONS.md). */
export function dateline(f: { ink?: boolean; kind?: string; at: number }): string {
  const day = dayOf(f as Learned);
  if (!f.ink) return `В молив от ${day} · ще се върне в Повторение`;
  return f.kind === "recall" ? `Научих го · от Повторението, ${day}` : `Знам го · ${day}`;
}

/** How wide an entry's picture is drawn (app.css, .entry-pic): a thumbnail at its right on a phone, beside its
 * question and headword on a big screen. */
const entryPicSizes = "(min-width: 56.25rem) 112px, 88px";

/** A fact as an entry of the book, in the order it was lived: its dateline (dateline), the question small, the answer
 * as its headword between it and the fact (a statement to judge is its own headword, „Невярно:“ before one that isn't
 * so; an answer of parts a line each), then the fact. Ink is ruled down its side in the chapter's colour; pencil dashed
 * in grey, lighter. A picture question's picture beside the question and headword (a tap shows it large: showPicture),
 * its credit at the foot. What a search found (`find`) is marked. */
function entry(f: Learned, find: string[]): Child {
  const im = f.image;
  const head = [
    h("p", { class: "entry-when" }, dateline(f)),
    f.question ? h("p", { class: "entry-q" }, textWords(f.question, find)) : null,
    f.lines?.length
      ? h(
          "ul",
          { class: "entry-lines" },
          f.lines.map((l) => h("li", null, textWords(l, find))),
        )
      : h(
          "p",
          { class: "entry-word" },
          f.untrue ? h("span", { class: "entry-untrue" }, "Невярно: ") : null,
          textWords(f.answer, find),
        ),
  ];
  // The picture first, at the entry's right: its words run beside it and on under it, the fact too, with no hole
  // between the headword and the fact however tall the picture is.
  return h(
    "li",
    { class: `entry ${f.ink ? "ink" : "met"}${im ? " pictured" : ""} ch-${f.chapter}`, "data-fact": f.id },
    im
      ? h(
          "button",
          {
            class: "entry-zoom",
            type: "button",
            "aria-label": "Виж снимката голяма",
            onclick: () => showPicture(f, im),
          },
          h("img", {
            class: "entry-pic",
            src: im.src,
            srcset: im.srcset,
            sizes: entryPicSizes,
            width: im.w,
            height: im.h,
            alt: im.alt,
            loading: "lazy",
            decoding: "async",
          }),
        )
      : null,
    head,
    h("p", { class: "entry-fact" }, textWords(f.fact, find)),
    f.credit ? pictureCredit(f.credit) : null,
  );
}

/** An entry's picture large, on a sheet over the chapter (its thumbnail's tap): its biggest file (the last in its
 * srcset), as large as the screen holds it and never cut, its credit under it, the entry's headword its title. One
 * picture: no zoom, no gallery. Esc, „Затвори“ or a tap beside it puts it away. */
function showPicture(f: Learned, im: Picture): void {
  const biggest = im.srcset.split(",").at(-1)?.trim().split(" ")[0] || im.src;
  sheet({ class: "picture-sheet", title: textWords(f.answer) }, () => [
    h("img", {
      class: "picture-large",
      src: biggest,
      width: im.w,
      height: im.h,
      alt: im.alt,
      decoding: "async",
      style: { "--ratio": String(im.w / im.h) },
    }),
    f.credit ? pictureCredit(f.credit) : null,
  ]);
}

/** Whether the chapter drawn next is come to by a turn of its pages (pager). */
let turned = false;

/** The chapter's pages: „По-нови“ and „По-стари“ either side
 * of where the page is („Страница 2 от 4“), each off at its end; each a link to its page, so a page is an entry of the
 * history. */
function pager(now: number, pages: number, href: (to: number) => string): Child {
  if (pages < 2) return null;
  const go = (to: number, label: string) =>
    to < 0 || to >= pages
      ? h("button", { class: "btn inline", type: "button", disabled: true }, label)
      : h(
          "a",
          {
            class: "btn inline",
            href: href(to),
            onclick: () => {
              turned = true;
            },
          },
          label,
        );
  return h(
    "nav",
    { class: "pages", "aria-label": "Страници" },
    go(now - 1, "По-нови"),
    h(
      "span",
      { class: "pages-at", "aria-current": "page" },
      `Страница ${formatNumber(now + 1)} от ${formatNumber(pages)}`,
    ),
    go(now + 1, "По-стари"),
  );
}
