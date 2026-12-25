// Днес, the first of the three places: the day's issue. Its dateline („Брой 9“ · „Петък, 20 ноември“), the date set
// large, „Десет въпроса за днес.“ and „Започни“ (left half-way, where the player stopped and „Продължи“; come by a
// shared day's link, the score shared over the same ten). A new visitor has the cover alone; a player has beside it
// the way to their book. Once the day is played, the issue is its
// result (as it lands, and on every later visit): the score and its shape, how it went among everyone, sharing it
// (game/share.ts, in a sheet with its card and its text), what its right answers wrote in the book (its ink, by
// chapter, and a rank risen: game/news.ts), the reminder's ask,
// and the day's board, among friends and of all България (dayBoard). A wrong game is
// never celebrated. A chapter is played from its page in the Алманах, duels from Приятели (a friend's yes is its line;
// what waits there, a number on its place: app.ts). Once, over the day:
// what came of a step just taken (a profile signed in to, a game brought here). In an app's own browser the result's action
// is the way out to the phone's browser with the game (keep.ts, exitWay), and the cover has a line for a game kept
// there; a game brought here by it (its token in the address's fragment: takeHand) lands on the result, whose action
// is then the ask to keep it and be reminded.

import { picture } from "../art/picture.ts";
import type { FriendDay } from "../game/knew.ts";
import { news } from "../game/news.ts";
import { percent, withOwn } from "../game/numbers.ts";
import { answerWords } from "../game/questions.ts";
import {
  land,
  opensReview,
  outOf,
  perfectHead,
  pointsNoun,
  reviewFor,
  reviewSheet,
  scoreCount,
} from "../game/results.ts";
import { getReady, leftLine, playRun, shownHere, starting } from "../game/run.ts";
import {
  cardFile,
  cardPath,
  type SharedDay,
  shareCard,
  shareDay,
  shareText,
  shareLink as shareURL,
  shareWords,
} from "../game/share.ts";
import type { Board, Mark, Reviewed, Score, State } from "../game/types.ts";
import { api, errorText, keepAnswer, lastOf, serverNow } from "../lib/api.ts";
import { boot } from "../lib/boot.ts";
import { dayInBulgaria } from "../lib/day.ts";
import { type Child, h, lifetime, listen, onCleanup, type Signal, signal, slot, when } from "../lib/dom.ts";
import { handToken } from "../lib/embedded.ts";
import { reportProblem } from "../lib/errors.ts";
import { type RemindAsks, remindAnswered, remindAsks } from "../lib/keep.ts";
import { ordinal } from "../lib/ordinal.ts";
import { pushable, pushOn, turnOn } from "../lib/push.ts";
import { go, goBack, hold, release, title } from "../lib/router.ts";
import { dateWords, issueOf, pointsWords, weekday } from "../lib/words.ts";
import { cover, notice, player, playing, user } from "../state.ts";
import {
  chapterName,
  failure,
  formatNumber,
  glyph,
  inSight,
  leaf,
  loading,
  scoreRow,
  segmented,
  sheet,
  textWords,
  tiles,
} from "../ui.ts";
import {
  app,
  coverExit,
  daily,
  exitWay,
  handedIn,
  haveProfile,
  keepLine,
  keepStake,
  mailAsk,
  takeHand,
} from "./keep.ts";

export interface Today {
  day: string;
  /** The day's issue: its number from the first day of the day's ten (play/issue.go), the same for everyone. */
  issue?: number;
  /** The issue's chapters, in the order its ten are asked (play.IssueChapters): „В броя“. */
  chapters?: string[] | null;
  /** On a national day, its name (bank.NationalName: „Освобождението“): the cover says it under the date, and the
   * share after the issue. */
  national?: string;
  /** Whether today is the player's first day (no game finished before it): the same all day, whatever they play. */
  firstDay?: boolean;
  run: State | null;
  board: Board;
  /** The day among the player and their friends, best first: once a friend has played it (null before). */
  friends?: Score[] | null;
  /** While no friend has played: whether the player has any friends at all. */
  befriended?: boolean;
  /** A game that ended without its result on screen (the day's last question let run out, a game left at its end):
   * its news, told here once (play/told.go). */
  untold?: number;
  /** Yesterday's issue left half-way before midnight, while it can still be finished (play.Unfinished, DayGrace): its
   * day, issue, chapters and run, and until when (ms). Днес offers it first. */
  yesterday?: { day: string; issue: number; national?: string; chapters: string[] | null; run: State; until: number };
  /** Днес drawn for yesterday's issue (lateView): until when it can be finished, and the way on to today's. */
  late?: { until: number; today: () => void };
}

/** The day as Днес's page came with it (server/pages.go): its first draw, without asking; every later one asks. */
let inPage = boot.day as Today | undefined;

/** A day shared (server/share.go): its day, its issue, its shape (play.Share: each of the ten, '1' right, '2'
 * близо, '0' wrong, '3' one that counts for nobody) and its points; its link as the answers and a request send it
 * („13-k4f2m7qa“), and whether it's the player's own: never whose it is. */
interface Shared {
  day: string;
  issue: number;
  shape: string;
  points: number;
  link: string;
  mine?: boolean;
}

/** A shared day's score in words: „740 точки“, never parted at a line's end. */
const sharedWords = (points: number) => pointsWords(points).replace(" ", "\u00a0");

/** The day shared by the link the page was opened at, until Днес has taken it (sharedDay). */
let sharedIn = (boot.shared as Shared | undefined) ?? null;

/** A shared day's link (/d/<issue>-<code>), opened: Днес, which says the day shared once (today). The address
 * becomes Днес's, so that a reload, or the address copied from the bar, is the day's and not the share's. */
export function sharedDay(): Child {
  go("/", true);
  return null;
}

/** How many times Днес asks the day again after yesterday's issue's time is over and the day still offers it. */
const lateAsks = 4;

