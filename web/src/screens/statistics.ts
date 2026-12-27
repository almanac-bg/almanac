// Статистики, from Профил: how the player plays, told rather than tabled. On top the knowledge rose (art/rose.ts), a
// petal a topic, each opening its topic; under it a section a thing: what it is, a sentence with the number that
// matters, a chart, and the exact numbers in words. Of all the player's issues, a year or a month. Only the player sees
// it; what they share is a picture they choose (screens/statshare.ts). What the numbers count: play/statistics.go;
// when a sentence may claim something: lib/statwords.ts.

import { rose } from "../art/rose.ts";
import type { Credit, Picture } from "../game/types.ts";
import { api, errorText, lastOf, serverNow, setIfNew } from "../lib/api.ts";
import { dayInBulgaria } from "../lib/day.ts";
import { type Child, computed, effect, h, lifetime, onCleanup, signal, untracked, when } from "../lib/dom.ts";
import { go, rename, title } from "../lib/router.ts";
import {
  byMonth,
  change,
  comparison,
  type DayStat,
  dayWords,
  ends,
  enough,
  everyone,
  favourite,
  kindWords,
  levelWords,
  type Month,
  monthEnough,
  monthsOf,
  percent,
  periodWords,
  secondsWords,
  strength,
  sum,
  sure,
  type Tally,
  tempoWords,
  topicWords,
} from "../lib/statwords.ts";
import { count, dateWords, formatNumber, pointsWords, shortMonths, withWord } from "../lib/words.ts";
import { look, setLook, user } from "../state.ts";
import {
  avatar,
  back,
  chapterName,
  failure,
  glyph,
  nameWords,
  pictureCredit,
  profileHref,
  segmented,
  sheet,
  switchText,
  textWords,
} from "../ui.ts";
import { type CardKind, cardNames, shareStatistics } from "./statshare.ts";

interface Learned {
  id: string;
  chapter: string;
  question?: string;
  answer: string;
  lines?: string[];
  untrue?: boolean;
  fact: string;
  issue?: number;
  image?: Picture;
  credit?: Credit;
}
type Rare = Learned & { right: number; players: number };
interface Games {
  games: number;
  asked: number;
  right: number;
}
type Topic = Tally & { months?: Tally[]; themes?: Tally[]; rare?: Rare; games?: Games };
interface DuelScore {
  won: number;
  lost: number;
  drawn: number;
}
interface Rival extends DuelScore {
  name: string;
  tag: string;
  avatar?: string;
}

/** play.Statistics. */
interface Statistics {
  period: string;
  periods: string[];
  from?: string;
  to?: string;
  issues: number;
  possible: number;
  asked: number;
  right: number;
  ink: number;
  points: number;
  versus?: { issues: number; mine: number; all: number; ahead: number; tempo?: number };
  chapters: Topic[];
  days: DayStat[];
  hours: number[];
  speed: { typical?: number; steps: Tally[] };
  levels: Tally[];
  kinds: Tally[];
  rare: Rare[];
  records: { best?: DayStat; perfect?: number; row?: number; quickest?: { ms: number } & Learned };
  duels?: DuelScore & { rivals?: Rival[] };
  animal?: { id: string; name: string; says: string };
  until?: number;
}

const pathOf = (period: string) => `/api/me/statistics${period ? `?period=${period}` : ""}`;

const periodName = /^20\d\d(-(0[1-9]|1[0-2]))?$/;

export function statistics(): Child {
  title("Статистики");
  if (!user.peek()) {
    go("/signin", true);
    return null;
  }
  // The period is in the address: a way back, and a reload, come to it.
  const asked = new URLSearchParams(location.search).get("period") ?? "";
  const period = signal(periodName.test(asked) ? asked : "");
  const data = signal<Statistics | null>(lastOf<Statistics>(pathOf(period.peek())) ?? null);
  // All of it: what a month is set beside (change).
  const all = signal<Statistics | null>(lastOf<Statistics>(pathOf("")) ?? null);
  const failed = signal<unknown>(null);
  const missed = signal("");
  const tried = signal(0);
  const load = (p: string) => api<Statistics>("GET", pathOf(p));
  effect(() => {
    tried();
    const now = period();
    const request = lifetime();
    untracked(() => {
      failed.set(null);
      const had = lastOf<Statistics>(pathOf(now));
      if (had) setIfNew(data, had);
      const still = () => !request.aborted;
      load(now).then(
        (s) => {
          if (still()) setIfNew(data, s);
          if (still() && !now) setIfNew(all, s);
        },
        (err) => {
          if (!still() || had) return;
          // The numbers shown stay, under the period they're of.
          const shown = data.peek();
          if (!shown) return failed.set(err);
          missed.set(errorText(err));
          choose(shown.period);
        },
      );
      if (now && !all.peek())
        load("").then(
          (s) => {
            if (still()) setIfNew(all, s);
          },
          () => {}, // a month then stands by itself
        );
    });
  });
  /** Whether the numbers shown are of another period than the one chosen: its own are on their way. */
  const stale = computed(() => !!data() && data()?.period !== period());
  function choose(p: string): void {
    period.set(p);
    rename(`/stats${p ? `?period=${p}` : ""}`);
  }

  const whole = rose(chapterName, (id) => {
    const s = data.peek();
    const t = s?.chapters.find((c) => c.id === id);
    if (s && t) topicSheet(t);
  });
  effect(() => {
    const s = data();
    if (s) untracked(() => whole.show(s.chapters, s));
  });
  const list = computed(() => (data()?.periods ?? []).join());

  return h(
    "section",
    { class: () => (stale() ? "screen statistics stale" : "screen statistics"), "aria-busy": () => String(stale()) },
    h(
      "div",
      { class: "stat-hero" },
      h("div", { class: "stat-top" }, back("/me", "Профил"), h("h1", null, "Статистики")),
      () =>
        periods(list().split(",").filter(Boolean), period, (p) => {
          missed.set("");
          choose(p);
        }),
      h("p", { class: "stat-hint stat-news", role: "status" }, () => (stale() ? "Зареждане…" : missed())),
      h("div", { class: "stat-rose", inert: stale, hidden: () => !!failed() }, whole.el, () => {
        const s = data();
        const pair = s && comparison(sum(s.chapters));
        return s && opened(s)
          ? h(
              "p",
              { class: "stat-hint" },
              s.chapters.some((c) => everyone(c) !== null)
                ? [
                    h("i", { class: "stat-key", "aria-hidden": "true" }),
                    pair && pair.asked === s.asked ? `Средно за всички ${pair.all}%. ` : "Средно за всички. ",
                  ]
                : null,
              "Избери листенце.",
            )
          : null;
      }),
      h("div", { class: "stat-who", inert: stale }, () => {
        const s = data();
        return s ? hero(s, all()) : failed() ? null : h("p", { class: "stat-hint" }, "Зареждане…");
      }),
    ),
    () => {
      const err = failed();
      return err ? failure(err, () => tried.update((n) => n + 1), ["/me", "Към Профил"]) : null;
    },
    when(
      () => {
        const s = data();
        return !!s && (s.issues > 0 || s.asked > 0 || !!s.duels || s.chapters.some((c) => c.games?.games));
      },
      () => h("div", { class: "stat-sections", inert: stale }, () => sections(data() as Statistics)),
    ),
  );
}

// ---- The top ----

