// The same two players, in the same places, from the invitation to the score. Only after both have played
// does the middle show the other player's points.
import { duelRecord, duelStory } from "../game/duelstory.ts";
import { shortName } from "../game/knew.ts";
import { type CountIn, leftLine, trail } from "../game/run.ts";
import type { State } from "../game/types.ts";
import { errorText, serverNow } from "../lib/api.ts";
import { type Child, h, lifetime, signal } from "../lib/dom.ts";
import { leftWords } from "../lib/words.ts";
import { avatar, nameWords } from "../ui.ts";
import type { DuelView, Side } from "./duel.ts";
import { duelQuestions, land, marksRows } from "./duelcards.ts";

const icon = (cls: string) => h("span", { class: cls, "aria-hidden": "true" });
const friends = (cls: string, label: Child, href = "/friends") =>
  h("a", { class: cls, href, "data-back": true }, label);

function face(side: Side | undefined, me: boolean, won: boolean) {
  const name = side?.name ?? "Съперник";
  return h(
    "div",
    { class: won ? "duel-face champion" : "duel-face" },
    h(
      "span",
      { class: "duel-portrait" },
      avatar(side?.look?.avatar, { name, size: "l" }),
      won ? icon("duel-crown") : null,
    ),
    h("b", me ? null : { title: name }, me ? "Ти" : nameWords(shortName(name))),
  );
}

function score(d: DuelView) {
  const sent = d.state === "theirs";
  const a = d.you?.points ?? 0;
  const b = d.opponent?.points ?? 0;
  const number = (n: number) => h("span", { class: "duel-score", "data-n": n }, n);
  return h(
    "div",
    { class: "duel-total" },
    h(
      "b",
      { class: `num${Math.max(a, b) >= 1000 ? " four" : ""}`, "aria-hidden": "true" },
      number(a),
      sent ? icon("duel-plane") : [h("span", { class: "duel-colon" }, ":"), number(b)],
    ),
    h("span", { class: "sr" }, sent ? a : `${a} на ${b}`),
    h("small", null, sent ? "Твоите точки" : "Точки"),
  );
}

function poster(d: DuelView, heading: string, body: Child, clock?: CountIn) {
  const start = d.state === "yours";
  const main = h("h1", { class: heading.length > 10 ? "long" : "" }, heading);
  const back = icon("i i-left");
  const middle = clock
    ? h(
        "b",
        { class: "duel-countdown num", role: "timer", "aria-label": () => `Започва след ${clock.left()} с` },
        clock.left,
      )
    : start
      ? icon("duel-bolt")
      : score(d);
  const page = h(
    "article",
    { class: `duel-poster s-${d.state}${start && !d.first ? " invited" : ""}` },
    h(
      "div",
      { class: "duel-cover" },
      h(
        "div",
        { class: "duel-mast" },
        clock
          ? h("button", { class: "duel-back", type: "button", "aria-label": "Назад", onclick: clock.cancel }, back)
          : friends("duel-back", [back, h("span", { class: "sr" }, "Назад към Приятели")]),
        icon("duel-logo"),
        "Дуел",
      ),
      main,
      h(
        "div",
        { class: "duel-pair" },
        face(d.you, true, d.state === "won"),
        middle,
        face(d.opponent, false, d.state === "lost"),
      ),
      h("p", { class: "duel-record" }, duelRecord(d)),
    ),
    h("div", { class: "duel-body" }, body),
  );
  requestAnimationFrame(() => {
    if (!page.isConnected || clock) return;
    if (!start) land(page, d);
    if (document.activeElement === document.body) {
      main.tabIndex = -1;
      main.focus({ preventScroll: true });
    }
  });
  return page;
}