export function today() {
  title();
  // Come by a shared day's link: while it's still that day, its score and shape over the same ten, „Колко ще познаеш
  // ти?“; once it's over, a line that it is, over today's.
  const shared = sharedIn;
  sharedIn = null;
  // Its games played here say the link they came by (playRun): a new player's first counts as one who came by a link.
  const via = shared?.link ?? "";
  // Whoever shared it asked to be friends from here (askSharer): for the page's life, over every redraw of the result.
  const sharerAsked = signal(false);
  // The last known result may be drawn before the new board comes in. Both drawings and all their
  // dialogs share one review for this visit, even if the board changed in between.
  let reviewed: { id: number; load: ReturnType<typeof reviewFor> } | undefined;
  // A profile just deleted, or a game just brought here, is said once, over the day.
  let bye = notice.peek();
  notice.set("");
  // The game's mail links here with ?from=mail (server/daymail.go): its reader has a profile.
  const fromMail = new URLSearchParams(location.search).get("from") === "mail";
  if (fromMail) history.replaceState(history.state, "", "/");
  // A game brought from an app's own browser: its token in the address's fragment (keep.ts, exitWay), taken out of
  // the address at once and taken here (takeHand), not in an app's browser (the one it came from, reloaded).
  const hand = handToken(location.hash);
  if (hand) history.replaceState(history.state, "", `${location.pathname}${location.search}`);
  const screen = slot(() => loading());
  // When yesterday's issue, offered first (lateView), can no longer be finished.
  let lateEnds: ReturnType<typeof setTimeout> | undefined;
  // How many times Днес has asked the day again since yesterday's time was over, and still had it (a question shown
  // before then still in its time): each a while apart, and a few at most.
  let lateAsked = 0;
  // The screen put away: an answer still on its way draws nothing, gives back no entry of the history (release), and
  // sets no timer again.
  const life = lifetime();
  onCleanup(() => clearTimeout(lateEnds));
  // Днес drawn from what it showed last (come back to it: api.ts, lastOf), until the day comes: then drawn anew only
  // where it has changed, and only while the player hasn't moved on from it (a count, a game).
  let before: Today | null = null;
  // Днес drawn from the day the server gave (not only from what it showed last).
  let drawn = false;
  const load = async () => {
    // Not with something to say over it once (a notice: drawn twice, it would go with the first), nor a day gone by,
    // yesterday's offered, or a question with its time running (its seconds as they were).
    const was = inPage || drawn || bye || notice.peek() ? undefined : lastOf<Today>("/api/day");
    const now = dayInBulgaria(new Date(serverNow()));
    if (was && was.day === now && !was.yesterday && !(was.run && !was.run.done && was.run.question)) {
      before = was;
      day = was.day;
      screen.show(() => home(was, was.run, false));
    }
    try {
      const t = inPage ?? (await api<Today>("GET", "/api/day"));
      // The page's day kept as an asked one: Днес come back to is drawn from it at once, the first time too.
      if (inPage) keepAnswer("/api/day", inPage);
      inPage = undefined;
      if (life.aborted) return;
      const was = before;
      before = null;
      drawn = true;
      if (was && (JSON.stringify(t) === JSON.stringify(was) || counting || playing.peek())) return;
      day = t.day;
      // Yesterday's issue left half-way just before midnight, while the game lets it be finished: offered first.
      const view = lateView(t) ?? t;
      const run = view.run;
      // A question this tab was showing has its time running (a reload): straight back into it. Otherwise (another
      // device, or tab) the day left half-way waits on Днес for „Продължи“: no question's time starts without a tap.
      if (run && !run.done && run.question && shownHere(run.id))
        screen.show(() => playRun(run, (s) => home(view, s, true), "", "", undefined, via));
      else screen.show(() => home(view, view.run, false));
    } catch (err) {
      // Drawn from what it showed last, it stays so: the line's trouble is said only over nothing.
      if (life.aborted || before) return;
      screen.show(() => failure(err, load, null));
    }
  };
  /** Днес for yesterday's issue (`t.yesterday`): its day, issue, chapters and run; nothing of today's (its board, its
   * friends); and, once finished, the way on to today's. */
  const lateView = (t: Today): Today | null => {
    clearTimeout(lateEnds);
    const y = t.yesterday;
    if (!y) return null;
    // On to today's: the day asked for again (its board and friends as they are now, after yesterday's).
    const today = () => {
      scrollTo(0, 0);
      load();
    };
    // Its time over (DayGrace), Днес is today's: unless a question of it is being played (it ends by its own clock) or
    // counted down to, when the next drawing of Днес asks the day again anyway. Asked again with its time over already
    // (a question shown before it ended is still in its time), the day is asked again 15 seconds on, a few times.
    const left = y.until - serverNow();
    lateAsked = left > 0 ? 0 : lateAsked + 1;
    if (lateAsked <= lateAsks && !life.aborted)
      lateEnds = setTimeout(
        () => {
          if (!playing.peek() && !counting) load();
        },
        left > 0 ? left + 1000 : 15_000,
      );
    return {
      ...t,
      day: y.day,
      issue: y.issue,
      national: y.national,
      chapters: y.chapters,
      run: y.run,
      board: { day: y.day, players: 0, top: [] },
      friends: null,
      yesterday: undefined,
      late: { until: y.until, today },
    };
  };
  // The day's ten (or the rest of them) start after the count every game has, which „Отказ“ backs out of: nothing
  // is sent before it runs out or „Веднага“, so a tap by mistake costs nothing. What went wrong starting shows
  // on the issue, back on Днес. They're played over Днес in an entry of their own (router.ts, hold): back,
  // mid-game, asks first, then comes to Днес, not out of the game.
  let counting = false;
  let failed = "";
  const back = (t: Today) => {
    counting = false;
    release();
    screen.show(() => home(t, t.run, false));
    scrollTo(0, 0);
  };
  const start = (t: Today) => async () => {
    failed = "";
    hold(true);
    // A question showing (left so on another device): its time runs, so straight back to it, without a count, on
    // its clock as the server has it now, not as it was when Днес was drawn (that clock gave the player time the
    // server had already taken). Its time over meanwhile, the count and the next question, as for any day.
    const left = t.run;
    if (left && !left.done && left.question) {
      screen.show(starting);
      try {
        const now = await api<State>("GET", `/api/runs/${left.id}`);
        if (life.aborted) return;
        if (now.done || now.question) {
          screen.show(() => playRun(now, (s) => home(t, s, true), "", "", undefined, via));
          scrollTo(0, 0);
          return;
        }
      } catch (err) {
        if (life.aborted) return;
        failed = errorText(err);
        back(t);
        return;
      }
    }
    counting = true;
    screen.show(() =>
      getReady(
        "Днешният брой",
        async () => {
          screen.show(starting);
          try {
            await player();
            if (life.aborted) return;
            // Yesterday's goes on where it stopped; today's is the one the player has, or a new one.
            const s =
              t.late && left
                ? await api<State>("GET", `/api/runs/${left.id}`)
                : await api<State>("POST", "/api/day", {});
            if (life.aborted) return;
            counting = false;
            // Midnight passed since Днес was drawn: the day dealt is the new day's (the server's day decides). Днес drawn
            // again for it, said once, so its result and its share don't name the issue that was on the screen; its
            // first question isn't shown yet, so the tap again costs nothing.
            if (!t.late && s.day && s.day !== t.day) {
              notice.set(`Брой\u00a0${t.issue ?? issueOf(t.day)} вече мина. Ето днешния.`);
              release();
              scrollTo(0, 0);
              load();
              return;
            }
            screen.show(() => playRun(s, (end) => home(t, end, true), "", "", undefined, via));
          } catch (err) {
            if (life.aborted) return;
            failed = errorText(err);
            back(t);
          }
        },
        () => {
          counting = false;
          goBack("/");
        },
      ),
    );
    scrollTo(0, 0);
  };
  // A new day while the screen stays open (a phone left on Днес overnight): the new day's ten, not yesterday's
  // result with a countdown to a day that has come. Never in the middle of a game, nor of its count. The day is the
  // server's, by its clock: a phone whose clock is a day off would otherwise load the day again every minute.
  let day = "";
  const newDay = () => {
    const now = dayInBulgaria(new Date(serverNow()));
    if (day && !document.hidden && !playing.peek() && !counting && now !== day) load();
  };
  document.addEventListener("visibilitychange", newDay);
  const every = setInterval(newDay, 60_000);
  onCleanup(() => {
    document.removeEventListener("visibilitychange", newDay);
    clearInterval(every);
  });
  if (hand && !app)
    screen.show(() =>
      takeHand(hand, () => {
        inPage = undefined; // the page's day was for the browser as it was
        load();
      }),
    );
  else load();
  return h("div", null, screen);

  /** The screen itself: the issue, or (`run` done) its result; `just`: played this moment, so it lands and what it
   * brought is told, once. */
  function home(t: Today, run: State | null, just: boolean): Child {
    // A new visitor (no game begun yet) has the issue alone: the cover (the frame's places step aside).
    cover.set(!user.peek());
    onCleanup(() => cover.set(false));
    // Or a profile just signed in to here (haveProfile): what came of it; or a shared day that's over.
    const said =
      bye ||
      notice.peek() ||
      (shared && shared.day !== t.day && !run?.done ? `Брой ${shared.issue} вече мина. Ето днешния.` : "");
    bye = "";
    notice.set("");
    // Over the day, only what came of the player's own step; others' news is Приятели's (its dot, its lines).
    const notices = [
      said ? h("p", { class: "notice", role: "status" }, said) : null,
      // Come from the game's mail to a browser signed out: the way in comes first, open.
      fromMail && !user.peek()?.email ? haveProfile(load) : null,
    ];
    // Come by that day's shared link, the score shared stays on the result, beside the player's own (played just now,
    // or before the link was opened), for the page's life: nothing is kept of it.
    if (run?.done) {
      if (reviewed?.id !== run.id) reviewed = { id: run.id, load: reviewFor(run.id) };
      return result(t, run, just, notices, load, reviewed.load, shared?.day === t.day ? shared : null, sharerAsked);
    }
    const first = !user.peek();
    const marks = run?.trail ?? [];
    const topics = contents(t, marks.length);
    // The issue and its action come first. The contents fold away on a phone.
    return h(
      "section",
      { class: first ? "screen today first spread" : "screen today spread" },
      h("div", { class: "notices" }, notices),
      issue(t, marks, shared?.day === t.day ? shared : null, first, topics?.show),
      h(
        "div",
        { class: "today-side page-2" },
        issueGo(start(t), !!(marks.length || run?.question), failed, first),
        first ? null : untold(t),
        topics?.node,
      ),
    );
  }
}

