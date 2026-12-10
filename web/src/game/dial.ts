// The issue's dial (web/DESIGN.md, „The dial“): its ten questions as ten segments of a ring, in the order they're
// asked, clockwise from the top. Before they're played each is its heat (three blue, three pink, three fire, the tenth
// black: the climb the run will make) with its chapter's glyph on it; one answered keeps its heat with a ✓ if right
// (the tenth turns white), and turns to pencil, hatched, with a ✕ if not; близо is not right, pencil with „≈“; one
// that counts for nobody (found wrong in its day) is pencil, faint, with no sign. Whatever the middle holds is the
// dial's to frame: „Играй“ on Днес's cover. It's drawn in the stage's tokens (app.css, „The stage“): a page with a dial
// is on the stage. A shared question has a dial of its own (knowDial): how many know it.

import { type Child, h } from "../lib/dom.ts";
import { heatOf } from "../lib/heat.ts";
import { chapterName, glyph, tileOf, tileWords } from "../ui.ts";
import type { Mark } from "./types.ts";

const ns = "http://www.w3.org/2000/svg";

/** A segment of the ring, as a path in the dial's 220 × 220: from its outer edge (100 from the middle) to its inner
 * (66), a little gap on either side. */
function segment(i: number, of: number): string {
  const gap = 0.035;
  const a0 = (i / of) * 2 * Math.PI + gap;
  const a1 = ((i + 1) / of) * 2 * Math.PI - gap;
  const at = (r: number, a: number) => `${(110 + r * Math.sin(a)).toFixed(2)} ${(110 - r * Math.cos(a)).toFixed(2)}`;
  return `M${at(100, a0)} A100 100 0 0 1 ${at(100, a1)} L${at(66, a1)} A66 66 0 0 0 ${at(66, a0)} Z`;
}

/** Each dial's own hatch (an id is the page's: two dials on a page each name theirs). */
let hatches = 0;

/** The ring itself, and the pencil's hatch in it as the mockup draws it (a light grey, darker strokes leaning 35°):
 * the hatch's address, for a segment's fill. */
function ring(): [SVGSVGElement, string] {
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 220 220");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "dial-ring");
  const id = `pen${++hatches}`;
  const defs = document.createElementNS(ns, "defs");
  const pattern = document.createElementNS(ns, "pattern");
  const attrs = { id, width: "6", height: "6", patternUnits: "userSpaceOnUse", patternTransform: "rotate(35)" };
  for (const [k, v] of Object.entries(attrs)) pattern.setAttribute(k, v);
  for (const [w, cls] of [
    ["6", "pen-paper"],
    ["2", "pen-stroke"],
  ]) {
    const r = document.createElementNS(ns, "rect");
    r.setAttribute("width", w ?? "6");
    r.setAttribute("height", "6");
    r.setAttribute("class", cls ?? "");
    pattern.append(r);
  }
  defs.append(pattern);
  svg.append(defs);
  return [svg, `url(#${id})`];
}

/** The dial of an issue's `chapters` (in the order asked), with the `marks` of those answered so far, `middle` in it;
 * `open`, each answered one a button to its question gone over (a result's), saying how it went („3. История:
 * вярно“). */
export function dial(
  chapters: string[],
  marks: (Mark | undefined)[],
  middle: Child,
  cls = "",
  open?: (n: number) => void,
): HTMLElement {
  const of = Math.max(chapters.length, 1);
  const [svg, pen] = ring();
  const at: HTMLElement[] = [];
  chapters.forEach((id, i) => {
    const m = marks[i];
    const state = !m ? "" : m.void ? "void" : m.right ? "right" : m.close ? "missed close" : "missed";
    const heat = heatOf(i, of);
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", segment(i, of));
    path.setAttribute("class", state ? `seg ${heat} ${state}` : `seg ${heat}`);
    if (m && !m.right) path.style.setProperty("fill", pen);
    svg.append(path);
    // Its mark, in the middle of the segment: the chapter's glyph before it's played, then ✓ or ✕ („≈“ близо).
    const a = ((i + 0.5) / of) * 2 * Math.PI;
    const place = (v: number) => `${(50 + (83 / 220) * 100 * v).toFixed(2)}%`;
    const where = { left: place(Math.sin(a)), top: place(-Math.cos(a)) };
    const sign = !m
      ? glyph(id, 30, "dial-glyph")
      : state === "void"
        ? null
        : h("span", { class: `dial-sign ${state}` });
    at.push(
      open && m
        ? h(
            "button",
            {
              class: `dial-at dial-tap ${heat}`,
              type: "button",
              style: where,
              "aria-label": `${i + 1}. ${chapterName(id)}: ${tileWords[tileOf(m)]}`,
              onclick: () => open(i),
            },
            sign,
          )
        : h("span", { class: `dial-at ${heat}`, style: where }, sign),
    );
  });
  return h("div", { class: cls ? `dial ${cls}` : "dial" }, svg, at, h("div", { class: "dial-mid" }, middle));
}

/** A shared question's dial (the v7 mockup's share card; internal/card draws the same): ten segments from the top, as
 * many in the chapter's colour as people in ten know it (`known`, of a hundred), the rest in pencil, the chapter's
 * glyph on paper in its middle. How many know the question, never how the sharer did. */
export function knowDial(known: number, chapter: string): HTMLElement {
  const [svg, pen] = ring();
  const filled = Math.round(known / 10);
  for (let i = 0; i < 10; i++) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", segment(i, 10));
    path.setAttribute("class", i < filled ? "seg known" : "seg");
    if (i >= filled) path.style.setProperty("fill", pen);
    svg.append(path);
  }
  return h(
    "div",
    { class: `dial know-dial ch-${chapter}` },
    svg,
    h("div", { class: "dial-mid" }, glyph(chapter, 48, "know-glyph")),
  );
}
