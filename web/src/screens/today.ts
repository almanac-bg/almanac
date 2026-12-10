// Днес, the first of the three places: the day's issue, on the stage. Its masthead („Брой 9 · петък“), the date set
// large, the issue's dial with „Играй“ in its middle (left half-way, its answers so far and „Продължи“; come by a
// shared day's link, the shared answers on it), and the friends who've played. A new visitor has the cover alone; a
// player has under it what waits, a line each (no streak block: the v7 mockup). Once the day is played, the issue is
// its result (as it lands, and on every later visit): the cover played, the score in the middle of its dial, what it
// left in the book in a line („Знаеш 8. Другите 2 са в молив…“) and the streak with today's in it, a grade risen on
// paper (game/news.ts), the day's card as it goes (game/share.ts), the reminder's ask, the day's rivals (the friends
// who played it, each against the player: rivals) and the player's place in all България. A wrong game is never
// celebrated. Once the day is played, the result's action is Повторение while facts in pencil are back today, else
// sharing. Once, in what waits: what came of the days just missed. Once, over the day:
// what came of a step just taken (a profile signed in to, a game brought here). In an app's own browser the result's action
// is the way out to the phone's browser with the game (keep.ts, exitWay), and the cover has a line for a game kept
// there; a game brought here by it (its token in the address's fragment: takeHand) lands on the result, whose action
// is then the ask to keep it and be reminded.

import { endedElsewhere } from "../fresh.ts";
import { dial, knowDial } from "../game/dial.ts";
import type { EveningLine } from "../game/evening.ts";
import { type FriendDay, firstNames, shortName } from "../game/knew.ts";
import { issueMarks, type LinkDare } from "../game/link.ts";
import { news } from "../game/news.ts";
import { answerWords } from "../game/questions.ts";
import { land, opensReview, reviewSheet } from "../game/results.ts";
import { getReady, leftLine, playRun, shownHere, starting } from "../game/run.ts";
import { cardPath, type DayLink, shareLink as dayLink, type SharedDay, shareDay } from "../game/share.ts";
import type { Board, Mark, Reviewed, Score, State } from "../game/types.ts";
import { api, errorText, keepAnswer, lastOf, serverNow } from "../lib/api.ts";
import { boot } from "../lib/boot.ts";
import { dayInBulgaria, hourInBulgaria } from "../lib/day.ts";
import { type Child, h, lifetime, listen, onCleanup, type Signal, signal, slot, when } from "../lib/dom.ts";
import { handToken } from "../lib/embedded.ts";
import { reportProblem } from "../lib/errors.ts";
import { onStage } from "../lib/heat.ts";
import { type RemindAsks, remindAnswered, remindAsks } from "../lib/keep.ts";
import { ordinal } from "../lib/ordinal.ts";
import { pushable, pushOn, turnOn } from "../lib/push.ts";
import { go, goBack, hold, release, title } from "../lib/router.ts";
import {
  count,
  dateWords,
  issueOf,
  namesWords,
  notPlayedWords,
  onDay,
  quoted,
  stakeHour,
  stakeWords,
  weekday,
} from "../lib/words.ts";
import { cover, notice, player, playing, user } from "../state.ts";
import { avatar, chapterName, dayMasthead, failure, formatNumber, glyph, rosette, textWords } from "../ui.ts";
import { eveLine, lastNight } from "./evening.ts";
import { monthName } from "./friends.ts";
import { pendingGroup } from "./group.ts";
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
  /** The issue's chapters, in the order its ten are asked (play.IssueChapters): the issue's dial. */
  chapters?: string[] | null;
  /** On a national day or a name day, its name (bank.DayName: „Освобождението“, „Никулден“): the cover's masthead
   * says it, and the share after the issue. */
  national?: string;
  streak: number;
  /** Whether this week would still forgive a day missed (play/runs.go: two a week). */
  spare?: boolean;
  /** A day just missed that the week forgave (the last 3 days). */
  forgiven?: string;
  /** A streak that just ended (the last 3 days): the day missed that ended it. How many days it had is never said. */
  ended?: { on: string };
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
  /** Back after days away, the streak ended since (play.BackFrom): the last day played (no streak's number), said
   * once. */
  back?: { last: string };
  /** Yesterday's issue left half-way before midnight, while it can still be finished (play.Unfinished, DayGrace): its
   * day, issue, chapters and run, and until when (ms). Днес offers it first. */
  yesterday?: { day: string; issue: number; national?: string; chapters: string[] | null; run: State; until: number };
  /** Once the ten are played, how many facts in pencil come back today (play.RecallDue): the result's action. */
  recall?: number;
  /** Once today's Повторение is played too, how it went (play.RecalledOn): the line under the result's dial says it. */
  recalled?: { right: number; of: number };
  /** Before the ten are played, how many facts in pencil come back after them (play.RecallAhead): the cover says so. */
  pencil?: number;
  /** The day shared by the link the player's ten came by (play.ViaOf: runs.via), someone else's: on every device and
   * every visit, its sharer the rival of one with no friends, and the ask to be friends (`sent`: asked already). */
  via?: Shared & { sent?: boolean };
  /** Before the ten are played, a friend's answer to the question the player's shared link carries (play.Answered). */
  answered?: { name: string; face: number; right: boolean };
  /** Once the ten are played, the friends who haven't yet (play.NotPlayed): named under the rivals. */
  notPlayed?: string[] | null;
  /** Днес drawn for yesterday's issue (lateView): until when it can be finished, and the way on to today's. */
  late?: { until: number; today: () => void };
  /** Вечерта (play.EveningLine): tonight's, on the result; the player's place last night, on the cover. */
  evening?: EveningLine;
}

/** The day as Днес's page came with it (server/pages.go): its first draw, without asking; every later one asks. */
let inPage = boot.day as Today | undefined;

/** A day shared (server/share.go): its day, its issue, and its shape (play.Share: each of the ten, '1' right, '2'
 * близо, '0' wrong, '3' one that counts for nobody); its link as the answers and a request send it („13-k4f2m7qa“),
 * and whether it's the player's own; the sharer's first name ("" for „Някой“) and the question it carries, if it does
 * (play.Asked: its place in the issue, its chapter, how many in a hundred know it, −1 for too few to say). */
interface Shared {
  day: string;
  issue: number;
  shape: string;
  link: string;
  mine?: boolean;
  name?: string;
  /** The named sharer's face (play.Share.Face). */
  face?: number;
  asked?: { n: number; chapter: string; known: number };
}

