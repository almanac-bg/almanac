// Алманах, one of the three places: the player's book. Its head — whose book it is, what ink and
// grey mean — then its chapters, each a card in its colour with its seal as the badge and its ink („22 с мастило“),
// in their numbers' order. A chapter (/almanac/<chapter>) is its head
// on its sheet (the seal, its ink, the rank and the way to the next), „Игра по тема“, and its facts, ink and grey, the
// latest first, a page at a time, found by their words. How well a player knows a chapter (mastery) is the game's own,
// never shown.

import { sticker } from "../art/picture.ts";
import type { Credit, Picture } from "../game/types.ts";
import { api, lastOf, setIfNew } from "../lib/api.ts";
import { dayInBulgaria } from "../lib/day.ts";
import { type Child, h, lifetime, onCleanup, signal, when } from "../lib/dom.ts";
import { forgetSheets, entry as pageEntry, rename, title } from "../lib/router.ts";
import { dateWords, searchWords } from "../lib/words.ts";
import { chapters, user } from "../state.ts";
import {
  back,
  chapterName,
  chip,
  failure,
  formatNumber,
  inkRule,
  leaf,
  loading,
  nameWords,
  pictureCredit,
  seal,
  sheet,
  standing,
  textWords,
} from "../ui.ts";
import { missing } from "./missing.ts";

/** A chapter's rank, as kept (play.ChapterRank): level 0 is none yet. */
interface Rank {
  chapter: string;
  level: number;
  name: string;
  /** The ink its rank starts at: past Летопис, its bar is the way from here to `nextAt` (ui.ts, barOf). */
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
  kind?: "day" | "chapter" | "duel";
  issue?: number;
  /** A picture question's picture (a choice of pictures', its answer's), as the play screen has it, and whose it is. */
  image?: Picture;
  credit?: Credit;
}

/** A page of the book (play.Almanac): its facts, how many the chapter (and the search) lists, each chapter's ink (its
 * one number: grey is listed, never counted); with the first page, each chapter's rank and the day the book began. */
interface Page {
  facts: Learned[];
  /** Which page this is, from 0: the one asked for, or the one that holds the fact asked for. */
  page?: number;
  found: number;
  ink: Record<string, number>;
  ranks?: Rank[];
  since?: string;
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
  // Not a player yet: the book as it starts, its chapters each a way to play one.
  if (!user.peek()) return book({ facts: [], found: 0, ink: {} });
  if (new URLSearchParams(location.search).has("q")) return facts("");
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
    if (!p) return failed() ? failure(failed(), load) : loading();
    return book(p);
  };
}

/** The book as a page: its head, and its chapters, in their numbers' order. */
function book(p: Page): Child {
  const name = user.peek()?.name;
  const rankOf = (id: string) => p.ranks?.find((r) => r.chapter === id);
  // The chapters in their numbers' order (Глава 1, 2, …), always the same: a book's contents, never resorted. A row's
  // cards are as tall as its tallest, so a card with no ink yet leaves no hole beside an inked one.
  const order = chapters.map((c) => c.id);
  return h(
    "section",
    { class: "screen book" },
    h(
      "header",
      { class: "book-head" },
      h("h1", null, name ? ["Алманахът на ", nameWords(name)] : "Алманахът ти"),
      h(
        "p",
        { class: "deck" },
        inkRule,
        " ",
        Object.values(p.ink).some(Boolean) ? "Останалите факти са в сиво." : "Първият във всяка глава ти носи печат.",
      ),
      p.found >= searchFrom
        ? h(
            "a",
            { class: "book-find", href: "/almanac?q=" },
            h("span", { class: "i i-search", "aria-hidden": "true" }),
            "Търси във всички глави",
          )
        : null,
    ),
    h(
      "ol",
      { class: "chapters", "aria-label": "Главите" },
      order.map((id) => h("li", null, card(id, p.ink[id] ?? 0, rankOf(id)))),
    ),
  );
}