/** The day's ten, not played yet, as the day's issue: a stack of ten sheets in the colours of its ten chapters, the top
 * one the first question's, its corner turned on the second's. On it the issue's number and weekday, the date set
 * large, „Десет въпроса за днес“, the ten chapters' glyphs, and how long it takes; left half-way (`marks`), where the
 * player stopped and its tiles so far. Come by a shared day's link (`shared`), whoever shared it and how they did, and
 * the question is the player's. Before play there's no shape: it would measure nothing yet. */
function issue(t: Today, marks: Mark[], shared: Shared | null, first: boolean, topics?: () => void): Child {
  const players = t.board.players;
  const at = marks.length;
  // A question of it with its time running (shown on another device, or left): the line says so (leftLine).
  const running = t.run && !t.run.done && t.run.question?.n === at ? t.run.question.leftMs : 0;
  // The first question can already be ticking in another tab, with no marks yet.
  const begun = !!(at || t.run?.question);
  const lead = shared && !begun ? shared : null;
  const order = t.chapters?.length ? t.chapters : [];
  const [, , date = 1] = t.day.split("-").map(Number);
  const top = order[0] ?? "general";
  const sharedMarks: Mark[] = lead
    ? [...lead.shape].map((c) => ({ right: c === "1", close: c === "2", void: c === "3" }))
    : [];
  return h(
    "div",
    { class: "issue day page-1" },
    // Paint from the bottom up so the edge nearest the cover matches the sheet under its folded corner.
    h(
      "div",
      { class: "issue-stack", "aria-hidden": "true" },
      order
        .slice(1)
        .reverse()
        .map((id, i, sheets) =>
          h("span", { class: `stack-leaf ch-${id}`, style: { "--i": String(sheets.length - i) } }),
        ),
    ),
    leaf(
      top,
      [
        h(
          "p",
          { class: "issue-top" },
          h("span", { class: "issue-n" }, `Брой ${t.issue ?? issueOf(t.day)}`),
          h("span", { class: "issue-weekday" }, weekday(t.day).toLowerCase()),
        ),
        h(
          "p",
          { class: "issue-date" },
          h("time", { datetime: t.day }, h("b", { class: "issue-day" }, String(date))),
          " ",
          h("span", { class: "issue-month" }, dateWords(t.day).split(" ")[1] ?? ""),
          // A national day's name under its date („3 март“, „Освобождението“), quietly: the questions dated to it
          // come first, one a chapter still.
          t.national ? [" ", h("span", { class: "issue-national" }, t.national)] : null,
        ),
        h(
          "div",
          { class: "issue-body" },
          h(
            "h1",
            { class: "issue-title" },
            t.late
              ? "Десет въпроса от вчера"
              : lead
                ? `Някой събра ${sharedWords(lead.points)}. А ти?`
                : "Десет въпроса за днес",
          ),
          begun
            ? [h("p", { class: "issue-deck" }, leftLine(at, 10, running)), tiles(marks, order)]
            : lead
              ? h("div", { class: "shared-score" }, tiles(sharedMarks, order, sharedMarks.length))
              : order.length
                ? h(
                    "div",
                    { class: "issue-icons" },
                    h(
                      "ol",
                      { class: "issue-toc", "aria-label": "В броя" },
                      order.map((id, i) =>
                        h(
                          "li",
                          { "aria-label": `${i + 1}. ${chapterName(id)}`, title: chapterName(id) },
                          glyph(id, 36),
                        ),
                      ),
                    ),
                    // A single, finger-sized target over the strip where the names aren't already beside it.
                    topics
                      ? h("button", {
                          type: "button",
                          class: "toc-open",
                          "aria-label": "Към списъка с теми",
                          "aria-controls": "issue-topics",
                          onclick: topics,
                        })
                      : null,
                  )
                : null,
          h(
            "p",
            { class: t.late || begun || players >= crowdFrom ? "issue-meta" : "issue-meta issue-time" },
            // Yesterday's, begun or not: until when it can be finished.
            t.late
              ? `Вчерашният брой. Довърши го до ${clockAt(t.late.until)}.`
              : begun
                ? [t.run ? h("b", null, `${pointsWords(t.run.points)} · `) : null, "Довърши броя до полунощ."]
                : // Who has played today, once enough have for it to say something.
                  players >= crowdFrom
                  ? [
                      // With large text, how long it takes gives way to the cover (app.css, .issue-time).
                      h("span", { class: "issue-time" }, "Около три минути ·\u00a0"),
                      `Днес играха ${formatNumber(players)}\u00a0души`,
                    ]
                  : "Около три минути",
          ),
        ),
      ],
      first ? "issue-leaf first" : "issue-leaf",
      { next: order[1] ?? "" },
    ),
  );
}

/** From how many players today's count is said on the cover: below it, a count says little but that it's early. */
const crowdFrom = 100;

/** The issue's action beside it: „Започни“ (or, left half-way, „Продължи“), what went wrong starting it (`error`),
 * and for a new visitor what the ten are, first. */
function issueGo(start: () => void, begun: boolean, error: string, first: boolean): Child {
  return [
    h("button", { class: "btn primary issue-go", onclick: start }, begun ? "Продължи" : "Започни"),
    first && !begun ? coverExit() : null,
    error ? h("p", { class: "bad", role: "alert" }, error) : null,
    // A new visitor: what the ten are, under the action (which stays high on the screen).
    first && !begun
      ? h(
          "div",
          { class: "issue-words" },
          h("h2", null, "Едни и същи въпроси за цяла България."),
          h("p", { class: "deck" }, "По един въпрос от всяка тема. Имаш един опит на ден. Играй без регистрация."),
        )
      : null,
  ];
}