/** The periods there are: all of it, the years, then the months, the latest first. None to choose from while they'd
 * all be the same. */
function periods(list: string[], now: () => string, choose: (p: string) => void): Child {
  const months = list.filter((p) => p.includes("-"));
  const selected = untracked(now);
  if (months.length < 2 && !selected) return null;
  const year = months[0]?.slice(0, 4);
  const years = list.filter((p) => !p.includes("-"));
  const ordered = ["", ...(years.length > 1 || selected === year ? years : []), ...months];
  if (!ordered.includes(selected)) ordered.push(selected);
  // Long histories keep the same amount of space at the top. A native picker brings its own keyboard and touch UI.
  if (months.length > 4) {
    const picker = h(
      "select",
      {
        class: () => (now() ? "stat-tab picked" : "stat-tab"),
        "aria-label": "Месец или година",
        onchange: () => choose(picker.value),
      },
      h("option", { value: "", disabled: true }, years.length > 1 ? "Месец или година" : "Избери месец"),
      ordered.slice(1).map((p) => h("option", { value: p }, periodWords(p))),
    );
    effect(() => {
      picker.value = now();
    });
    return h(
      "div",
      { class: "stat-tabs stat-picker", role: "group", "aria-label": "Период" },
      h(
        "button",
        { class: "stat-tab", type: "button", "aria-pressed": () => !now(), onclick: () => choose("") },
        periodWords(""),
      ),
      picker,
    );
  }
  const show = (tab: HTMLElement) => tab.scrollIntoView({ block: "nearest", inline: "center" });
  return h(
    "div",
    {
      class: "stat-tabs",
      role: "group",
      "aria-label": "Период",
      ref: (el: HTMLElement) =>
        requestAnimationFrame(() => {
          // Past the first ones only where one further along is chosen: the page stays where it is.
          const mine = el.children[ordered.indexOf(untracked(now))] as HTMLElement | undefined;
          if (mine) el.scrollLeft = mine.offsetLeft - (el.clientWidth - mine.offsetWidth) / 2;
        }),
    },
    ordered.map((p) =>
      h(
        "button",
        {
          class: "stat-tab",
          type: "button",
          "aria-pressed": () => String(p === now()),
          // Browsers can leave a partly visible month clipped on Tab. A press must not move its target before click.
          onfocus: (e: FocusEvent) => {
            const tab = e.currentTarget as HTMLElement;
            if (tab.matches(":focus-visible")) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
          },
          onclick: (e: Event) => {
            choose(p);
            show(e.currentTarget as HTMLElement);
          },
        },
        periodWords(p, year),
      ),
    ),
  );
}

/** Whether a period is still on: its next issue may change what's said of it. */
const isOn = (s: Statistics): boolean => dayInBulgaria(new Date(serverNow())).startsWith(s.period);

/** Whose rose it is, what it's of, and the way to share it; before there's one, how it comes. */
function hero(s: Statistics, all: Statistics | null): Child {
  if (!s.issues && !s.asked && s.period)
    return h(
      "div",
      { class: "stat-empty" },
      h("p", { class: "tell" }, "За този период няма отговори в броя на деня."),
      h("a", { class: "btn primary", href: "/stats" }, "Виж от началото"),
    );
  if (!s.issues && !s.asked)
    return h(
      "div",
      { class: "stat-empty" },
      h("p", { class: "tell" }, "Тук ще разцъфне твоята ", hl("роза на знанията"), "."),
      h("p", { class: "stat-hint" }, "Всяко листенце е тема. Расте с верните ти отговори в броя на деня."),
      h("a", { class: "btn primary", href: "/" }, "Към днешния брой"),
    );
  const many = opened(s);
  const left = enough - Math.min(...s.chapters.map((c) => c.asked));
  const about = [
    many || !s.issues ? "" : count(s.issues, "изигран брой", "изиграни броя"),
    s.ink ? `${count(s.ink, "факт", "факта")} с мастило` : "",
  ].filter(Boolean);
  return [
    h(
      "div",
      { class: "stat-me" },
      () => avatar(look(), { name: user.peek()?.name }),
      h(
        "div",
        null,
        h("strong", null, () => nameWords(user()?.name ?? "")),
        about.length ? h("p", null, about.join(", ")) : null,
      ),
      s.issues ? shareButton(s, many ? "rose" : "days", true) : null,
    ),
    many ? [standing(s, all), figures(counted(s))] : null,
    !many &&
      h(
        "p",
        { class: "stat-hint" },
        `Плътните кръгчета са верните ти отговори. ${
          isOn(s)
            ? `След още ${count(left, "брой", "броя")} листенцата ще се отворят.`
            : `Всяко листенце се отваря след ${count(enough, "отговор", "отговора")} по темата.`
        }`,
      ),
  ];
}

/** Where the player stands: beside everyone, and beside their own period before (statwords.ts, change). */
function standing(s: Statistics, all: Statistics | null): Child {
  const pair = comparison(sum(s.chapters));
  const off = pair?.by ?? 0;
  const since = all && change(all.chapters, s.period);
  const best = since?.best ? topicWords[since.best] : undefined;
  const words = [
    !pair
      ? ""
      : pair.asked !== s.asked
        ? `На ${formatNumber(pair.asked)} общи въпроса имаш ${pair.mine}% верни отговори при ${pair.all}% средно за всички.`
        : Math.abs(off) < 3
          ? `Почти колкото средното за всички (${pair.all}%).`
          : off > 0
            ? `${withWord(count(off, "пункт", "пункта")).replace("с", "С")} над средното за всички.`
            : `Средното за всички е ${pair.all}%.`,
    since && Math.abs(since.by) >= 2
      ? `${since.by > 0 ? "+" : "−"}${count(Math.abs(since.by), "пункт", "пункта")} спрямо ${periodWords(since.since, s.period.slice(0, 4)).toLowerCase()}.`
      : "",
    best ? `Най-много ${best[1] ? "напредват" : "напредва"} ${best[0].toLowerCase()}.` : "",
  ].filter(Boolean);
  return words.length ? h("p", { class: "stat-standing" }, words.join(" ")) : null;
}

/** The player's three numbers. */
const counted = (s: Statistics): [n: string, words: string][] => [
  [
    formatNumber(s.right),
    `${s.right === 1 ? "верен отговор" : "верни отговора"} от ${count(s.asked, "въпрос", "въпроса")}`,
  ],
  [formatNumber(s.points), "точки средно за брой"],
  [formatNumber(s.issues), `${s.issues === 1 ? "изигран" : "изиграни"} от ${count(s.possible, "брой", "броя")}`],
];

/** Whether every topic has enough answers for a petal, usually at the player's third issue. */
const opened = (s: Statistics) => s.chapters.length > 0 && s.chapters.every((c) => c.asked >= enough);

/** The pictures these numbers can make (server/statistics.go, statCard). */
function cardsOf(s: Statistics): CardKind[] {
  const has: Record<CardKind, boolean> = {
    rose: opened(s) && !!s.issues,
    points: !!s.versus,
    animal: !!s.animal,
    rare: s.rare.length > 0,
    days: !!s.issues,
  };
  return (Object.keys(cardNames) as CardKind[]).filter((k) => has[k]);
}

