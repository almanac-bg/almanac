// The controls a player can reach before the very first sound, with or without a profile.
import { type Child, h } from "../lib/dom.ts";
import { autoNext, setAutoNext, setTick, tickOn } from "../lib/prefs.ts";
import { quietWhenSilent, setSound, soundOn } from "../lib/sound.ts";
import { inkRule, sheet } from "../ui.ts";

let switches = 0;

/** A setting kept on this device: its name, what it does, and a switch. The whole row is the switch's to tap (a
 * label), not only its knob. */
export function switchRow(
  label: string,
  about: Child,
  on: () => boolean,
  set: (v: boolean) => void,
  disabled?: () => boolean,
): Child {
  const said = `switch-about-${++switches}`;
  return h(
    "label",
    { class: "switch-row" },
    h("span", { class: "switch-text" }, h("b", null, label), h("span", { class: "muted", id: said }, about)),
    h(
      "button",
      {
        class: "switch",
        type: "button",
        role: "switch",
        disabled,
        "aria-checked": on,
        "aria-label": label,
        "aria-describedby": said,
        onclick: () => set(!on()),
      },
      h("span", { class: "switch-knob", "aria-hidden": "true" }),
    ),
  );
}

/** The same local choices before playing and in Настройки. */
export function gameSettings(): Child {
  return h(
    "section",
    null,
    h("h2", null, "Игра на това устройство"),
    quietWhenSilent()
      ? h("p", { class: "muted" }, "В безшумен режим телефонът не възпроизвежда звуците на играта.")
      : null,
    switchRow("Звуци", "За отговорите, резултата и часовника.", soundOn, setSound),
    switchRow(
      "Тиктакане",
      () => (soundOn() ? "В последните секунди на въпроса." : "Първо включи звуците."),
      () => soundOn() && tickOn(),
      setTick,
      () => !soundOn(),
    ),
    switchRow(
      "Автоматично напред",
      () =>
        autoNext()
          ? "След отговора играта продължава сама. За още време за четене натисни пауза."
          : "След всеки отговор ти решаваш кога да продължиш.",
      autoNext,
      setAutoNext,
    ),
  );
}

/** A small line drawing in the text colour, including with forced colours. */
export function controlIcon(path: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(ns, "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}

const speaker = "M3 9h4l5-4v14l-5-4H3z";

/** One tap anywhere in a run, without covering a timed question. */
export function soundButton(): HTMLButtonElement {
  return h(
    "button",
    {
      class: "game-tool sound-button",
      type: "button",
      "aria-label": "Звук",
      "aria-pressed": soundOn,
      title: () => (soundOn() ? "Изключи звука" : "Включи звука"),
      onclick: () => setSound(!soundOn.peek()),
    },
    () => controlIcon(speaker + (soundOn() ? " M16 9a5 5 0 0 1 0 6 M19 6a9 9 0 0 1 0 12" : " M16 10l5 5m0-5-5 5")),
  );
}

export function gameTools(): Child {
  return h(
    "div",
    { class: "game-tools" },
    h(
      "button",
      {
        type: "button",
        class: "game-tool how",
        "aria-label": "Как се играе",
        title: "Как се играе",
        "aria-haspopup": "dialog",
        onclick: guide,
      },
      controlIcon("M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14 M12 17v.1"),
      h("span", null, "Как се играе"),
    ),
    soundButton(),
  );
}

/** Short rules first, the point values only for someone who asks. Opening this never starts a run. */
function guide(): void {
  sheet({ class: "guide", title: "Как се играе" }, () => [
    h(
      "div",
      { class: "guide-intro" },
      h("h3", null, "Десет въпроса на игра"),
      h(
        "p",
        null,
        "В днешния брой имаш един опит. Въпросите са еднакви за всички. По тема можеш да играеш колкото пъти искаш.",
      ),
    ),
    h(
      "p",
      null,
      h("b", null, "До 100 точки на въпрос. "),
      "Следи часовника. Само при подсказките бързината носи повече точки.",
    ),
    h(
      "details",
      { class: "points-help" },
      h("summary", null, "Как се броят точките?"),
      h("p", null, "При равен сбор делите едно място в дневната класация."),
      h("p", null, h("b", null, "Избор и „Вярно или невярно“. "), "Верният отговор носи 100 точки."),
      h(
        "p",
        null,
        h("b", null, "Подсказки. "),
        "Ако познаеш с първата, получаваш 100 точки. След втората остават 50, а след третата 25.",
      ),
      h(
        "p",
        null,
        h("b", null, "Число. "),
        "Точното число носи 100 точки. Ако си много близо, получаваш 50 и отговорът се брои за верен. Ако си само близо, взимаш 25.",
      ),
      h(
        "p",
        null,
        h("b", null, "Подреди, свържи и раздели. "),
        "Целият верен отговор носи 100 точки. Печелиш част от тях, ако поне две места, двойки или карти са верни.",
      ),
    ),
    h(
      "p",
      null,
      h("b", null, "След играта. "),
      "Избери „Прегледай въпросите“, за да упражниш пропуснатото без часовник.",
    ),
    h(
      "p",
      null,
      h("b", null, "Твоят Алманах. "),
      inkRule,
      " С мастилото събираш печати по теми. От игрите по тема и дуелите новите факти остават в сиво.",
    ),
    gameSettings(),
  ]);
}