/** The issue's chapters in order. On a phone the names open under the action, on a wider screen they're always there. */
function contents(t: Today, at: number) {
  const list = t.chapters ?? [];
  if (list.length < 2) return null;
  const open = signal(false);
  const show = () => {
    open.set(true);
    toggle.focus({ preventScroll: true });
    inSight(node);
  };
  const toggle = h(
    "button",
    {
      type: "button",
      class: "more contents-toggle",
      "aria-controls": "issue-topics",
      "aria-expanded": open,
      onclick: () => (open.peek() ? open.set(false) : show()),
    },
    "Темите в броя",
    h("span", { class: "i i-right", "aria-hidden": "true" }),
  );
  const node = h(
    "section",
    { class: "sect contents-issue" },
    toggle,
    h("div", { class: "sect-head" }, h("h2", null, "В броя"), h("span", { class: "sect-note" }, "от лесни към трудни")),
    h(
      "ol",
      { class: "contents-list", id: "issue-topics" },
      list.map((id, i) =>
        h(
          "li",
          { class: "contents-row", "aria-current": at && i === at ? "step" : null },
          h("span", { class: "contents-n" }, String(i + 1)),
          glyph(id, 30),
          h("span", { class: "contents-name" }, chapterName(id)),
          i === list.length - 1 ? h("span", { class: "contents-hard" }, "най-трудният") : null,
        ),
      ),
    ),
  );
  return { node, show };
}

/** The day played, as a page, in its budget's order, the HTML's order too; the day's board
 * last (dayBoard).
 *
 * Everything else (the questions and their facts) is in the questions' dialog (results.ts, reviewSheet), opened by
 * „Прегледай въпросите“, by a tap on the score's card, and by a tile, at its question. As it's
 * played (`just`), it lands (feel.ts) and what it brought is told; on a later visit it is as it is. A wrong game is
 * never celebrated; ten of ten is a big moment. */
function result(
  t: Today,
  run: State,
  just: boolean,
  notices: Child[],
  reload: () => void,
  load: ReturnType<typeof reviewFor>,
  shared: Shared | null = null,
  sharerAsked = signal(false),
): Child {
  const fresh = signal<Today>(t);
  // The day's questions, once they're here (the tenth's line; none right, those missed): set before what waits for
  // them is drawn (known, below), so it's drawn with them.
  const questions = signal<Reviewed[] | null>(null);
  const review = load();
  review.then(questions.set, () => {});
  // The board can be asked for again on its own. A late reply (or a retry across midnight) belongs only to
  // the issue it names. The score, questions and what the game wrote never have to be asked for again with it.
  const boardState = signal<"waiting" | { error: unknown } | null>(null);
  const askBoard = async () => {
    boardState.set("waiting");
    try {
      const day = await api<Today>("GET", "/api/day");
      if (day.day === t.day && day.run?.id === run.id) fresh.set(day);
      boardState.set(null);
    } catch (error) {
      boardState.set({ error });
    }
  };
  // Draw what goes under the score together so the one action stays where the thumb goes. Give the board
  // a moment to join in with its average, then let the player go through the questions without waiting for it.
  const known = signal(!just);
  const slow = signal(false);
  let newsIn = () => {};
  if (just) {
    let timer = 0;
    const waited = new Promise<void>((done) => {
      timer = window.setTimeout(() => {
        slow.set(true);
        done();
      }, 700);
    });
    onCleanup(() => clearTimeout(timer));
    Promise.allSettled([
      t.late ? null : Promise.race([askBoard(), waited]),
      new Promise<void>((done) => {
        newsIn = done;
      }),
      review,
    ]).then(() => {
      clearTimeout(timer);
      known.set(true);
    });
  }
  const of = outOf(run);
  const perfect = of > 0 && run.rights === of; // every one right, whatever the points
  // None right: the questions missed and their facts, open right under the score, the rest a tap away.
  const zero = of > 0 && run.rights === 0;
  // None right: the questions missed, under the score, once they're here (none, while the review hasn't come: the
  // button „Прегледай въпросите“ stays, to ask for them again).
  const missedList = () => (zero ? questions() : null);
  // Come by that day's link, someone else's: on the board's Приятели while the player has no friends, the one way to
  // whoever sent it (askSharer).
  const sharer = shared && !shared.mine ? askSharer(shared.link, sharerAsked) : null;
  // The day's board's tab, as the player chose it (none yet: dayBoard opens it).
  const among = signal<Among | null>(null);
  // The day's questions in their dialog, at one of them (`at`: a tile's); asked again if they failed (reviewFor keeps
  // only a review that came). With them, how the friends who finished the day did with each, asked each time it opens
  // (a friend may have played since); not asked of a player without friends.
  const openReview = (at?: number) =>
    reviewSheet({
      load,
      of: `Брой\u00a0${t.issue ?? issueOf(t.day)} · ${dateWords(t.day)} · ${pointsWords(run.points)}`,
      at,
      friends:
        fresh.peek().befriended === false && !fresh.peek().friends?.length
          ? undefined
          : () => api<{ friends: FriendDay[] }>("GET", `/api/runs/${run.id}/friends`).then((r) => r.friends),
    });
  const order = t.chapters ?? [];
  // A guest in an app's browser gets the way out. On a first day or after handoff the reminder
  // follows the review, later it goes in .asks. A late finish points to today's issue instead.
  const stake = keepStake(() => fresh().firstDay === false);
  const guest = !user.peek()?.email;
  const away = !!app && guest;
  // A first day: as the server says, or, for a visitor who had no game at all when Днес came, this one.
  const askFirst = !away && guest && (handedIn.peek() || t.firstDay !== false);
  const ask = away || t.late ? null : remindAsk(t.day, stake, reload, askFirst);
  const first = away || askFirst;
  // While the first reminder is offered, the questions take priority and sharing stays beside the tiles.
  const highlightReview = () => askFirst && !!(ask?.deciding() || ask?.showing());
  const shareQuiet = () => (away || highlightReview() ? shareLink(run, t, known) : null);
  const reviewButton = () =>
    h(
      "button",
      {
        class: () => (highlightReview() ? "btn primary" : "more"),
        type: "button",
        "aria-haspopup": "dialog",
        onclick: () => openReview(),
      },
      "Прегледай въпросите",
      () => (highlightReview() ? null : h("span", { class: "i i-right", "aria-hidden": "true" })),
    );
  // At zero, the preview already includes this button as soon as its questions arrive.
  const reviewLink = () => (missedList()?.length ? null : reviewButton());
  // 1. The score, the cover's heavy numeral on the sheet of the issue's first chapter.
  const score = h(
    "h1",
    { class: "score" },
    h("b", { class: "score-n" }, String(run.points)),
    h("span", { class: "score-of" }, pointsNoun(run.points)),
  );
  const hero = leaf(
    order[0] ?? "general",
    [
      perfect ? perfectHead() : null,
      h(
        "p",
        { class: "kicker score-kicker" },
        `Брой\u00a0${t.issue ?? issueOf(t.day)}\u00a0· ${dateWords(t.day).replace(" ", "\u00a0")}`,
      ),
      score,
      scoreCount(run),
      tiles(run.trail, order, run.total, undefined, openReview),
      // Under the tiles, with what goes under the score (known).
      when(known, () => [
        shareQuiet,
        tenthLine(questions),
        () => {
          // A late average still appears on the board. Never insert a new line over a button already on screen.
          const current = fresh.peek();
          if (!current.run?.done) return null;
          const board = current.board;
          // A zero average is omitted from the response even when the distribution is available.
          return board.average || board.spread?.length
            ? h("p", { class: "score-bg" }, `България днес: средно ${averageWords(board.average ?? 0)}`)
            : null;
        },
        shared ? h("p", { class: "score-bg" }, `По връзката: ${sharedWords(shared.points)}`) : null,
      ]),
    ],
    "result-score score-leaf",
  );
  opensReview(hero, () => openReview());
  if (just) {
    land(hero, run.id, perfect, true);
    // The game's way on („Към резултата“) gone with it, the focus is the score's, as a page's heading has it once it
    // opens (router.ts, settle): not the page's body, from where Tab starts at the top.
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!score.isConnected || (at && at !== document.body && at.isConnected)) return;
      score.tabIndex = -1;
      score.focus({ preventScroll: true });
    });
  }
  // A best rank risen, the result's one big moment: first, right under the score.
  const best = signal<Child>(null);
  // Asked for now, drawn with the rest under the score.
  const told = news(run.id, { bestTo: best.set, head: "Днес в Алманаха", settled: newsIn });
  const action = h(
    "div",
    { class: first ? "result-share result-first" : "result-share" },
    // The ask while it's being found out whether to ask (notifications on already?): nothing yet, not „Сподели“ swapped
    // for it a moment later.
    away
      ? exitWay(stake)
      : askFirst
        ? () => (ask?.deciding() ? null : ask?.showing() ? ask.view : shareButton(run, t, known))
        : null,
    first ? null : shareButton(run, t, known),
  );
  // The left page is the player's own day: the score, what it wrote in the book, the action; the right page
  // is everyone's, the day's board, with the room to itself. On a phone, one column in that order.
  const page = h(
    "section",
    { class: "screen result summary spread" },
    h("div", { class: "notices" }, notices),
    h(
      "div",
      { class: "result-main page-1" },
      hero,
      when(
        () => slow() && !known(),
        () => loading("Зареждане на подробностите…"),
      ),
      when(known, () => [
        best,
        zero ? missed(missedList, reviewButton) : null,
        // 2. What the day wrote in the book. The count comes back on every visit, the first ink and a rank risen once
        // (play.NewsOf).
        told,
        // 3. Let newcomers revisit the questions before asking for contact details.
        ...(askFirst && ask ? [reviewLink, action] : [action, reviewLink]),
        // 4. Yesterday's issue finished after midnight: on to today's. Otherwise the asks, if any.
        t.late ? onToToday(t, t.late.today) : asks(stake, first ? null : ask, reload),
      ]),
    ),
    h(
      "div",
      { class: "result-side page-2" },
      // 5. The day's board (none for yesterday's issue finished late: Днес hasn't its board).
      () => {
        if (t.late || !known()) return null;
        const state = boardState();
        if (!state) return dayBoard(fresh(), run, among, sharer);
        if (state === "waiting") return loading("Зареждане на класацията…");
        return h(
          "section",
          { class: "sect day-board" },
          h("h2", null, "Класация"),
          failure(state.error, askBoard, null),
        );
      },
    ),
  );
  return page;
}

