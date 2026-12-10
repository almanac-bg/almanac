// The stage's heat (web/DESIGN.md, „The stage“): the colour a screen is played on. The day climbs as its run does,
// blue for its first three questions, pink for the next three, fire for three more, black for the tenth, and the cover
// before it is blue. The Алманах is the book's night blue; a recall (Повторение) pencil's quiet grey; Вечерта, the live
// hall at 21:00, the night, near black, lit red from its middle. A screen drawn on the stage says which heat it is in while it's up; screens not yet on the stage
// say none, and keep the page's own look.

import { onCleanup } from "./dom.ts";

export type Heat = "h1" | "h2" | "h3" | "h4" | "book" | "pen" | "night";

/** The heat of the question at `n` (from 0) of `total`: three blue, three pink, three fire, the last black. A game of
 * other than ten climbs the same way over its length. */
export function heatOf(n: number, total = 10): Heat {
  if (n >= total - 1) return "h4";
  const step = Math.floor((n * 9) / Math.max(total - 1, 1) / 3);
  return step >= 2 ? "h3" : step === 1 ? "h2" : "h1";
}

/** Each heat's stage, app.css's --stage for it (heat.test.ts holds them equal): the browser's own bar over the page
 * (a phone's) takes it while the screen is on the stage. */
export const stageColour: Record<Heat, string> = {
  h1: "#2340e6",
  h2: "#d1177e",
  h3: "#cc3300",
  h4: "#0c0c0f",
  book: "#101634",
  pen: "#3b3946",
  night: "#0b0712",
};

/** The latest screen to go on the stage: one going leaves the stage only if no later one has come on. */
let latest = 0;

/** The browser's bar as the page had it before the stage (lib/prefs.ts, by Day and by Night), given back after it. */
let bars: [HTMLMetaElement, string][] | null = null;

/** Puts the screen being drawn on the stage in `h`, until it goes. */
export function onStage(h: Heat): void {
  const root = document.documentElement;
  const mine = ++latest;
  root.dataset.heat = h;
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  bars ??= metas.map((m) => [m, m.content]);
  for (const m of metas) m.content = stageColour[h];
  onCleanup(() => {
    if (latest !== mine) return;
    delete root.dataset.heat;
    for (const [m, content] of bars ?? []) m.content = content;
    bars = null;
  });
}