/** The dare a shared day's link carries (link.ts), if it carries a question and isn't the player's own. */
function dareOf(shared: Shared | null): LinkDare | undefined {
  if (!shared?.asked || shared.mine) return undefined;
  const { n, known } = shared.asked;
  const marks = [...shared.shape];
  const rights = marks.filter((c) => c === "1").length;
  return { n, known, name: shared.name ?? "", face: shared.face, rights, of: marks.filter((c) => c !== "3").length };
}

/** A finished run as the issue has it (its trail in the issue's order: link.ts, issueMarks). */
const inIssue = (run: State): State =>
  run.first === undefined ? run : { ...run, trail: issueMarks(run.trail, run.first) as Mark[] };

/** A shared day's score in words, from its shape: „2 от 10“, never parted at a line's end. */
const sharedWords = (shape: string) =>
  `${[...shape].filter((c) => c === "1").length} от ${[...shape].filter((c) => c !== "3").length}`;

/** The day shared by the link the page was opened at, until Днес has taken it (sharedDay). */
let sharedIn = (boot.shared as Shared | undefined) ?? null;

/** A shared day's link (/d/<issue>-<code>), opened: Днес, which says the day shared once (today). The address
 * becomes Днес's, so that a reload, or the address copied from the bar, is the day's and not the share's. */
export function sharedDay(): Child {
  go("/", true);
  return null;
}

/** Each day played's questions gone over (its review), asked for once: the tenth's line and the dialog „Прегледай
 * въпросите“ opens all read the one answer. */
const reviews = new Map<number, Promise<Reviewed[]>>();
const reviewOf = (run: number): Promise<Reviewed[]> => {
  let r = reviews.get(run);
  if (!r) {
    r = api<{ questions: Reviewed[] }>("GET", `/api/runs/${run}/review`).then((x) => x.questions);
    reviews.set(run, r);
    r.catch(() => reviews.delete(run));
  }
  return r;
};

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
  // The question it carries, if it does: the run it deals first has the dare over it (playRun, link.ts).
  const dare = dareOf(shared);
  const linked = (t: Today) =>
    dare ? { ...dare, guest: !user.peek()?.email, day: t.day, national: t.national } : undefined;
  // Whoever shared it asked to be friends from here (askSharer): for the page's life, over every redraw of the result.
  const sharerAsked = signal(false);
  // A profile just deleted, or a game just brought here, is said once, over the day.
  let bye = notice.peek();
  notice.set("");
  // A profile signed out here by another device (fresh.ts): said once, with the way back in.
  let ended = endedElsewhere();
  // The game's mails link here with ?from=mail (server/streakmail.go, daymail.go): their reader has a profile.
  const fromMail = new URLSearchParams(location.search).get("from") === "mail";
  if (fromMail) history.replaceState(history.state, "", "/");
  // A game brought from an app's own browser: its token in the address's fragment (keep.ts, exitWay), taken out of
  // the address at once and taken here (takeHand), not in an app's browser (the one it came from, reloaded).
  const hand = handToken(location.hash);
  if (hand) history.replaceState(history.state, "", `${location.pathname}${location.search}`);
  // Днес comes on the stage at once, and stays there under whatever it shows (a game brought here, what went wrong):
  // its first paint never flashes the old page before the cover.
  onStage("h1");
  const screen = slot(() => h("p", { class: "muted" }, "…"));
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
      // Come by a link that carries a question, that day, its ten not begun (and the link not the player's own):
      // straight onto the question, the first of the day; no cover, no count. Not while yesterday's ten wait to be
      // finished (just after midnight): those first, as ever, and the link's question with today's (start sends it).
      if (dare && shared?.day === t.day && !t.run && !t.yesterday) return straight(t);
      // Yesterday's issue left half-way just before midnight, while the game lets it be finished: offered first.
      const view = lateView(t) ?? t;
      const run = view.run;
      // A question this tab was showing has its time running (a reload): straight back into it. Otherwise (another
      // device, or tab) the day left half-way waits on Днес for „Продължи“: no question's time starts without a tap.
      if (run && !run.done && run.question && shownHere(run.id))
        screen.show(() => playRun(run, (s) => home(view, s, true), undefined, via, linked(view)));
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
    // On to today's: the day asked for again (its streak, its board and friends as they are now, after yesterday's).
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
      board: { day: y.day, players: 0, of: y.run.total - (y.run.void ?? 0) },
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
        if (!now.done && now.question) {
          screen.show(() => playRun(now, (s) => home(t, s, true), undefined, via, linked(t)));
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
            // Yesterday's goes on where it stopped; today's is the one the player has, or a new one.
            const s =
              t.late && left
                ? await api<State>("GET", `/api/runs/${left.id}`)
                : await api<State>("POST", "/api/day", { via });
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
            screen.show(() => playRun(s, (end) => home(t, end, true), undefined, via, linked(t)));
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
  // Straight onto a shared link's question (load): the day's run, made by the link, played at once, a guest made
  // first if need be. Should it fail, the cover, with what went wrong.
  const straight = async (t: Today) => {
    hold(true);
    screen.show(starting);
    try {
      await player();
      const s = await api<State>("POST", "/api/day", { via });
      if (life.aborted) return;
      // Midnight passed meanwhile: the day dealt is the new one's, which the link isn't for: Днес drawn for it.
      if (s.day && s.day !== t.day) {
        release();
        load();
        return;
      }
      screen.show(() => playRun(s, (end) => home(t, end, true), undefined, via, linked(t)));
      scrollTo(0, 0);
    } catch (err) {
      if (life.aborted) return;
      failed = errorText(err);
      back(t);
    }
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
    const out = ended && !user.peek();
    ended = false;
    const said =
      bye ||
      notice.peek() ||
      (out ? "Тук вече не си в профила си: излизането беше от друго устройство. Влез пак с имейла си." : "") ||
      (shared && shared.day !== t.day && !run?.done ? `Брой ${shared.issue} вече мина. Ето днешния.` : "");
    bye = "";
    notice.set("");
    // Over the day, only what came of the player's own step; others' news is Приятели's (its dot, its lines). Said as
    // a line on the stage, as every line of the page is (never a slip of paper over it).
    const notices = [
      said ? h("p", { class: "said-line", role: "status" }, said) : null,
      // Come from the streak's mail to a browser signed out, or signed out by another device: the way in, open.
      (fromMail || out) && !user.peek()?.email ? haveProfile(load) : null,
    ];
    // What came of the days just missed, once, before the day is played: a line of what waits. The result has the
    // streak with today's, and nothing of the days missed, so there it's only kept as told. On an evening the streak
    // ends at midnight without the day, that's the line, and what came of the days missed waits, untold, for another
    // visit.
    const streakSaid = !run?.done && t.streak >= 1 && endsTonight(t) ? null : streakNotice(t);
    // Come by that day's shared link, the score shared stays on the result, beside the player's own (played just now,
    // or before the link was opened): for the page's life, and, the ten dealt by it, as the server keeps it (t.via) on
    // every visit and device (review 2026-12-10: a reload lost the sharer).
    const sharedNow = shared?.day === t.day ? shared : (t.via ?? null);
    if (t.via?.sent && !sharerAsked.peek()) sharerAsked.set(true);
    if (run?.done) return result(t, inIssue(run), just, notices, load, sharedNow, sharerAsked);
    const first = !user.peek();
    const marks = run?.trail ?? [];
    onStage("h1");
    // Днес's budget (DESIGN.md): the issue, its action in its dial, and what waits for the player, a line each.
    return h(
      "section",
      { class: first ? "screen today first" : "screen today" },
      issue(
        t,
        marks,
        sharedNow,
        h("button", { class: "issue-go", onclick: start(t) }, begun(run) ? "Продължи" : "Играй"),
      ),
      h(
        "div",
        { class: "today-side" },
        issueGo(marks.length, failed, first, () => {
          failed = "";
        }),
        h("div", { class: "notices" }, notices),
        first ? null : waiting(t, marks.length, streakSaid),
        first ? null : untold(t),
      ),
    );
  }
}

