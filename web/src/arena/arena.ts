// The Арена (almanac.bg/arena): a game of its own beside АЛМАНАХ's day, played against the clock with nineteen
// others. Twenty take their seats in a stand. Three rounds, each from nought: a right answer is 100 points and up to
// 100 more for speed. The stand sorts itself by points after every question, and a line shows who would go: after the
// first round (four questions) the last eight, after the second (three) the last six, after the third (three) the last
// four. The two left play a final to three points: the point to the faster right answer, and to nobody when neither is
// right. Ties in a round go to the less time taken on right answers. Around it: one number, the player's experience
// (опит), a rating as chess has: a match is a meeting with each of the nineteen others, and moves it by how they went
// against how they were expected to; the place in Bulgaria and the boards go by it.
//
// The server keeps all of it (server.ts): the questions, from the game's bank, and their clock; the others' answers;
// the points, the places, the опит, the boards and every number on the player's page. This page shows it as it
// happens: the room filling, each question with the faces lighting as they answer, the answer, the standing moving,
// the cut, the final, the result. Music: one piece on the arena's pages, another while the room fills, nothing under a
// question (sound.ts). A player's face is one of avatar.ts's, theirs alone; the jokers' icons and the boards' cup are
// art.ts's.

import { reportErrors } from "../lib/errors.ts";
import { ordinal } from "../lib/ordinal.ts";
import { tabKey } from "../lib/tabs.ts";
import { icons } from "./art.ts";
import { drawFace, faceCount, faceSpec } from "./avatar.ts";
import {
  ArenaError,
  arena,
  type Board,
  type BoardRow,
  type Done,
  type Me,
  type Next,
  type Played,
  type Reveal,
  type Room,
  type Seat,
  type Stats,
} from "./server.ts";
import { hush, music, prepare, riser, roomFull, roomLevel, setSound, sfx, soundOn, sting, wake } from "./sound.ts";

// ---------- little helpers ----------

type Attrs = Record<string, unknown>;
type Kid = Node | string | number | null | undefined | false | Kid[];

function h(tag: string, attrs: Attrs | null = null, ...kids: Kid[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    // a style through the page's own script: the site's policy refuses style attributes (style-src 'self')
    else if (k === "style") el.style.cssText = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  add(el, kids);
  return el;
}

function add(el: Node, kids: Kid[]): void {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.appendChild(typeof k === "object" ? k : document.createTextNode(String(k)));
  }
}

/** The game's speed: one, as it is played (a mockup's `?fast` is gone: the server's clock is the clock). */
const pace = 1;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const wait = (ms: number) => sleep(ms / pace);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)] as T;
const shuffle = <T>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};
const fmt = (n: number) => (Math.abs(n) >= 10000 ? n.toLocaleString("bg") : String(n));
/** A place with „място“ after it: „1-во място“, „20-о място“, „100-тно място“. */
const ordinalPlace = (n: number) => ordinal(n, "n");
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);
const secs = (s: number) => `${s.toFixed(1).replace(".", ",")} с`;
const friendsN = (n: number) => (n === 1 ? "1 приятел" : `${n} приятели`);
const players = (n: number) => (n === 1 ? "1 играч" : `${n} играчи`);
const answeredOf = (n: number, of: number) => (n === 1 ? `1 от ${of} отговори` : `${n} от ${of} отговориха`);

const app = document.getElementById("app") as HTMLElement;
/** A computer's window: the standing stays beside the question. */
const wide = matchMedia("(min-width: 960px)");
let leaving = 0; // bumps when a game is left: its flow stops at its next step

/** Out and watching the game go on: the screen's edges glow red, so it is plain at a glance that one only watches. */
const edge = h("div", { class: "edge", "aria-hidden": "true" });
document.body.append(edge);
const watching = (on: boolean) => document.body.classList.toggle("watching", on);

function screen(cls: string, ...kids: Kid[]): HTMLElement {
  const el = h("div", { class: `screen ${cls}` }, ...kids);
  watching(false);
  app.replaceChildren(el);
  window.scrollTo(0, 0);
  return el;
}

/** The arena's colour: it heats up as the field thins. */
const heat = (k: string) => {
  document.body.dataset.heat = k;
  // the beams sweep slower outside a game: by their rate, which keeps where they are (a new duration jumped them)
  for (const a of document.querySelectorAll(".lights i"))
    for (const an of a.getAnimations()) an.updatePlaybackRate(k === "lobby" ? 0.6 : 1);
};

// ---------- faces ----------

/** The faces of the others the page shows by name (the ring's, and the server's players in a room): the server's, once
 * it has said one; else the one the server gave the ring's other of that name, or another it gave; else (it hasn't
 * said yet) a long step through the numbers from far away from the ones it hands its players (the lowest free first).
 * None twice. */
const faceOf = new Map<string, number>();
/** The others the front page's ring shows, as the server last said: its players' names and faces no player has (they
 * come into the room with the player by them). */
let others: { name: string; face: number }[] = [];
let nextOther = 31337;
function otherFace(name: string): number {
  let n = faceOf.get(name);
  if (n !== undefined) return n;
  const used = new Set([...faceOf.values(), me.face]);
  n = (others.find((o) => o.name === name && !used.has(o.face)) ?? others.find((o) => !used.has(o.face)))?.face;
  if (n === undefined) {
    const all = faceCount();
    do nextOther = (nextOther + 4099) % all;
    while (used.has(nextOther));
    n = nextOther;
  }
  faceOf.set(name, n);
  return n;
}

/** The compositions the player has just been shown, newest last: another face is none of them. */
const shownLately: number[] = [];
/** Another face for the player to ask the server for: a long step through the numbers each time, round to the start at
 * the end, until one unlike what they had: a composition not shown in the last eight, and other colours. `skip`: the
 * ones the server said are taken. */
function anotherFace(from: number, skip: Set<number>): number {
  const all = faceCount();
  let n = from;
  const was = faceSpec(from);
  for (let tries = 0; tries < all; tries++) {
    n = (n + 4099) % all;
    if (skip.has(n)) continue;
    const s = faceSpec(n);
    if (!shownLately.includes(s.c) && s.a !== was.a && s.a !== was.b && s.b !== was.a && s.b !== was.b) return n;
  }
  return n;
}

/** A face by its number: its picture on a dark disc. */
function faceN(n: number, name: string, size?: number): HTMLElement {
  const a = drawFace(faceSpec(Math.max(0, Math.min(faceCount() - 1, n))));
  const disc = h("span", { class: "disc" });
  disc.innerHTML = a.svg;
  return h(
    "span",
    { class: "face", style: `${size ? `--size:${size}px;` : ""}--d1:${a.d1};--d2:${a.d2}`, title: name },
    disc,
  );
}

/** One of the others in a match. */
const face = (name: string, size?: number) => faceN(otherFace(name), name, size);
/** The player's own face. */
const myFace = (size?: number) => faceN(me.face, me.name, size);
/** A player in a match: the player's own face, or theirs. */
const pface = (p: { name: string; you: boolean; face?: number }, size?: number) =>
  p.you ? myFace(size) : p.face === undefined ? face(p.name, size) : faceN(p.face, p.name, size);

/** The arena's seats. */
const SEATS = 20;
/** The rating (the server's, internal/play/arena_exp.go), said here before it is asked: leaving says its cost. A gap
 * of SCALE in опит: the higher expected to place above ten times in eleven; what a match moves at most, K (K_NEW in
 * the first matches, against the server's players and other newcomers). */
const SCALE = 1000;
const K = 100;
const K_NEW = 200;
const expect = (r: number, o: number) => 1 / (1 + 10 ** ((o - r) / SCALE));
/** The player's опит, as counted, if they left now: a meeting with each other seat, won against those placed under
 * them (out already, or going at the cut just made), lost against those still in. */
function leaveRating(g: Game): number {
  const going = new Set(g.cut?.map((c) => c.seat));
  let d = 0;
  for (const p of g.players) {
    if (p.you) continue;
    const won = p.out || going.has(p.id) ? 1 : 0;
    const k = me.new && (!p.person || p.isNew) ? K_NEW : K;
    d += (k / (g.players.length - 1)) * (won - expect(me.rating, p.exp));
  }
  return Math.max(0, me.rating + d);
}

// ---------- the player, and everything counted about their play: the server's ----------

/** A place in Bulgaria: „212-и“, the same for everyone; „—“ before the first match. */
const placeOf = (rank: number | null) => (rank ? ordinal(rank) : "—");

function icon(id: string, size = 24): HTMLElement {
  const el = h("span", { class: "ico", style: `--i:${size}px` });
  el.innerHTML = icons[id] ?? "";
  el.firstElementChild?.setAttribute("aria-hidden", "true");
  return el;
}

const DAY = 86400e3;

/** The player as the server last told it, until it tells again (the front page asks each time it draws). */
let me: Me = {
  name: "",
  face: 0,
  exp: 0,
  rating: 0,
  new: true,
  place: null,
  players: 0,
  games: 0,
  wins: 0,
  finals: 0,
  best: 0,
  note: null,
};
let stats: Stats = {
  reached: [0, 0, 0],
  places: [],
  answers: 0,
  right: 0,
  timed: 0,
  time: 0,
  fastest: 0,
  streak: 0,
  cats: {},
  doubles: [0, 0],
  halves: 0,
  points: 0,
  bestRound: 0,
  firsts: 0,
  log: [],
};
/** How many had a question in the Арена in the last two minutes, as the server last said. */
let online = 0;

/** The player, their numbers and who is in the Арена, from the server. */
let fetched = 0;
/** When the front page last asked (answered or not), and when it last said the player has it open. */
let asked = 0;
let looked = 0;
async function refresh(look = false): Promise<void> {
  asked = Date.now();
  const got = await arena.home(look);
  fetched = Date.now();
  if (look) looked = fetched;
  me = got.me;
  stats = got.stats;
  online = got.online;
  others = got.ring ?? [];
  waiting = (got.room?.people ?? []).filter((p) => p.name !== me.name || p.face !== me.face);
}
/** The people in the room gathering now, as the server last said: the front page's ring seats them among its faces. */
let waiting: { name: string; face: number; exp: number }[] = [];

// ---------- the twenty ----------

const FINAL_TO = 3;

/** The rounds: everyone plays the first four questions; then the last eight go. Three more, and the last six go; three
 * more, and the last four. Points start from nought each round, so a bad round is only a round. (The server's rules:
 * the page only says them.) */
const rounds = [
  { q: 4, keep: 12 },
  { q: 3, keep: 6 },
  { q: 3, keep: 2 },
];

interface Player {
  id: number; // the seat
  name: string;
  exp: number;
  isNew: boolean; // a person in their first matches
  you: boolean;
  face?: number; // as the server said it (none: one of the server's players drawn from the name)
  person: boolean; // a person, not one of the server's players
  out: number; // the round they went out in, 0 while in
  place: number;
  answered: boolean;
  right: boolean;
  at: number; // seconds to answer
  gain: number;
  score: number; // this round's
  time: number; // this round's seconds, for ties
  pts: number; // in the final
}

/** A seat the server gave, as the match keeps it. */
const player = (s: Seat): Player => {
  // one of the server's players by the face the server gave it: the page draws it by that face from now on
  if (!s.you && !s.person && s.face !== undefined) faceOf.set(s.name, s.face);
  return {
    id: s.seat,
    name: s.you ? me.name : s.name,
    exp: s.you ? me.exp : s.exp,
    isNew: !!s.new,
    you: !!s.you,
    face: s.you ? undefined : s.face,
    person: !!s.person,
    out: 0,
    place: 0,
    answered: false,
    right: false,
    at: 99,
    gain: 0,
    score: 0,
    time: 0,
    pts: 0,
  };
};

/** Seats in the front page's ring the people the server last said are waiting (the ring on the page sets it). */
let seatRing: (() => void) | null = null;

// ---------- the top of the lobby ----------

function soundButton(): HTMLElement {
  const b = h(
    "button",
    {
      class: "icon-btn",
      "aria-label": "Звук",
      "aria-pressed": String(soundOn()),
      onclick: () => {
        wake();
        setSound(!soundOn());
        b.setAttribute("aria-pressed", String(soundOn()));
        b.classList.toggle("muted", !soundOn());
        sfx.tap();
      },
    },
    h("span", { class: "i-sound" }),
  );
  b.classList.toggle("muted", !soundOn());
  return b;
}

function top(): HTMLElement {
  return h(
    "header",
    { class: "top" },
    h(
      "button",
      {
        class: "me-btn",
        onclick: () => {
          wake();
          sfx.tap();
          mePage();
        },
        "aria-labelledby": "arena-you arena-name",
      },
      h("span", { id: "arena-you", hidden: true }, "Ти"),
      myFace(48),
      h(
        "span",
        { class: "me-lines", id: "arena-name" },
        h("b", null, me.name),
        " ",
        h("small", null, `${fmt(me.exp)} опит`),
      ),
    ),
    h(
      "div",
      { class: "top-right" },
      h(
        "button",
        {
          class: "rank-btn",
          onclick: () => {
            wake();
            sfx.tap();
            boards();
          },
          "aria-label": `Класация, ${placeOf(me.place)} в България`,
        },
        icon("trophy", 30),
        h("span", null, h("b", null, placeOf(me.place)), h("small", null, "в България")),
      ),
      soundButton(),
    ),
  );
}

// ---------- the lobby ----------

/** The next match, live on the front page: twenty seats round the button fill with players by fade, now and then one
 * leaves; full, it goes and the ring starts again. Pressing ИГРАЙ takes the next seat, and whoever sits there comes
 * into the room with the player. */