const shareButton = (s: Statistics, kind: CardKind, withLabel = false) =>
  h(
    "button",
    {
      class: withLabel ? "stat-share-go labeled" : "stat-share-go",
      type: "button",
      "aria-label": `Сподели: ${cardNames[kind]}`,
      "aria-haspopup": "dialog",
      title: "Сподели",
      onclick: () => shareStatistics(cardsOf(s), kind, s.period),
    },
    h("span", { class: "i i-share", "aria-hidden": "true" }),
    withLabel && h("span", null, "Сподели"),
  );

// ---- The sections ----

/** The words that matter in a sentence, on a colour. */
const hl = (words: string) => h("mark", null, words);

interface Told {
  /** What it's of, small over the sentence. */
  name: string;
  /** Its chapter colour, also used by the marks and charts within it. */
  tone: string;
  tell: Child;
  share?: HTMLElement | false | null;
}

function section(o: Told, ...inside: Child[]): HTMLElement {
  return h(
    "section",
    { class: `stat ch-${o.tone}`, ref: arrive },
    h("div", { class: "stat-head" }, h("p", { class: "stat-name" }, o.name), o.share || null),
    h("h2", { class: "tell" }, o.tell),
    inside,
  );
}

/** Its chart grows in as it's first scrolled to; still (or without an observer), it's just there. */
function arrive(el: HTMLElement): void {
  if (typeof IntersectionObserver !== "function") return;
  const seen = new IntersectionObserver((all) => {
    if (!all.some((e) => e.isIntersecting)) return;
    el.classList.add("arrived");
    seen.disconnect();
  });
  seen.observe(el);
  onCleanup(() => seen.disconnect());
}

const say = (...words: Child[]) => h("p", { class: "stat-say" }, words);

function sections(s: Statistics): Child {
  const many = opened(s) || s.issues >= enough;
  const cards = [
    !opened(s) && knows(s),
    many && animal(s),
    many && months(s),
    many && topics(s),
    points(s),
    !many && animal(s),
    rare(s),
    many && answers(s),
    many && hours(s),
    many && records(s),
    duels(s),
    many && calendar(s),
    games(s),
  ];
  return [
    h("div", { class: "stat-deck", ref: stacks }, cards),
    h(
      "div",
      { class: "small stat-foot" },
      h("p", null, "Само ти виждаш статистиките си. Числата са от броя на деня, освен където пише друго."),
      h(
        "details",
        null,
        h("summary", null, "Как смятаме числата?"),
        h(
          "p",
          null,
          "За точките и календара броим завършените броеве. Днешният влиза в календара, когато го изиграеш. Ако оставиш брой недовършен, отговорите ти влизат в розата, след като времето за игра изтече.",
        ),
        h(
          "p",
          null,
          "Сравняваме те с всички по едни и същи въпроси от приключили дни с достатъчно играчи. Броевете с молив се виждат в личните ти числа, но не участват в сравненията и рекордите.",
        ),
        h(
          "p",
          null,
          "Към играчите, които изпреварваш, прибавяме половината от тези със същия резултат като твоя. Ако си пред 70 от 100 играчи в един брой и пред 90 в друг, средно си пред 80 от 100.",
        ),
        h(
          "p",
          null,
          "Подреждаме времената ти от най-краткото до най-дългото. Обичайното ти време е това в средата. Ако в средата са две, вземаме средното от тях.",
        ),
      ),
    ),
  ];
}

/** Read down each column. Balance them once at each breakpoint. With CSS columns, opening a fact can send the
 * section under the pointer to another column, a whole screen away. Keep the same buttons, focus and open facts. */
function stacks(deck: HTMLElement): void {
  let count = 0;
  const layout = new ResizeObserver(() => {
    const style = getComputedStyle(deck);
    const n = Number(style.getPropertyValue("--stacks")) || 1;
    if (count === n) return;
    count = n;
    if (n === 1 && !deck.querySelector(".stat-stack")) return;
    const cards = Array.from(deck.querySelectorAll<HTMLElement>(".stat"));
    const focused = document.activeElement;
    const gap = Number.parseFloat(style.rowGap) || 0;
    const heights = cards.map((c) => c.offsetHeight + gap);
    let remaining = heights.reduce((a, b) => a + b, 0);
    const columns = [];
    let i = 0;
    for (let left = Math.min(n, cards.length); left > 0; left--) {
      const start = i;
      const target = remaining / left;
      let used = 0;
      while (i <= cards.length - left) {
        const height = heights[i] ?? 0;
        if (left > 1 && i > start && used + height / 2 > target) break;
        used += height;
        i++;
      }
      remaining -= used;
      columns.push(h("div", { class: "stat-stack" }, cards.slice(start, i)));
    }
    deck.replaceChildren(...columns);
    if (focused instanceof HTMLElement && deck.contains(focused)) focused.focus({ preventScroll: true });
  });
  layout.observe(deck);
  onCleanup(() => layout.disconnect());
}

/** Of ten questions, how many: a player's first issues, before the rose says it. */
function knows(s: Statistics): Child {
  if (!s.asked) return null;
  const all = s.right === s.asked;
  const exact = s.asked <= 10;
  const ten = !s.right ? 0 : all ? 10 : Math.min(9, Math.max(1, Math.round((10 * s.right) / s.asked)));
  return section(
    {
      name: "Верни отговори",
      tone: "general",
      tell:
        s.asked === 1 && s.right
          ? ["Първият ти отговор е ", hl("верен"), "."]
          : !s.right && isOn(s)
            ? "Първият верен отговор предстои."
            : s.asked === 1
              ? "Един въпрос, този път без верен отговор."
              : all
                ? ["Отговаряш вярно на ", hl("всички"), " въпроси."]
                : ["Отговаряш вярно на ", hl(exact ? `${s.right} от ${s.asked}` : `${ten} от 10`), " въпроса."],
    },
    h(
      "div",
      { class: "stat-ten", "aria-hidden": "true" },
      Array.from({ length: exact ? s.asked : 10 }, (_, i) =>
        h("i", { class: i < (exact ? s.right : ten) ? "on" : "" }),
      ),
    ),
    figures(s.issues ? counted(s) : counted(s).slice(0, 1)),
  );
}

/** With just a few months, there's room for their names and exact counts. A year fits in two rows of six. */
function columns(list: Tally[]): Child {
  const year = list.at(-1)?.id.slice(0, 4);
  if (list.length <= 3)
    return [
      h(
        "ul",
        { class: "stat-rows named" },
        list.map((m) => row(m, periodWords(m.id, year))),
      ),
      legend(list),
    ];
  const cols = list.length > 6 ? Math.ceil(list.length / 2) : list.length;
  return [
    h(
      "ul",
      { class: "stat-cols", style: { "--cols": String(cols) } },
      list.map((m) => {
        const pc = percent(m);
        const all = everyone(m);
        const words = `${periodWords(m.id)}: ${m.right} от ${m.asked}, ${pc}%${all === null ? "" : `, средно за всички ${all}%`}`;
        return h(
          "li",
          { title: words },
          h(
            "span",
            { class: "stat-col", "aria-hidden": "true" },
            pc > 0 && h("i", { style: { height: `${Math.max(3, pc)}%` } }),
            all === null ? null : h("em", { style: { bottom: `${all}%` } }),
          ),
          h("b", { class: "num", "aria-hidden": "true" }, `${pc}%`),
          h("span", { "aria-hidden": "true" }, shortMonths[Number(m.id.slice(5)) - 1]),
          m.id.slice(0, 4) !== year && h("span", { "aria-hidden": "true" }, m.id.slice(0, 4)),
          h("span", { class: "sr" }, words),
        );
      }),
    ),
    list.some((m) => everyone(m) !== null) ? legendAcross("средно за всички") : null,
  ];
}