/** What waits for the player under the issue, a line each with a face or a mark (the v7 mockup's): the streak's word
 * (what came of the days just missed, `said`; or, from the evening, that it ends at midnight without the day), a
 * friend's answer to the question the player shared, the facts in pencil that come back after the ten, last night's
 * place in Вечерта. Nothing at all when nothing waits. */
function waiting(t: Today, at: number, said: StreakSaid | null): Child {
  const line = (mark: Child, ...words: Child[]) =>
    h("li", null, mark ?? h("span", { class: "w-mark" }), h("span", null, words));
  const streak = (n: number) => h("span", { class: "w-mark streak", "aria-hidden": "true" }, String(n));
  const pencil = t.late ? 0 : (t.pencil ?? 0);
  const a = t.answered;
  const lines = [
    said
      ? line(t.forgiven ? streak(t.streak) : null, h("span", { role: "status" }, said.long))
      : !t.late && t.streak >= 1 && endsTonight(t)
        ? line(streak(t.streak), stakeWords(t.streak, false, hourInBulgaria()))
        : null,
    a && !at
      ? line(
          avatar(a.face, { size: "s", name: a.name }),
          h("b", null, shortName(a.name)),
          a.right ? " отговори на въпроса ти: знаеше го." : " отговори на въпроса ти: не го знаеше.",
        )
      : null,
    pencil
      ? line(
          h("span", { class: "w-mark pen", "aria-hidden": "true" }, "✎"),
          h("b", null, pencil === 1 ? "1 факт" : `${pencil} факта`),
          pencil === 1 ? " в молив се връща след десетте." : " в молив се връщат след десетте.",
        )
      : null,
    t.late ? null : lastNight(t.evening),
  ].filter(Boolean);
  return lines.length ? h("ul", { class: "waits" }, lines) : null;
}

/** The day's ten, not played yet, as the day's issue, on the stage: its masthead (the issue's number, the weekday, a
 * national day's name), the date set large, and the issue's dial: the ten in the order asked, each its heat and
 * chapter's glyph, the action (`go`) in its middle. Under it what the ten are, and who of the player's friends has
 * played (by name, never how they did: that's for after). Left half-way (`marks`), the dial has the answers so far and
 * the line says where the player stopped. Come by a shared day's link (`shared`), how whoever shared it did, and the
 * question is the player's. */
function issue(t: Today, marks: Mark[], shared: Shared | null, go: Child): Child {
  const players = t.board.players;
  const at = marks.length;
  // A question of it with its time running (shown on another device, or left): the line says so (leftLine).
  const running = t.run && !t.run.done && t.run.question?.n === at ? t.run.question.leftMs : 0;
  const lead = shared && !at ? shared : null;
  const order = t.chapters?.length ? t.chapters : [];
  const [, , date = 1] = t.day.split("-").map(Number);
  const sharedMarks: Mark[] = lead
    ? [...lead.shape].map((c) => ({ right: c === "1", close: c === "2", void: c === "3" }))
    : [];
  // Friends by their first names, in the alphabet's order, never the board's: who played is said, not how they did.
  const friends = (t.friends ?? []).filter((f) => !f.me).map((f) => f.name);
  friends.sort((a, b) => a.localeCompare(b, "bg"));
  const played = firstNames(friends);
  return h(
    "div",
    { class: "issue day" },
    masthead(t),
    h(
      "h1",
      { class: "issue-date" },
      h("time", { datetime: t.day }, `${date}\u00a0${dateWords(t.day).split(" ")[1] ?? ""}`),
    ),
    lead
      ? h(
          "h2",
          { class: "issue-lead" },
          lead.name ? avatar(lead.face, { size: "s", name: lead.name }) : null,
          h("span", null, h("b", null, lead.name || "Някой"), ` позна ${sharedWords(lead.shape)}. А\u00a0ти?`),
        )
      : null,
    dial(order, at ? issueMarks(marks, t.run?.first) : sharedMarks, go, "issue-dial"),
    h(
      "p",
      { class: "issue-deck" },
      t.late
        ? `Вчерашният брой. Довърши го до ${clockAt(t.late.until)}.`
        : at
          ? leftLine(at, 10, running)
          : "Едни и същи 10 въпроса за цяла България",
    ),
    played.length
      ? h(
          "p",
          { class: "issue-played" },
          h("b", null, namesWords(played)),
          played.length === 1 ? " вече игра" : " вече играха",
        )
      : players >= crowdFrom && !at && !t.late
        ? h("p", { class: "issue-played" }, `Днес играха ${formatNumber(players)}\u00a0души`)
        : null,
  );
}

/** The issue's masthead, over its cover and its result (ui.ts, dayMasthead): its weekday and the day's name, else
 * its number (yesterday's, finished late, says so under the dial). */
const masthead = (t: Today): HTMLElement => dayMasthead(t.day, t.national, t.issue ?? issueOf(t.day));

/** From how many players today's count is said on the cover: below it, a count says little but that it's early. */
const crowdFrom = 100;

/** Under the issue's dial (whose middle has the action): what went wrong starting it (`error`: gone, and `clear`ed, as
 * the line comes back), and for a new visitor the way out of an app's own browser and that it needs no profile. */