/** How many of the questions missed a result with none right shows at once. */
const missedShown = 4;

/** None right: the first questions, each its chapter's tile, the question, the right answer and the fact, right under
 * the score; „Прегледай въпросите“ under them opens them all in their dialog. Never a word of praise: only
 * what the questions were. */
function missed(all: () => Reviewed[] | null, reviewButton: () => Child): Child {
  return () => {
    const list = all();
    if (!list?.length) return null;
    const shown = list.slice(0, missedShown);
    return h(
      "section",
      { class: "sect missed-day" },
      h(
        "div",
        { class: "sect-head" },
        h("h2", null, "Въпросите"),
        list.length > shown.length ? h("span", { class: "sect-note" }, `1–${shown.length} от ${list.length}`) : null,
      ),
      h(
        "ol",
        { class: "missed" },
        shown.map((q) =>
          h(
            "li",
            { class: "miss" },
            h(
              "span",
              {
                class: `tile ${q.void ? "void" : "wrong"} ch-${q.chapter}`,
                role: "img",
                "aria-label": q.void ? `${chapterName(q.chapter)}: не се брои` : chapterName(q.chapter),
              },
              h("span", { class: "tile-pic" }, picture(`chapter-${q.chapter}`)),
            ),
            h("p", { class: "miss-q" }, q.view.text),
            rightAnswer(q),
            q.reveal.fact ? h("p", { class: "miss-f" }, q.reveal.fact) : null,
          ),
        ),
      ),
      reviewButton(),
    );
  };
}

/** A question's right answer, as a miss shows it: a word or a number; an order its items in their right order, a
 * match its pairs, a split each group with its items, a line each. */
function rightAnswer(q: Reviewed): Child {
  const { view: v, reveal: r } = q;
  const lines =
    v.type === "order"
      ? (r.order ?? []).map((item, i) => `${i + 1}. ${v.items[item] ?? ""}`)
      : v.type === "match"
        ? v.left.map((left, i) => `${left} — ${v.right[r.pairs?.[i] ?? -1] ?? ""}`)
        : v.type === "split"
          ? v.groups.map((g, k) => `${g}: ${v.items.filter((_, i) => (r.sides?.[i] ?? 0) === k).join(", ")}`)
          : null;
  if (lines)
    return h(
      "ul",
      { class: "miss-a miss-lines" },
      lines.map((l) => h("li", null, textWords(l))),
    );
  const answer = answerWords(v, r);
  return answer ? h("p", { class: "miss-a" }, textWords(answer)) : null;
}

/** The day's average points, whole, wherever it's said: „620“. */
const averageWords = (avg: number) => formatNumber(Math.round(avg));

/** A question of the ten by its place, as the result's line names it („Десетият“). */
const lastWords = [
  "Първият",
  "Вторият",
  "Третият",
  "Четвъртият",
  "Петият",
  "Шестият",
  "Седмият",
  "Осмият",
  "Деветият",
  "Десетият",
];

/** How many knew the day's tenth, its hard number: „На десетия въпрос вярно отговарят 14 %“ (the player among them, as
 * the issue said it); nothing before there's a crowd (the tenth is always the hardest: saying so says nothing). */
function tenthLine(questions: () => Reviewed[] | null): Child {
  return () => {
    // The last that counts: the tenth, unless it counts for nobody (Mark.void), then the one before it.
    const last = questions()
      ?.filter((q) => !q.void)
      .at(-1);
    const c = last?.reveal.crowd;
    if (!last || !c?.answers) return null;
    const which = lastWords[last.n] ?? "Последният";
    // The share as the issue said it when it was answered (crowdLine): the player among them.
    return h(
      "p",
      { class: "tenth" },
      `На ${which.slice(0, -1).toLowerCase()} въпрос вярно отговарят ${percent(withOwn(c, -1, last.right).right)}`,
    );
  };
}