/** How the share goes from month to month. */
function months(s: Statistics): Child {
  const months = byMonth(s.chapters).filter((m) => m.asked >= monthEnough);
  const list = months.slice(-12);
  if (list.length < 2) return null;
  const ranked = [...list].sort((a, b) => percent(b) - percent(a));
  const [best, worst] = [ranked[0] as Tally, ranked.at(-1) as Tally];
  const year = list.at(-1)?.id.slice(0, 4);
  return section(
    {
      name: "По месеци",
      tone: "sports",
      tell:
        percent(best) - percent(worst) < 3
          ? ["Държиш ", hl("едно ниво"), " от месец на месец."]
          : percent(best) === percent(ranked[1] as Tally)
            ? ["В най-силните си месеци имаш ", hl(`${percent(best)}%`), " верни отговори."]
            : ["Най-силният ти месец е ", hl(periodWords(best.id, year).toLowerCase()), "."],
    },
    say(
      months.length > list.length
        ? "Верни отговори за последните 12 месеца с поне 30 въпроса."
        : "Верни отговори по месеци с поне 30 въпроса.",
    ),
    columns(list),
  );
}

const figures = (list: [n: string, words: string][]) =>
  h(
    "ul",
    { class: "stat-figures" },
    list.map(([n, words]) => h("li", null, h("b", { class: "num" }, n), h("span", null, words))),
  );

/** A row of a chart: a name, a bar as long as the share, everyone's as a line across it, and the number. */
function row(t: Tally, name: string, o: { icon?: Child; cls?: string; pick?: () => void; unit?: string } = {}): Child {
  const wrap = (inside: Child) =>
    h(
      "li",
      { class: o.cls },
      o.pick
        ? h("button", { class: "stat-row", type: "button", onclick: o.pick }, o.icon, inside)
        : h("div", { class: "stat-row" }, o.icon, inside),
    );
  if (t.asked < enough)
    return wrap([
      h("span", { class: "stat-row-name" }, name),
      h("span", { class: "stat-few" }, t.asked ? `${t.right} от ${t.asked} верни` : "няма отговори"),
    ]);
  const pc = percent(t);
  const all = everyone(t);
  const said = `${o.unit ?? ""}: ${t.right} от ${t.asked}, ${pc}%${all === null ? "" : `, средно за всички ${all}%`}`;
  return wrap([
    h(
      "span",
      { class: "stat-row-name" },
      name,
      h("span", { class: "sr" }, said),
      !o.pick &&
        h(
          "span",
          { class: "stat-sample", "aria-hidden": "true" },
          `${formatNumber(t.right)} от ${formatNumber(t.asked)}`,
        ),
    ),
    h(
      "span",
      { class: "stat-bar", "aria-hidden": "true" },
      pc > 0 && h("i", { style: { width: `${pc}%` } }),
      all === null ? null : h("em", { style: { left: `${all}%` } }),
    ),
    h("b", { class: "num", "aria-hidden": "true" }, `${pc}%`),
  ]);
}

const legend = (list: Tally[]) =>
  list.some((t) => everyone(t) !== null)
    ? h("p", { class: "stat-legend" }, h("i", { class: "stat-key", "aria-hidden": "true" }), "средно за всички")
    : null;

function topics(s: Statistics): Child {
  const list = s.chapters.filter((c) => c.asked).sort((a, b) => b.right / b.asked - a.right / a.asked);
  const far = ends(list);
  let tell: Child[] = ["Десет теми, по една във всеки въпрос от броя."];
  if (far) {
    const [best, worst] = far;
    const [name, many] = topicWords[best.id] ?? [chapterName(best.id)];
    const weak = topicWords[worst.id]?.[0] ?? chapterName(worst.id);
    tell = [
      h("mark", { class: `ch-${best.id}` }, name),
      ` ти ${many ? "са" : "е"} в кръвта. `,
      h("mark", { class: `ch-${worst.id}` }, weak),
      " още не.",
    ];
    if (percent(best) < 60)
      tell = ["Най-силната ти тема е ", h("mark", { class: `ch-${best.id}` }, chapterName(best.id)), "."];
    else if (percent(worst) >= 50 || list.some((c) => c !== worst && c.asked >= sure && percent(c) === percent(worst)))
      tell = tell.slice(0, 2);
  } else if (list.length && list.every((c) => c.asked >= sure)) {
    const strong = list.filter((c) => percent(c) >= 70).length;
    if (strong > 1) tell = ["В ", hl(`${strong} от ${list.length}`), " теми имаш поне 70% верни отговори."];
  }
  const versus = signal(false);
  const compared = list
    .flatMap((c) => {
      const pair = comparison(c);
      return pair ? [{ c, ...pair }] : [];
    })
    .sort((a, b) => b.by - a.by);
  const [lead, second] = compared;
  const edge =
    lead && second && lead.asked >= sure && lead.by >= 15 && lead.by > second.by
      ? [
          "По ",
          h("mark", { class: `ch-${lead.c.id}` }, chapterName(lead.c.id).toLowerCase()),
          ` си ${withWord(count(lead.by, "пункт", "пункта"))} над средното.`,
        ]
      : ["Как се справяш ", hl("спрямо всички"), "?"];
  return section(
    {
      name: "Теми",
      tone: "history",
      tell: compared.length > 1 ? switchText(versus, tell, edge) : tell,
      share: !!s.issues && opened(s) && shareButton(s, "rose"),
    },
    compared.length > 1 &&
      segmented<boolean>(
        "Подреди темите",
        [
          [false, "Верни отговори"],
          [true, "Спрямо всички"],
        ],
        versus,
        versus.set,
      ),
    () =>
      versus()
        ? [
            h(
              "ul",
              { class: "stat-rows topics" },
              compared.map(({ c, mine, all, asked, by }) =>
                h(
                  "li",
                  { class: `ch-${c.id}` },
                  h(
                    "button",
                    { type: "button", class: "stat-row stat-gap", onclick: () => topicSheet(c) },
                    glyph(c.id, 32),
                    h("span", { class: "stat-row-name" }, chapterName(c.id)),
                    h(
                      "span",
                      { class: "stat-pair" },
                      `Ти ${mine}% · Всички ${all}%`,
                      h("span", { class: "sr" }, ` от ${asked} въпроса`),
                    ),
                    h(
                      "b",
                      { class: by > 0 ? "num gain" : "num" },
                      `${by > 0 ? "+" : ""}${formatNumber(by)}`,
                      h("span", { class: "sr" }, Math.abs(by) === 1 ? " пункт" : " пункта"),
                    ),
                  ),
                ),
              ),
            ),
            h(
              "p",
              { class: "stat-legend" },
              "Разликата е в процентни пунктове. Броим само въпросите, по които има сравнение.",
            ),
          ]
        : [
            h(
              "ul",
              { class: "stat-rows topics" },
              list.map((c) =>
                row(c, chapterName(c.id), {
                  icon: glyph(c.id, 32),
                  cls: `ch-${c.id}`,
                  pick: () => topicSheet(c),
                }),
              ),
            ),
            legend(list),
          ],
  );
}