function ring(tk: number) {
  const seats = Array.from({ length: SEATS }, (_, i) => {
    const a = (i / SEATS) * 2 * Math.PI;
    const at = (v: number) => `${(50 + 44 * v).toFixed(2)}%`;
    return h("span", { class: "seat", style: `left:${at(Math.sin(a))};top:${at(-Math.cos(a))}` });
  });
  const who: (string | null)[] = Array(SEATS).fill(null);
  const n = h("b", null, "0");
  // the line is as wide as its count: it centres itself again as the ring fills
  const caption = h(
    "p",
    { class: "next" },
    h("span", null, "Следващият мач"),
    h("span", { class: "next-n" }, n, ` от ${SEATS}`),
  );
  // how many are in the Арена now, as the server counts them: kept in its place when there is nobody, so nothing moves
  const live = h("b", null, String(online));
  const count = () => who.filter(Boolean).length;
  const show = () => {
    // while a full room goes, its „20 от 20“ stands: the seats emptying are the twenty leaving
    if (!caption.classList.contains("go")) n.textContent = String(count());
  };
  // the people waiting in the room that is gathering, by name: they stay in the ring while they wait, and joining
  // puts the player in that very room
  const people = new Map<string, number>();
  const put = (i: number, name: string, n?: number) => {
    who[i] = name;
    const f = n === undefined ? face(name) : faceN(n, name);
    f.classList.add("seated");
    (seats[i] as HTMLElement).append(f);
    show();
  };
  const take = (i: number) => {
    who[i] = null;
    const f = seats[i]?.querySelector(".face");
    f?.classList.add("gone");
    setTimeout(() => f?.remove(), 600);
    show();
  };
  const free = () => who.flatMap((w, i) => (w ? [] : [i]));
  const newcomers = () => shuffle(others.map((o) => o.name).filter((x) => x !== me.name && !who.includes(x)));
  /** The ring again with the people the server says are waiting: a new one sits (in the place of one of the made-up
   * faces of the same name, if there is one), one gone leaves. */
  const seatPeople = () => {
    const now = new Map(waiting.map((p) => [p.name, p.face]));
    for (const [i, w] of who.entries())
      if (w && people.has(w) && people.get(w) !== now.get(w)) {
        people.delete(w);
        take(i);
      }
    for (const [name, n] of now) {
      if (people.has(name)) continue;
      const at = who.indexOf(name);
      if (at >= 0) take(at);
      const i = pick(free());
      if (i === undefined) continue;
      people.set(name, n);
      put(i, name, n);
    }
  };
  seatRing = seatPeople;
  // a room half full to begin with, seated in a few places round the ring
  for (const [i, name] of newcomers()
    .slice(0, 6 + Math.floor(Math.random() * 7))
    .entries())
    put(pick(free()) ?? i, name);
  seatPeople();
  let joining = false;
  const going = () => tk !== leaving || joining;
  (async () => {
    while (!going()) {
      await sleep(rand(550, 1500));
      if (going()) return;
      if (document.hidden) continue;
      const c = count();
      // the numbers again now and then: people who came to wait show, people who went go; and the server hears the
      // page is looked at (a room opening waits for one about), so long as it is
      if (Date.now() - asked > 5000) void freshen(tk, true);
      if (c > 3 && Math.random() < 0.12) {
        const i = pick(who.flatMap((w, i) => (w && !people.has(w) ? [i] : [])));
        if (i !== undefined) take(i);
        continue;
      }
      // while people wait, the made-up faces leave them a seat: a room never seems to go without them
      if (people.size && c >= SEATS - 1) continue;
      const name = newcomers()[0];
      const i = pick(free());
      if (name && i !== undefined) put(i, name);
      if (count() < SEATS) continue;
      // full: „20 от 20“ while the twenty leave the ring (no word that it starts); then, in one change, the next room with its first few
      caption.classList.add("go");
      await sleep(1600);
      if (going()) return;
      for (const [i, w] of who.entries()) if (w) take(i);
      people.clear();
      await sleep(700);
      if (going()) return;
      for (const name of newcomers().slice(0, 2 + Math.floor(Math.random() * 3))) put(pick(free()), name);
      caption.classList.remove("go");
      show();
    }
  })();
  const play = h(
    "button",
    {
      class: "play-btn ring-btn",
      onclick: () => {
        if (joining) return;
        wake();
        sfx.go();
        joining = true;
        // at once: the room opens with the player and whoever sat in the ring already in it
        // (the people waiting are in the room already, in their own seats)
        const seated = caption.classList.contains("go") ? [] : (who.filter((w) => w && !people.has(w)) as string[]);
        startGame(seated);
      },
    },
    "ИГРАЙ",
  );
  return h(
    "section",
    { class: "next-match" },
    h(
      "div",
      { class: "ring" },
      h("div", { class: "ring-seats", "aria-hidden": "true" }, seats),
      h("i", { class: "ring-glow", "aria-hidden": "true" }),
      play,
    ),
    caption,
    h("p", { class: online ? "online" : "online none" }, h("i", { class: "live-dot" }), live, " в Арената сега"),
  );
}

/** The note of a match left is said once on the front page, as it was the first time it showed (the server keeps it
 * until the next match, for a page that was closed before it could say it). */
let noteSaid: string | null = null;
/** What went wrong the last time the front page asked the server, to say in its place. */
let trouble: string | null = null;
/** What ended the last match before its end, said on the front page until the next one. */
let lost: string | null = null;

/** Under the ring: the last places, what leaving a match cost, or what went wrong. */
function myMatches(): HTMLElement {
  const last = stats.places.slice(0, 5);
  const note = me.note && me.note !== noteSaid ? me.note : null;
  if (note) noteSaid = note;
  return h(
    "section",
    { class: "my-matches" },
    last.length
      ? h(
          "div",
          { class: "form" },
          h("span", { class: "form-label" }, "Твоите класирания"),
          [...last]
            .reverse()
            .map((p) => h("span", { class: p === 1 ? "form-dot win" : p === 2 ? "form-dot high" : "form-dot" }, p)),
        )
      : null,
    trouble ? h("p", { class: "away" }, h("b", null, trouble)) : null,
    lost && lost !== trouble ? h("p", { class: "away" }, h("b", null, lost)) : null,
    note ? h("p", { class: "away" }, h("b", null, note)) : null,
  );
}

/** The front page's numbers again, from the server, in their places: the ring goes on as it was. */
let freshening = false;
async function freshen(tk: number, look = false): Promise<void> {
  const seen = () => JSON.stringify([me, stats.places.slice(0, 5), online > 0, trouble]);
  const was = seen();
  // the front page drawn just after the numbers came (the first one, or the end of a match) has them already; one ask
  // at a time, however slow the line
  look &&= Date.now() - looked > 10000;
  if (freshening || (!look && Date.now() - fetched < 3000 && !trouble)) return;
  freshening = true;
  try {
    await refresh(look);
    trouble = null;
  } catch (e) {
    trouble = e instanceof ArenaError ? e.message : "Нещо се обърка. Опитай пак.";
  } finally {
    freshening = false;
  }
  if (tk !== leaving) return;
  seatRing?.();
  if (seen() === was) return;
  const lob = app.querySelector(".lobby");
  if (!lob) return;
  if (!document.body.classList.contains("paged")) lob.querySelector(":scope > .top")?.replaceWith(top());
  lob.querySelector(".my-matches")?.replaceWith(myMatches());
  const line = lob.querySelector(".online");
  line?.classList.toggle("none", !online);
  const n = line?.querySelector("b");
  if (n) n.textContent = String(online);
}

function lobby(): void {
  const tk = ++leaving;
  inGameBack = null;
  liveGame = null;
  // nothing of ours left to go Back through: the front page is where the site starts
  dropEntries();
  heat("lobby");
  hush();
  music("home");
  for (const e of document.querySelectorAll(".slam")) e.remove();
  unpage();
  const step = (n: Kid, what: string, cls = "") => h("li", { class: cls }, h("b", null, n), h("small", null, what));
  screen(
    "lobby",
    top(),
    h(
      "main",
      { class: "front" },
      h(
        "section",
        { class: "hero" },
        h("h1", { class: "brand", "aria-label": "АРЕНА" }, "АРЕНА"),
        h("p", { class: "tagline" }, `${SEATS} влизат · 1 остава`),
        h(
          "ol",
          { class: "path", "aria-label": "Как се играе" },
          step(SEATS, "рунд 1"),
          step(rounds[0]?.keep ?? 12, "рунд 2"),
          step(rounds[1]?.keep ?? 6, "рунд 3"),
          step(2, "финал", "gold"),
        ),
        h("p", { class: "path-note" }, "След всеки рунд последните отпадат."),
      ),
      ring(tk),
      myMatches(),
    ),
  );
  void freshen(tk, true);
}

// ---------- the player's own page and the boards: pages over the lobby ----------

let closePage: (() => void) | null = null;
/** How to open again each page under the one shown (the player's page under the board it opened), and the one shown. */
let under: (() => void)[] = [];
let shownOpen: (() => void) | null = null;
let reopening = false;
/** The button that opened the pages, to take the keyboard back to when they close: by its class, as the bar is redrawn. */
let opener = "";
/** No page over the screen any more: the screen under it is reachable again, and its top bar says the numbers now. */
function unpage(): void {
  for (const e of document.querySelectorAll(".page")) e.remove();
  document.body.classList.remove("paged");
  app.inert = false;
  closePage = null;
  under = [];
  const top0 = app.querySelector(".lobby > .top");
  if (top0) top0.replaceWith(top());
  if (opener) app.querySelector<HTMLElement>(`.${opener}`)?.focus({ preventScroll: true });
  opener = "";
}

// ---------- the phone's Back: it closes a page, and in a game it asks to leave, as × does ----------

/** Entries this page has put in the browser's history, and the backs of our own to let pass. */
let entries = 0;
let quiet = 0;
/** What Back does in a game: leave()'s ask; null outside one. */
let inGameBack: (() => void) | null = null;
/** The game on the screen: closing the tab or reloading in it counts as leaving it, as × does. */
let liveGame: Game | null = null;
addEventListener("pagehide", () => {
  const g = liveGame;
  if (!g?.id || g.done || !g.rows.size || you(g).out) return;
  g.done = true;
  arena.leaveAsGone(g.id);
});
// the browser kept the page and shows it again: the match it had was left as the page went, so it is over
addEventListener("pageshow", (e) => {
  if (e.persisted && liveGame?.done) lobby();
});
/** At least `n` entries of ours: an entry left over from before is used again, never one more for it. */
function want(n: number): void {
  try {
    while (entries < n) {
      history.pushState({ arena: entries + 1 }, "");
      entries++;
    }
  } catch {
    // a frame that may not keep a history: Back is the browser's own
  }
}
/** Every entry of ours goes, quietly, in one step. */
function dropEntries(): void {
  if (!entries) return;
  quiet++;
  history.go(-entries);
  entries = 0;
}
/** A page closed by its ×: its entry goes too, quietly. */
function unwant(): void {
  if (entries <= (inGameBack ? 1 : 0)) return;
  entries--;
  quiet++;
  history.back();
}
addEventListener("popstate", () => {
  if (entries > 0) entries--;
  if (quiet > 0) return void quiet--;
  if (closePage) return closePage();
  inGameBack?.();
});
addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.repeat) return;
  if (e.key === "Escape" && closePage) {
    unwant();
    closePage();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
  const opts = document.querySelector(".opts:not(.locked):not(.seen)");
  if (!opts) return;
  const k = e.key.toLowerCase();
  const tf = opts.classList.contains("tf");
  const i = "1234".indexOf(k) >= 0 ? "1234".indexOf(k) : tf ? "вн".indexOf(k) : "абвг".indexOf(k);
  const b = opts.children[i] as HTMLButtonElement | undefined;
  if (k.length === 1 && b && !b.disabled) b.click();
});

/** The pages shown: not the ones on their way out. */
const PAGE = ".page:not(.gone)";

function page(cls: string, open: () => void, ...kids: Kid[]): HTMLElement {
  const prev = document.querySelector<HTMLElement>(`${PAGE}.${cls}`);
  const other = document.querySelector<HTMLElement>(`${PAGE}:not(.${cls})`);
  const kept = prev?.scrollTop ?? 0;
  const onTab = document.activeElement?.classList.contains("tab");
  if (!document.querySelector(PAGE)) {
    under = [];
    const a = document.activeElement as HTMLElement | null;
    opener = a && a !== document.body ? (a.classList[0] ?? "") : "";
  } else if (other && !reopening && shownOpen) under.push(shownOpen);
  shownOpen = open;
  if (!prev) want((inGameBack ? 1 : 0) + under.length + 1);
  const close = () => {
    if (el.classList.contains("gone")) return;
    sfx.tap();
    // a page opened from another closes back to it: that one is there under it at once, this one leaves over it
    const back = under.pop();
    if (back) {
      reopening = true;
      try {
        back();
      } finally {
        reopening = false;
      }
      return;
    }
    retire(el, true);
    setTimeout(() => {
      if (!document.querySelector(PAGE)) unpage();
    }, 220);
  };
  const el = h(
    "div",
    { class: `page ${cls}`, role: "dialog", "aria-modal": "true", "aria-label": cls === "boards" ? "Класация" : "Ти" },
    h(
      "div",
      { class: "page-top" },
      h(
        "button",
        {
          class: "close",
          onclick: () => {
            unwant();
            close();
          },
          "aria-label": "Затвори",
        },
        h("i", { class: "x-i" }),
      ),
    ),
    ...kids,
  );
  const shown = [...document.querySelectorAll<HTMLElement>(PAGE)];
  if (prev) {
    // the same page again (a tab): in its place, as it stood
    el.classList.add("still");
    prev.replaceWith(el);
    for (const o of shown) if (o !== prev) o.remove();
  } else if (reopening && shown.length) {
    // back to the page under: it is there already, and the one over it leaves
    el.classList.add("still");
    (shown[0] as HTMLElement).before(el);
    for (const o of shown) retire(o, true);
  } else {
    // a page over another: the one under stays until this one has come in, so nothing shows through between them
    document.body.appendChild(el);
    for (const o of shown) retire(o, false);
  }
  el.scrollTop = kept;
  document.body.classList.add("paged");
  app.inert = true;
  closePage = close;
  // the keyboard goes with the eye: to the tab just chosen, or to the new page's ×
  ((onTab && el.querySelector<HTMLElement>(".tab.here")) || el.querySelector<HTMLElement>(".close"))?.focus({
    preventScroll: true,
  });
  return el;
}

/** A page on its way out: it takes no more input, and goes by its own fade (`leave`), or once the page over it is in. */
function retire(el: HTMLElement, leave: boolean): void {
  el.classList.add("gone");
  el.inert = true;
  if (leave) el.classList.add("leave");
  setTimeout(() => el.remove(), leave ? 220 : 520);
}

const lastTab: Record<string, number> = {};
let switching = false;