/** Where the day's board looks: among the player and their friends, or at all of България. */
type Among = "friends" | "all";

/** The day's board, one card on the result: „Класация“ and two tabs, Всички first, then
 * Приятели. It opens among friends all the same, or on all България for a player with none yet (`among` keeps the
 * tab chosen while the result is open). Nothing until the day as it stands with the game played is here: before,
 * the board doesn't name its players to the player, nor show anyone's squares (play.FriendsBoard). */
function dayBoard(t: Today, run: State, among: Signal<Among | null>, sharer: (() => Child) | null): Child {
  if (!t.run?.done) return null;
  const opens: Among = t.friends?.length || t.befriended ? "friends" : "all";
  const now = () => among() ?? opens;
  // The board ends the page. A shorter list can pull the tabs away from the finger as the browser
  // clamps the scroll position. Keep just the visible part of the page, giving it back as we scroll up.
  const app = document.getElementById("app");
  let held = 0;
  let width = innerWidth;
  const holdAt = (y: number) => {
    held = Math.max(0, y);
    if (app) app.style.minHeight = held ? `calc(100dvh + ${held}px)` : "";
  };
  listen(
    window,
    "scroll",
    () => {
      if (held && scrollY < held) holdAt(scrollY);
    },
    { passive: true },
  );
  // A phone's address bar can change the height during the very same scroll.
  listen(window, "resize", () => {
    if (innerWidth !== width) holdAt(0);
    width = innerWidth;
  });
  onCleanup(() => holdAt(0));
  return h(
    "section",
    { class: "sect day-board" },
    h("div", { class: "sect-head" }, h("h2", null, "Класация")),
    segmented<Among>(
      "Класация сред",
      [
        ["all", "Всички"],
        ["friends", "Приятели"],
      ],
      now,
      (v) => {
        if (v === now()) return;
        holdAt(scrollY);
        among.set(v);
        // A longer list needs no help. Leave its scrolling entirely to the browser.
        if (held && document.documentElement.scrollHeight > innerHeight + Math.ceil(held)) holdAt(0);
      },
    ),
    () => (now() === "all" ? everyone(t, run) : ofFriends(t, sharer)),
  );
}

/** The day among the player's friends: each who played, best first, the player among them. A row says what places
 * it: its points („740 точки“; never time: those equal share a place, the server's); the player's own row washed, „ти“ after the name. No friend has played yet: the
 * player's own row all the same, and why it's alone (no friends at all: the way to Приятели to add some, or, come by
 * someone's link to the day, the way to ask them: `sharer`). */
function ofFriends(t: Today, sharer: (() => Child) | null): Child {
  const rows = t.friends ?? [];
  if (!rows.length) {
    const mine = t.board.mine ?? t.board.top.find((s) => s.me);
    // Why the row is alone, on the board's card under it: the board's own words, not a line beside it.
    return h(
      "ol",
      { class: "rows ranks" },
      mine ? scoreRow({ ...mine, me: true }, 1) : null,
      t.befriended === false && sharer
        ? h("li", { class: "board-empty board-ask" }, h("p", null, "Още нямаш приятели."), sharer)
        : t.befriended === false
          ? h(
              "li",
              { class: "board-empty" },
              "Още нямаш приятели. ",
              h("a", { href: "/friends" }, "Добави приятели"),
              " и сравнявай резултатите си с техните всеки ден.",
            )
          : h("li", { class: "board-empty" }, "Още никой от приятелите ти не е играл днес."),
    );
  }
  return h(
    "ol",
    { class: "rows ranks" },
    rows.map((s, i) => scoreRow(s, s.place ?? i + 1)),
  );
}

/** The way to ask whoever shared the day, by its link (`link`), to be friends (play.AskSharer):
 * a request, which they see in Приятели with the link's issue; who they are, the player learns only if they say yes,
 * as what comes back names nobody. Drawn again on each of the board's tabs, and with each result; that it was sent
 * (`asked`) is Днес's, so it stays sent over them. */
function askSharer(link: string, asked: Signal<boolean>): () => Child {
  const busy = signal(false);
  const error = signal("");
  const ask = async () => {
    busy.set(true);
    error.set("");
    try {
      await api("POST", "/api/friends/requests", { link });
      asked.set(true);
    } catch (err) {
      error.set(errorText(err));
    } finally {
      busy.set(false);
    }
  };
  return () =>
    asked()
      ? h("p", { role: "status" }, "Поканата е изпратена. Ако човекът я приеме, ще го видиш в списъка си с приятели.")
      : [
          h(
            "button",
            { class: "btn inline", type: "button", disabled: busy, onclick: ask },
            "Покани човека, който ти прати връзката",
          ),
          h(
            "p",
            { class: "board-ask-note" },
            "Поканата ще се появи в „Приятели“. Ще видиш името на човека, ако я приеме.",
          ),
          error() ? h("p", { class: "bad", role: "alert" }, error()) : null,
        ];
}

/** The day among everyone who played it: how they spread (spreadChart), where the player stands, then the best twenty
 * and the player's own place under them if further down. Alone on the board, a place says nothing; with none right,
 * on a first day, or in the lower half, it would only rub the day in („34-то място от 35“ to a new player): how many
 * played instead (the chart and the rows still show where the player is). */
function everyone(t: Today, run: State): Child {
  const b = t.board;
  const mine = b.mine && b.place && !b.top.some((s) => s.me) ? b.mine : null;
  const placeSaid = !!b.place && !!b.mine?.points && !t.firstDay && b.place <= Math.ceil(b.players / 2);
  return [
    spreadChart(b, run),
    b.players < 2
      ? null
      : b.place && placeSaid
        ? h(
            "p",
            { class: "board-note" },
            `В България си на ${ordinal(b.place, "n")} място от ${formatNumber(b.players)}.`,
          )
        : h("p", { class: "board-note" }, `Днес играха ${formatNumber(b.players)} души.`),
    b.top.length
      ? h(
          "ol",
          { class: "rows ranks" },
          b.top.map((s, i) => scoreRow(s, s.place ?? i + 1)),
          mine && b.place ? ownRow(mine, b.place, b.top.length) : null,
        )
      : null,
  ];
}

/** The player's own row under the best (`shown` of them), at its place; further down than the next, a quiet „…“
 * over it, in the places' column: the places between are left out, not missing. */
function ownRow(mine: Score, place: number, shown: number): Child {
  const apart = place > shown + 1;
  return [apart ? h("li", { class: "rank-skip", "aria-hidden": "true" }, "…") : null, scoreRow(mine, place, apart)];
}

/** How all of България did with the day: how many got each hundred of points (the last bar, all of them), the
 * player's own bar in ink with „ти“ over it and the average marked by a line; every other hundred named under the bars. From ten
 * players (play.Board.Spread: people only). */