/** A chart looked along with a finger, a pointer or the arrows: one of `n` things picked at a time, said under it. */
function scrub(
  chart: HTMLElement,
  o: { label: string; n: number; from: number; pick: (i: number) => void; words: (i: number) => string },
): HTMLElement {
  let now = o.from;
  const set = (i: number) => {
    now = Math.min(o.n - 1, Math.max(0, i));
    o.pick(now);
    chart.setAttribute("aria-valuenow", String(now + 1));
    chart.setAttribute("aria-valuetext", o.words(now));
  };
  for (const [k, v] of Object.entries({
    role: "slider",
    tabindex: "0",
    "aria-label": o.label,
    "aria-valuemin": "1",
    "aria-valuemax": String(o.n),
  }))
    chart.setAttribute(k, v);
  const at = (e: PointerEvent) => {
    const box = chart.getBoundingClientRect();
    set(Math.floor((o.n * (e.clientX - box.left)) / box.width));
  };
  // A finger looks along it sideways, or taps it: one on its way down the page picks nothing.
  let down: { x: number; y: number } | null = null;
  chart.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
  });
  chart.addEventListener("pointermove", (e) => {
    const across = down && Math.abs(e.clientX - down.x) > Math.max(6, Math.abs(e.clientY - down.y));
    if (e.pointerType === "mouse" || (e.buttons && across)) at(e);
  });
  chart.addEventListener("click", (e) => at(e as PointerEvent));
  chart.addEventListener("keydown", (e) => {
    const to = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: o.n - 1 }[
      e.key
    ];
    if (to === undefined) return;
    e.preventDefault();
    set(to);
  });
  set(now);
  return chart;
}

const shownDays = 30;

function points(s: Statistics): Child {
  const days = s.days.slice(-shownDays);
  if (!days.length) return null;
  const v = s.versus;
  const only = s.days.length === 1 ? s.days[0] : null;
  const ahead = !!v && v.issues > 1 && v.ahead >= 50;
  const tell = only
    ? [`В брой ${only.issue} имаш `, hl(pointsWords(only.points)), "."]
    : ahead
      ? ["Средно си пред ", hl(`${v.ahead} от 100`), " играчи."]
      : ["Печелиш средно по ", hl(pointsWords(s.points)), "."];
  const at = signal(days.length - 1);
  const compares = days.some((d) => d.all !== undefined);
  const missing = compares && days.some((d) => d.all === undefined);
  const chart = h(
    "div",
    { class: "stat-days" },
    days.map((d, i) =>
      h(
        "span",
        {
          class: () =>
            [
              "day",
              d.all === undefined ? (missing ? "waiting" : "") : d.points < d.all ? "under" : "",
              at() === i ? "at" : "",
            ].join(" "),
        },
        h("i", { style: { height: `${Math.max(2, d.points / 10)}%` } }),
        d.all !== undefined ? h("em", { style: { bottom: `${d.all / 10}%` } }) : null,
      ),
    ),
  );
  return section(
    { name: "Точки", tone: "science", tell, share: v ? shareButton(s, "points") : null },
    v
      ? v.issues < s.issues
        ? say(
            `В ${count(v.issues, "брой", "броя")} със сравнение имаш средно ${pointsWords(v.mine)} при ${formatNumber(v.all)} за всички.`,
          )
        : say(`${ahead ? `Печелиш средно по ${pointsWords(v.mine)}. ` : ""}Средното за всички е ${pointsWords(v.all)}.`)
      : null,
    days.length > 1
      ? [
          days.length < s.days.length && h("p", { class: "stat-sub" }, `Последните ${shownDays} изиграни броя`),
          scrub(chart, {
            label: days.length < s.days.length ? `Точките в последните ${days.length} броя` : "Точките по броеве",
            n: days.length,
            from: at.peek(),
            pick: at.set,
            words: (i) => dayWords(days[i] as DayStat),
          }),
          h("p", { class: "stat-read" }, () => dayResult(days[at()] as DayStat)),
          compares
            ? legendAcross(
                `средно за всички${days.some((d) => d.all !== undefined && d.points < d.all) ? " · по-бледите са под средното" : ""}${missing ? " · на черти са броевете без сравнение" : ""}`,
              )
            : null,
        ]
      : null,
  );
}

/** The same issue, whether picked by its date or by its bar. The slider speaks it as a sentence (dayWords). */
function dayResult(d: DayStat): Child {
  return [
    h("span", { class: "stat-when" }, `Брой ${d.issue} · ${dateWords(d.day)}`),
    " ",
    h("strong", null, pointsWords(d.points), d.asked ? ` · ${d.right} от ${d.asked} верни` : ""),
    " ",
    h(
      "span",
      { class: "stat-mean" },
      d.all === undefined ? "Без сравнение за този брой" : `Средно за всички ${pointsWords(d.all)}`,
    ),
  ];
}

const legendAcross = (words: string) =>
  h("p", { class: "stat-legend" }, h("i", { class: "stat-key across", "aria-hidden": "true" }), words);

/** The animals whose ground is a night: light words on it. */
const dark = new Set(["owl", "wolf"]);

function animal(s: Statistics): Child {
  const a = s.animal;
  if (!a)
    return s.until && isOn(s)
      ? h(
          "section",
          { class: "stat stat-animal waiting", ref: arrive },
          h("div", { class: "stat-animal-face" }, avatar("owl", { size: "l" })),
          h(
            "div",
            null,
            h("p", { class: "stat-name" }, "Как играеш"),
            h("h2", { class: "tell" }, "Като кое животно играеш?"),
            say(`Ще разбереш след още ${count(s.until, "брой", "броя")}.`),
          ),
        )
      : null;
  const said = signal("");
  const busy = signal(false);
  let told: HTMLElement | undefined;
  const wear = async () => {
    busy.set(true);
    try {
      const now = (await api<{ avatar: string }>("PATCH", "/api/me/look", { avatar: a.id })).avatar;
      said.set("Вече е твоят аватар.");
      told?.focus(); // the button goes
      setLook(now);
    } catch (err) {
      said.set(errorText(err));
    }
    busy.set(false);
  };
  return h(
    "section",
    { class: `stat stat-animal tone-natural sh-${a.id}${dark.has(a.id) ? " night" : ""}`, ref: arrive },
    h("div", { class: "stat-animal-face" }, avatar(a.id, { size: "l" })),
    h(
      "div",
      null,
      h("div", { class: "stat-head" }, h("p", { class: "stat-name" }, "Как играеш"), shareButton(s, "animal")),
      h("h2", { class: "tell" }, "Играеш като ", hl(a.name), "."),
      say(textWords(a.says)),
      h(
        "p",
        {
          class: "stat-say stat-wear-said",
          role: "status",
          tabindex: "-1",
          ref: (el: HTMLElement) => {
            told = el;
          },
        },
        said,
      ),
      () =>
        look() === a.id
          ? null
          : h("button", { class: "btn stat-wear", type: "button", disabled: busy, onclick: wear }, "Избери за аватар"),
    ),
  );
}

/** A true/false answer is the statement itself. Keep its verdict wherever we show it, including in the records. */
const answerWords = (r: Learned): Child =>
  r.lines?.length
    ? r.lines.map((line) => h("span", { class: "stat-answer-line" }, textWords(line)))
    : [r.untrue ? "Невярно: " : !r.question ? "Вярно: " : null, textWords(r.answer)];