/** A row of tabs whose white pill slides over from the tab shown before. */
function tabBar(key: string, here: string, items: [string, string, () => void][]): HTMLElement {
  const i = Math.max(
    0,
    items.findIndex(([id]) => id === here),
  );
  const from = lastTab[key] ?? i;
  lastTab[key] = i;
  return h(
    "div",
    {
      class: "tabs",
      role: "tablist",
      "aria-label": "Класация",
      onkeydown: tabKey,
      style: `--n:${items.length};--i:${i};--from:${from}`,
    },
    items.map(([id, label, go]) =>
      // the tab shown already does nothing: drawing the same page again would only flash it. Another: what it shows now
      // fades first, then the new comes in by its own fade (gone in one frame, the page stood empty for a moment)
      h(
        "button",
        {
          class: id === here ? "tab here" : "tab",
          role: "tab",
          "aria-selected": String(id === here),
          tabindex: id === here ? 0 : -1,
          onclick: (e: Event) => {
            if (id === here || switching) return;
            sfx.tap();
            const held = (e.currentTarget as HTMLElement).closest(".page")?.querySelector<HTMLElement>(".board-cols");
            if (!held || reduced.matches || (e as MouseEvent).detail === 0) return go();
            switching = true;
            held
              .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-in", fill: "forwards" })
              .finished.catch(() => {})
              .then(() => {
                switching = false;
                if (held.closest(PAGE) && held.isConnected) go();
              });
          },
        },
        label,
      ),
    ),
  );
}