/** A run left between questions keeps its progress; if a clock is running it goes straight back in on „Продължи“. */
export function duelStart(d: DuelView, run: State | null, begin: () => void, clock?: CountIn, again?: string): Child {
  const name = shortName(d.opponent?.name ?? "Съперникът");
  const resume = run && (run.at || run.question) ? run : null;
  const { won = 0, lost = 0 } = d.record ?? {};
  const line = !d.first
    ? `${name} те предизвика`
    : won === lost
      ? "Кой ще поведе?"
      : lost === won + 1
        ? "Шанс да изравниш"
        : won > lost
          ? "Ще увеличиш ли преднината?"
          : "Ти си на ход";
  const heading = resume ? "Продължаваме" : (again ?? (d.first ? "Нов дуел" : "На ход си!"));
  return poster(
    d,
    heading,
    [
      h("h2", null, resume ? "Довърши дуела" : line),
      h(
        "p",
        { class: "lead" },
        resume
          ? leftLine(resume.at, resume.total, resume.question?.leftMs)
          : d.first
            ? `Ти започваш. Щом завършиш, ${name} ще получи същите въпроси.`
            : `След всеки твой отговор виждаш как се справя и ${name}.`,
      ),
      resume
        ? trail(resume.trail, resume.total, resume.at)
        : h(
            "div",
            { class: "duel-meta" },
            h("span", null, icon("i i-book"), "10 въпроса"),
            h("span", null, icon("i i-clock"), d.first ? "7 дни за отговор" : leftWords(d.until ?? 0, serverNow())),
          ),
      h(
        "button",
        { class: "btn primary", type: "button", onclick: begin },
        clock ? "Играй веднага" : resume ? "Продължи" : d.first ? "Започни дуела" : "Приеми и играй",
        icon("i i-right"),
      ),
      clock
        ? h("button", { class: "link tap", type: "button", onclick: clock.cancel }, "Отказ")
        : friends("link tap", "Към Приятели"),
    ],
    clock,
  );
}

/** The first player can go over their own ten while the friend plays. The rematch is a fresh challenge, subject to
 * the same limits and name prompt as a challenge from Приятели. */
export function duelEnd(d: DuelView, again: (friend: number) => Promise<void>): Child {
  const sent = d.state === "theirs";
  const name = shortName(d.opponent?.name ?? "Съперникът");
  const heading = sent
    ? `${name} е на ход`
    : d.state === "won"
      ? "Победа!"
      : d.state === "lost"
        ? "Загуба"
        : "Равенство";
  const story = sent
    ? {
        title: "Дуелът е изпратен",
        line: `${name} има ${leftWords(d.until ?? 0, serverNow())} да изиграе същите 10 въпроса. Ще видиш резултата тук.`,
      }
    : duelStory(d);
  const busy = signal(false);
  const error = signal("");
  const life = lifetime();
  const rematch = async () => {
    if (!d.friendId || busy.peek()) return;
    busy.set(true);
    error.set("");
    try {
      await again(d.friendId);
    } catch (err) {
      if (!life.aborted) error.set(errorText(err));
    } finally {
      busy.set(false);
    }
  };
  const button = d.state === "won" ? "Играем пак" : d.state === "lost" ? "Искам реванш" : "Да решим спора";
  return poster(d, heading, [
    h("div", { class: "duel-story" }, h("h2", null, story.title), h("p", { class: "lead" }, story.line)),
    h("div", { class: "duel-comparison" }, marksRows(d, story.at)),
    () => (error() ? h("p", { class: "bad", role: "alert" }, error()) : null),
    !sent && d.friendId
      ? h(
          "button",
          { type: "button", class: "btn primary", onclick: rematch, disabled: busy },
          icon("i duel-repeat"),
          () => (busy() ? "Подготвяме дуела…" : button),
        )
      : friends("btn primary", ["Към Приятели", icon("i i-right")], `/friends?duel=${d.id}`),
    d.runId && d.you?.done
      ? h(
          "button",
          { class: "link tap", type: "button", "aria-haspopup": "dialog", onclick: () => duelQuestions(d, story.at) },
          "Виж въпросите",
          icon("i i-right"),
        )
      : null,
  ]);
}
