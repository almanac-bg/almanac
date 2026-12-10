// Алманах, one of the three places: the player's book (DESIGN.md, Places), on the stage's night blue. Its title page
// (whose book, what it knows, what's in pencil, the days in a row) and its contents, a line a chapter: the chapter's
// seal (its grade, wax in its colour), its name, dots, the grade in words and its facts in ink. Beside them (under
// them on a phone) the chapter last written in, its latest few entries. A chapter (/almanac/<chapter>) is a leaf of
// the book: its head (the seal, the grade, what it knows and has in pencil, what's left to the next grade),
// „Игра по тема“, and its entries, ink („Знам го“) and pencil („В молив“), the latest first, a page at a time, found
// by their words. How well a player knows a chapter (mastery) is the game's own, never shown.

import type { Credit, Picture } from "../game/types.ts";
import { api, lastOf, setIfNew } from "../lib/api.ts";
import { dayInBulgaria } from "../lib/day.ts";
import { type Child, h, lifetime, onCleanup, signal } from "../lib/dom.ts";
import { onStage } from "../lib/heat.ts";
import { rename, title } from "../lib/router.ts";
import { count, dateWords, searchWords } from "../lib/words.ts";
import { rankName } from "../seal.ts";
import { chapters, user } from "../state.ts";
import {
  avatar,
  back,
  chapterName,
  failure,
  formatNumber,
  nameWords,
  pictureCredit,
  seal,
  sheet,
  textWords,
} from "../ui.ts";
import { missing } from "./missing.ts";