/** Numbers count up from nought as a page opens: „23“, „5,2“, „67 %“, „4,3 с“. */
function countStats(root: HTMLElement): void {
  if (reduced.matches) return;
  for (const el of root.querySelectorAll<HTMLElement>(".stat b")) {
    const m = /^(\d+)(?:,(\d))?(.*)$/s.exec(
      (el.textContent ?? "").replace(/^\d{1,3}(?:[\s\u00a0\u202f]\d{3})+/, (d) => d.replace(/\D/g, "")),
    );
    if (!m || /^[-‑]/.test(m[3] ?? "")) continue; // a place („1-ви“) is not counted
    const end = Number(m[1]) + (m[2] ? Number(m[2]) / 10 : 0);
    const dp = m[2] ? 1 : 0;
    const rest = m[3] ?? "";
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      const v = end * (1 - (1 - k) ** 3);
      el.textContent = `${dp ? v.toFixed(dp).replace(".", ",") : fmt(Math.round(v))}${rest}`;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

/** The player's own page: a card of who they are (face, name, experience, place, four numbers), and their play in
 * sections under it; on a wide screen the card stays on the left while the sections scroll on the right. */
function mePage(): void {
  const s = stats;
  const avgPlace = s.places.length ? s.places.reduce((a, b) => a + b, 0) / s.places.length : 0;
  const rank = me.place;
  const el = page(
    "me-page",
    mePage,
    h(
      "div",
      { class: "me-cols" },
      h(
        "aside",
        { class: "me-card" },
        h(
          "div",
          { class: "me-face" },
          myFace(112),
          h(
            "button",
            {
              class: "face-new",
              "aria-label": "Друго лице",
              title: "Друго лице",
              onclick: (e: Event) => {
                if (faceBusy) return;
                sfx.tap();
                void newFace((e.currentTarget as HTMLElement).parentElement as HTMLElement);
              },
            },
            h("i", { class: "i-new" }),
          ),
        ),
        h("h1", null, me.name),
        h("p", { class: "me-exp" }, h("b", null, fmt(me.exp)), " опит"),
        h(
          "button",
          {
            class: "me-rank",
            onclick: () => {
              sfx.tap();
              boards();
            },
          },
          icon("trophy", 30),
          h("span", null, h("b", null, placeOf(rank)), " в България"),
          h("i", { class: "chev", "aria-hidden": "true" }, "›"),
        ),
        h(
          "dl",
          { class: "me-nums" },
          h("div", null, h("dt", null, me.games === 1 ? "мач" : "мача"), h("dd", null, me.games)),
          h("div", null, h("dt", null, me.wins === 1 ? "победа" : "победи"), h("dd", null, me.wins)),
          h("div", null, h("dt", null, me.finals === 1 ? "финал" : "финала"), h("dd", null, me.finals)),
          h("div", null, h("dt", null, "средно място"), h("dd", null, s.places.length ? dec(avgPlace) : "—")),
        ),
      ),
      statsTab(),
    ),
  );
  countStats(el);
}

/** While the server is asked for another face: a second tap waits for the first. */
let faceBusy = false;
/** Another face for the player, one nobody has: the server says whether the one chosen is free, and the next is tried
 * if it isn't. The page's faces of the player change once it is theirs. */
async function newFace(host: HTMLElement): Promise<void> {
  faceBusy = true;
  try {
    shownLately.push(faceSpec(me.face).c);
    if (shownLately.length > 8) shownLately.shift();
    // nor one of the others the page shows has: theirs stays theirs
    const taken = new Set<number>([me.face, ...faceOf.values()]);
    for (let i = 0; i < 8; i++) {
      const n = anotherFace(me.face, taken);
      try {
        me.face = (await arena.face(n)).face;
        break;
      } catch (e) {
        if (!(e instanceof ArenaError && e.status === 409)) return;
        taken.add(n);
      }
    }
    const next = myFace(112);
    next.classList.add("fresh");
    host.querySelector(".face")?.replaceWith(next);
    document.querySelector(".lobby .me-btn .face")?.replaceWith(myFace(48));
  } finally {
    faceBusy = false;
  }
}

/** „1 път“, „5 пъти“. */
const times = (n: number) => (n === 1 ? "път" : "пъти");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "—");
const dec = (n: number) => n.toFixed(1).replace(".", ",");

/** A labelled number. */
const tile = (n: Kid, w: string, sub?: Kid) =>
  h("div", { class: "stat" }, h("b", null, n), h("small", null, w), sub ? h("i", null, sub) : null);

/** A bar with its label and its number. */
const barRow = (label: Kid, value: number, text: Kid, cls = "") =>
  h(
    "div",
    { class: `brow ${cls}` },
    h("span", { class: "brow-l" }, label),
    h("span", { class: "brow-bar" }, h("i", { class: "grow", style: `--w:${Math.round(value * 100)}%` })),
    h("b", null, text),
  );

function statsTab(): HTMLElement {
  const s = stats;
  if (!me.games)
    return h(
      "div",
      { class: "me-body" },
      h("p", { class: "note first-note" }, "Изиграй първия си мач и тук ще видиш как се справяш."),
    );
  const cats = Object.entries(s.cats)
    .filter(([, [, n]]) => n > 0)
    .sort((a, b) => b[1][0] / b[1][1] - a[1][0] / a[1][1]);
  const reach: [string, number][] = [
    ["Рунд 1", me.games],
    ["Рунд 2", s.reached[0]],
    ["Рунд 3", s.reached[1]],
    ["Финал", s.reached[2]],
    ["Победа", me.wins],
  ];
  const best = Math.max(...s.log.map((e) => e.exp));
  // a strongest and a weakest only where one is ahead of another
  const rate = (c: [string, [number, number]] | undefined) => (c ? c[1][0] / c[1][1] : 0);
  const ranked = cats.length > 1 && rate(cats[0]) > rate(cats.at(-1));
  return h(
    "div",
    { class: "me-body" },
    h(
      "section",
      null,
      h("h2", null, "Опит"),
      s.log.length > 1 ? expChart(s.log) : null,
      best > me.exp
        ? h("p", { class: "note" }, "Най-много досега: ", h("b", null, `${fmt(best)} опит`))
        : me.exp > 0 && s.log.length > 1
          ? h("p", { class: "note" }, "Това е личният ти рекорд.")
          : s.log.length > 1
            ? null
            : h("p", { class: "note" }, "След втория мач тук ще видиш как се променя опитът ти."),
      h(
        "p",
        { class: "note small" },
        "Започваш с 1500 точки опит. След мача сравняваме класирането ти с това на всеки от 19-те ти съперници. Печелиш повече опит, когато изпревариш по-силен съперник, и губиш повече, когато те изпревари по-слаб. През първите 12 мача опитът ти може да се променя до два пъти по-бързо.",
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Последните мачове"),
      recentGames(s.log),
      h(
        "p",
        { class: "note" },
        "Най-добро място: ",
        h("b", null, ordinalPlace(me.best)),
        ` · победи: ${me.wins} от ${me.games === 1 ? "1 мач" : `${me.games} мача`}`,
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Докъде стигаш"),
      h(
        "div",
        { class: "bars" },
        reach.map(([w, n], i) =>
          barRow(w, me.games ? n / me.games : 0, [fmt(n), h("small", null, pct(n, me.games))], i === 4 ? "gold" : ""),
        ),
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "По теми"),
      h(
        "div",
        { class: "bars" },
        cats.map(([c, [r, n]], i) =>
          barRow(
            [
              c,
              !ranked
                ? null
                : i === 0
                  ? h("em", { class: "best" }, "най-силна")
                  : i === cats.length - 1
                    ? h("em", null, "най-слаба")
                    : null,
            ],
            r / n,
            [pct(r, n), h("small", null, `${r} от ${n}`)],
            !ranked ? "" : i === 0 ? "good" : i === cats.length - 1 ? "bad" : "",
          ),
        ),
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Отговорите"),
      h(
        "div",
        { class: "stats" },
        tile(pct(s.right, s.answers), "верни", `${fmt(s.right)} от ${fmt(s.answers)}`),
        tile(s.timed ? secs(s.time / s.timed) : "—", "средно за отговор"),
        tile(s.fastest ? secs(s.fastest) : "—", "най-бърз верен"),
        tile(s.streak, "верни подред"),
        tile(s.firsts, `${times(s.firsts)} с най-бързия верен отговор`),
        tile(fmt(s.answers - s.timed), "без отговор"),
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Точки"),
      h(
        "div",
        { class: "stats" },
        tile(fmt(Math.round(s.points / Math.max(1, me.games))), "на мач"),
        tile(fmt(s.bestRound), "най-много в рунд"),
        tile(fmt(s.points), "общо"),
      ),
    ),
    h(
      "section",
      null,
      h("h2", null, "Жокери"),
      h(
        "div",
        { class: "stats duo" },
        tile(
          s.doubles[0],
          `${times(s.doubles[0])} „Двойно“`,
          s.doubles[0] ? `${pct(s.doubles[1], s.doubles[0])} от тях верни` : null,
        ),
        tile(s.halves, `${times(s.halves)} „50 на 50“`),
      ),
    ),
  );
}

/** A chart's width in its own units: a wide screen gets a wider drawing, not a bigger one. */
const chartW = () => Math.round(Math.min(innerWidth - 52, innerWidth >= 960 ? 620 : 580));

const MONTHS = [
  "януари",
  "февруари",
  "март",
  "април",
  "май",
  "юни",
  "юли",
  "август",
  "септември",
  "октомври",
  "ноември",
  "декември",
];

/** When something was: „днес, 14:32“, „вчера, 20:10“, „5 декември, 19:05“; without the hour, „5 декември“. */
function when(at: number, hour = true): string {
  const d = new Date(at);
  const day = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const ago = Math.round((day(new Date()) - day(d)) / DAY);
  const date = ago === 0 ? "днес" : ago === 1 ? "вчера" : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return hour ? `${date}, ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` : date;
}

/** A chart's points, picked by pointer or keyboard: a note over the point picked, a guide down from it, the
 * point ringed; with nothing picked, the last. `svg` is drawn in W units; `at(i)` gives a point's place in them, and
 * `say(i)` its two lines. */
function pickable(
  label: string,
  svg: string,
  W: number,
  n: number,
  at: (i: number) => [number, number],
  say: (i: number) => [string, string],
  bottom: number,
): HTMLElement {
  const tipWhen = h("small");
  const tipWhat = h("b");
  // the note rides over its point, and stays inside: at a share f of the width, moved back by f of its own
  const tip = h("p", { class: "chart-tip" }, tipWhen, tipWhat);
  const plot = h(
    "div",
    {
      class: "chart-plot",
      role: "slider",
      tabindex: 0,
      "aria-label": label,
      "aria-valuemin": 1,
      "aria-valuemax": n,
    },
    tip,
  );
  plot.insertAdjacentHTML("beforeend", svg);
  const out = plot.querySelector("svg") as SVGSVGElement;
  out.insertAdjacentHTML("beforeend", `<line class="guide" y2="${bottom}"/><circle r="6" class="pick"/>`);
  const guide = out.querySelector(".guide") as SVGLineElement;
  const ring = out.querySelector(".pick") as SVGCircleElement;
  const last = n - 1;
  let shown = -1;
  const show = (i: number) => {
    if (i === shown) return;
    shown = i;
    const [px, py] = at(i);
    for (const [el, k, v] of [
      [guide, "x1", px],
      [guide, "x2", px],
      [guide, "y1", py],
      [ring, "cx", px],
      [ring, "cy", py],
    ] as const)
      el.setAttribute(k, v.toFixed(1));
    const words = say(i);
    [tipWhen.textContent, tipWhat.textContent] = words;
    plot.setAttribute("aria-valuenow", String(i + 1));
    plot.setAttribute("aria-valuetext", words.join(", "));
    const f = px / W;
    tip.style.left = `${(f * 100).toFixed(2)}%`;
    tip.style.translate = `${(-f * 100).toFixed(2)}% 0`;
    plot.classList.toggle("picked", i !== last);
  };
  const pick = (ev: PointerEvent) => {
    const r = plot.getBoundingClientRect();
    const u = ((ev.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(at(i)[0] - u) < Math.abs(at(best)[0] - u)) best = i;
    show(best);
  };
  plot.addEventListener("pointermove", pick);
  plot.addEventListener("pointerdown", pick);
  plot.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        show(Math.max(0, shown - 1));
        break;
      case "ArrowRight":
      case "ArrowUp":
        show(Math.min(last, shown + 1));
        break;
      case "Home":
        show(0);
        break;
      case "End":
        show(last);
        break;
      default:
        return;
    }
    e.preventDefault();
  });
  // a mouse that leaves gives the last back; a finger that lifts leaves its point to be read
  plot.addEventListener("pointerleave", (ev) => ev.pointerType === "mouse" && show(last));
  show(last);
  return plot;
}

/** Experience after each game, as a line. The pointer (a finger, sliding) picks a game: its day, the experience after
 * it, and the place in Bulgaria it was worth; with nothing picked, the last. */
function expChart(log: Played[]): HTMLElement {
  const W = chartW();
  const H = 130;
  const rs = log.map((e) => e.exp);
  const lo = Math.max(0, Math.min(...rs) - 40);
  const hi = Math.max(...rs) + 40;
  const n = log.length;
  const x = (i: number) => 8 + (n > 1 ? i / (n - 1) : 0.5) * (W - 16);
  const y = (r: number) => 8 + (1 - (r - lo) / (hi - lo)) * (H - 16);
  const pts = rs.map((r, i) => `${x(i).toFixed(1)},${y(r).toFixed(1)}`).join(" ");
  const last = n - 1;
  const plot = pickable(
    "Опит след всеки мач",
    `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="8,${H} ${pts} ${x(last)},${H}" class="area"/><polyline points="${pts}" class="line"/></svg>`,
    W,
    n,
    (i) => [x(i), y((log[i] as Played).exp)],
    (i) => {
      const e = log[i] as Played;
      return [
        e.place ? when(e.at) : `${when(e.at, false)} · ден без мач`,
        e.rank ? `${fmt(e.exp)} опит · ${ordinal(e.rank)} в България` : `${fmt(e.exp)} опит`,
      ];
    },
    H,
  );
  const first = log[0] as Played;
  return h(
    "div",
    { class: "chart exp-chart" },
    plot,
    h(
      "p",
      { class: "chart-ax" },
      h("span", null, when(first.at, false)),
      h("span", null, n > 1 ? when((log[last] as Played).at, false) : ""),
    ),
  );
}

const STAGES = ["Рунд 1", "Рунд 2", "Рунд 3", "Финал"];

/** The last games, newest first: the place, when, how far along the path of the front page (20, 12, 6, 2) it went, and
 * what it did to the experience. */
function recentGames(log: Played[]): HTMLElement {
  const rows: HTMLElement[] = [];
  for (let i = log.length - 1; i >= 0 && rows.length < 8; i--) {
    const e = log[i] as Played;
    if (!e.place) continue;
    const move = e.d;
    const reached =
      e.place <= 2 ? 4 : e.place <= (rounds[1]?.keep ?? 6) ? 3 : e.place <= (rounds[0]?.keep ?? 12) ? 2 : 1;
    const won = e.place === 1;
    const stage = won ? "Победа" : (STAGES[reached - 1] as string);
    const day = when(e.at, false); // the hour only for today and yesterday
    rows.push(
      h(
        "li",
        { class: won ? "won" : "" },
        h(
          "span",
          { class: "g-place" },
          h("b", null, ordinal(e.place)),
          h("small", null, day === "днес" || day === "вчера" ? when(e.at) : day),
        ),
        h(
          "span",
          { class: "g-path", "aria-label": `стигна до: ${stage}` },
          h("small", null, stage),
          h(
            "span",
            { class: "g-bar" },
            STAGES.map((_, k) => h("i", { class: k < reached ? "on" : "" })),
          ),
        ),
        h(
          "span",
          { class: move < 0 ? "g-move down" : move ? "g-move" : "g-move same" },
          h("b", null, move ? signed(move) : "0"),
          h("small", null, "опит"),
        ),
      ),
    );
  }
  return h("ol", { class: "games" }, rows);
}

/** A row of a board: the place, the face, the name, the experience. */
const boardRow = (n: number, r: { name: string; face: number; exp: number; you: boolean }) =>
  h(
    "li",
    { class: r.you ? "you" : "" },
    h("span", { class: "n" }, n),
    r.you ? myFace(38) : faceN(r.face, r.name, 38),
    h("span", { class: "who" }, r.you ? [r.name, h("small", null, "ти")] : r.name),
    h("b", null, fmt(r.exp)),
  );

/** The boards as the server last gave them, drawn at once when opened again while it is asked anew. */
let board: Board | null = null;
let boardAsk = 0;

/** The boards: the country's and the friends'. Each answers where the player is and how far the next place is. Drawn
 * from what the server last said, if it has said, and again if it now says otherwise. */
function boards(which: "bg" | "friends" = "bg"): void {
  const tk = ++boardAsk;
  const screenNow = leaving;
  const shown = board !== null;
  if (board) drawBoards(which, board);
  else {
    const body = h("div", { class: "board-message" }, h("p", { role: "status" }, "Зареждаме класацията…"));
    page("boards", () => boards(which), h("header", { class: "page-head" }, h("h1", null, "Класация")), body);
  }
  const current = () => tk === boardAsk && screenNow === leaving && document.querySelector(`${PAGE}.boards`);
  arena.board().then(
    (b) => {
      if (!current()) return;
      const same = JSON.stringify(b) === JSON.stringify(board);
      board = b;
      if (!same) drawBoards(which, b);
    },
    (e: unknown) => {
      const el = current();
      if (!el || shown) return;
      el.querySelector(".board-message")?.replaceChildren(
        h("p", { role: "alert" }, e instanceof ArenaError ? e.message : "Нещо се обърка. Опитай пак."),
        h("button", { class: "ghost-btn", onclick: () => boards(which) }, "Опитай пак"),
      );
    },
  );
}

function drawBoards(which: "bg" | "friends", b: Board): void {
  // Equal experience shares a place, including the boundary between the podium and the list.
  let place = 0;
  const rows =
    which === "bg"
      ? b.top
      : b.friends.map((r, i) => {
          if (r.exp !== b.friends[i - 1]?.exp) place = i + 1;
          return { ...r, place };
        });
  const at = rows.findIndex((r) => r.you);
  const alone = which === "friends" && rows.length === 1 && at === 0;
  const podium =
    !rows.length || alone
      ? h(
          "div",
          { class: "board-message" },
          which === "bg"
            ? h("p", null, "Още няма класирани играчи. Изиграй един мач, за да влезеш в класацията.")
            : [
                h("p", null, "Тук ще видиш как се класираш сред приятелите си, които играят в Арената."),
                h("a", { href: "/friends" }, "Към Приятели"),
              ],
        )
      : h(
          "div",
          { class: "podium" },
          (rows.length === 2 ? [0, 1] : [1, 0, 2]).map((i) => {
            const r = rows[i];
            return r
              ? h(
                  "div",
                  { class: `pod pod-${r.place}${r.you ? " pod-you" : ""}` },
                  h(
                    "span",
                    { class: "pod-face" },
                    r.you ? myFace(r.place === 1 ? 78 : 58) : faceN(r.face, r.name, r.place === 1 ? 78 : 58),
                  ),
                  h("b", { title: r.name }, r.you ? "Ти" : r.name),
                  h("span", null, fmt(r.exp)),
                  h("i", { class: "pod-step" }, r.place),
                )
              : null;
          }),
        );
  const list = h(
    "ol",
    { class: "list" },
    rows.slice(3).map((r) => boardRow(r.place, r)),
  );
  // where the player is, when it is under the ten: two above, two under, and what the next places cost
  let around: HTMLElement | null = null;
  if (which === "bg" && at < 0 && b.me && b.around.length) {
    const mine = b.me.place;
    const up = b.up;
    around = h(
      "section",
      { class: "around" },
      h("h2", null, "Около теб"),
      h(
        "ol",
        { class: "list" },
        b.around.map((r: BoardRow) => boardRow(r.place, r)),
      ),
      h(
        "p",
        { class: "next-up" },
        // „Още 1 опит до…“ read as one more try: the number comes last, as what it takes
        up
          ? h(
              "span",
              null,
              `До ${ordinalPlace(b.upTo ?? mine - 1)} място ти ${up === 1 ? "трябва" : "трябват"} още `,
              h("b", null, fmt(up)),
              ".",
            )
          : null,
        b.win && b.win < mine ? h("span", null, `С победа можеш да стигнеш до ${ordinalPlace(b.win)} място.`) : null,
      ),
    );
  }
  // friends: who is above, and how far
  let ahead: HTMLElement | null = null;
  if (which === "friends" && at >= 0 && rows.length > 1) {
    const me1 = rows[at] as (typeof rows)[number];
    const above = rows[me1.place - 2];
    ahead = h(
      "p",
      { class: "next-up" },
      above
        ? h(
            "span",
            null,
            `За да изпревариш ${above.name}, ти ${above.exp - me1.exp + 1 === 1 ? "трябва" : "трябват"} още `,
            h("b", null, fmt(above.exp - me1.exp + 1)),
            ".",
          )
        : rows[1]?.place === 1
          ? h("span", null, "Делиш първото място.")
          : h("span", null, h("b", null, "Водиш сред приятелите си."), " Запази преднината си."),
    );
  }
  const el = page(
    "boards",
    () => boards(which),
    h(
      "header",
      { class: "page-head" },
      h("h1", null, "Класация"),
      h(
        "p",
        null,
        which === "bg"
          ? `по опит · ${b.players === 1 ? "1 играч" : `${fmt(b.players)} играчи`}`
          : alone || !rows.length
            ? "по опит сред приятели"
            : `по опит · ${friendsN(rows.length - (at >= 0 ? 1 : 0))}${at >= 0 ? " и ти" : ""}`,
      ),
    ),
    tabBar("boards", which, [
      ["bg", "България", () => boards("bg")],
      ["friends", "Приятели", () => boards("friends")],
    ]),
    h(
      "div",
      { class: "board-cols", role: "tabpanel", "aria-label": which === "bg" ? "България" : "Приятели" },
      h("div", { class: "board-top" }, podium, rows.length > 3 ? list : null, ahead),
      around,
    ),
  );
  // Keep the tabs in place when switching. Allow space for a second column only when there is one to show.
  el.classList.toggle("wide", !!b.me && b.around.length > 0 && !b.top.some((r) => r.you));
}

// ---------- the questions ----------

/** A question's clock, in seconds (the server's: the page counts it down). */
const seconds = 15;

/** How the list's rows are sized for this many: closer while many, bigger as they thin. */
const sizeFor = (n: number) => (n > 12 ? "s" : n > 6 ? "m" : "l");

// ---------- a game ----------

/** One question as the player played it, for the numbers after the game and on their page. */
interface Turn {
  round: number; // 0–2, or 3 for the final
  cat: string;
  right: boolean;
  at: number | null; // seconds, or null when the time ran out
  gain: number;
  place: number; // in the stand after it (rounds only)
  first: boolean; // the fastest right answer of everyone
  double: boolean;
  half: boolean;
  point?: boolean; // won the final's point
  q: string; // the question
  a: string; // its right answer
  mine: string | null; // the player's, or null when the time ran out
}

interface Game {
  id: string; // the server's match
  log: Turn[];
  streak: number; // the player's right answers in a row
  players: Player[];
  root: HTMLElement; // the match screen: its data-phase says which moment shows
  bar: HTMLElement; // the top line: leave, the round and its questions, the player's place
  stage: HTMLElement; // the queue, a round's card, or the question
  board: HTMLElement; // the standing: everyone in the round, the line, the points
  rows: Map<number, HTMLElement>;
  order: number[]; // the board's order as last drawn, by id
  chips: Map<number, HTMLElement>; // the faces above the question, which light as they answer
  duel: Player[]; // the two in the final, once it starts
  round: number;
  k: number; // the question within the round
  qi: number; // questions asked in all
  double: boolean; // the player's „Двойно“, not yet spent
  doubleOn: boolean;
  half: boolean; // the player's „50 на 50“, not yet spent
  done: boolean; // over for this page: left, or ended
  counted: Done | null; // what the server counted for the player, once their place was decided
  cut: { seat: number; place: number }[] | null; // who goes at the end of this round, as the server said
  duelSeats: [number, number] | null; // the final's two, as the server said
  asked: boolean; // a question has come: leaving costs from now on
  winner: number | null; // the final's winner, once the server says
}

const you = (g: Game) => g.players.find((p) => p.you) as Player;
const alive = (g: Game) => g.players.filter((p) => !p.out);
/** The standing in the round: points, then the less time taken (in whole milliseconds, as the server adds them), then
 * the seat, as the server orders it. */
const standing = (ps: Player[]) => [...ps].sort((a, b) => b.score - a.score || a.time - b.time || a.id - b.id);

/** The music and the colour follow the stakes: hotter each round, black and gold for the final. */
function mood(g: Game): void {
  heat(g.duel.length ? "final" : String(g.round + 1));
}

/** The moment on screen. On a phone one thing at a time (the question, then the standing); on a computer the
 * standing stays beside the question. */
type Phase = "queue" | "card" | "ask" | "rank" | "cut" | "final";
const phase = (g: Game, p: Phase) => {
  g.root.dataset.phase = p;
};

const restart = (el: Element, cls: string) => {
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
};

// ---------- the top line ----------

/** The round and its questions as marks, and the player's place: plain while above the line, red under it. */
function topBar(g: Game, place = true): void {
  const l = g.bar.querySelector(".mbar-l") as HTMLElement;
  const r = g.bar.querySelector(".mbar-r") as HTMLElement;
  const y = you(g);
  watching(y.out > 0);
  const title = h("b", null, g.duel.length ? "Финал" : `Рунд ${g.round + 1}`);
  // out: the live dot and „Гледаш“ where the question's marks were: the bar is there in every phase
  if (y.out)
    l.replaceChildren(
      title,
      h("span", { class: "mbar-watch" }, h("i", { class: "live-dot" }), h("span", null, "Гледаш")),
    );
  else if (g.duel.length) l.replaceChildren(title);
  else {
    const round = rounds[g.round] as (typeof rounds)[number];
    l.replaceChildren(
      title,
      h(
        "span",
        { class: "pips", role: "img", "aria-label": `въпрос ${g.k + 1} от ${round.q}` },
        Array.from({ length: round.q }, (_, i) => h("i", { class: i < g.k ? "done" : i === g.k ? "now" : "" })),
      ),
    );
  }
  if (!place) return;
  const ps = alive(g);
  r.className = "mbar-r";
  if (g.duel.length && !y.out) r.replaceChildren();
  else if (y.out) {
    r.classList.add("out");
    r.replaceChildren(
      h(
        "button",
        { class: "see-result", onclick: () => skipToResult(g) },
        h("b", null, ordinal(y.place)),
        h("small", null, "Резултат ›"),
      ),
    );
  } else if (!ps.some((p) => p.score > 0)) {
    r.replaceChildren(h("b", null, ps.length), h("small", null, "в игра"));
  } else {
    const i = standing(ps).indexOf(y);
    const under = i >= (rounds[g.round]?.keep ?? 2);
    r.classList.toggle("under", under);
    r.replaceChildren(h("b", null, ordinal(i + 1)), h("small", null, `от ${ps.length}`));
  }
}

// ---------- the standing ----------

function row(p: Player): HTMLElement {
  return h(
    "li",
    { class: p.you ? "row you" : "row", "data-id": p.id },
    h("span", { class: "r-n" }),
    pface(p),
    h("span", { class: "r-name" }, p.you ? "Ти" : p.name),
    h("span", { class: "r-gain" }),
    h("b", { class: "r-pts" }, p.score),
    h("span", { class: "r-move" }),
  );
}

/** Moves the rows to where they now are, smoothly: each is drawn where it was and slides to its new place, on an even
 *  curve (a curve that starts at full speed covers half the way in a tenth of a second, and reads as a jump), the ones
 *  going up passing over the ones going down. */
function flip(g: Game, change: () => void): void {
  if (reduced.matches) {
    change();
    return;
  }
  const els = [...g.board.querySelectorAll<HTMLElement>(".row, .cut-row")];
  const before = new Map(els.map((el) => [el, el.getBoundingClientRect().top]));
  change();
  for (const el of g.board.querySelectorAll<HTMLElement>(".row, .cut-row")) {
    const a = before.get(el);
    if (a === undefined) continue;
    const dy = a - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) continue;
    // over each other as they pass: the line over everyone, the player's own row over the others, the climbers over
    // the fallers
    el.style.zIndex = el.classList.contains("cut-row") ? "4" : el.classList.contains("you") ? "3" : dy > 0 ? "2" : "1";
    const slide = el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], {
      duration: 900 / pace,
      easing: "cubic-bezier(0.45, 0, 0.25, 1)",
    });
    slide.onfinish = () => el.style.removeProperty("z-index");
  }
}