function issueGo(at: number, error: string, first: boolean, clear: () => void): Child {
  const back = signal(false);
  if (error)
    listen(window, "online", () => {
      clear();
      back.set(true);
    });
  return [
    first && !at ? coverExit() : null,
    error ? h("p", { class: "bad", role: "alert", hidden: back }, error) : null,
    first && !at ? h("p", { class: "issue-words" }, "Без регистрация.") : null,
  ];
}

/** Whether the streak ends at midnight without today's issue, and it's the evening (stakeWords): no day left to forgive. */
const endsTonight = (t: Today) => t.streak >= 1 && !(t.spare ?? true) && hourInBulgaria() >= stakeHour;

/** How many a day's right answers are out of: all but those that count for nobody (Mark.void). */
const outOf = (s: State) => s.total - (s.void ?? 0);

/** The right answers that make a good day, whose result is on the night (the v7 mockup's `score >= 7`). */
const goodDay = 7;

/** The day played, as a page (the v7 mockup's result), in its budget's order (DESIGN.md, „The result“), the HTML's
 * order too. The left page the player's own day: the masthead and the dial with the score in its middle, what's in
 * ink now and what's in pencil („Знаеш 8. Другите 2 са в молив…“), the streak with today's („30 дни поред“), a grade
 * risen (its seal on paper), the action (Повторение while facts in pencil are back), the day's card as it goes with
 * „Изпрати“, the ink the day wrote, „Прегледай въпросите“. The right page the others': the day's rivals, how all of
 * България did, the friends who haven't played and the way to send them the question, Вечерта tonight, the place in
 * all of България, and one ask at a time under it all (the reminder's; a group come by its link is the action).
 *
 * The questions and their facts are in the questions' dialog (results.ts, reviewSheet), opened by „Прегледай
 * въпросите“, by a tap on the score, and by a segment of the dial, at its question. As it's played (`just`), it lands
 * (feel.ts) and what it brought is told; on a later visit it is as it is. A wrong game is never celebrated. */