function spreadChart(b: Board, run: State): Child {
  const spread = b.spread;
  if (!spread?.length) return null;
  const most = Math.max(...spread);
  if (!most) return null;
  const peak = spread.indexOf(most);
  const range = peak === spread.length - 1 ? String(peak * 100) : `от ${peak * 100} до ${peak * 100 + 99}`;
  const avg = b.average ?? 0;
  // Each bar spans 100 points. Put the label on the wider side of the line.
  const position = avg / spread.length;
  const mine = Math.min(Math.floor(run.points / 100), spread.length - 1);
  return h(
    "div",
    {
      class: "spread-chart",
      role: "img",
      "aria-label": `Най-много играчи имат ${range} точки. Средно ${pointsWords(avg)}. Ти имаш ${pointsWords(run.points)}.`,
    },
    h(
      "div",
      { class: "spread-bars" },
      spread.map((n, i) =>
        h("i", { class: i === mine ? "me" : undefined, style: { height: `${Math.max(1, (100 * n) / most)}%` } }),
      ),
      h(
        "span",
        { class: position < 50 ? "spread-avg label-right" : "spread-avg", style: { left: `${position}%` } },
        h("span", null, `средно ${averageWords(avg)}`),
      ),
    ),
    h(
      "div",
      { class: "spread-ticks", "aria-hidden": "true" },
      spread.map((_, i) => h("span", { class: i === mine ? "me" : undefined }, i % 2 ? "" : String(i * 100))),
    ),
  );
}

/** „Сподели резултата“: the sheet with the day's card and its text (game/share.ts), „Сподели“ (the device's share
 * sheet, where there is one), „Копирай текста“ and the card on its own. Held until the day is `known`. */
/** Sharing as a quiet link beside the tiles, where the result's action is another (the first results): the same sheet
 * as „Сподели“. */
function shareLink(run: State, t: Today, known: () => boolean): Child {
  return h(
    "button",
    {
      class: "link tap result-share-link",
      type: "button",
      disabled: () => !known(),
      onclick: () => shareSheet(run, t),
    },
    h("span", { class: "i i-share", "aria-hidden": "true" }),
    "Сподели резултата",
  );
}

function shareButton(run: State, t: Today, known: () => boolean): Child {
  const open = () => shareSheet(run, t);
  return h(
    "button",
    { class: "btn primary result-share-go", type: "button", disabled: () => !known(), onclick: open },
    h("span", { class: "i i-share", "aria-hidden": "true" }),
    "Сподели",
  );
}

/** Share either a message with the day's link or a portrait for a story. Each picture is sent
 * on its own or downloaded if the device has no file sharing. */
function shareSheet(run: State, t: Today): void {
  const issue = t.issue ?? issueOf(t.day);
  const national = t.national ? `${dateWords(t.day)} · ${t.national}` : undefined;
  const day: SharedDay = { issue, points: run.points, marks: run.trail, national };
  const text = signal("");
  const said = signal("");
  const storyNote = signal("");
  const story = signal(false);
  const card = signal<File | null | undefined>(undefined);
  const portrait = signal<File | null | undefined>(undefined);
  const close = () => box.close();
  shareText(run.id, day).then(text.set, (err) => said.set(errorText(err)));
  // Have the file ready before a native share tap. Only ask for a story when selected.
  function load(vertical: boolean) {
    const target = vertical ? portrait : card;
    target.set(undefined);
    cardFile(issue, run.trail, run.points, vertical).then(target.set, () => target.set(null));
  }
  load(false);
  let asked = false;
  function formats(): Child {
    // Fit the portrait into the sheet the link already needs. On rotation let it size itself anew.
    const fit = (keep: boolean) => {
      const panel = box.querySelector<HTMLElement>(".sheet-panel");
      if (panel) panel.style.height = keep ? `${panel.getBoundingClientRect().height}px` : "";
    };
    listen(window, "resize", () => fit(false));
    return segmented<boolean>(
      "Формат",
      [
        [false, "Връзка"],
        [true, "Стори"],
      ],
      story,
      (vertical) => {
        if (vertical === story.peek()) return;
        fit(vertical);
        story.set(vertical);
        said.set("");
        storyNote.set("");
        if (vertical && !asked) {
          asked = true;
          load(true);
        }
      },
    );
  }
  const send = async () => {
    said.set("");
    try {
      const out = await shareDay(run.id, day);
      if (out === "copied") said.set("Копирано.");
      else if (typeof out === "object") said.set("Не успяхме да го копираме. Маркирай текста по-горе и го копирай.");
      else if (out === "shared") close();
    } catch (err) {
      said.set(errorText(err));
    }
  };
  const takes = (file: File) => typeof navigator.share === "function" && !!navigator.canShare?.({ files: [file] });
  // The card on its own, where the device's share sheet takes a picture: the text with its link goes by „Сподели“
  // (an app that takes both keeps only the picture: WhatsApp on an iPhone). Off while the card is on its way, in the
  // place it will have: come only with it, it pushed the others up from under the finger, itself where „Копирай
  // текста“ had been. What it will do is guessed by an empty picture till then; the card itself decides.
  function pictureAction(file: File | undefined, vertical: boolean): Child {
    const shares = takes(file ?? new File([], "almanah.png", { type: "image/png" }));
    if (!file || shares) {
      return h(
        "button",
        {
          class: vertical ? "btn primary" : "btn",
          type: "button",
          disabled: !file,
          onclick: async () => {
            if (file && (await shareCard(file)) === "shared") close();
          },
        },
        `${shares ? "Сподели" : "Свали"} ${vertical ? "сторито" : "картинката"}`,
      );
    }
    return h(
      "a",
      {
        class: vertical ? "btn primary" : "btn",
        href: cardPath(issue, run.trail, run.points, vertical),
        download: file.name,
      },
      vertical ? "Свали сторито" : "Свали картинката",
    );
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text.peek() || (await shareText(run.id, day)));
      said.set("Копирано.");
    } catch {
      said.set("Не успяхме да го копираме. Маркирай текста по-горе и го копирай.");
    }
  };
  // A story is a picture alone. Let the player add the actual result link as a sticker.
  async function copyStoryLink() {
    let url = "";
    try {
      url = await shareURL(run.id);
      await navigator.clipboard.writeText(url);
      storyNote.set("Връзката е копирана.");
    } catch (err) {
      storyNote.set(url || errorText(err));
    }
  }
  const canShare = typeof navigator.share === "function";
  const box = sheet({ class: "share-sheet", title: "Сподели резултата" }, () => [
    formats(),
    () => {
      const vertical = story();
      const file = vertical ? portrait() : card();
      return h(
        "div",
        { class: "share-card-box" },
        file
          ? h("img", {
              class: vertical ? "share-card share-story" : "share-card",
              src: cardPath(issue, run.trail, run.points, vertical),
              alt: `АЛМАНАХ, Брой ${issue}, ${dateWords(t.day)}, ${pointsWords(run.points)}`,
              width: vertical ? 1080 : 1200,
              height: vertical ? 1920 : 630,
            })
          : // The card's room from the start, so that nothing moves as it comes.
            h(
              "div",
              { class: vertical ? "share-card share-story share-wait" : "share-card share-wait" },
              vertical
                ? h(
                    "p",
                    { class: "share-note", role: "status" },
                    file === null ? "Сторито не се зареди." : "Подготвяме сторито…",
                  )
                : tiles(run.trail, t.chapters ?? []),
            ),
      );
    },
    () => (story() ? null : h("pre", { class: "share-text" }, () => text() || shareWords(day, "…"))),
    h("div", { class: "share-ways" }, () => {
      if (story()) {
        const file = portrait();
        if (file === null)
          return h("button", { class: "btn", type: "button", onclick: () => load(true) }, "Опитай пак");
        return [
          pictureAction(file, true),
          h("button", { class: "link tap", type: "button", onclick: copyStoryLink }, "Копирай връзка"),
        ];
      }
      return [
        canShare ? h("button", { class: "btn primary", type: "button", onclick: send }, "Сподели") : null,
        h("button", { class: canShare ? "btn" : "btn primary", type: "button", onclick: copy }, "Копирай текста"),
        () => {
          const file = card();
          return file === null ? null : pictureAction(file, false);
        },
      ];
    }),
    () => {
      const note = story() ? storyNote() : said();
      return note ? h("p", { class: "share-said", role: "status" }, note) : null;
    },
    h("p", { class: "small share-note" }, () =>
      story()
        ? "Добави връзката към сторито, за да играят и приятелите ти."
        : "Отговорите не се виждат. Който отвори връзката днес, играе същия брой.",
    ),
  ]);
}