/** The rows in this order, numbered, the line after the last who goes on, the ones under it marked. */
function drawBoard(g: Game, order: Player[], line = true): void {
  const keep = rounds[g.round]?.keep ?? 2;
  const list = g.board.querySelector(".rows") as HTMLElement;
  list.dataset.size = sizeFor(order.length);
  let cut = list.querySelector(".cut-row");
  order.forEach((p, i) => {
    const r = g.rows.get(p.id);
    if (!r) return;
    if (line && i === keep) {
      cut ??= h("li", { class: "cut-row", "aria-hidden": "true" }, h("span", null, "Под чертата"));
      list.appendChild(cut);
    }
    list.appendChild(r);
    (r.querySelector(".r-n") as HTMLElement).textContent = String(i + 1);
    (r.querySelector(".r-pts") as HTMLElement).textContent = String(p.score);
    r.classList.toggle("under", line && i >= keep);
  });
  if (!line || order.length <= keep) cut?.remove();
  g.order = order.map((p) => p.id);
}

/** The words over the list: where the player stands, said plainly. */
function boardHead(g: Game, kicker: string, title: Kid, cls = "", sub: Kid = ""): void {
  const head = g.board.querySelector(".board-h") as HTMLElement;
  head.className = `board-h ${cls}`;
  head.replaceChildren(h("small", null, kicker), h("b", null, title), h("span", null, sub));
}

/** The points on the rows count up from what they were. */
function countRows(g: Game, ps: Player[], ms: number): void {
  const t0 = performance.now();
  const step = () => {
    const k = reduced.matches ? 1 : Math.min(1, (performance.now() - t0) / (ms / pace));
    const e = 1 - (1 - k) ** 3;
    for (const p of ps) {
      const el = g.rows.get(p.id)?.querySelector(".r-pts");
      if (el) el.textContent = String(Math.round(p.score - p.gain * (1 - e)));
    }
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- a game ----------

/** Where leaving now puts the player: the last of those still in, a cut the server has made and the board not shown
 * yet counted (the player is not in it: their place is decided then, and leaving shows the result). */
const leavePlace = (g: Game) => alive(g).length - (g.cut?.length ?? 0);

/** The player leaves a match they are still in: the server counts it as the last place of those still in, and the
 * front page says so once. */
function quit(g: Game): void {
  const y = you(g);
  g.done = true;
  y.place = leavePlace(g);
  y.out = Math.min(g.round + 1, rounds.length + 1);
  // said at once, as the server will count it: the front page draws before its answer comes
  me.rating = leaveRating(g);
  const move = Math.round(me.rating) - me.exp;
  me.exp += move;
  me.note = `Напусна мача: ${ordinalPlace(y.place)} място, ${move ? `${signed(move)} опит` : "опитът е същият"}`;
  noteSaid = null;
  arena.leave(g.id).then(
    () => undefined,
    () => arena.leaveAsGone(g.id),
  );
}

/** A match from its first moment: the room, at once, while the server seats it. */
async function startGame(seated: string[] = []): Promise<void> {
  lost = null;
  // who waited then is not who waits when the player comes back
  waiting = [];
  me.note = null;
  noteSaid = null;
  const tk = ++leaving;
  const live = () => tk === leaving;
  unpage();
  for (const e of document.querySelectorAll(".slam")) e.remove();
  hush();
  heat("lobby");
  const bar = h(
    "header",
    { class: "mbar" },
    h(
      "button",
      { class: "leave", onclick: () => leave(), "aria-label": "Напусни" },
      h("i", { class: "x-i" }),
      h("span", { "aria-hidden": "true" }),
    ),
    h("span", { class: "mbar-l" }),
    h("span", { class: "mbar-r" }),
    soundButton(),
  );
  let asking = 0;
  let askedAt = 0;
  const leave = () => {
    const y = g.players.find((p) => p.you);
    // nothing asked yet (the room, the round's card, its 3-2-1): the server counts nothing either
    if (g.done || !g.rows.size || !y || !g.asked) {
      // still in the room: free, and the server is told so. (Left as the first question was on its way, the server
      // may have counted it: the front page asks again once it has, and says what it cost.)
      const id = g.id;
      const was = !g.done;
      g.done = true;
      lobby();
      // the front page's own moment: a match started again before the answer comes is left alone
      const tk = leaving;
      if (id && was)
        arena.leave(id).then(
          (r) => {
            if (!r.done) return;
            fetched = 0;
            void freshen(tk);
          },
          () => arena.leaveAsGone(id),
        );
      return;
    }
    // out already, or the place decided by the answer just shown: leaving shows what the match came to
    if (y.out || g.counted) return skipToResult(g);
    const b = bar.querySelector(".leave") as HTMLElement;
    if (!b.classList.contains("ask")) {
      sfx.tap();
      // the ask says what leaving comes to: the last place of those still in, and what that does to the experience
      const place = leavePlace(g);
      const move = Math.round(leaveRating(g)) - me.exp;
      const ask = `Напускаш ли? ${ordinalPlace(place)} място${move ? ` · ${signed(move)}` : ""}`;
      (b.querySelector("span") as HTMLElement).textContent = ask;
      b.setAttribute("aria-label", `Напусни. ${ask}`);
      b.classList.add("ask");
      askedAt = performance.now();
      clearTimeout(asking);
      asking = window.setTimeout(() => {
        b.classList.remove("ask");
        b.setAttribute("aria-label", "Напусни");
      }, 3000);
      return;
    }
    // a second tap that came with the first (a double tap, a key held) is not an answer to the ask
    if (performance.now() - askedAt < 450) return;
    quit(g);
    lobby();
  };
  const stage = h("main", { class: "mstage" });
  const board = h("aside", { class: "board" }, h("div", { class: "board-h" }), h("ol", { class: "rows" }));
  const root = screen("match", bar, stage, board, h("p", { class: "announcement", role: "status" }));
  const g: Game = {
    id: "",
    log: [],
    streak: 0,
    players: [],
    root,
    bar,
    stage,
    board,
    rows: new Map(),
    order: [],
    chips: new Map(),
    duel: [],
    round: 0,
    k: 0,
    qi: 0,
    double: true,
    doubleOn: false,
    half: true,
    done: false,
    counted: null,
    cut: null,
    duelSeats: null,
    asked: false,
    winner: null,
  };
  liveGame = g;
  inGameBack = () => {
    leave();
    // only asked: the game goes on, and Back may ask again
    if (live() && !g.done) want(1);
  };
  want(1);
  try {
    if (!(await queue(g, live, seated))) return;
    for (const p of g.players) g.rows.set(p.id, row(p));
    for (g.round = 0; g.round < rounds.length && live(); g.round++) {
      const round = rounds[g.round] as (typeof rounds)[number];
      await roundStart(g, live);
      for (g.k = 0; g.k < round.q && live(); g.k++) await ask(g, live);
      if (!live()) return;
      const wasIn = !you(g).out;
      await cut(g, live);
      if (!live()) return;
      // out: the board has said it; a moment for it to land, then the game goes on and the player watches
      if (wasIn && you(g).out) await wait(1400);
    }
    if (!live()) return;
    await finalStart(g, live);
    while (live() && g.winner === null) await ask(g, live);
    if (!live()) return;
    const a = g.players.find((p) => p.id === g.winner) as Player;
    const b = g.duel.find((p) => p !== a) as Player;
    a.place = 1;
    b.place = 2;
    b.out = rounds.length + 1;
    g.chips.get(a.id)?.classList.add("champ");
    g.chips.get(b.id)?.classList.add("lost");
    const foot = g.stage.querySelector(".foot");
    foot &&
      setFoot(
        foot,
        h(
          "div",
          { class: "verdict gold" },
          h("b", null, a.you ? "Ти печелиш!" : `${a.name} печели`),
          h("em", null, `${g.duel[0]?.pts ?? 0} : ${g.duel[1]?.pts ?? 0}`),
        ),
      );
    sfx.boom();
    await wait(2200);
    if (live()) result(g);
  } catch (e) {
    // the server could not be reached for a step, after trying again: the match is left as it stands, and the front
    // page says what went wrong (a match the server never heard the end of counts as left when the player comes back)
    if (!live()) return;
    g.done = true;
    lost = e instanceof ArenaError ? e.message || null : "Нещо се обърка. Опитай пак.";
    // left as it stands, so that it counts now and the front page can say what it cost (if the server can't be
    // reached, it counts the match as left when the player comes back, and says so then)
    if (g.id && !g.counted) await arena.leave(g.id).catch(() => undefined);
    if (live()) lobby();
  }
}

/** The queue: the room the server keeps, as it fills. People who join sit as they come; the server's players fill the
 * rest over the wait, so the room is full as it starts. Alone, „Почни веднага“ starts it at once. Nothing moves: a
 * place's dot gives way to its face, the count and its twenty marks fill. */
async function queue(g: Game, live: () => boolean, seated: string[] = []): Promise<boolean> {
  phase(g, "queue");
  music("room");
  const seat = () =>
    h(
      "li",
      { class: "guest empty" },
      h("i", { class: "hole" }),
      h("span", { class: "guest-n" }),
      h("span", { class: "guest-r" }),
    );
  const seats = Array.from({ length: SEATS }, seat);
  const marks = Array.from({ length: SEATS }, () => h("i"));
  const count = h("b", { class: "lobby-n" }, 0);
  const step = (n: Kid, what: string, cls = "") =>
    h("li", { class: `course-s ${cls}` }, h("b", null, n), h("small", null, what));
  let go = false;
  const now = h(
    "button",
    {
      class: "link-btn start-now",
      onclick: () => {
        if (go || !g.id || now.classList.contains("off")) return;
        go = true;
        now.setAttribute("disabled", "");
        arena.startNow(g.id).then(
          (r) => live() && take(r),
          // another person came in as it was tapped (or the line failed): the room goes on, and the button with it
          () => {
            go = false;
            now.toggleAttribute("disabled", now.classList.contains("off"));
          },
        );
      },
    },
    "Почни веднага",
  );
  now.classList.add("off");
  now.setAttribute("disabled", "");
  g.bar.querySelector(".mbar-l")?.replaceChildren(h("b", null, "Събираме играчи"));
  g.bar.querySelector(".mbar-r")?.replaceChildren();
  g.stage.replaceChildren(
    h(
      "div",
      { class: "lobby-head" },
      h("h1", { class: "lobby-count" }, count, h("span", null, `от ${SEATS}`)),
      h("div", { class: "lobby-marks", "aria-hidden": "true" }, marks),
      h("p", { class: "lobby-note" }),
    ),
    h("ol", { class: "guests" }, seats),
    h(
      "div",
      { class: "course" },
      h(
        "ol",
        { class: "course-steps" },
        step(SEATS, `${rounds[0]?.q} въпроса`),
        step(rounds[0]?.keep ?? 12, `${rounds[1]?.q} въпроса`),
        step(rounds[1]?.keep ?? 6, `${rounds[2]?.q} въпроса`),
        step(2, `финал до ${FINAL_TO}`, "gold"),
      ),
      h(
        "p",
        null,
        "След всеки рунд последните отпадат. Верният отговор носи 100 т. и до 100 т. за бързина. При равни точки предимство има играчът с по-кратко общо време за верните отговори.",
      ),
    ),
    now,
  );
  /** The places as the room has them: who sits in each, in the order they came; one who left gives theirs up. */
  const show = (i: number, p: Player | undefined) => {
    const s = seats[i] as HTMLElement;
    const hole = s.querySelector(".hole, .face") as HTMLElement;
    s.className = p ? (p.you ? "guest you" : "guest") : "guest empty";
    hole.replaceWith(p ? pface(p) : h("i", { class: "hole" }));
    (s.querySelector(".guest-n") as HTMLElement).textContent = p ? (p.you ? "Ти" : p.name) : "";
    (s.querySelector(".guest-r") as HTMLElement).textContent = p ? fmt(p.exp) : "";
    marks[i]?.classList.toggle("on", !!p);
  };
  let first = true;
  /** When the last of a room's arrivals shows: many at once (the room started at a tap) come in a quick run. */
  let shownBy = 0;
  let drawn: (Player | undefined)[] = [];
  const take = (r: Room) => {
    const by = new Map(r.seats.map((x) => [x.seat, x]));
    // gone: their places close up, the rest keep the order they came in (a seat that is someone else's now is new:
    // one who left as the room started gives theirs to one of the server's players)
    const kept = g.players.filter((p) => {
      const x = by.get(p.id);
      return x && (p.you || (x.name === p.name && x.face === p.face));
    });
    const had = new Set(kept.map((p) => p.id));
    const came = [...r.seats].filter((x) => !had.has(x.seat)).sort((a, b) => a.at - b.at);
    g.players = [...kept, ...came.map(player)];
    const target = [...g.players];
    // a sound for each who comes, not for the room as the player finds it; many at once come in a quick run
    const run = !first && came.length > 2;
    const quiet = first;
    let k = 0;
    for (let i = 0; i < SEATS; i++) {
      const p = target[i];
      if (p === drawn[i]) continue;
      if (run && p && i >= kept.length)
        setTimeout(() => {
          // (a later word from the room may have put another in this place since)
          if (!live() || drawn[i] !== p) return;
          show(i, p);
          count.textContent = String(Math.max(i + 1, Number(count.textContent)));
          sfx.join(i + 1);
        }, 90 * k++);
      else {
        show(i, p);
        if (p && !quiet && i >= kept.length) sfx.join(i + 1);
      }
    }
    drawn = target;
    shownBy = Math.max(shownBy, performance.now() + 90 * k);
    // while a run of arrivals shows, its own steps count them
    if (performance.now() >= shownBy) count.textContent = String(target.length);
    roomLevel(g.players.length / SEATS);
    first = false;
    now.classList.toggle("off", !r.alone);
    now.toggleAttribute("disabled", !r.alone || go);
  };
  const shown = seated.slice(0, SEATS - 1);
  const m = await arena.start(
    shown,
    shown.map((n) => otherFace(n)),
  );
  g.id = m.id;
  if (!live()) {
    // left while the server seated the room: free
    arena.leave(m.id).catch(() => arena.leaveAsGone(m.id));
    return false;
  }
  take(m);
  // the room, until the server starts it: everyone in it sees the same seats fill
  let r: Room = m;
  while (!r.started && live()) {
    await sleep(r.startsIn < 500 ? Math.max(50, r.startsIn) : 500);
    if (!live()) return false;
    r = await arena.room(g.id);
    if (!live()) return false;
    take(r);
  }
  if (!live()) return false;
  await sleep(Math.max(0, shownBy - performance.now()));
  if (!live()) return false;
  count.textContent = String(g.players.length);
  roomFull();
  g.stage.querySelector(".lobby-head")?.classList.add("full");
  g.bar.querySelector(".mbar-l")?.replaceChildren(h("b", null, "Започваме"));
  await wait(1200);
  return live();
}

/** A round begins: everyone from nought, the round's card where the question will be, 3, 2, 1. */
async function roundStart(g: Game, live: () => boolean): Promise<void> {
  music(null);
  const round = rounds[g.round] as (typeof rounds)[number];
  const ps = alive(g).sort((a, b) => g.order.indexOf(a.id) - g.order.indexOf(b.id));
  for (const p of ps) {
    p.score = 0;
    p.time = 0;
    p.gain = 0;
  }
  g.k = 0;
  const num = h("b", { class: "rcard-n" });
  // what was on the stage goes first, then the phase changes: changed under it, the waiting room's places sat for a
  // frame where a round's stage stands (on a computer 200 px to the left) before they faded
  const back = await fadeAway(g.stage);
  if (!live()) return back();
  phase(g, "card");
  mood(g);
  topBar(g);
  flip(g, () => drawBoard(g, ps, false));
  boardHead(g, `Рунд ${g.round + 1} от ${rounds.length}`, `Продължават ${round.keep}`, "", "Всички започват от нула");
  g.stage.replaceChildren(
    h(
      "div",
      { class: "rcard" },
      h("small", null, `Рунд ${g.round + 1} от ${rounds.length}`),
      h("strong", null, `${round.q} въпроса`),
      h("p", null, `${ps.length} влизат · продължават ${round.keep}`, round.keep === 2 ? " във финала" : ""),
      h("p", { class: "rcard-sub" }, g.round ? "Всички започват от нула." : "Всички започват от нула. Успех!"),
      num,
    ),
  );
  back();
  sting("round", g.round);
  await wait(1700);
  for (const c of ["3", "2", "1"]) {
    if (!live()) return;
    num.textContent = c;
    restart(num, "tick");
    sfx.count();
    await wait(650);
  }
}

/** The end of a round: the standing, the line; the ones under it go. */
async function cut(g: Game, live: () => boolean): Promise<void> {
  const round = rounds[g.round] as (typeof rounds)[number];
  const order = standing(alive(g));
  // who goes is the server's: in its order, with its places
  const places = new Map((g.cut ?? []).map((c) => [c.seat, c.place]));
  const going = order.filter((p) => places.has(p.id)).sort((a, b) => (places.get(a.id) ?? 0) - (places.get(b.id) ?? 0));
  const y = you(g);
  phase(g, "cut");
  boardHead(g, `Край на рунд ${g.round + 1}`, `Продължават ${round.keep}`, "", `Отпадат ${going.length}`);
  for (const p of going) g.rows.get(p.id)?.classList.add("going");
  riser(1.2 / pace);
  await wait(1500);
  if (!live()) return;
  for (const p of going) {
    p.out = g.round + 1;
    p.place = places.get(p.id) ?? 0;
  }
  // only now: till the ones going are out, leaving still counts them (leavePlace)
  g.cut = null;
  sfx.boom();
  setTimeout(() => live() && sfx.fall(), 120);
  const youOut = going.includes(y);
  if (youOut) {
    heat("out");
    boardHead(g, `Край на рунд ${g.round + 1}`, "Отпадна", "bad", `${ordinalPlace(y.place)} място от ${SEATS}`);
  } else if (!y.out)
    boardHead(
      g,
      `Край на рунд ${g.round + 1}`,
      round.keep === 2 ? "Във финала си!" : "Продължаваш!",
      "good",
      `${ordinal(order.indexOf(y) + 1)} в рунда`,
    );
  else boardHead(g, `Край на рунд ${g.round + 1}`, `Остават ${round.keep}`, "", `Отпаднаха ${going.length}`);
  // in one motion: the ones under the line fold away while the ones who stay grow into the room they leave. Each is
  // clipped to its own height as it folds and has faded by a third of the way, so the names and faces of the ones going
  // are never pressed over each other into one band (an even fold, never a fade and then a fold)
  const folds = going.map((p) => g.rows.get(p.id)).filter((r): r is HTMLElement => !!r);
  const line = g.board.querySelector(".cut-row");
  // each folds its gap away with it, so nothing is left to vanish at once when they go
  const list = g.board.querySelector(".rows") as HTMLElement;
  const gap = Number.parseFloat(getComputedStyle(list).rowGap) || 0;
  for (const el of [...folds, line].filter((e): e is HTMLElement => !!e)) {
    const hgt = `${el.getBoundingClientRect().height}px`;
    el.style.overflow = "clip";
    el.animate(
      [
        { opacity: 1, height: hgt, marginBottom: "0px" },
        { opacity: 0, offset: 0.35 },
        {
          opacity: 0,
          height: "0px",
          marginTop: "0px",
          marginBottom: `${-gap}px`,
          paddingTop: "0px",
          paddingBottom: "0px",
        },
      ],
      { duration: reduced.matches ? 0 : 600, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "forwards" },
    );
  }
  list.dataset.size = sizeFor(round.keep);
  await sleep(650);
  if (!live()) return;
  for (const p of going) {
    g.rows.get(p.id)?.remove();
    g.rows.delete(p.id);
  }
  line?.remove();
  flip(g, () => drawBoard(g, standing(alive(g)), false));
  topBar(g);
  await wait(1400);
}

async function finalStart(g: Game, live: () => boolean): Promise<void> {
  if (!live()) return;
  const two = g.duelSeats ?? alive(g).map((p) => p.id);
  const ps = g.players.filter((p) => two.includes(p.id));
  // the player on the left, so the score reads the same everywhere: theirs first
  g.duel = [...ps].sort((a, b) => Number(b.you) - Number(a.you));
  for (const p of g.duel) p.pts = 0;
  const back = await fadeAway(g.stage, g.board);
  if (!live()) return back();
  phase(g, "final");
  mood(g);
  topBar(g);
  g.stage.replaceChildren();
  back();
  sting("final");
  const [a, b] = g.duel as [Player, Player];
  const vs = a.you ? `Ти срещу ${b.name}` : `${a.name} срещу ${b.name}`;
  await slam("ФИНАЛ", vs, "gold");
}

/** What is on the screen leaves softly before the next thing comes (gone in one frame reads as a jump); the returned
 * function gives the places their look back once they hold the new things, which come in by their own fade. */
async function fadeAway(...els: HTMLElement[]): Promise<() => void> {
  if (reduced.matches) return () => {};
  const shown = els.filter((e) => e.childElementCount && e.offsetParent !== null);
  const fades = shown.map((e) =>
    e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 / pace, easing: "ease-in", fill: "forwards" }),
  );
  await Promise.all(fades.map((a) => a.finished.catch(() => undefined)));
  return () => {
    for (const a of fades) a.cancel();
  };
}