function result(
  t: Today,
  run: State,
  just: boolean,
  notices: Child[],
  reload: () => void,
  shared: Shared | null = null,
  sharerAsked = signal(false),
): Child {
  // A good day (7 right or more) on the night of the climb's top, the tenth's black; else on the blue where it began,
  // as the v7 mockup has it (`heat(good ? "h4" : "h1")`). Never pink or fire: muted words fail to read on them.
  onStage(run.rights >= goodDay ? "h4" : "h1");
  const fresh = signal<Today>(t);
  // The day's questions, once they're here (none right, those missed): set before what waits for them is drawn
  // (known, below), so it's drawn with them.
  const questions = signal<Reviewed[] | null>(null);
  const review = reviewOf(run.id);
  review.then(questions.set, () => {});
  // Just played, what goes under the score waits for what the game brings, each come or failed: the day as it stands
  // (the streak with today's, which the share says; the board), what it wrote in the book (news) and its questions
  // (those missed). Then it's drawn whole, so nothing under the score is pushed down as it comes. On a later visit,
  // the day is known, and it's drawn at once.
  const known = signal(!just);
  let newsIn = () => {};
  if (just)
    Promise.allSettled([
      t.late ? null : api<Today>("GET", "/api/day"),
      new Promise<void>((done) => {
        newsIn = done;
      }),
      review,
    ]).then(([day]) => {
      if (day.status === "fulfilled" && day.value) fresh.set(day.value);
      known.set(true);
    });
  const of = outOf(run);
  const perfect = of > 0 && run.rights === of;
  // None right: the questions missed and their facts, open right under the score, the rest a tap away.
  const zero = of > 0 && run.rights === 0;
  // None right: the questions missed, under the score, once they're here (none, while the review hasn't come: the
  // button „Прегледай въпросите“ stays, to ask for them again).
  const missedList = () => (zero ? questions() : null);
  // Come by that day's link, someone else's: while the player has no friends, the sharer is their rival for the day,
  // and the one way to them (askSharer).
  const sharer = shared && !shared.mine ? askSharer(shared, sharerAsked) : null;
  // The day's questions in their dialog, at one of them (`at`: a segment's); asked again if they failed (reviewOf
  // keeps only a review that came). With them, how the friends who finished the day did with each, asked each time it
  // opens (a friend may have played since); not asked of a player without friends.
  const openReview = (at?: number) =>
    reviewSheet({
      load: () => reviewOf(run.id),
      of: `Брой ${t.issue ?? issueOf(t.day)} · ${dateWords(t.day)} · ${run.rights} от ${of}`,
      at,
      friends:
        fresh.peek().befriended === false && !fresh.peek().friends?.length
          ? undefined
          : () => api<{ friends: FriendDay[] }>("GET", `/api/runs/${run.id}/friends`).then((r) => r.friends),
    });
  const order = t.chapters ?? [];
  // The streak with today's, the game's stake, and the reminder's ask. A guest in an app's own browser has the way out
  // for the action. None for yesterday's issue finished late: the way on to today's is in their place.
  const streak = () => (just && fresh() === t ? 0 : fresh().streak);
  const stake = keepStake(
    () => (streak() >= 2 ? 2 : 1),
    () => streak(),
  );
  const guest = !user.peek()?.email;
  const away = !!app && guest;
  // A first day (as the server says, or a game just handed in from an app's browser): keeping the game is the action,
  // right under the score; any other day the ask is the last thing on the page.
  const askFirst = !away && guest && (handedIn.peek() || t.firstDay !== false);
  const ask = away || t.late ? null : remindAsk(t.day, stake, reload, askFirst);
  const waiting = pendingGroup();
  // The facts in pencil back today (Повторение), the result's action: the day's own, after its ten. None for
  // yesterday's issue finished late, whose way on is today's.
  const recall = () => (away || t.late ? 0 : (fresh().recall ?? 0));
  // Sending the day (its link, the card its preview shows): „Изпрати“, and „Прати им въпроса“ to the friends who
  // haven't played.
  const sender = sendDay(run, t, streak);
  // 1. The score in the middle of the issue's dial, its ten as they went round it, under the masthead as the cover had
  // it: the cover, played. A tap on it opens the questions.
  const score = h(
    "h1",
    { class: "score" },
    h("b", { class: "score-n" }, String(run.rights)),
    h("span", { class: "score-of" }, `от ${of}`),
  );
  // Come by someone's link, a player with friends: how the sharer did, by name, under the score (one with none has
  // them for a rival: rivals).
  const sharedLine = () =>
    shared && !shared.mine && !(fresh().befriended === false && !fresh().friends?.length)
      ? h("p", { class: "score-shared" }, h("b", null, shared.name || "Някой"), ` изкара ${sharedWords(shared.shape)}.`)
      : null;
  const hero = h(
    "section",
    { class: "result-head" },
    masthead(t),
    dial(order, run.trail, score, "result-dial", (n) => openReview(n)),
    h("p", { class: "after-line" }, () => afterWords(run, fresh().recalled)),
    // Under the dial, with what goes under the score (known).
    when(known, () => [t.late ? null : () => streakLine(fresh().streak), sharedLine]),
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
  // A grade risen, the result's one big moment: first, right under the score, on paper. Of what the day wrote in the
  // book, nothing else: the line under the dial says it (the v7 mockup has no card of it). Asked on every visit: a
  // grade risen is told once (play.NewsOf).
  const best = signal<Child>(null);
  const told = news(run.id, { bestTo: best.set, risenOnly: true, settled: newsIn });
  // The action: the way out of an app's own browser; or the facts in pencil back today; and a group come by its link,
  // waiting for the day to be played (group.ts), its way in (DECISIONS: „Влез в групата“ as the result's action; review
  // 2026-12-10: it stood at the foot, under „Още нямаш приятели“). Then the day's card and „Изпрати“ (a slab while it's
  // the one action, else an outline).
  const action = h(
    "div",
    { class: "result-action" },
    away ? exitWay(stake) : () => (recall() ? recallGo(recall()) : null),
    waiting && !t.late ? groupGo(waiting) : askFirst ? asks(stake, ask, reload) : null,
  );
  // The left page is the player's own day; the right page is the others', the rivals and the place. On a phone, one
  // column in that order.
  return h(
    "section",
    { class: "screen result summary spread" },
    h(
      "div",
      { class: "result-main page-1" },
      h("div", { class: "notices" }, notices),
      hero,
      when(known, () => [
        best,
        zero ? missed(missedList, () => openReview()) : null,
        action,
        t.late
          ? null
          : shareBlock(run, t, known, sender, () => away || !!recall() || !!waiting || (askFirst && !!ask?.showing())),
        told,
        // The day's questions, the player's own day's: on its page, never under the board. None right: the first
        // questions are open under the score already, with the way to them all there (once they came).
        () => (missedList()?.length ? null : reviewButton(() => openReview())),
        // Yesterday's issue finished after midnight: on to today's.
        t.late ? onToToday(t, t.late.today) : null,
      ]),
    ),
    h(
      "div",
      { class: "result-side page-2" },
      // 3. The day's rivals, the player's friends who played it, the friends who haven't, Вечерта tonight, and where the
      // player stands in all of България (none for yesterday's issue finished late: Днес hasn't its board).
      t.late ? null : () => rivals(fresh(), run, sharer, shared, sender.send, !!waiting),
      t.late ? null : () => eveLine(fresh().evening),
      t.late ? null : () => placeLine(fresh().board),
      // 4. One ask at a time: the reminder's (a guest's by mail keeps the game too), unless a group waiting is the
      // action, or the ask is under the score already.
      when(known, () => (t.late || waiting || askFirst ? null : asks(stake, ask, reload))),
    ),
  );
}

/** What the day left in the book, under the dial (the v7 mockup's): „Знаеш 8. Другите 2 са в молив и се връщат след
 * седмица.“; ten of ten, „Знаеш и десетте.“ (of those that count); none right, all in pencil. A close one is pencil
 * too, said once: „Един от тях беше близо.“ Today's Повторение played (`recalled`) with a fact of it in ink, that too,
 * the pencil's week left unsaid: „Знаеш 8. Другите 2 са в молив. От повторението: 2 от 3 вече с мастило.“ */
function afterWords(run: State, recalled?: { right: number; of: number }): string {
  const inked = recalled && recalled.right > 0 ? recalled : null;
  const of = outOf(run);
  const rest = of - run.rights;
  const close = run.trail.filter((m) => m?.close && !m.right && !m.void).length;
  const known =
    run.rights === 0
      ? ""
      : run.rights === of
        ? `Знаеш ${of === 10 ? "и десетте" : `всичките ${of}`}.`
        : `Знаеш ${run.rights}.`;
  const pencil =
    rest === 0
      ? ""
      : run.rights === 0
        ? `И ${rest === 10 ? "десетте" : `всичките ${rest}`} са в молив и се връщат след седмица.`
        : rest === 1
          ? `Другият е в молив${inked ? "." : " и се връща след седмица."}`
          : `Другите ${rest} са в молив${inked ? "." : " и се връщат след седмица."}`;
  const near =
    close === 1 ? (rest === 1 ? "Беше близо." : "Един от тях беше близо.") : close ? `${close} от тях бяха близо.` : "";
  const back = inked ? `От повторението: ${inked.right} от ${inked.of} вече с мастило.` : "";
  return [known, pencil, near, back].filter(Boolean).join(" ");
}

/** The streak with today's in it, under the score (the v7 mockup's line: „30 дни поред“): its number in the
 * player's yellow, no icon; a way to the Алманах, whose title page has the streak. */
function streakLine(days: number): Child {
  if (days < 1) return null;
  return h(
    "a",
    { class: "streak-line", href: "/almanac" },
    h("b", null, String(days)),
    days === 1 ? " ден поред" : " дни поред",
  );
}

/** A group come by its link, the result's action once the day is played: its name, and the way in (its page). */
function groupGo(g: { code: string; name: string }): Child {
  return h(
    "section",
    { class: "result-ask" },
    h("p", { class: "label" }, "Група"),
    h("p", { class: "body-text" }, `Групата ${quoted(g.name)} те чака. Влезеш ли, ставаш приятел с всички в нея.`),
    h("a", { class: "paper slab", href: `/groups/${g.code}` }, "Влез в групата"),
  );
}

/** The facts in pencil back today, the result's action: what they are, and the way to them (/recall). */
function recallGo(n: number): Child {
  return h(
    "section",
    { class: "recall-go" },
    h(
      "p",
      { class: "body-text" },
      n === 1
        ? "Един факт в молив се връща. Познаеш ли го, влиза с мастило."
        : `${n === 2 ? "Два" : n === 3 ? "Три" : n} факта в молив се връщат. Познаеш ли ги, влизат с мастило.`,
    ),
    h(
      "a",
      { class: "paper slab", href: "/recall" },
      n === 1 ? "Повтори факта" : n === 2 ? "Повтори двата факта" : n === 3 ? "Повтори трите факта" : "Повтори фактите",
    ),
  );
}

/** „Прегледай въпросите“: the day's questions and their facts, a tap away in their dialog. */
const reviewButton = (open: () => void): Child =>
  h(
    "button",
    { class: "ghost wide review-go", type: "button", "aria-haspopup": "dialog", onclick: open },
    "Прегледай въпросите",
  );

/** How many of the questions missed a result with none right shows at once. */
const missedShown = 4;

/** None right: the first questions, each in pencil as the book has it (its chapter, the question, the right answer
 * and the fact), right under the score; „Прегледай въпросите“ under them opens them all in their dialog (`open`).
 * Never a word of praise: only what the questions were. */
function missed(all: () => Reviewed[] | null, open: () => void): Child {
  return () => {
    const list = all();
    if (!list?.length) return null;
    const shown = list.slice(0, missedShown);
    return h(
      "section",
      { class: "missed-day" },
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
            { class: "miss pencil-card" },
            h("p", { class: "label" }, chapterName(q.chapter)),
            h("p", { class: "miss-q" }, q.view.text),
            rightAnswer(q),
            q.reveal.fact ? h("p", { class: "miss-f" }, q.reveal.fact) : null,
          ),
        ),
      ),
      reviewButton(open),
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

/** The day's average right answers, always to one decimal, wherever it's said: „6,0“, „6,2“ (never „6“ on one result
 * and „6,1“ on another). */
const averageWords = (avg: number) => avg.toLocaleString("bg", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The day's rivals (DESIGN.md, The result): each friend who played it, best first, the player's score against theirs
 * („8 : 9“, the player's in gold) and who won, as the board decides it (play/board.go: right answers, then who came
 * closer on the number; still equal, a draw); the first opened to the ten side by side, those they differ on marked.
 * Then how all of България did on average, and the friends who haven't played yet, with the way to send them the
 * question (`send`). A player with no friends who came by someone's link (`shared`, `sharer`) has the sharer for a
 * rival, and the way to ask them to be friends; one with a group waiting (`group`: the result's action) isn't told they
 * have no friends, as the group makes them some. Nothing until the day as it stands with the game played is here:
 * before, the board doesn't name its players to the player (play.FriendsBoard). */
function rivals(
  t: Today,
  run: State,
  sharer: (() => Child) | null,
  shared: Shared | null,
  send: () => void,
  group = false,
): Child {
  if (!t.run?.done) return null;
  const all = t.friends ?? [];
  const me = all.find((s) => s.me);
  const others = all.filter((s) => !s.me);
  const names = firstNames(others.map((s) => s.name));
  const avg = t.board.average;
  const lonely = t.befriended === false && !others.length;
  const notPlayed = firstNames(t.notPlayed ?? []).sort((a, b) => a.localeCompare(b, "bg"));
  const rows = others.length
    ? others.map((s, i) => matchRow(s, names[i] ?? s.name, me, run, i === 0, t.day))
    : lonely && shared && !shared.mine
      ? [sharerRow(shared, run)]
      : [];
  return h(
    "section",
    { class: "rivals" },
    h("h2", { class: "rivals-head" }, "Днешните съперници"),
    rows.length ? h("ol", { class: "match-list" }, rows) : null,
    lonely && sharer
      ? h("div", { class: "rivals-empty board-ask" }, sharer)
      : lonely && group
        ? null
        : lonely
          ? h(
              "p",
              { class: "rivals-empty" },
              "Още нямаш приятели. ",
              h("a", { href: "/friends" }, "Добави приятели"),
              " и всеки ден ще виждаш как се справят.",
            )
          : rows.length
            ? null
            : h("p", { class: "rivals-empty" }, "Още никой от приятелите ти не е играл днес."),
    avg ? h("p", { class: "rivals-avg" }, `Средно за България днес: ${averageWords(avg)}`) : null,
    notPlayed.length
      ? h(
          "div",
          { class: "nudge" },
          h("p", null, notPlayedWords(notPlayed)),
          h(
            "button",
            { class: "ghost sm", type: "button", onclick: send },
            notPlayed.length === 1 ? "Прати въпроса" : "Прати им въпроса",
          ),
        )
      : null,
  );
}

/** The sharer against a player who came by their link and has no friends yet (the v7 mockup's link result goes on to
 * this): their name and face, the two scores and who won, and the ten side by side. */
function sharerRow(shared: Shared, run: State): Child {
  const name = shared.name || "Някой";
  const theirs: Mark[] = [...shared.shape].map((c) => ({ right: c === "1", close: c === "2", void: c === "3" }));
  const rights = theirs.filter((m) => m.right).length;
  const word = run.rights > rights ? "Победа" : run.rights < rights ? "Загуба" : "Равно";
  return h(
    "li",
    null,
    h(
      "div",
      { class: "m-row" },
      h("b", { class: "m-name" }, name),
      shared.name ? avatar(shared.face, { size: "s", name }) : null,
      h("span", { class: "m-score" }, h("em", null, String(run.rights)), ":", String(rights)),
      h("span", { class: "m-word" }, word),
    ),
    lanes(run.trail, theirs, name, theirs.length),
  );
}

/** A friend against the player on the day: their name as Днес says it (`name`: firstNames; a link to their page) and face, the two scores, who won and,
 * equal in right answers, why; `open`, the ten side by side under it (lanes), as each row opens to them. */
function matchRow(s: Score, name: string, me: Score | undefined, run: State, open: boolean, day: string): Child {
  // Both scores as the board has them, the player's own row's beside the friend's (the run's until it's on it).
  const mine = me?.rights ?? run.rights;
  const word =
    mine > s.rights
      ? "Победа"
      : mine < s.rights
        ? "Загуба"
        : me?.place && s.place && me.place < s.place
          ? "Победа · ти си по-близо до числото"
          : me?.place && s.place && me.place > s.place
            ? `Загуба · ${name} е по-близо до числото`
            : "Равно";
  // A row that opens is its summary, nothing in it to tap but itself; one that doesn't, the name a link to them.
  const parts = (named: Child) => [
    h("b", { class: "m-name" }, named),
    avatar(s.face, { size: "s", name: s.name }),
    h("span", { class: "m-score" }, h("em", null, String(mine)), ":", String(s.rights)),
    h("span", { class: "m-word" }, word),
  ];
  if (!s.trail?.length)
    return h(
      "li",
      null,
      h("div", { class: "m-row" }, parts(s.tag ? h("a", { href: `/players/${s.tag}` }, name) : name)),
    );
  return h(
    "li",
    null,
    h(
      "details",
      { class: "m-open", open },
      h("summary", { class: "m-row" }, parts(name)),
      lanes(run.trail, s.trail, name, run.total),
      // The month against them so far, days won : lost (play.TalliesOf), as Приятели has it.
      s.month
        ? h(
            "p",
            { class: "m-month" },
            `${capital(monthName(new Date(`${day}T12:00:00Z`)))}: ${s.month.won} : ${s.month.lost}`,
          )
        : null,
    ),
  );
}

/** A word with its first letter capital („Декември“). */
const capital = (w: string): string => (w[0]?.toUpperCase() ?? "") + w.slice(1);

/** The player's ten and a friend's side by side, ✓ or ✕ each, those they differ on underlined in gold. */
function lanes(mine: Mark[], theirs: Mark[], name: string, total: number): HTMLElement {
  const sign = (m: Mark | undefined) => (!m || m.void ? "void" : m.right ? "r" : "w");
  const row = (who: string, m: Mark[], other: Mark[], you: boolean) =>
    h(
      "div",
      { class: you ? "lane mine" : "lane", style: { "--n": String(total) } },
      h("span", null, who),
      Array.from({ length: total }, (_, i) =>
        h("i", { class: sign(m[i]) !== sign(other[i]) ? `${sign(m[i])} diff` : sign(m[i]) }),
      ),
    );
  const differ = Array.from({ length: total }, (_, i) => sign(mine[i]) !== sign(theirs[i])).filter(Boolean).length;
  return h(
    "div",
    {
      class: "lanes",
      role: "img",
      "aria-label": differ ? `Различни отговори на ${count(differ, "въпрос", "въпроса")}` : "Еднакви отговори",
    },
    row("Ти", mine, theirs, true),
    row(name, theirs, mine, false),
  );
}

/** The way to ask whoever shared the day, by its link, to be friends (play.AskSharer: DECISIONS.md, Friends): a
 * request, which they see in Приятели with the link's issue. Named as the link names them (their first name, or
 * „Някой“: then „the one who sent you the link“); who the player is, they learn only if they say yes. Drawn again with
 * each result; that it was sent (`asked`) is Днес's, so it stays sent over them. */
function askSharer(shared: Shared, asked: Signal<boolean>): () => Child {
  const busy = signal(false);
  const error = signal("");
  const ask = async () => {
    busy.set(true);
    error.set("");
    try {
      await api("POST", "/api/friends/requests", { link: shared.link });
      asked.set(true);
    } catch (err) {
      error.set(errorText(err));
    } finally {
      busy.set(false);
    }
  };
  return () =>
    asked()
      ? h(
          "p",
          { class: "body-text", role: "status" },
          shared.name
            ? `Поканата е изпратена. Ако ${shared.name} я приеме, ще сте приятели.`
            : "Поканата е изпратена. Ако я приеме, ще се появи в приятелите ти.",
        )
      : [
          h(
            "button",
            { class: "ghost wide", type: "button", disabled: busy, onclick: ask },
            shared.name ? `Добави ${shared.name} в приятели` : "Покани човека, който ти прати връзката",
          ),
          h("p", { class: "body-text quiet" }, "Ще види поканата в Приятели."),
          error() ? h("p", { class: "bad", role: "alert" }, error()) : null,
        ];
}

/** Where the player stands in all of България on the day, in one line under the rivals: from two players, once the
 * board has placed them. */
function placeLine(b: Board): Child {
  if (b.players < 2 || !b.place) return null;
  return h("p", { class: "place-line" }, `В България: ${ordinal(b.place, "n")} място от ${formatNumber(b.players)}`);
}

/** Sending the day played: its link with its text (game/share.ts: the device's share sheet where there is one, else
 * copied), and what came of it (`said`). */
function sendDay(run: State, t: Today, streak: () => number) {
  const said = signal<Child>(null);
  const issue = t.issue ?? issueOf(t.day);
  const send = async () => {
    said.set(null);
    const day: SharedDay = {
      issue,
      rights: run.rights,
      of: outOf(run),
      streak: streak(),
      marks: run.trail,
      national: t.national ? `${dateWords(t.day)} · ${t.national}` : undefined,
    };
    try {
      const out = await shareDay(run.id, day);
      if (out === "copied") said.set("Копирано.");
      else if (typeof out === "object")
        said.set([h("span", null, "Копирай го и го прати:"), h("pre", { class: "share-text" }, out.text)]);
    } catch (err) {
      said.set(errorText(err));
    }
  };
  return { send, said };
}

/** Who a name day is for, as the line under „Изпрати“ says it: „Никулден“ → „някой Никола“ (bank.DayName's name days
 * and the national days that are one; none where it's no one's or many's). */
const nameDayFor: Record<string, string> = {
  Йордановден: "някой Йордан",
  Ивановден: "някой Иван",
  Антоновден: "някой Антон",
  Атанасовден: "някой Атанас",
  Трифоновден: "някой Трифон",
  Хараламбовден: "някой Харалампи",
  Тодоровден: "някой Тодор",
  Младенци: "някой Младен",
  Лазаровден: "някой Лазар",
  Цветница: "някоя Цветелина",
  Гергьовден: "някой Георги",
  Спасовден: "някой Спас",
  "Константин и Елена": "някой Константин или някоя Елена",
  Еньовден: "някой Еньо",
  Петровден: "някой Петър",
  Илинден: "някой Илия",
  "Голяма Богородица": "някоя Мария",
  Симеоновден: "някой Симеон",
  "Вяра, Надежда и Любов": "някоя Вяра, Надежда или Любов",
  Петковден: "някой Петко",
  "Иван Рилски": "някой Иван",
  Димитровден: "някой Димитър",
  Архангеловден: "някой Михаил",
  Андреевден: "някой Андрей",
  Варвара: "някоя Варвара",
  Савинден: "някой Сава",
  Никулден: "някой Никола",
  Игнажден: "някой Игнат",
  Стефановден: "някой Стефан",
};

/** The day's card, as it goes, and „Изпрати“ (the v7 mockup's share block): the card the link's preview shows, drawn
 * here as the server draws it (internal/card: the question it carries, how many know it, the dare), else its picture;
 * „Изпрати“ a slab of paper while it's the result's one action (`quiet`: another is, an outline); on a name day, who
 * to send it to. */
function shareBlock(
  run: State,
  t: Today,
  known: () => boolean,
  sender: { send: () => void; said: () => Child },
  quiet: () => boolean,
): Child {
  const link = signal<DayLink | null>(null);
  dayLink(run.id).then(link.set, () => {});
  const who = t.national ? nameDayFor[t.national] : undefined;
  return h(
    "section",
    { class: "day-share" },
    () => {
      const l = link();
      return l ? dayCard(l, run, t) : null;
    },
    h(
      "button",
      {
        class: () => (quiet() ? "ghost wide share-go" : "paper slab share-go"),
        type: "button",
        disabled: () => !known(),
        onclick: sender.send,
      },
      "Изпрати",
    ),
    who ? h("p", { class: "body-text quiet share-who" }, `Днес е ${t.national}: прати го на ${who}.`) : null,
    () => (sender.said() ? h("div", { class: "share-said", role: "status" }, sender.said()) : null),
  );
}

/** The day's card as the link shows it (DayLink: the question it carries, internal/card's DrawQuestion drawn here
 * the same; a link with none, its picture): the question's dial (how many know it; too few to say, the sharer's own
 * day, „Мария позна 8 от 10“), the mark and the date, how many know it big in gold, the question on paper, the dare. */
function dayCard(l: DayLink, run: State, t: Today): Child {
  const q = l.question;
  const issue = t.issue ?? issueOf(t.day);
  if (!q)
    return h("img", {
      class: "share-card-img",
      src: l.card ?? cardPath(issue, run.trail),
      alt: `АЛМАНАХ, Брой ${issue}, ${dateWords(t.day)}: как мина всеки от десетте въпроса`,
      width: 1200,
      height: 630,
    });
  const name = l.name || "Някой";
  const head =
    q.known < 0
      ? `${name} позна ${run.rights} от ${outOf(run)}`
      : q.known < 50
        ? `Само ${q.known} % знаят`
        : `${q.known} % знаят`;
  return h(
    "figure",
    { class: "share-card" },
    h(
      "div",
      { class: "sc-dial" },
      q.known < 0
        ? dial(t.chapters ?? [], run.trail, glyph(q.chapter, 40, "know-glyph"), "sc-day")
        : knowDial(q.known, q.chapter),
    ),
    h(
      "figcaption",
      { class: "sc-body" },
      h("p", { class: "sc-top" }, rosette(), `АЛМАНАХ · ${dateWords(t.day)}`),
      h("p", { class: "sc-few" }, head),
      h("p", { class: "paper sc-q" }, q.text),
      h("p", { class: "sc-me" }, h("span", { class: "sc-tick", "aria-hidden": "true" }), `${name} го знаеше. А ти?`),
    ),
  );
}

/** Yesterday's issue finished after midnight (`t.late`): in the asks' place, today's issue, out already, and the way
 * to it. */
function onToToday(t: Today, today: () => void): Child {
  const next = new Date(`${t.day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const day = next.toISOString().slice(0, 10);
  return h(
    "section",
    { class: "tomorrow" },
    h(
      "p",
      { class: "body-text" },
      `Брой ${issueOf(day)}, ${weekday(day).toLowerCase()}, ${dateWords(day)}, вече излезе.`,
    ),
    h("button", { class: "paper slab", type: "button", onclick: today }, "Към днешния брой"),
  );
}

/** Under the result, the ask that comes with it, if any: a guest's to keep the game (keep.ts: what it risks till
 * then, `stake`) with the reminder's (`ask`; none where the way out of an app's browser is the action): nothing else,
 * and nothing at all when it isn't asked. */
function asks(
  stake: () => string | null,
  ask: { view: Child; mailing: () => boolean } | null,
  signedIn: () => void,
): Child {
  // The ask by mail asks a guest for the email itself: the line to keep the game steps aside for it.
  return ask ? h("section", { class: "result-ask asks" }, keepLine(stake, ask.mailing, signedIn), ask.view) : null;
}

/** Whether the day's run is under way: a question answered, or the one dealt already shown, its time running (in
 * another tab or on another device): its way on is „Продължи“, to the same question with the time it has left. */
function begun(run: State | null): boolean {
  return !!run?.trail.length || !!run?.question; // the server sends the question only once it was shown
}

/** The news of a game whose result was never on screen (`t.untold`; of `run` only, if given: the day's, under its
 * result; another's under „От последната ти игра“), told once: the next drawing of Днес has none. */
function untold(t: Today, run?: number): Child {
  const id = t.untold;
  if (!id || (run !== undefined && id !== run)) return null;
  t.untold = undefined;
  return news(id, { late: { title: run ? "" : "От последната ти игра" } });
}

/** The streak notices told on this page: the server keeps them as told (play.TellStreak), and each is said once. */
const toldHere = new Set<string>();

/** Keeps a streak notice as told, on the server, so that no other device (or private window) tells it again. */
function tellStreak(key: string): boolean {
  if (toldHere.has(key)) return false;
  toldHere.add(key);
  api("POST", "/api/me/streak-told", { key }).catch(() => toldHere.delete(key));
  return true;
}

/** What came of the days just missed — the week forgave one, or it had forgiven all it does and the streak ended — or,
 * back after days away, a welcome, never with a streak's number: said once, over the day (the server sends it until
 * it's told). */
function streakNotice(t: Today): StreakSaid | null {
  const key = t.forgiven
    ? `forgiven:${t.forgiven}`
    : t.ended
      ? `ended:${t.ended.on}`
      : t.back
        ? `back:${t.back.last}`
        : "";
  if (!key || !tellStreak(key)) return null;
  const begins = t.run?.done ? "Днес започна нова серия" : "Днес започва нова серия";
  // An ended streak's number is never said (DECISIONS.md, „The direction“): only that a new one begins.
  if (t.forgiven) {
    const missed = `${onDay(t.forgiven).replace(/^./, (c) => c.toUpperCase())} пропусна броя, но серията остава.`;
    return {
      short: missed,
      long: `${missed} До два пропуснати дни на седмица ти се прощават. Серия: ${count(t.streak, "ден", "дни")}.`,
    };
  }
  // An ended streak leads with what begins, never with the loss (its being new says the old one ended).
  const text = t.ended ? `${begins}.` : `Радваме се, че се върна. ${begins}.`;
  return { short: text, long: text };
}

/** A streak notice in its two lengths: in the streak's one line, and on its own where the streak doesn't show yet. */
interface StreakSaid {
  short: string;
  long: string;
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
  primary = false,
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
      error.set("Не успяхме. Опитай пак.");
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
          primary,
          signedIn,
          yes: () => save(remindAnswered(asked, "mail", day, true)),
        }),
      ];
    return [
      h(
        "p",
        { class: "muted" },
        // On the first results, first that the ten are new every day (daily).
        primary ? `${daily} ` : null,
        "Да ти напомняме, ако броят още те чака? Веднъж на ден, около часа, в който играеш.",
      ),
      h(
        "div",
        { class: "remind-actions" },
        h("button", { class: primary ? "btn primary" : "btn", type: "button", onclick: yes }, "Напомняй ми"),
        h("button", { class: "link tap", type: "button", onclick: no }, "Не сега"),
      ),
      () => error() && h("p", { class: "bad", role: "alert" }, error()),
    ];
  };
  return { view, mailing, showing, deciding };
}