/** Yesterday's issue finished after midnight (`t.late`): in the asks' place, today's issue, out already, and the way
 * to it. */
function onToToday(t: Today, today: () => void): Child {
  const next = new Date(`${t.day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const day = next.toISOString().slice(0, 10);
  return h(
    "section",
    { class: "sect tomorrow" },
    h("div", { class: "sect-head" }, h("h2", null, "Днес")),
    h(
      "div",
      { class: "tomorrow-row" },
      h("b", { class: "tomorrow-n" }, day.slice(8).replace(/^0/, "")),
      h(
        "p",
        { class: "tomorrow-words" },
        h("b", null, `Брой ${issueOf(day)} за ${weekday(day).toLowerCase()}`),
        " вече излезе.",
      ),
    ),
    h("button", { class: "btn", type: "button", onclick: today }, "Към днешния брой"),
  );
}

/** Under the result, the asks that come with it: a guest's to keep the game (keep.ts: what it risks till then,
 * `stake`) and, where it isn't on yet, the reminder's (`ask`; null where the result's action is the ask, or the way
 * out of an app's browser): nothing else, and nothing at all when neither is asked (`.asks:empty`). */
function asks(
  stake: () => string | null,
  ask: { view: Child; mailing: () => boolean } | null,
  signedIn: () => void,
): Child {
  // The ask by mail asks a guest for the email itself: the line to keep the game steps aside for it.
  return ask ? h("section", { class: "sect asks" }, keepLine(stake, ask.mailing, signedIn), ask.view) : null;
}

/** The news of a game whose result was never on screen (`t.untold`; of `run` only, if given: the day's, under its
 * result; another's under „От последната ти игра“), told once: the next drawing of Днес has none. */
function untold(t: Today, run?: number): Child {
  const id = t.untold;
  if (!id || (run !== undefined && id !== run)) return null;
  t.untold = undefined;
  return news(id, { late: { title: run ? "" : "От последната ти игра" } });
}

/** A moment's time of day in Bulgaria: „00:15“. */
function clockAt(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", minute: "2-digit" }).format(
    new Date(ms),
  );
}

/** Where the reminder's asks are kept, on this device (notifications are a device's): lib/keep.ts, RemindAsks. */
const remindKey = "almanac.remind-ask";

/** The day played, in its card for tomorrow: shall we remind the player? By notification where one can come and isn't
 * on yet. Where none can (an iPhone in a browser tab, a browser without them, or one told to refuse them, there and
 * then too), by mail (keep.ts, mailAsk: a guest's email, proved by its code, keeps the game as well), unless it's on
 * already; never in an app's own browser, where the way out to the phone's leads (keep.ts, exitWay). At most three times,
 * and never twice in a day. `mailing`: the ask by mail is asking a guest for an email, or was told „Не сега“ today
 * (one „Не сега“ is enough for the email asked for both ways). */
function remindAsk(
  day: string,
  stake: () => string | null,
  signedIn: () => void,
  introduce = false,
): { view: Child; mailing: () => boolean; showing: () => boolean; deciding: () => boolean } {
  let asked = remindAsks(null);
  try {
    asked = remindAsks(localStorage.getItem(remindKey));
  } catch {
    // no storage here: ask
  }
  const save = (next: RemindAsks) => {
    asked = next;
    try {
      localStorage.setItem(remindKey, JSON.stringify(next));
    } catch {
      // not kept: asked (and counted) again next time
    }
  };
  const refused = () => typeof Notification !== "undefined" && Notification.permission === "denied";
  const by = signal<"push" | "mail" | null>(pushable() && !refused() ? "push" : app ? null : "mail");
  // "deciding": whether to ask is still being found out (notifications on already? the mail on?).
  const state = signal<"deciding" | "ask" | "on" | "gone">("gone");
  const mailNo = signal(asked.mailNo === day);
  const mailing = () => by() === "mail" && (state() === "ask" || mailNo()) && !user()?.email;
  const showing = () => state() === "ask" || state() === "on";
  const deciding = () => state() === "deciding";
  if (asked.n >= 3 || asked.day === day || !by.peek()) return { view: null, mailing, showing, deciding };
  const ask = () => state.set("ask");
  const gone = () => state.set("gone");
  if (by.peek() === "push") {
    state.set("deciding");
    pushOn().then((on) => (on ? gone() : ask()), gone);
  } else if (user.peek()?.email) {
    state.set("deciding");
    api<{ day: boolean; can: boolean }>("GET", "/api/mail/prefs").then((p) => (p.can && !p.day ? ask() : gone()), gone);
  } else ask();
  const error = signal("");
  const yes = async () => {
    error.set("");
    try {
      const why = await turnOn();
      if (!why) {
        save(remindAnswered(asked, "push", day, true));
        state.set("on");
      } else if (refused() && !app) {
        // Told no just now: the mail, then, an ask of its own.
        error.set(why);
        by.set("mail");
      } else error.set(why);
    } catch (err) {
      reportProblem(`reminder ask: ${(err as Error).name}: ${(err as Error).message}`);
      error.set("Не успяхме да включим напомнянията. Опитай пак.");
    }
  };
  const no = () => {
    const how = by.peek() ?? "mail";
    save(remindAnswered(asked, how, day, false));
    mailNo.set(how === "mail");
    state.set("gone");
  };
  const view = () => {
    if (!showing()) return null;
    if (state() === "on")
      return h(
        "p",
        { class: "muted", role: "status" },
        "Готово. Ще ти напомняме около часа, в който играеш, ако броят още те чака.",
      );
    if (by() === "mail")
      return [
        () => error() && h("p", { class: "muted" }, error()),
        mailAsk({
          stake,
          no,
          introduce,
          signedIn,
          yes: () => save(remindAnswered(asked, "mail", day, true)),
        }),
      ];
    return [
      h(
        "p",
        { class: "muted" },
        // On the first results, first that the ten are new every day (daily).
        introduce ? `${daily} ` : null,
        "Да ти напомняме, ако броят още те чака? Веднъж на ден, около часа, в който играеш.",
      ),
      h(
        "div",
        { class: "remind-actions" },
        h("button", { class: "btn", type: "button", onclick: yes }, "Напомняй ми"),
        h("button", { class: "link tap", type: "button", onclick: no }, "Не сега"),
      ),
      () => error() && h("p", { class: "bad", role: "alert" }, error()),
    ];
  };
  return { view, mailing, showing, deciding };
}