/** The one banner of a game: the final. */
async function slam(big: string, small: string, cls = "", ms = 1800): Promise<void> {
  const el = h(
    "div",
    { class: `slam ${cls}` },
    h("div", { class: "slam-bar" }, h("b", null, big), small ? h("span", null, small) : null),
  );
  document.body.appendChild(el);
  await wait(ms);
  el.classList.add("leave");
  await wait(320);
  el.remove();
}

/** The faces of everyone in the round, in the standing's order: dim until they answer. */
function crowd(g: Game, ps: Player[]): HTMLElement {
  g.chips.clear();
  const order = g.order.length ? [...ps].sort((a, b) => g.order.indexOf(a.id) - g.order.indexOf(b.id)) : ps;
  return h(
    "div",
    { class: "crowd", style: `--cols:${ps.length > 12 ? 10 : ps.length}` },
    order.map((p) => {
      const c = h("span", { class: p.you ? "crowd-f you" : "crowd-f" }, pface(p));
      g.chips.set(p.id, c);
      return c;
    }),
  );
}

/** The final's two, face to face, the score between them. */
/** Whose the final's point is: „Точка!“ for the player, the other's face and „Точка“ (a name does not fit a phone). */
const pointWord = (w: Player | undefined) =>
  !w
    ? h("b", null, "Няма точка")
    : w.you
      ? h("b", null, "Точка!")
      : h("b", { class: "with-face" }, pface(w, 34), h("span", null, "Точка"));

function duelHead(g: Game): HTMLElement {
  g.chips.clear();
  const side = (p: Player) => {
    const s = h(
      "div",
      { class: p.you ? "side you" : "side" },
      pface(p),
      h("b", null, p.you ? "Ти" : p.name),
      h(
        "span",
        { class: "dots" },
        Array.from({ length: FINAL_TO }, (_, i) => h("i", { class: i < p.pts ? "on" : "" })),
      ),
    );
    g.chips.set(p.id, s);
    return s;
  };
  const [a, b] = g.duel as [Player, Player];
  return h(
    "div",
    { class: "mduel" },
    side(a),
    // the score alone: the dots under each face count to the three („до 3“ under it was too much)
    h("div", { class: "mduel-mid" }, h("b", { class: "mduel-score" }, `${a.pts} : ${b.pts}`)),
    side(b),
  );
}

/** What is under the answers changes: the jokers fade where they stood while the verdict comes in
 * (gone in one frame, they read as a jump). */
function setFoot(foot: Element, el: HTMLElement): void {
  const old = [...foot.childNodes].filter((n) => !(n instanceof HTMLElement && n.classList.contains("f-out")));
  foot.replaceChildren(el);
  if (!old.length) return;
  const out = h("div", { class: "f-out", "aria-hidden": "true" }, ...old);
  foot.append(out);
  out.inert = true;
  setTimeout(() => out.remove(), 300);
}

/** One question, in three moments: the question, with the faces lighting as they answer and the time running out;
 * the answer, with how many chose each option and the player's verdict; then the standing, moving. */