/** Round the actual counts once, as on the picture. Below one in a hundred, say so. */
const rarePercent = (r: Rare) => (100 * r.right < r.players ? 0 : Math.round((100 * r.right) / r.players));

/** A fact few knew, in a list: how many of a hundred did, the question, and the answer; opened, the fact. */
function rareItem(r: Rare): Child {
  const knew = rarePercent(r);
  return h(
    "li",
    { class: `ch-${r.chapter}` },
    h(
      "details",
      { class: "stat-rare" },
      h(
        "summary",
        null,
        h(
          "span",
          { class: "stat-rare-n" },
          h("b", { class: "num", "aria-hidden": "true" }, knew ? `${knew}%` : "<1%"),
          h("span", { class: "sr" }, `Верен отговор от ${knew ? `${knew}%` : "под 1%"} от играчите. `),
        ),
        h(
          "span",
          { class: "stat-rare-words" },
          r.question ? h("span", null, textWords(r.question)) : null,
          h("strong", null, answerWords(r)),
        ),
        h("span", { class: "i i-right", "aria-hidden": "true" }),
      ),
      h(
        "div",
        { class: "stat-rare-fact" },
        r.image
          ? [
              h("img", {
                src: r.image.src,
                srcset: r.image.srcset,
                sizes: "320px",
                width: r.image.w,
                height: r.image.h,
                alt: r.image.alt,
                loading: "lazy",
                decoding: "async",
              }),
              r.credit && pictureCredit(r.credit),
            ]
          : null,
        h("p", { class: "stat-sub" }, [
          r.issue ? `Брой ${r.issue} · ` : "",
          `${formatNumber(r.right)} от ${count(r.players, "играч", "играчи")} с верен отговор`,
        ]),
        h("p", null, textWords(r.fact)),
        h("a", { class: "link", href: `/almanac/${r.chapter}?fact=${encodeURIComponent(r.id)}` }, "Виж го в Алманаха"),
      ),
    ),
  );
}

function rare(s: Statistics): Child {
  const first = s.rare[0];
  if (!first) return null;
  const knew = rarePercent(first);
  return section(
    {
      name: "Рядко знание",
      tone: "literature",
      tell: [knew ? "Само " : "Под ", hl(`${knew || 1}%`), " отговориха вярно. Ти си сред тях."],
      share: !!s.issues && shareButton(s, "rare"),
    },
    h("ul", { class: "stat-rares" }, s.rare.map(rareItem)),
    h("p", { class: "stat-legend" }, "Процентът показва колко от играчите са отговорили вярно."),
  );
}

/** The day's hours in the chart's order: from five in the morning, so that a night isn't cut in two. */
const dayFrom = 5;
const clock = (hour: number) => (dayFrom + hour) % 24;

function hours(s: Statistics): Child {
  const all = s.hours.reduce((a, b) => a + b, 0);
  if (all < enough) return null;
  const best = favourite(s.hours);
  const most = Math.max(...s.hours);
  const mine = (hour: number) => !!best && (hour - best.from + 24) % 24 < (best.to - best.from + 24) % 24;
  const words = (i: number) => {
    const hour = clock(i);
    const n = s.hours[hour] ?? 0;
    return `Между ${hour} и ${hour + 1}\u00a0ч: ${n ? count(n, "брой", "броя") : "нито един брой"}`;
  };
  const from = Math.max(
    0,
    s.hours.findIndex((_, i) => s.hours[clock(i)] === most),
  );
  const at = signal(from);
  const chart = h(
    "div",
    { class: "stat-hours" },
    s.hours.map((_, i) => {
      const n = s.hours[clock(i)] ?? 0;
      return h(
        "span",
        { class: () => ["hour", mine(clock(i)) ? "mine" : "", at() === i ? "at" : ""].join(" ") },
        h("i", { style: { height: `${n ? Math.max(6, (100 * n) / most) : 0}%` } }),
      );
    }),
  );
  return section(
    {
      name: "Кога играеш",
      tone: "music",
      tell: best
        ? ["Твоето време е ", hl(`между ${best.from} и ${best.to || 24}\u00a0ч`), "."]
        : ["Играеш ", hl("по всяко време"), " на деня."],
    },
    best
      ? say(best.share === 100 ? "Тогава започваш всеки брой." : `Тогава започваш ${best.share}% от броевете.`)
      : null,
    scrub(chart, { label: "Броевете по часове", n: 24, from, pick: at.set, words }),
    h(
      "div",
      { class: "stat-ticks", "aria-hidden": "true" },
      [6, 12, 18, 0].map((hour) =>
        h("span", { style: { left: `${((((hour - dayFrom + 24) % 24) + 0.5) / 24) * 100}%` } }, `${hour}\u00a0ч`),
      ),
    ),
    h("p", { class: "stat-read" }, () => words(at())),
  );
}

const stepWords = ["под 5 секунди", "от 5 до 10", "от 10 до 20", "20 и повече"];

/** How the player answers, looked at three ways: by the time it took, how hard the question was, and its kind. */
function answers(s: Statistics): Child {
  const ways = (
    [
      ["speed", "Бързина", speed(s)],
      ["levels", "Трудност", levels(s)],
      ["kinds", "Вид", kinds(s)],
    ] as [string, string, Child[] | null][]
  ).filter(([, , inside]) => inside);
  const first = ways[0]?.[0];
  if (!first) return null;
  const way = signal(first);
  return h(
    "section",
    { class: "stat ch-technology", ref: arrive },
    h("div", { class: "stat-head" }, h("p", { class: "stat-name" }, "Как отговаряш")),
    ways.length > 1
      ? segmented<string>(
          "Как отговаряш",
          ways.map(([id, name]) => [id, name]),
          way,
          way.set,
        )
      : null,
    h(
      "div",
      { class: "stat-ways" },
      ways.map(([id, , inside]) => h("div", { class: () => (way() === id ? "on" : "") }, inside)),
    ),
  );
}

const told = (...words: Child[]) => h("h2", { class: "tell" }, words);

function speed(s: Statistics): Child[] | null {
  if (!s.speed.typical) return null;
  const tempo = tempoWords(s.versus?.tempo);
  return [
    told("Обикновено отговаряш за ", hl(secondsWords(s.speed.typical)), "."),
    tempo ? say(`На същите въпроси отговаряш ${tempo} от средното за всички.`) : null,
    h("p", { class: "stat-sub" }, "Верни отговори според времето"),
    h(
      "ul",
      { class: "stat-rows named" },
      s.speed.steps.map((t, i) => row(t, stepWords[i] ?? "", { unit: i ? " секунди" : "" })),
    ),
  ];
}

function levels(s: Statistics): Child[] | null {
  if (!s.levels.length) return null;
  const hard = s.levels.find((t) => t.id === "hard");
  return [
    hard && hard.asked >= sure
      ? told("Отговаряш вярно на ", hl(`${percent(hard)}%`), " от трудните въпроси.")
      : told("Лесни, средни и трудни въпроси."),
    h(
      "ul",
      { class: "stat-rows named" },
      s.levels.map((t) => row(t, levelWords[t.id] ?? "")),
    ),
    legend(s.levels),
  ];
}