/** A chapter's rank, as kept (play.ChapterRank): level 0 is none yet. */
interface Rank {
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
  /** Written in ink (right in its issue, met there first), else in grey, as met (play/ink.go). */
  ink?: boolean;
  at: number;
  /** Where it was met: the day's ten (its issue), a chapter's game, a duel. */
  kind?: "day" | "chapter" | "duel" | "recall";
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

/** The book's chapters, in the bank's order. */
const chapterIds = () => chapters.map((t) => t.id);
const nameOf = (id: string) => chapterName(id) || id;

/** Алманах: the book's head, then its chapters. */
export function almanac(): Child {
  title("Алманах");
  onStage("book");
  // Not a player yet: the book as it starts, its chapters each a way to play one.
  if (!user.peek()) return book({ facts: [], found: 0, ink: {} });
  // Come back to, the book as it was last shown, at once, and anew in place if it has changed (api.ts, lastOf).
  const page = signal<Page | null>(lastOf<Page>("/api/almanac") ?? null);
  const failed = signal<unknown>(null);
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
  return () => {
    const p = page();
    if (!p) return failed() ? failure(failed(), load) : h("p", { class: "muted" }, "…");
    return book(p);
  };
}

const sum = (by: Record<string, number> | undefined) => Object.values(by ?? {}).reduce((a, b) => a + b, 0);

/** A seal for the eye only, where the words beside it say its grade. */
function quietSeal(id: string, level: number, size: number): Element {
  const s = seal(id, level, size);
  s.removeAttribute("role");
  s.removeAttribute("aria-label");
  s.setAttribute("aria-hidden", "true");
  return s;
}

/** The book: its title page and its contents on the left leaf, and on the right the chapter last written in, as far
 * as the page has its entries (a phone has the two one under the other). */
function book(p: Page): Child {
  const me = user.peek();
  const rankOf = (id: string) => p.ranks?.find((r) => r.chapter === id);
  const num = (n: number, words: string, cls?: string) =>
    h("p", { class: cls }, h("b", { class: "num" }, formatNumber(n)), h("span", null, words));
  const title = h(
    "header",
    { class: "title-page" },
    me ? avatar(me.face, { size: "l" }) : null,
    me ? h("p", { class: "kicker" }, "Алманахът на") : null,
    h("h1", null, me ? nameWords(me.name) : "Алманахът ти"),
    // Its numbers, each only once it isn't zero (DESIGN.md, Copy); none yet, how ink is written.
    me && (sum(p.ink) || sum(p.pencil) || p.streak)
      ? h(
          "div",
          { class: "tp-nums" },
          sum(p.ink) ? num(sum(p.ink), "знам") : null,
          sum(p.pencil) ? num(sum(p.pencil), "в молив", "pen") : null,
          p.streak ? num(p.streak, p.streak === 1 ? "ден без прекъсване" : "дни без прекъсване") : null,
        )
      : h("p", { class: "deck" }, "Всеки верен отговор в броя на деня записва един факт с мастило в твоя Алманах."),
  );
  // The chapters in their numbers' order (Глава 1, 2, …), always the same: a book's contents, never resorted.
  const contents = h(
    "ol",
    { class: "toc", "aria-label": "Съдържание" },
    chapterIds().map((id) => {
      const level = rankOf(id)?.level ?? 0;
      return h(
        "li",
        null,
        h(
          "a",
          { class: `ch-${id}`, href: `/almanac/${id}` },
          quietSeal(id, level, 40),
          h(
            "span",
            { class: "toc-line" },
            h("span", { class: "toc-name" }, nameOf(id)),
            h("span", { class: "toc-dots", "aria-hidden": "true" }),
          ),
          level ? h("span", { class: "toc-grade" }, rankName(level)) : null,
          h(
            "b",
            { class: "toc-n num", "aria-label": count(p.ink[id] ?? 0, "факт", "факта") },
            formatNumber(p.ink[id] ?? 0),
          ),
        ),
      );
    }),
  );
  const latest = p.facts[0]?.chapter;
  return h(
    "section",
    { class: "screen book" },
    h(
      "div",
      { class: "book-spread" },
      h("div", { class: "book-leaf left" }, title, h("h2", { class: "book-h" }, "Съдържание"), contents),
      latest ? lastWritten(latest, p, rankOf(latest)) : null,
    ),
  );
}

/** The chapter last written in, on the book's right leaf: its head and its latest few entries, the way to the rest,
 * and the book's fore-edge down its side, a band a chapter as thick as its ink. */
function lastWritten(id: string, p: Page, r: Rank | undefined): Child {
  const facts = p.facts.filter((f) => f.chapter === id).slice(0, 4);
  return h(
    "div",
    { class: "book-leaf right" },
    chapterHead(id, r?.level ?? 0, p.ink[id] ?? 0, p.pencil?.[id] ?? 0, "h2"),
    h(
      "ol",
      { class: "entries" },
      facts.map((f) => entry(f, [])),
    ),
    h("a", { class: "book-more", href: `/almanac/${id}` }, "Цялата глава ›"),
    h(
      "div",
      { class: "fore-edge", "aria-hidden": "true" },
      chapterIds().map((c) => h("i", { class: `ch-${c}`, style: { "flex-grow": String(Math.max(p.ink[c] ?? 0, 1)) } })),
    ),
  );
}

/** A chapter's head on its leaf: its seal, „Глава 3“, its name, and its grade, what it knows and what it has in pencil
 * („Много добър 5 · 50 знам · 2 в молив“). */
function chapterHead(id: string, level: number, ink: number, pencil: number, tag: "h1" | "h2", known = true): Child {
  // Nothing said until the player's numbers are in (a visitor has none; a player's come in a moment).
  const said = known
    ? [level ? rankName(level) : null, `${formatNumber(ink)} знам`, pencil ? `${formatNumber(pencil)} в молив` : null]
    : [];
  return h(
    "header",
    { class: "ch-head" },
    quietSeal(id, level, 64),
    h(
      "div",
      null,
      h("p", { class: "kicker" }, `Глава ${chapterIds().indexOf(id) + 1}`),
      h(tag, { class: "ch-name" }, nameOf(id)),
      said.length ? h("p", { class: "ch-sub" }, said.filter(Boolean).join(" · ")) : null,
    ),
  );
}

/** A chapter of the book (/almanac/<chapter>): its head on its sheet, „Игра по тема“, and its facts as entries, the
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
  const finder = user.peek()
    ? h(
        "label",
        { class: "search" },
        h("span", { class: "i i-search", "aria-hidden": "true" }),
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
      )
    : null;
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
        if (!f) return chapterHead(id, 0, 0, 0, "h1", false);
        const r = f?.ranks?.find((r) => r.chapter === id);
        const ink = f?.ink[id] ?? 0;
        return [chapterHead(id, r?.level ?? 0, ink, f?.pencil?.[id] ?? 0, "h1"), r ? nextGrade(r, ink) : null];
      },
      h("div", { class: "chapter-play" }, h("a", { class: "btn primary", href: `/play/${id}` }, "Играй 10 въпроса")),
      h(
        "section",
        { class: "sect chapter-facts page-2" },
        h("div", { class: "sect-head" }, h("h2", null, "Фактите"), () => {
          const p = data();
          // A count at zero is hidden (DESIGN.md, Copy); one fact has no order to name.
          return p && (p.found > 0 || query().trim())
            ? h(
                "span",
                { class: "sect-note" },
                query().trim()
                  ? `намерени: ${formatNumber(p.found)}`
                  : p.found === 1
                    ? "1\u00a0факт"
                    : `${formatNumber(p.found)}\u00a0факта, най-новите първи`,
              )
            : null;
        }),
        // The search, once the chapter has facts enough to look through (or comes searched).
        () => (finder && (total() >= searchFrom || query.peek().trim()) ? finder : null),
        (): Child => {
          if (!user())
            return h("p", { class: "entries-none" }, "Изиграй първите си въпроси и фактите им ще се записват тук.");
          const p = data();
          if (!p) return failed() ? failure(failed(), load, null) : h("p", { class: "muted" }, "…");
          if (!p.facts.length)
            return h(
              "p",
              { class: "entries-none" },
              query().trim()
                ? "Нищо не е намерено. Опитай с друга дума."
                : "Тук още няма факти. Всеки въпрос от тази тема, който срещнеш, записва тук своя факт.",
            );
          // What ink and grey are is said once, at the book's head, not again over each chapter's facts (each entry
          // says which it is on its chip).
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

/** What's left to the chapter's next grade, in facts in ink („Още 13 факта до Добър 4.“); before a first, what writes
 * them; nothing at Отличен. */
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

/** Where a fact was met, as its entry's dateline says it: „20 ноем. · Брой 9“. */
function whence(f: Learned): string {
  const day = dateWords(dayInBulgaria(new Date(f.at)), true);
  const from =
    f.kind === "day" && f.issue
      ? `Брой ${f.issue}`
      : f.kind === "duel"
        ? "Дуел"
        : f.kind === "recall"
          ? "Повторение"
          : f.kind
            ? "Игра по тема"
            : "";
  return from ? `${day} ·\u00a0${from}` : day;
}

/** How wide an entry's picture is drawn (app.css, .entry-pic): a thumbnail at its right on a phone, beside its
 * question and headword on a big screen. */
const entryPicSizes = "(min-width: 56.25rem) 112px, 88px";

/** A fact as an entry of the book, in the order it was lived: its dateline („Знам го · 20 ноем. · Брой 9“ in ink,
 * „В молив · …“ in pencil), the question small, the answer as its headword between it and the fact (a statement to
 * judge is its own headword, „Невярно:“ before one that isn't so; an answer of parts a line each), then the fact. Ink
 * is ruled down its side in the chapter's colour; pencil dashed in grey, lighter. A picture question's picture beside
 * the question and headword (a tap shows it large: showPicture), its credit at the foot. What a search found (`find`)
 * is marked. */
function entry(f: Learned, find: string[]): Child {
  const im = f.image;
  const head = [
    h("p", { class: "entry-when" }, f.ink ? "Знам го" : "В молив", ` ·\u00a0${whence(f)}`),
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

/** The chapter's pages, as the duels played turn theirs (duelcards.ts, allPlayed): „По-нови“ and „По-стари“ either side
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
      `Страница ${formatNumber(now + 1)}\u00a0от\u00a0${formatNumber(pages)}`,
    ),
    go(now + 1, "По-стари"),
  );
}