async function ask(g: Game, live: () => boolean): Promise<void> {
  g.qi++;
  // the question, from the server, once every person in the match has come to it (the server waits a few seconds at
  // most for one who hasn't); its clock starts at the same moment for all of them
  let n: Next = await arena.next(g.id);
  for (let i = 0; n.wait && live(); i++) {
    // a few asks a second at most: a room of a school behind one address stays under its limits
    await sleep(Math.min(n.wait * 1.25 ** i, 400));
    if (live()) n = await arena.next(g.id);
  }
  if (!live()) return;
  const startAt = performance.now() + (n.startsIn ?? 0);
  // the match is over before its end here: the other finalist left (the player won), the last one still in went to
  // the result while the player watched, or the server closed it (left too long: a phone locked): the result says it
  if (n.over) return skipToResult(g);
  // a page that missed a whole question (a phone asleep): the match went on without it; watching, its result shows
  if (n.n !== g.qi) {
    if (you(g).out) return skipToResult(g);
    throw new ArenaError("behind", "Мачът продължи без теб.", 409);
  }
  g.asked = true;
  const final = n.final;
  const round = rounds[g.round];
  const q = n.q;
  const options = q.options;
  const tf = q.tf;
  const ps = alive(g);
  const y = you(g);
  const playing = !y.out;
  g.doubleOn = false;
  for (const p of ps) {
    p.answered = false;
    p.right = false;
    p.at = 99;
    p.gain = 0;
  }
  let answered = 0;
  const said = h("span", null, `0 от ${ps.length} отговориха`);
  const num = h("b", null, seconds);
  const answer = (p: Player) => {
    answered++;
    said.textContent = answeredOf(answered, ps.length);
    g.chips.get(p.id)?.classList.add("lit");
    g.rows.get(p.id)?.classList.add("lit");
  };
  // the question, its answers, the jokers
  let chosen: number | null = null;
  /** The player's answer on its way to the server: the reveal waits for it. */
  let sent: Promise<unknown> = Promise.resolve();
  // the clock starts when the question is there to read, not while the last one fades
  let started = Number.POSITIVE_INFINITY;
  const now = () => Math.max(0, ((performance.now() - started) / 1000) * pace);
  const foot = h("div", { class: "foot" });
  const jokers = h("div", { class: "jokers" });
  let halfNow = false;
  let halving = false;
  const opts = h(
    "div",
    { class: `${tf ? "opts tf" : "opts"}${playing ? "" : " seen"}` },
    options.map((o, i) =>
      h(
        "button",
        {
          class: "opt",
          "data-o": i,
          disabled: !playing,
          onclick: (e: Event) => {
            // past the clock the server takes no answer; while a half is on its way, the option may be one of its two
            if (chosen !== null || !playing || now() >= seconds || halving || performance.now() < started) return;
            chosen = i;
            y.at = now();
            y.answered = true;
            (e.currentTarget as HTMLElement).classList.add("mine");
            opts.classList.add("locked");
            answer(y);
            sfx.lock();
            for (const b of jokers.querySelectorAll("button")) b.setAttribute("disabled", "");
            sent = arena.answer(g.id, n.n, i, Math.round(y.at * 1000) / 1000, g.doubleOn).catch(() => undefined);
          },
        },
        // А to Г everywhere; a keyboard still answers with 1 to 4 as well as with the letters
        tf ? null : h("i", { class: "key" }, "АБВГ"[i]),
        h("span", { class: "opt-t" }, o),
        h("i", { class: "share", "aria-hidden": "true" }),
        h("span", { class: "tally" }),
      ),
    ),
  );
  if (playing) {
    const doubleOk = g.double && !final;
    const halfOk = g.half && !tf;
    const note = (ok: boolean, spent: boolean, why: string) => (spent ? "използван" : ok ? "1 на мач" : why);
    const jDouble = h(
      "button",
      {
        class: "joker",
        disabled: !doubleOk,
        onclick: () => {
          if (chosen !== null || !g.double || final || halfNow) return;
          g.double = false;
          g.doubleOn = true;
          jDouble.classList.add("on");
          jDouble.setAttribute("disabled", "");
          jHalf.setAttribute("disabled", ""); // one joker a question
          sfx.double();
        },
      },
      icon("double", 18),
      h("span", null, "Двойно"),
      h("small", null, note(doubleOk, !g.double, "не във финала")),
    );
    const jHalf = h(
      "button",
      {
        class: "joker",
        disabled: !halfOk,
        onclick: () => {
          if (chosen !== null || !g.half || g.doubleOn) return;
          g.half = false;
          halfNow = true;
          jHalf.classList.add("on");
          jHalf.setAttribute("disabled", "");
          jDouble.setAttribute("disabled", "");
          sfx.whoosh();
          // the two wrong ones are the server's to say: they go as soon as it has, and no answer is taken till then
          halving = true;
          arena.half(g.id, n.n).then(
            ({ gone }) => {
              halving = false;
              if (chosen !== null || !live()) return;
              for (const i of gone) {
                const b = opts.children[i] as HTMLElement | undefined;
                b?.classList.add("gone");
                b?.setAttribute("disabled", "");
              }
            },
            () => {
              halving = false;
            },
          );
        },
      },
      icon("half", 18),
      h("span", null, "50 на 50"),
      h("small", null, note(halfOk, !g.half, "не за „Вярно или не“")),
    );
    jokers.append(jDouble, jHalf);
  }
  // out: no word under the question: the top bar says „Гледаш“, in the rounds and the final alike
  foot.append(jokers);
  const which = round && g.k + 1 === round.q ? "Последен въпрос" : `Въпрос ${g.k + 1} от ${round?.q ?? 0}`;
  const time = h("div", { class: "timebar", style: `--s:${seconds / pace}s` }, h("i"));
  // what was on the screen goes first, then the phase changes and the question comes in the same step: changed before,
  // the last question showed again for a moment on a phone, where the standing had stood over it
  const back = await fadeAway(g.stage, ...(wide.matches ? [] : [g.board]));
  if (!live()) return back();
  // with others, the question shows on every page at the moment its clock starts: the same time to read for all
  if (n.startsIn) await sleep(startAt - performance.now());
  if (!live()) return back();
  phase(g, final ? "final" : "ask");
  topBar(g, false);
  g.stage.replaceChildren(
    final ? duelHead(g) : crowd(g, ps),
    h("div", { class: "meter" }, said, num),
    time,
    h(
      "div",
      { class: "q" },
      h("p", { class: "q-cat" }, h("span", null, q.cat), round && !final ? h("small", null, which) : null),
      h("h1", { class: "q-text", tabindex: -1 }, q.text),
    ),
    opts,
    foot,
  );
  back();
  g.stage.querySelector<HTMLElement>(".q-text")?.focus({ preventScroll: true });
  // the clock runs from the moment the server set for everyone: a page that came late finds it running already
  // (alone, from when the question shows, as it always was)
  started = n.startsIn ? startAt : Math.max(startAt, performance.now());
  // the bar drains with the number: from the same moment, running already for a page that came late
  (time.firstElementChild as HTMLElement).style.animationDelay = `${(started - performance.now()) / 1000 / pace}s`;
  // a round's first question: its start signal, as it shows
  if (g.k === 0 && !final) sfx.start();
  g.board.classList.add("asking");
  for (const r of g.rows.values()) r.classList.remove("lit", "ok", "no");
  // on a computer the standing stays beside the question: its first line says which question this is, not what was
  if (round && !final) {
    const k = g.board.querySelector(".board-h small");
    if (k) k.textContent = `${which} · продължават ${round.keep}`;
  }
  // the others: each answers when the server says, nothing more said until the answer
  const bySeat = new Map(g.players.map((p) => [p.id, p]));
  const plans = n.plans.flatMap((pl) => {
    const p = bySeat.get(pl.seat);
    // one that lets the clock run out never answers: the question waits for the clock, as for a person
    return p && !p.you && !p.out ? [{ p, at: pl.at ?? Number.POSITIVE_INFINITY }] : [];
  });
  // the other people: their answers light as the server hears them (never what they chose)
  let people = ps.filter((p) => !p.you && p.person);
  let heard = 0;
  let hearing = false;
  /** The clock has stopped: an answer heard late says nothing now. */
  let over = false;
  const hear = () => {
    hearing = true;
    heard = performance.now();
    arena.answered(g.id).then(
      ({ seats, gone }) => {
        hearing = false;
        if (!live() || over) return;
        const by = new Set(seats);
        // one who left answers nothing more: the question doesn't wait for them
        if (gone?.length) people = people.filter((p) => !gone.includes(p.id));
        for (const p of people)
          if (!p.answered && by.has(p.id)) {
            p.answered = true;
            answer(p);
            sfx.pip();
          }
      },
      () => {
        hearing = false;
      },
    );
  };
  let ticked = seconds - 3;
  while (live()) {
    const t = now();
    num.textContent = String(Math.max(0, Math.ceil(seconds - t)));
    for (const pl of plans)
      if (!pl.p.answered && t >= pl.at) {
        pl.p.answered = true;
        answer(pl.p);
        sfx.pip();
      }
    if (people.some((p) => !p.answered) && !hearing && performance.now() - heard > 500 && t > 0) hear();
    if (t >= ticked && t < seconds) {
      if (playing && chosen === null) sfx.tick(); // the clock is heard only by one still to answer
      ticked++;
      num.parentElement?.classList.add("hurry");
    }
    if (
      t >= seconds ||
      ((chosen !== null || !playing) && plans.every((pl) => pl.p.answered) && people.every((p) => p.answered))
    )
      break;
    await sleep(40);
  }
  if (!live()) return;
  over = true;
  // a beat of silence
  time.classList.add("stop");
  num.parentElement?.classList.remove("hurry");
  num.textContent = "";
  opts.classList.add("locked");
  for (const b of Array.from(opts.children) as HTMLElement[]) b.setAttribute("disabled", "");
  for (const b of jokers.querySelectorAll<HTMLElement>(".joker")) b.setAttribute("disabled", "");
  said.textContent = playing && chosen === null ? "Времето изтече" : "Отговорът е…";
  riser(0.7 / pace);
  // the answer: the server's, once its clock is over for everyone; the beat of silence waits for it too
  const [r] = await Promise.all([
    sent.then(() =>
      arena.reveal(g.id, n.n).catch((e: unknown) => {
        // watching, and the match played out or gone on without this page: its result, not an error
        if (you(g).out && e instanceof ArenaError && (e.code === "not_now" || e.code === "behind")) return null;
        throw e;
      }),
    ),
    wait(850),
  ]);
  if (!live()) return;
  if (!r) return skipToResult(g);
  takeReveal(g, r);
  const right = options[r.right] ?? "";
  const announcement = g.root.querySelector(".announcement");
  if (announcement) {
    const verdict = !playing ? "" : chosen === null ? "Без отговор. " : chosen === r.right ? "Позна! " : "Не позна. ";
    announcement.textContent = `${verdict}Верният отговор е ${right}.`;
  }
  const picks = new Map(r.picks.map((x) => [x.seat, x]));
  for (const p of ps) {
    const x = picks.get(p.id);
    p.right = !!x?.right;
    p.at = x?.at ?? 99;
    p.gain = x?.gain ?? 0;
  }
  const turn: Turn | null = playing
    ? {
        round: final ? rounds.length : g.round,
        cat: q.cat,
        right: y.right,
        at: chosen === null ? null : y.at,
        gain: 0,
        place: 0,
        first: r.first,
        double: g.doubleOn,
        half: halfNow,
        q: q.text,
        a: right,
        mine: chosen === null ? null : (options[chosen] ?? null),
      }
    : null;
  if (turn) g.log.push(turn);
  // the answer: the right one lights, and each shows how many chose it
  const ok = ps.filter((p) => p.right).length;
  said.textContent = ok === 1 ? `1 от ${ps.length} позна` : `${ok} от ${ps.length} познаха`;
  opts.classList.add("reveal");
  for (const b of Array.from(opts.children) as HTMLElement[]) {
    const i = Number(b.dataset.o);
    const count = r.picks.filter((x) => x.pick === i).length;
    if (i === r.right) b.classList.add("right");
    else if (b.classList.contains("mine")) b.classList.add("wrong");
    (b.querySelector(".share") as HTMLElement).style.setProperty("--w", String(count / ps.length));
    const tally = b.querySelector(".tally") as HTMLElement;
    tally.replaceChildren(chosen === i ? pface(y, 22) : "", h("b", null, count));
  }
  for (const p of ps) {
    g.chips.get(p.id)?.classList.add(p.right ? "ok" : "no");
    g.rows.get(p.id)?.classList.add(p.right ? "ok" : "no");
  }
  const was = g.streak;
  if (playing) {
    // in the final the point says it, a moment later: one sound for one outcome, not a wrong and then a lost point
    if (!final) (y.right ? sfx.right : sfx.wrong)();
    g.streak = y.right ? g.streak + 1 : 0;
  } else sfx.whoosh(); // watching: the answer shows, nobody's chime
  if (final) {
    const w = await point(g, ps, foot, live, r);
    if (turn) turn.point = w === y;
    return;
  }
  // the points: the server's, added as it adds them
  for (const p of ps) {
    p.score += p.gain;
    if (p.right) p.time += Math.round(p.at * 1000); // ties go to the quicker right answers: a quick wrong guess buys nothing
  }
  if (turn) turn.gain = y.gain;
  // the player's verdict
  if (playing) {
    const fastest = r.first;
    const notes = y.right
      ? [
          `за ${secs(y.at)}`,
          fastest ? "най-бързо" : "",
          g.doubleOn ? "двойно" : "",
          g.streak >= 2 ? `серия ${g.streak}` : "",
        ]
      : [
          was >= 2 ? `край на серията от ${was}` : "",
          ok === 0 ? "никой не позна" : ok === 1 ? `само 1 от ${ps.length} позна` : `${ok} от ${ps.length} познаха`,
        ];
    setFoot(
      foot,
      h(
        "div",
        { class: y.right ? "verdict good" : chosen === null ? "verdict late" : "verdict bad" },
        h("b", null, y.right ? "Позна" : chosen === null ? "Без отговор" : "Не позна"),
        h("em", null, y.right ? `+${y.gain}` : "0"),
        h("small", null, notes.filter(Boolean).join(" · ")),
      ),
    );
  } else
    setFoot(
      foot,
      h(
        "div",
        { class: "verdict watch" },
        h("b", null, ok === 1 ? "1 позна" : `${ok} познаха`),
        h("em", null, `от ${ps.length}`),
        h("small", null, `Продължават ${round?.keep}`),
      ),
    );
  await wait(1900);
  if (!live()) return;
  // (one who left as it was asked is not on the standing any more)
  await rank(
    g,
    live,
    ps.filter((p) => !p.out),
    turn,
  );
}

/** What a reveal says beyond the question: the cut to come, the final's two, its winner, and what the server counted
 * for the player once their place was decided. */
function takeReveal(g: Game, r: Reveal): void {
  // the people who left: out, at the places the server gave them, so that every page counts the same ones in
  for (const l of r.left ?? []) {
    const p = g.players.find((x) => x.id === l.seat);
    if (!p || p.you || p.out) continue;
    p.out = Math.min(g.round + 1, rounds.length + 1);
    p.place = l.place;
    g.rows.get(p.id)?.remove();
    g.rows.delete(p.id);
  }
  if (r.cut) g.cut = r.cut;
  if (r.duel) g.duelSeats = r.duel;
  if (r.winner !== null && r.winner !== undefined) g.winner = r.winner;
  if (r.done) counted(g, r.done);
}

/** The player's place decided, as the server counted it: their опит and their place in Bulgaria now. */
function counted(g: Game, d: Done): void {
  if (g.counted) return;
  g.counted = d;
  me.exp = d.exp;
  me.rating = d.rating;
  me.place = d.rank;
}

/** After a question in a round: the standing, the points counting up, the rows moving to their places. */
async function rank(g: Game, live: () => boolean, ps: Player[], turn: Turn | null): Promise<void> {
  const round = rounds[g.round] as (typeof rounds)[number];
  const y = you(g);
  const keep = round.keep;
  const before = g.order.indexOf(y.id);
  const order = standing(ps);
  const at = order.indexOf(y);
  if (turn) turn.place = at + 1;
  // what is ahead, not which question this was: „Въпрос 3 от 4“ here read as two more to come
  const left = round.q - g.k - 1;
  const kicker = `${left === 0 ? "Край на рунда" : left === 1 ? "Следва последният въпрос" : `Още ${left} въпроса`} · продължават ${keep}`;
  if (y.out) boardHead(g, kicker, "Гледаш", "", `${ps.length} в игра`);
  else if (at < keep) {
    const gap = y.score - (order[keep]?.score ?? 0);
    boardHead(
      g,
      kicker,
      "Над чертата",
      "good",
      gap > 0 ? `${gap} т. пред първия под нея` : "равни точки, но отговаряш по-бързо",
    );
  } else {
    const need = (order[keep - 1] as Player).score - y.score + 1;
    // what one more question can still bring: 200 at most, twice that with „Двойно“ still in hand
    const can = left * 200 + (left > 0 && g.double ? 200 : 0);
    boardHead(
      g,
      kicker,
      "Под чертата",
      "bad",
      left === 0
        ? "отпадаш"
        : need > can
          ? "вече не можеш да наваксаш"
          : need === 1
            ? "равни точки, но отговаряш по-бавно"
            : `трябват ти ${need} т.`,
    );
  }
  for (const p of ps) {
    const r = g.rows.get(p.id);
    if (!r) continue;
    (r.querySelector(".r-gain") as HTMLElement).textContent = p.gain ? `+${p.gain}` : "";
    (r.querySelector(".r-move") as HTMLElement).textContent = "";
    r.classList.remove("moved", "lit", "ok", "no");
    r.classList.toggle("gained", p.gain > 0);
  }
  g.board.classList.remove("asking");
  phase(g, "rank");
  await wait(380);
  if (!live()) return;
  countRows(g, ps, 520);
  await wait(560);
  if (!live()) return;
  flip(g, () => drawBoard(g, order));
  sfx.whoosh();
  topBar(g);
  // the player's move, once there was a place to move from
  const mine = g.rows.get(y.id);
  if (mine && !y.out && g.k > 0 && before >= 0 && before !== at) {
    (mine.querySelector(".r-move") as HTMLElement).textContent = before > at ? `↑${before - at}` : `↓${at - before}`;
    mine.classList.toggle("down", before < at);
    restart(mine, "moved");
  }
  await wait(g.k + 1 === round.q ? 1500 : 2100);
  for (const r of g.rows.values()) r.classList.remove("gained");
}