function kinds(s: Statistics): Child[] | null {
  const list = s.kinds.filter((t) => t.asked >= enough).sort((a, b) => b.right / b.asked - a.right / a.asked);
  if (list.length < 2) return null;
  const best = ends(list)?.[0];
  const name = `„${kindWords[best?.id ?? ""]}“`;
  return [
    best
      ? told(`Най-добре се справяш ${withWord(name).split(" ")[0]} `, hl(name), ".")
      : told("Нито един вид въпроси не изпъква засега."),
    h(
      "ul",
      { class: "stat-rows named" },
      list.map((t) => row(t, kindWords[t.id] ?? "")),
    ),
    legend(list),
  ];
}

function records(s: Statistics): Child {
  const { best, perfect, row: run, quickest } = s.records;
  if (!best) return null;
  const list: [name: string, about: Child, n: string, unit: string][] = [];
  if (run && run > 1) list.push(["Най-много верни поред", "от брой в брой", formatNumber(run), "отговора"]);
  if (quickest) {
    const [n = "", unit = ""] = secondsWords(quickest.ms).split(" ");
    list.push([
      "Най-бърз верен отговор",
      [
        quickest.question && h("span", { class: "stat-answer-line" }, textWords(quickest.question)),
        answerWords(quickest),
      ],
      n,
      unit,
    ]);
  }
  if (perfect)
    list.push(["Пълни броеве", "всички възможни точки", formatNumber(perfect), perfect === 1 ? "брой" : "броя"]);
  return section(
    { name: "Рекорди", tone: "general", tell: ["Личният ти връх е ", hl(pointsWords(best.points)), "."] },
    say(`Брой ${best.issue}, ${dateWords(best.day)}.`),
    h(
      "ul",
      { class: "stat-records" },
      list.map(([name, about, n, unit]) =>
        h(
          "li",
          null,
          h("span", null, h("strong", null, name), h("span", null, about)),
          h("span", null, h("b", { class: "num" }, n), h("span", null, ` ${unit}`)),
        ),
      ),
    ),
  );
}

/** The numbers line up under their headings, independently of the bar. Even a single draw among hundreds of
 * wins has a legible count without taking up more than its share of the bar. */
const results = ["won", "drawn", "lost"] as const;
const scoreBar = (d: DuelScore) =>
  h(
    "span",
    { class: "stat-score", "aria-hidden": "true" },
    results.map((k) => d[k] > 0 && h("i", { class: k, style: { "flex-grow": String(d[k]) } })),
  );
const scores = (d: DuelScore, total = false) =>
  h(
    "span",
    { class: results.some((k) => d[k] >= 10000) ? "stat-outcomes long" : "stat-outcomes", "aria-hidden": "true" },
    total && ["Победи", "Равни", "Загуби"].map((label) => h("span", null, label)),
    results.map((k) => h("b", { class: d[k] ? "num" : "num zero" }, formatNumber(d[k]))),
    !total && scoreBar(d),
  );
const scoreWords = (d: DuelScore) =>
  `${count(d.won, "победа", "победи")}, ${count(d.drawn, "равенство", "равенства")} и ${count(d.lost, "загуба", "загуби")}`;

function duels(s: Statistics): Child {
  const d = s.duels;
  if (!d || !(d.won + d.lost + d.drawn)) return null;
  const n = d.won + d.drawn + d.lost;
  return section(
    {
      name: "Дуели",
      tone: "technology",
      tell:
        d.drawn === n
          ? [n === 1 ? "Дуелът завърши " : "Всички дуели завършиха ", hl("наравно"), "."]
          : d.won > d.lost
            ? [`Водиш в дуелите ${withWord(String(d.won)).split(" ")[0]} `, hl(`${d.won} на ${d.lost}`), "."]
            : d.won === d.lost
              ? ["Дуелите ти са наравно: ", hl(`${d.won} на ${d.lost}`), "."]
              : ["Дотук имаш ", hl(count(d.won, "победа", "победи")), " в дуели."],
    },
    h(
      "div",
      { class: "stat-duel-total" },
      h(
        "span",
        null,
        h("b", { class: "num" }, formatNumber(n)),
        n === 1 ? " дуел" : " дуела",
        h("span", { class: "sr" }, `, ${scoreWords(d)}.`),
      ),
      scores(d, true),
      scoreBar(d),
    ),
    d.rivals?.length
      ? h(
          "ul",
          { class: "stat-rivals" },
          d.rivals.map((r) =>
            h(
              "li",
              null,
              h(
                "a",
                { href: profileHref(r.tag) },
                avatar(r.avatar, { size: "s", name: r.name }),
                h("span", { class: "stat-rival" }, nameWords(r.name)),
                h("span", { class: "sr" }, `: ${scoreWords(r)}`),
                scores(r),
              ),
            ),
          ),
        )
      : null,
  );
}

/** A month's days, without the weeks wholly before the first day or after the last. */
function weeksOf(m: Month, from: string, to: string): string[] {
  const week = (day: string) => Math.floor((m.before + Number(day.slice(8)) - 1) / 7);
  const mine = m.days.filter((d) => d >= from && d <= to).map(week);
  return m.days.filter((d) => week(d) >= (mine[0] ?? 0) && week(d) <= (mine.at(-1) ?? 0));
}