/** Show a glyph and a name until there's ink. The seal and progress follow when the issue ends. */
function card(id: string, ink: number, r: Rank | undefined): Child {
  // The rank as counted when the last issue was over, what's left to the next from the ink shown (written answer by
  // answer, an issue under way too), as Профил has it.
  const ranked = r && r.level > 0 ? { ...r, ink } : null;
  const badge = ranked ? seal(id, ranked.level, 48) : sticker(id);
  // The link already includes the chapter and rank in words.
  badge.setAttribute("aria-hidden", "true");
  return h(
    "a",
    { class: "chapter-card", href: `/almanac/${id}` },
    leaf(
      id,
      [
        h("span", { class: "card-top" }, badge, h("span", { class: "card-name" }, nameOf(id))),
        // A counter at zero is hidden: the book's head says once how ink is written.
        ink
          ? h("span", { class: "card-ink" }, h("b", { class: "num" }, formatNumber(ink)), h("span", null, "с мастило"))
          : null,
        ranked ? h("span", { class: "card-rank" }, h("b", null, ranked.name), standing(ranked, false)) : null,
      ],
      "card-leaf",
      { next: "" },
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
  return facts(id);
}

/** One search across all chapters (/almanac?q=…) uses the very same pages, highlights and history as a chapter.
 * The book's table of contents stays in chapter order. An empty search leads to no combined feed. */
function facts(id: string): Child {
  const across = !id;
  const name = across ? "Търсене в Алманаха" : nameOf(id);
  const from = pageEntry().from;
  // Come to by a turn of this chapter's pages: the facts stay in sight once they're in.
  let toFacts = turned;
  turned = false;
  title(name);
  const at = new URLSearchParams(location.search);
  // The facts to open at, and mark: the latest of them (the last named) is the highest on its page.
  let marked = across ? [] : at.getAll("fact");
  const requested = Number(at.get("page"));
  const page = signal(Number.isSafeInteger(requested) && requested > 0 ? requested - 1 : 0);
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
  const total = signal(query.peek().trim() ? 0 : (first.peek()?.found ?? 0));
  let asked = 0;
  let typing = 0;
  let field: HTMLInputElement | undefined;
  let submitted = false;
  // Enter takes the player to the first match. A slow reply must never take the cursor from someone who
  // moved elsewhere or kept typing. With no matches the field stays ready for the next word.
  const readMatch = () => {
    if (!submitted || !data.peek()) return;
    submitted = false;
    if (document.activeElement !== field) return;
    const match = document.querySelector<HTMLElement>(".chapter-facts .entry");
    if (!match) return;
    match.tabIndex = -1;
    match.focus({ preventScroll: true });
    match.scrollIntoView({ block: "nearest" });
  };
  // The chapter gone, a page still on its way does nothing: renamed, the entry of the screen after would take its
  // address.
  const life = lifetime();
  // The words the page shown was found by, marked in its entries (none unsearched).
  let find = searchWords(query.peek().trim());
  /** The chapter's first page, which has its rank: asked for apart when the chapter opens on another. */
  const loadFirst = () =>
    api<Page>("GET", `/api/almanac?${new URLSearchParams({ chapter: id })}`).then(
      (p) => {
        setIfNew(first, p);
        total.set(p.found);
      },
      () => {},
    );
  /** Back to the chapter or the search opens the page as it was. */
  const pageHref = (to: number) => {
    const shown = new URLSearchParams();
    if (to) shown.set("page", String(to + 1));
    if (across || query.peek().trim()) shown.set("q", query.peek().trim());
    const path = across ? "/almanac" : `/almanac/${id}`;
    return shown.toString() ? `${path}?${shown}` : path;
  };
  const named = () => rename(pageHref(page.peek()));
  const load = () => {
    clearTimeout(typing);
    typing = 0;
    if (across && !query.peek().trim()) {
      page.set(0);
      named();
      return;
    }
    const q = new URLSearchParams({ chapter: id, page: String(page.peek()) });
    if (query.peek().trim()) q.set("q", query.peek().trim());
    // Opened at facts: the page that holds the latest of them, whichever it is (play.AlmanacQuery.Fact).
    const mark = marked;
    marked = [];
    if (mark.length) q.set("fact", mark.at(-1) ?? "");
    const n = ++asked;
    failed.set(null);
    api<Page>("GET", `/api/almanac?${q}`).then(
      (p) => {
        if (asked !== n || life.aborted) return; // an older answer, come late, or the chapter gone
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
        readMatch();
        if (p.ranks) setIfNew(first, p);
        if (!q.has("q")) total.set(p.found);
        if (toFacts)
          requestAnimationFrame(() => {
            if (!life.aborted) document.querySelector(".chapter-facts")?.scrollIntoView();
          });
        toFacts = false;
        // The facts asked for, once they're drawn: marked, the first of them in sight.
        if (mark.length)
          requestAnimationFrame(() => {
            if (life.aborted || n !== asked) return;
            const lit = [...document.querySelectorAll<HTMLElement>(".entry[data-fact]")].filter((e) =>
              mark.includes(e.dataset.fact ?? ""),
            );
            for (const e of lit) e.classList.add("lit");
            const first = lit[0];
            if (!first) return;
            first.tabIndex = -1;
            first.focus({ preventScroll: true });
            first.scrollIntoView({ block: "center" });
          });
      },
      (err) => {
        if (asked === n && !life.aborted) failed.set(err);
      },
    );
    named();
  };
  if (user.peek()) {
    // The first page has the chapter's rank: asked for once, apart, when the chapter opens on another page.
    if (!across && (page.peek() || query.peek())) void loadFirst();
    load();
  }
  onCleanup(() => clearTimeout(typing));
  const search = (text: string) => {
    clearTimeout(typing);
    submitted = false;
    // Invalidate immediately, even while typing. The same set of facts may need different highlights.
    forgetSheets(); // the pictures go now, before the address changes with the request
    asked++;
    data.set(null);
    failed.set(null);
    page.set(0);
    query.set(text);
    if (text.trim()) typing = window.setTimeout(load, 300);
    else load();
  };
  const index = chapterIds().indexOf(id);
  const finder = user.peek()
    ? h(
        "div",
        { class: "search" },
        h("span", { class: "i i-search", "aria-hidden": "true" }),
        h("input", {
          type: "search",
          "aria-label": across ? "Търси във всички глави" : "Търси във фактите",
          placeholder: across ? "Дума или израз" : "Търси факт",
          maxlength: 60,
          autocomplete: "off",
          enterkeyhint: "search",
          ref: (el) => {
            field = el as HTMLInputElement;
            if (across && !query.peek()) queueMicrotask(() => field?.focus({ preventScroll: true }));
          },
          value: query,
          oninput: (e: Event) => search((e.target as HTMLInputElement).value),
          onblur: () => {
            submitted = false;
          },
          onkeydown: (e: KeyboardEvent) => {
            if (e.isComposing || e.repeat) return;
            if (e.key === "Escape" && query.peek()) {
              e.preventDefault();
              search("");
            } else if (e.key === "Enter" && query.peek().trim()) {
              e.preventDefault();
              submitted = true;
              if (typing || failed.peek()) load();
              else readMatch();
            }
          },
        }),
        () =>
          query() &&
          h(
            "button",
            {
              class: "search-clear",
              type: "button",
              "aria-label": "Изчисти търсенето",
              onclick: () => {
                search("");
                field?.focus();
              },
            },
            h("span", { class: "i i-close", "aria-hidden": "true" }),
          ),
      )
    : null;
  return h(
    "section",
    { class: across ? "screen book-search" : `screen chapter spread ch-${id}` },
    across
      ? h("div", { class: "intro" }, back("/almanac", "Алманах"), h("h1", null, name), finder)
      : h(
          "div",
          { class: "chapter-side page-1" },
          from?.startsWith("/almanac?") ? back(from, "Към търсенето") : back("/almanac", "Алманах"),
          leaf(
            id,
            [
              h(
                "header",
                { class: "chapter-head" },
                sticker(id),
                h(
                  "div",
                  { class: "chapter-title" },
                  h("p", { class: "kicker" }, `Глава ${index + 1}`),
                  h("h1", null, name),
                ),
              ),
              // Nothing of where it stands until its numbers have come: drawn before them, it said „no ink yet“ for a moment,
              // right after a day's „+1 с мастило“ led here.
              () => {
                const f = first();
                return f || !user.peek()
                  ? stand(
                      id,
                      f?.ranks?.find((r) => r.chapter === id),
                      f?.ink[id] ?? 0,
                    )
                  : null;
              },
            ],
            "chapter-leaf",
          ),
          h(
            "div",
            { class: "chapter-play" },
            h("a", { class: "btn primary", href: `/play/${id}` }, "Играй 10 въпроса"),
          ),
        ),
    h(
      "section",
      { class: "sect chapter-facts page-2" },
      h(
        "div",
        { class: "sect-head" },
        h("h2", null, across ? "Намерени факти" : "Фактите"),
        // Keep the live region mounted between searches, even when a count disappears while typing.
        h("span", { class: "sect-note", role: "status", "aria-atomic": "true" }, () => {
          const p = data();
          if (!p || (across && !query().trim())) return null;
          if (across) return [h("span", { class: "sr" }, "Намерени факти "), formatNumber(p.found)];
          if (query().trim()) return `намерени: ${formatNumber(p.found)}`;
          if (!p.found) return null;
          return p.found === 1 ? "1\u00a0факт" : `${formatNumber(p.found)}\u00a0факта, най-новите първи`;
        }),
      ),
      // The search, once the chapter has facts enough to look through (or comes searched).
      when(
        () => !across && (total() >= searchFrom || query().trim()),
        () => finder,
      ),
      (): Child => {
        if (!user()) return h("p", { class: "entries-none" }, "Започни да играеш и тук ще видиш първите си факти.");
        if (across && !query().trim())
          return h("p", { class: "entries-none" }, "Напиши дума от въпрос, отговор или факт.");
        const p = data();
        if (!p) return failed() ? failure(failed(), load, null) : loading();
        if (!p.facts.length)
          return h(
            "p",
            { class: "entries-none" },
            query().trim()
              ? "Нищо не е намерено. Опитай с друга дума."
              : "Тук ще се записват фактите от въпросите по тази тема.",
          );
        // What ink and grey are is said once, at the book's head, not again over each chapter's facts (each entry
        // says which it is on its chip).
        return [
          h(
            "ol",
            { class: "entries" },
            p.facts.map((f) => entry(f, find, across)),
          ),
          pager(page(), Math.ceil(p.found / perPage), pageHref),
        ];
      },
    ),
  );
}

/** Where a chapter stands: its seal beside its ink (the book's, as its card shows it), and under them, as wide as the
 * head, its bar with the rank under its left end and the ink still to come under its right (ui.ts, standing).
 * Keep the source of the ink beside the count: playing the ten below it cannot advance the seal. */
function stand(id: string, r: Rank | undefined, ink: number): Child {
  const ranked = r && r.level > 0 ? { ...r, ink } : null; // what's left counted from the ink shown (card)
  return h(
    "div",
    { class: "chapter-stand" },
    ranked ? h("span", { class: "chapter-seal" }, seal(id, ranked.level, 64, "rimmed")) : null,
    h(
      "div",
      { class: "chapter-words" },
      ink ? h("p", { class: "chapter-ink" }, h("b", { class: "num" }, formatNumber(ink)), " с мастило") : null,
      h("p", { class: "chapter-next" }, ranked ? "Само броят на деня носи печати." : inkRule),
    ),
    ranked ? standing(ranked) : null,
  );
}

/** Where a fact was met, as its entry's dateline says it: „20 ноем. · Брой 9“. */
function whence(f: Learned): string {
  const day = dateWords(dayInBulgaria(new Date(f.at)), true);
  const from =
    f.kind === "day" && f.issue ? `Брой ${f.issue}` : f.kind === "duel" ? "Дуел" : f.kind ? "Игра по тема" : "";
  return from ? `${day} ·\u00a0${from}` : day;
}

/** How wide an entry's picture is drawn (app.css, .entry-pic): a thumbnail at its right on a phone, beside its
 * question and headword on a big screen. */
const entryPicSizes = "(min-width: 56.25rem) 112px, 88px";

/** A fact as an entry of the book, in the order it was lived: its dateline, the question small (a kicker), the answer
 * as its headword between it and the fact (a statement to judge is its own headword, „Невярно:“ before one that isn't
 * so; an answer of parts a line each), then the fact. Ink (a card with an ink edge and „с мастило“), or grey („в сиво“,
 * outlined thin, lighter). A picture question's picture beside the question and headword (a tap shows it large:
 * showPicture), its credit at the foot. What
 * a search found (`find`) is marked. */
function entry(f: Learned, find: string[], across: boolean): Child {
  const im = f.image;
  const head = [
    h(
      "p",
      { class: "entry-when" },
      f.ink
        ? h("span", { class: "tag ink" }, h("span", { class: "i i-nib", "aria-hidden": "true" }), "с мастило")
        : h("span", { class: "tag grey" }, "в сиво"),
      whence(f),
    ),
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
    across
      ? h(
          "a",
          { class: "entry-chapter", href: `/almanac/${f.chapter}?fact=${encodeURIComponent(f.id)}` },
          chip(f.chapter),
          h("span", { class: "i i-right", "aria-hidden": "true" }),
        )
      : null,
    im
      ? h(
          "button",
          {
            class: "entry-zoom",
            type: "button",
            "aria-label": "Увеличи снимката",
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
  sheet({ class: "picture-sheet", title: textWords(f.answer), reopen: () => showPicture(f, im) }, () => [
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
            // Opened in another tab, the page here isn't turned.
            onclick: (e: MouseEvent) => {
              turned = !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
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
