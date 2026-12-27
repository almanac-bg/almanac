// A second look at the questions missed, only inside a completed game's review. The deal, pictures, clues and key
// are already here. A fresh exercise is local to this dialog and never touches a run, the book or the board.
import { statementCards, sticker } from "../art/picture.ts";
import { type Child, h, signal, slot } from "../lib/dom.ts";
import { dismissSheet } from "../lib/router.ts";
import { play, playAnswer } from "../lib/sound.ts";
import { chip, fact, leaf, pictureCredit, sheet, verdict } from "../ui.ts";
import { answered, arriving, ask, picture, spokenAnswer, wholeWords } from "./questions.ts";
import { practiceDeal, recalled } from "./recall.ts";
import type { Answer, Reviewed } from "./types.ts";

const count = (n: number) => `${n} ${n === 1 ? "въпрос" : "въпроса"}`;

/** Never ask again a question withdrawn or already answered right, even for fewer than 100 points. */
export function practice(review: Reviewed[]): Child {
  const missed = review.filter((it) => !it.void && !it.right);
  if (!missed.length) return null;
  return h(
    "div",
    { class: "practice-invite" },
    h(
      "button",
      {
        type: "button",
        class: "btn practice-start",
        "aria-haspopup": "dialog",
        onclick: (event: MouseEvent) => {
          // A button tapped in Safari doesn't get focus. Give the dialog the same place to return as with Enter.
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true });
          open(missed);
        },
      },
      `Упражни ${count(missed.length)}`,
    ),
    h("p", { class: "muted" }, "Само сгрешените и пропуснатите. Без часовник и без промяна на резултата."),
  );
}

function open(missed: Reviewed[]): void {
  const stage = slot();
  let again: Reviewed[] = [];
  let batch = missed;
  let at = 0;
  const box = sheet({ class: "practice", title: "Упражнение", reopen: () => open(missed) }, () => stage);
  const show = (build: () => Child) => {
    stage.show(build);
    queueMicrotask(() => {
      if (!box.open) return;
      box.querySelector(".sheet-panel")?.scrollTo(0, 0);
      box.querySelector<HTMLElement>("[data-focus]")?.focus({ preventScroll: true });
    });
  };
  const next = () => {
    const item = batch[at];
    if (!item) {
      show(() =>
        h(
          "div",
          { class: "practice-end", ref: arriving },
          h(
            "div",
            { class: "practice-topics", "aria-hidden": "true" },
            [...new Set(batch.map((it) => it.chapter))].slice(0, 3).map(sticker),
          ),
          h("h3", { tabindex: -1, "data-focus": true }, again.length ? "Край на упражнението" : "Всичко е точно!"),
          h("p", null, `В това упражнение позна ${batch.length - again.length} от ${batch.length}.`),
          again.length
            ? h(
                "button",
                {
                  class: "btn primary",
                  type: "button",
                  onclick: () => {
                    batch = again;
                    again = [];
                    at = 0;
                    next();
                  },
                },
                `Опитай пак · ${count(again.length)}`,
              )
            : null,
          h(
            "button",
            { class: again.length ? "btn" : "btn primary", type: "button", onclick: () => dismissSheet(box) },
            "Към прегледа",
          ),
        ),
      );
      return;
    }
    const { chapter } = item;
    const { view, reveal } = practiceDeal(item);
    const progress = () =>
      h("p", { class: "practice-at" }, chip(chapter), h("b", null, `${at + 1} от ${batch.length}`));
    const locked = signal(false);
    const submit = (given: Answer | null) => {
      if (locked.peek()) return;
      locked.set(true);
      const right = recalled(view, reveal, given);
      if (!right) again.push(item);
      if (given) playAnswer(right ? "right" : "wrong");
      else play("tap");
      show(() =>
        h(
          "article",
          { class: `question practice-solution ch-${chapter}`, ref: arriving },
          progress(),
          h(
            "div",
            { tabindex: -1, "data-focus": true },
            given
              ? verdict(right ? "right" : "wrong", !right && view.type === "number" ? "Не е точно." : undefined)
              : h("h3", null, "Верният отговор"),
            right ? null : h("span", { class: "sr" }, spokenAnswer(view, reveal)),
          ),
          h("p", { class: "ask" }, wholeWords(view.text)),
          picture(view),
          answered(view, reveal, given, right ? "right" : "wrong"),
          fact(reveal.fact, reveal.day),
          reveal.credit ? pictureCredit(reveal.credit) : null,
          h(
            "button",
            {
              class: "btn primary",
              type: "button",
              onclick: () => {
                at++;
                next();
              },
            },
            at + 1 === batch.length ? "Завърши" : "Напред",
          ),
        ),
      );
    };
    show(() =>
      h(
        "article",
        { class: `question practice-ask ch-${chapter}`, ref: arriving },
        leaf(
          chapter,
          [
            progress(),
            h(
              "h3",
              { class: "ask", tabindex: -1, "data-focus": true },
              view.type === "truefalse" && !view.image ? statementCards() : null,
              wholeWords(view.text),
            ),
          ],
          "practice-leaf",
        ),
        picture(view),
        view.type === "number" ? h("p", { class: "hint" }, "В упражнението търсим точното число.") : null,
        h("div", { class: "answering" }, ask(view, submit, locked).node),
        h(
          "button",
          { class: "link tap practice-show", type: "button", onclick: () => submit(null) },
          "Покажи отговора",
        ),
      ),
    );
  };
  next();
}