function calendar(s: Statistics): Child {
  if (!s.from || !s.to || !s.days.length) return null;
  const played = new Map(s.days.map((d) => [d.day, d]));
  const { from, to } = s;
  const shown = monthsOf(from, to);
  const days = shown.flatMap((m) => m.days).filter((d) => d >= from && d <= to);
  const cut = (days[0] ?? from) > from;
  const last = Math.max(0, days.indexOf((s.days.at(-1) as DayStat).day));
  const at = signal(last);
  const words = (i: number) => {
    const day = days[i] ?? to;
    const d = played.get(day);
    return d ? dayWords(d) : `${dateWords(day)}: без изигран брой`;
  };
  // Only the two affected cells need repainting as the pointer crosses a year of days.
  const cells = new Map<string, HTMLElement>();
  const move = (by: number) => {
    const i = Math.min(days.length - 1, Math.max(0, at.peek() + by));
    if (i === at.peek()) return;
    at.set(i);
    cells.get(days[i] ?? "")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const arrow = (by: number) =>
    h(
      "button",
      {
        type: "button",
        "aria-label": by < 0 ? "Предишен ден" : "Следващ ден",
        "aria-disabled": () => at() + by < 0 || at() + by >= days.length,
        onclick: () => move(by),
      },
      h("span", { class: by < 0 ? "i i-left" : "i i-right", "aria-hidden": "true" }),
    );
  const pick = (e: Event) => {
    const i = days.indexOf((e.target as HTMLElement).dataset?.day ?? "");
    if (i >= 0) at.set(i);
  };
  const card = section(
    {
      name: "Календар",
      tone: "nature",
      tell:
        s.issues >= s.possible && s.possible > 1
          ? ["Изиграни са ", hl(`всичките ${s.possible}`), " броя."]
          : ["Изиграни са ", hl(`${s.issues} от ${s.possible}`), s.possible === 1 ? " брой." : " броя."],
      share: shareButton(s, "days"),
    },
    h(
      "div",
      { class: shown.length > 2 ? "stat-date pinned" : "stat-date" },
      days.length > 1 && arrow(-1),
      h("p", { class: "stat-read", role: "status" }, () => {
        const day = days[at()] ?? to;
        const d = played.get(day);
        return d ? dayResult(d) : [h("span", { class: "stat-when" }, dateWords(day)), " Без изигран брой"];
      }),
      days.length > 1 && arrow(1),
    ),
    h(
      "div",
      {
        class: shown.length > 2 ? "stat-months" : "stat-months few",
        role: "slider",
        tabindex: "0",
        "aria-label": "Ден по ден",
        "aria-valuemin": "1",
        "aria-valuemax": String(days.length),
        "aria-valuenow": () => String(at() + 1),
        "aria-valuetext": () => words(at()),
        onpointermove: (e: PointerEvent) => e.pointerType === "mouse" && pick(e),
        onclick: pick,
        onkeydown: (e: KeyboardEvent) => {
          const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -at(), End: days.length }[
            e.key
          ];
          if (step === undefined) return;
          e.preventDefault();
          move(step);
        },
      },
      shown.map((m) =>
        h(
          "div",
          { class: "stat-month" },
          h("span", null, periodWords(m.id, to.slice(0, 4))),
          h(
            "div",
            null,
            shown.length <= 2 &&
              ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"].map((day) =>
                h("span", { class: "weekday", "aria-hidden": "true" }, day),
              ),
            weeksOf(m, from, to).map((day, i) => {
              const d = played.get(day);
              const out = day < from || day > to;
              const cell = h(
                "i",
                {
                  class: out ? "out" : d ? `p${strength(d.points)}` : "skipped",
                  "data-day": out ? undefined : day,
                  style: i
                    ? undefined
                    : { "grid-column-start": String(((m.before + Number(day.slice(8)) - 1) % 7) + 1) },
                },
                shown.length === 1 && !out && Number(day.slice(8)),
              );
              if (!out) cells.set(day, cell);
              return cell;
            }),
          ),
        ),
      ),
    ),
    h(
      "p",
      { class: "stat-legend shades" },
      "под 400",
      h(
        "span",
        { "aria-hidden": "true" },
        [0, 1, 2, 3, 4].map((n) => h("i", { class: `p${n}` })),
      ),
      "1000 точки",
    ),
    cut ? h("p", { class: "stat-legend" }, "Показани са последните 12 месеца.") : null,
  );
  effect(() => {
    const current = cells.get(days[at()] ?? "");
    current?.classList.add("at");
    onCleanup(() => current?.classList.remove("at"));
  });
  return card;
}

function games(s: Statistics): Child {
  const list = s.chapters.filter((c) => c.games?.games);
  if (!list.length) return null;
  const all = list.reduce((n, c) => n + (c.games?.games ?? 0), 0);
  const asked = list.reduce((n, c) => n + (c.games?.asked ?? 0), 0);
  const right = list.reduce((n, c) => n + (c.games?.right ?? 0), 0);
  const most = [...list].sort((a, b) => (b.games?.games ?? 0) - (a.games?.games ?? 0));
  const first = most[0];
  const name = first ? chapterName(first.id) : "";
  const single = most.length > 1 && (first?.games?.games ?? 0) > (most[1]?.games?.games ?? 0);
  return section(
    {
      name: "Игри по теми",
      tone: "movies",
      tell: single
        ? ["Извън броя най-често избираш ", h("mark", { class: `ch-${first?.id}` }, name), "."]
        : ["Извън броя имаш ", hl(count(all, "игра", "игри")), " по теми."],
    },
    say(
      `${single ? `${count(all, "игра", "игри")} и ` : ""}${count(right, "верен отговор", "верни отговора")} от ${count(asked, "въпрос", "въпроса")}. Тук въпросите са според нивото ти, затова не сравняваме резултатите с тези на другите.`,
    ),
    h(
      "ul",
      { class: "stat-games" },
      most.map((c) =>
        h(
          "li",
          null,
          h(
            "button",
            {
              type: "button",
              title: chapterName(c.id),
              onclick: () => topicSheet(c, true),
              "aria-label": `${chapterName(c.id)}: ${count(c.games?.games ?? 0, "игра", "игри")} по темата`,
            },
            glyph(c.id, 40),
            h("b", { class: "num" }, formatNumber(c.games?.games ?? 0)),
          ),
        ),
      ),
    ),
  );
}

// ---- A topic from near ----

function topicSheet(t: Topic, fromGames = false): void {
  const pair = comparison(t);
  const all = pair?.all;
  const pc = percent(t);
  const themes = (t.themes ?? [])
    .filter((x) => x.asked >= enough)
    .sort((a, b) => b.right / b.asked - a.right / a.asked);
  const months = (t.months ?? []).filter((m) => m.asked >= enough);
  const off = pair?.by ?? 0;
  const g = t.games;
  const reopen = () => topicSheet(t, fromGames);
  sheet({ class: `stat-topic ch-${t.id}`, title: [glyph(t.id, 40), chapterName(t.id)], reopen }, () => [
    fromGames && g
      ? [
          h(
            "div",
            { class: "stat-topic-top" },
            g.asked >= enough && h("b", { class: "num" }, `${percent(g)}%`),
            h(
              "p",
              null,
              h("strong", null, `${count(g.games, "игра", "игри")} по темата`),
              h(
                "span",
                null,
                `${count(g.right, "верен отговор", "верни отговора")} от ${formatNumber(g.asked)} извън броя.`,
              ),
            ),
          ),
          h("h3", null, "Брой на деня"),
        ]
      : null,
    t.asked
      ? h(
          "div",
          { class: "stat-topic-top" },
          t.asked >= enough ? h("b", { class: "num" }, `${pc}%`) : null,
          h(
            "p",
            null,
            h(
              "strong",
              null,
              `${count(t.right, "верен", "верни")} от ${count(t.asked, "въпрос", "въпроса")} в броя на деня`,
            ),
            !pair
              ? null
              : h(
                  "span",
                  null,
                  pair.asked !== t.asked
                    ? `На ${formatNumber(pair.asked)} общи въпроса имаш ${pair.mine}% верни отговори при ${all}% средно за всички.`
                    : Math.abs(off) < 3
                      ? `Почти колкото средното за всички (${all}%).`
                      : `Средното за всички е ${all}%.`,
                ),
          ),
        )
      : h("p", null, "Още няма въпроси по тази тема в броевете ти."),
    months.length > 1 ? [h("h3", null, "По месеци"), columns(months.slice(-12))] : null,
    themes.length
      ? [
          h("h3", null, "Темата отблизо"),
          h(
            "ul",
            { class: "stat-rows named" },
            themes.map((x) => row(x, x.id)),
          ),
          legend(themes),
        ]
      : null,
    t.rare ? [h("h3", null, "Най-рядкото ти знание тук"), h("ul", { class: "stat-rares" }, rareItem(t.rare))] : null,
    !fromGames && t.games?.games
      ? h(
          "p",
          { class: "stat-say" },
          `Извън броя: ${count(t.games.games, "игра", "игри")} по темата и ${count(t.games.right, "верен отговор", "верни отговора")} от ${formatNumber(t.games.asked)}.`,
        )
      : null,
    h(
      "div",
      { class: "stat-topic-ways" },
      h("a", { class: "btn primary", href: `/play/${t.id}` }, "Играй по темата"),
      h("a", { class: "btn", href: `/almanac/${t.id}` }, "Отвори в Алманаха"),
    ),
  ]);
}