/** A question of the final: the point to the faster right answer, or to nobody. */
async function point(
  g: Game,
  ps: Player[],
  foot: HTMLElement,
  live: () => boolean,
  r: Reveal,
): Promise<Player | undefined> {
  const y = you(g);
  // the point is the server's: to the faster right answer, or to nobody
  const w = r.point === null ? undefined : ps.find((p) => p.id === r.point);
  await wait(350);
  if (!live()) return undefined;
  if (r.pts && r.duel)
    r.duel.forEach((seat, i) => {
      const p = g.players.find((x) => x.id === seat);
      if (p) p.pts = r.pts?.[i] ?? p.pts;
    });
  else if (w) w.pts++;
  pointSound(w, y);
  for (const p of g.duel)
    g.chips
      .get(p.id)
      ?.querySelectorAll(".dots i")
      .forEach((e, i) => {
        e.classList.toggle("on", i < p.pts);
      });
  const score = g.stage.querySelector(".mduel-score");
  if (score) {
    score.textContent = `${g.duel[0]?.pts ?? 0} : ${g.duel[1]?.pts ?? 0}`;
    restart(score, "bump");
  }
  const other = g.duel.find((p) => p !== w);
  const times = !w
    ? "никой не позна"
    : other?.right
      ? `${w.you ? "Ти" : w.name} ${secs(w.at)} · ${other.you ? "ти" : other.name} ${secs(other.at)}`
      : `${w.you ? "" : `${w.name} позна `}за ${secs(w.at)} · ${other?.you ? "ти сгреши" : `${other?.name} сгреши`}`;
  setFoot(
    foot,
    h(
      "div",
      { class: !w ? "verdict watch" : w.you || y.out ? "verdict good" : "verdict bad" },
      pointWord(w),
      h("em", null, `${g.duel[0]?.pts ?? 0} : ${g.duel[1]?.pts ?? 0}`),
      h("small", null, times),
    ),
  );
  await wait(2100);
  return w;
}

/** A final's point, heard: the player's own, the other's, nobody's; one who watches hears that a point fell, whose
 * it is the board says. */
function pointSound(w: Player | undefined, y: Player): void {
  if (!w) sfx.whoosh();
  else if (y.out) sfx.mark();
  else (w.you ? sfx.level : sfx.wrong)();
}

/** Out and done watching: the rest of the game played out at once, from where it is, and the result. */
function skipToResult(g: Game): void {
  const tk = ++leaving;
  hush();
  sfx.go();
  // the server plays the rest out at once and says everyone's place; the result shows as soon as it has
  arena.finish(g.id).then(
    (f) => {
      if (tk !== leaving) return;
      counted(g, f.done);
      const places = new Map((f.places ?? []).map((x) => [x.seat, x.place]));
      for (const p of g.players) p.place = places.get(p.id) ?? p.place;
      // the player's own place is what the server counted (closed as left while asleep: no places of the others)
      const y = you(g);
      if (!y.place && f.done) y.place = f.done.place;
      result(g);
    },
    () => tk === leaving && result(g),
  );
}

// ---------- the end ----------

function result(g: Game): void {
  for (const e of document.querySelectorAll(".slam")) e.remove();
  const y = you(g);
  const place = y.place;
  const won = place === 1;
  g.done = true;
  // what the server counted: the опит and the place in Bulgaria, before and after; and the player's page anew
  const r: Done = g.counted ?? {
    place,
    move: 0,
    from: me.exp,
    exp: me.exp,
    rating: me.rating,
    rank: me.place,
    rankFrom: me.place,
  };
  refresh().catch(() => undefined);
  const winner = g.players.find((p) => p.place === 1);
  const inFinal = g.duel.includes(y);
  const other = g.duel.find((p) => p !== y);
  heat(won ? "win" : "out");
  sting(won ? "win" : "out");
  // after the call has rung out, the arena's own music again, softly
  music("home", 3.2);
  screen(
    won ? "end win" : "end out",
    won ? h("div", { class: "rays", "aria-hidden": "true" }) : null,
    won && !reduced.matches ? celebrate() : null,
    h(
      "main",
      { class: "end-cols" },
      h(
        "section",
        { class: "end-main" },
        h("p", { class: "end-kicker" }, won ? "Спечели финала" : inFinal ? "Загуби финала" : `Отпадна в рунд ${y.out}`),
        won ? h("div", { class: "champ-face" }, myFace(112)) : null,
        h(
          "h1",
          { class: won ? "end-win" : "end-place" },
          won ? "ПОБЕДА" : ordinalPlace(place),
          won ? null : h("small", null, `място от ${SEATS}`),
        ),
        h(
          "p",
          { class: "end-line" },
          inFinal && other
            ? [h("b", null, `${y.pts} : ${other.pts}`), " срещу ", who(other)]
            : [
                place < SEATS ? h("b", null, `Изпревари ${players(SEATS - place)}`) : null,
                won || !winner ? null : [place < SEATS ? " · " : "", who(winner), " спечели"],
              ],
        ),
        gains(r),
        h(
          "div",
          { class: "end-actions" },
          h(
            "button",
            {
              class: "play-btn small",
              onclick: () => {
                wake();
                sfx.go();
                startGame();
              },
            },
            "ИГРАЙ ПАК",
          ),
          h("button", { class: "ghost-btn", onclick: lobby }, "Към началото"),
        ),
      ),
      matchStats(g),
    ),
  );
  countUp();
  // the keyboard starts where the next step is: „Играй пак“
  document.querySelector<HTMLElement>(".end-actions .play-btn, .end .play-btn")?.focus({ preventScroll: true });
}

function who(p: Player): HTMLElement {
  return h("span", { class: "who" }, pface(p, 28), h("b", null, p.you ? "ти" : p.name));
}

const places = (n: number) => (n === 1 ? "1 място" : `${n} места`);

/** What a match brought: the experience, counting from where it was, and the place in the country it moves to. */
function gains(r: Done): HTMLElement {
  const was = r.rankFrom;
  const now = r.rank;
  return h(
    "div",
    { class: "gains" },
    h(
      "div",
      { class: "gain" },
      h("small", null, "Опит"),
      h("b", { "data-to": r.exp, "data-from": r.from }, fmt(r.from)),
      h(
        "span",
        { class: r.move > 0 ? "move up" : r.move < 0 ? "move down" : "move" },
        r.move ? signed(r.move) : "без промяна",
      ),
    ),
    h(
      "button",
      {
        class: "gain",
        onclick: () => {
          sfx.tap();
          boards();
        },
      },
      h("small", null, "В България"),
      h("b", null, placeOf(now)),
      h(
        "span",
        { class: was && now && now < was ? "move up" : was && now && now > was ? "move down" : "move" },
        // a first match has no place to move from: its place is new, and says so by standing alone
        !was || !now ? "" : now < was ? `↑ ${places(was - now)}` : now > was ? `↓ ${places(now - was)}` : "без промяна",
      ),
    ),
  );
}

function countUp(): void {
  const el = document.querySelector<HTMLElement>(".gain b[data-to]");
  if (!el) return;
  const from = Number(el.dataset.from);
  const to = Number(el.dataset.to);
  if (reduced.matches) {
    el.textContent = fmt(to);
    return;
  }
  const t0 = performance.now() + 500 / pace;
  const step = (t: number) => {
    const k = Math.max(0, Math.min(1, ((t - t0) * pace) / 1200));
    el.textContent = fmt(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
    else if (to !== from) sfx.points();
  };
  requestAnimationFrame(step);
}

/** What falls when the player wins: confetti in the game's colours. */
function celebrate(): HTMLElement {
  const c = h("div", { class: "confetti", "aria-hidden": "true" });
  const palette = ["#0c0c0f", "#fff", "#2340e6", "#d1177e", "#ff4a1c"];
  for (let i = 0; i < 60; i++)
    c.appendChild(
      h("i", {
        style: `left:${rand(0, 100)}%;--c:${pick(palette)};animation-delay:${rand(0, 0.8)}s;animation-duration:${rand(2.4, 4)}s`,
      }),
    );
  return c;
}

/** The game in numbers: four of them, the place after every question, and the questions with their right answers. */
function matchStats(g: Game): HTMLElement | null {
  const all = g.log;
  const log = all;
  if (!log.length) return null;
  const right = log.filter((t) => t.right).length;
  const timed = log.filter((t) => t.at !== null);
  const fast = log.filter((t) => t.right && t.at !== null).map((t) => t.at as number);
  const avg = timed.length ? timed.reduce((a, t) => a + (t.at as number), 0) / timed.length : 0;
  return h(
    "section",
    { class: "match-stats" },
    h("h2", null, "Твоят мач"),
    h(
      "div",
      { class: "stats four" },
      tile(`${right}/${log.length}`, "верни", pct(right, log.length)),
      tile(timed.length ? secs(avg) : "—", "средно за отговор"),
      tile(fast.length ? secs(Math.min(...fast)) : "—", "най-бърз верен"),
      tile(fmt(log.reduce((a, t) => a + t.gain, 0)), "точки"),
    ),
    placeChart(log),
    h("h2", null, "Въпросите"),
    h(
      "ol",
      { class: "turns" },
      all.map((t, i) =>
        h(
          "li",
          { class: t.right ? "ok" : "no" },
          h("span", { class: "t-n" }, i + 1),
          h(
            "div",
            { class: "t-body" },
            h(
              "small",
              { class: "t-cat" },
              t.round === rounds.length ? "Финал" : `Рунд ${t.round + 1}`,
              ` · ${t.cat}`,
              t.double ? h("em", null, "×2") : null,
              t.half ? h("em", null, "50/50") : null,
            ),
            h("p", { class: "t-q" }, t.q),
            h(
              "p",
              { class: "t-a" },
              t.right
                ? h("b", { class: "t-right" }, t.a)
                : [
                    t.mine === null ? h("span", { class: "t-none" }, "без отговор") : h("s", null, t.mine),
                    h("b", { class: "t-right" }, t.a),
                  ],
            ),
          ),
          h(
            "div",
            { class: "t-side" },
            h(
              "b",
              { class: "t-gain" },
              t.round === rounds.length ? (t.point ? "точка" : "—") : t.gain ? `+${t.gain}` : "0",
            ),
            h("small", { class: "t-at" }, t.at === null ? "—" : secs(t.at)),
          ),
        ),
      ),
    ),
  );
}

/** The place after each question of the rounds, with each round's line: above it went on. */
function placeChart(log: Turn[]): HTMLElement | null {
  const ts = log.filter((t) => t.round < rounds.length && t.place > 0);
  if (ts.length < 2) return null;
  const W = chartW();
  const H = 164;
  const x = (i: number) => 28 + (i / (ts.length - 1)) * (W - 36);
  const y = (p: number) => 8 + ((p - 1) / (SEATS - 1)) * (H - 48);
  let lines = "";
  for (let r = 0; r < rounds.length; r++) {
    const idx = ts.map((t, i) => (t.round === r ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    const x0 = idx[0] === 0 ? 20 : (x((idx[0] as number) - 1) + x(idx[0] as number)) / 2;
    const last = idx.at(-1) as number;
    const x1 = last === ts.length - 1 ? W : (x(last) + x(last + 1)) / 2;
    const keep = rounds[r]?.keep ?? 2;
    lines += `<rect x="${x0}" y="${y(keep + 0.5)}" width="${x1 - x0}" height="${y(SEATS) + 6 - y(keep + 0.5)}" class="under"/>`;
    lines += `<line x1="${x0}" x2="${x1}" y1="${y(keep + 0.5)}" y2="${y(keep + 0.5)}" class="cut"/>`;
    // under each round its name, and in the line's red what the line is: under the drawing, where nothing covers it
    lines += `<text x="${x0 + 4}" y="${H - 17}">Рунд ${r + 1}</text><text x="${x0 + 4}" y="${H - 3}" class="cut-t">продължават ${keep}</text>`;
  }
  const pts = ts.map((t, i) => `${x(i).toFixed(1)},${y(t.place).toFixed(1)}`).join(" ");
  const dots = ts
    .map((t, i) => `<circle cx="${x(i)}" cy="${y(t.place)}" r="4.5" class="${t.right ? "ok" : "no"}"/>`)
    .join("");
  // which question of its round each was, counted from one
  const nth = ts.map((t, i) => ts.slice(0, i + 1).filter((u) => u.round === t.round).length);
  const plot = pickable(
    "Мястото ти след всеки въпрос",
    `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><text x="0" y="${y(1) + 4}" class="ax">1</text><text x="0" y="${y(SEATS) + 4}" class="ax">${SEATS}</text>${lines}<polyline points="${pts}" class="line"/>${dots}</svg>`,
    W,
    ts.length,
    (i) => [x(i), y((ts[i] as Turn).place)],
    (i) => {
      const t = ts[i] as Turn;
      const verdict = t.right ? `Позна +${t.gain}` : t.at === null ? "Без отговор" : "Не позна";
      return [`Рунд ${t.round + 1}, въпрос ${nth[i]} · ${t.cat}`, `${verdict} · ${ordinalPlace(t.place)} място`];
    },
    y(SEATS) + 6,
  );
  return h("div", { class: "chart places" }, h("small", null, "Мястото ти след всеки въпрос"), plot);
}

// an error the page didn't catch goes to the server, as the game's pages' do
reportErrors();
// the stage's lights, behind every screen
document.body.prepend(h("div", { class: "lights", "aria-hidden": "true" }, h("i"), h("i"), h("i")));
// the first touch anywhere starts the sound (browsers allow it only after one), and with it the arena's music
addEventListener("pointerdown", () => wake(), { capture: true });
addEventListener("keydown", () => wake(), { capture: true });
// (iOS lets sound start only at a touch's end)
addEventListener("touchend", () => wake(), { capture: true });
// the front page is drawn once the server has said who the player is (signed out: sent to sign in, and back): a
// moment of the lights alone, rather than a front page without a name that changes under the eye
void refresh(true)
  .catch((e: unknown) => {
    trouble = e instanceof ArenaError ? e.message : "Нещо се обърка. Опитай пак.";
  })
  .then(lobby);
// a tab left open for days: the numbers are asked again when it is looked at, on the front page
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && app.querySelector(".lobby")) void freshen(leaving, true);
});
// the audio opens while nothing else happens, so the first tap does not wait for it
setTimeout(prepare, 500);
