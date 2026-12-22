// The knowledge rose: ten petals round a middle, one a topic, each as long as the share of its questions the player
// knew, over a paler ring that is all of them; the topic's drawing past its end. The petals open one after another as
// it's first seen, and grow or shrink in place as the period changes. A topic with too few answers for a share shows
// them one by one, a dot each. Each petal is a button (its topic from near).

import { calm } from "../lib/prefs.ts";
import { enough, everyone, percent, type Tally } from "../lib/statwords.ts";
import { sticker } from "./picture.ts";

const svgNS = "http://www.w3.org/2000/svg";
const size = 400;
const mid = size / 2;
const inner = 45;
const outer = 152;
const gap = 7;
const corner = 7;
/** Where the petals' numbers stand. */
const numbers = 73;

export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: (Node | string)[]) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

const at = (r: number, a: number): string =>
  `${(mid + r * Math.cos(a)).toFixed(2)} ${(mid + r * Math.sin(a)).toFixed(2)}`;

/** A petal's outline from the middle's edge to `r1`, `half` an angle to each side of `a`: the gap to its neighbours
 * the same all along, and its corners round. */
export function petalPath(r1: number, a: number, half: number): string {
  const edge = (r: number) => half - Math.asin(Math.min(1, gap / 2 / r));
  const c = Math.min(corner, (r1 - inner) / 2);
  const turn = (r: number) => c / r;
  const [o, i] = [edge(r1), edge(inner)];
  return [
    `M${at(inner + c, a - edge(inner + c))}`,
    `L${at(r1 - c, a - edge(r1 - c))}`,
    `Q${at(r1, a - o)} ${at(r1, a - o + turn(r1))}`,
    `A${r1} ${r1} 0 0 1 ${at(r1, a + o - turn(r1))}`,
    `Q${at(r1, a + o)} ${at(r1 - c, a + edge(r1 - c))}`,
    `L${at(inner + c, a + edge(inner + c))}`,
    `Q${at(inner, a + i)} ${at(inner, a + i - turn(inner))}`,
    `A${inner} ${inner} 0 0 0 ${at(inner, a - i + turn(inner))}`,
    `Q${at(inner, a - i)} ${at(inner + c, a - edge(inner + c))}Z`,
  ].join("");
}

/** How far out a share of the ring is. The least known petal still shows. */
const reach = (share: number) => inner + (outer - inner) * Math.max(share, 0.09);
const arc = (pc: number) => inner + ((outer - inner) * pc) / 100;

/** Leave room for both the number and the comparison stroke. If the petal is too short to hold them both,
 * put the number on the empty part of its track instead. */
export function labelRadius(share: number, beside: number | null): number {
  const end = reach(share);
  const wanted = end >= numbers + 14 ? numbers : Math.max(numbers, end + 14);
  if (beside === null || Math.abs(arc(beside) - wanted) >= 19) return wanted;
  const past = arc(beside) + 19;
  return past + 14 <= end ? past : Math.max(end + 14, past);
}

/** Out past its mark, and back: a petal opening. */
const spring = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

export interface Rose {
  el: SVGElement;
  /** Shows some topics' shares, its petals moving from where they are. */
  show(topics: Tally[], whole: { asked: number; right: number }): void;
}

export function rose(name: (id: string) => string, pick: (id: string) => void): Rose {
  const el = svg("svg", {
    class: "rose",
    viewBox: `0 0 ${size} ${size}`,
    role: "group",
    "aria-label": "Роза на знанията",
  });
  const total = svg("text", { class: "rose-total", x: mid, y: mid + 9, "text-anchor": "middle" });
  const under = svg("text", { class: "rose-word", x: mid, y: mid + 26, "text-anchor": "middle" });
  let petals: { id: string; body: SVGElement; label: SVGElement; a: number; now: number; to: number; r: number }[] = [];
  let half = 0;
  let whole = { now: 0, to: 0 };
  let frame = 0;

  function draw(): void {
    for (const p of petals) {
      p.body.setAttribute("d", petalPath(reach(p.now), p.a, half));
      p.label.setAttribute("class", reach(p.now) >= p.r ? "rose-n" : "rose-n out");
    }
    total.textContent = `${Math.round(whole.now)}%`;
  }

  function move(): void {
    cancelAnimationFrame(frame);
    const from = petals.map((p) => p.now);
    const first = whole.now;
    if (calm.peek()) {
      for (const p of petals) p.now = p.to;
      whole.now = whole.to;
      draw();
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.max(0, now - start);
      petals.forEach((p, i) => {
        const k = Math.min(1, Math.max(0, (t - i * 45) / 620));
        p.now = (from[i] ?? 0) + (p.to - (from[i] ?? 0)) * spring(k);
      });
      whole.now = first + (whole.to - first) * (1 - (1 - Math.min(1, t / 900)) ** 3);
      draw();
      if (t < 620 + 45 * petals.length && el.isConnected) frame = requestAnimationFrame(step);
      else {
        for (const p of petals) p.now = p.to;
        whole.now = whole.to;
        draw();
      }
    };
    draw();
    frame = requestAnimationFrame(step);
  }

  return {
    el,
    show(topics, all) {
      const was = new Map(petals.map((p) => [p.id, p.now]));
      // Some topics can still be dots (e.g. a void question). They keep their sectors too.
      half = Math.PI / Math.max(1, topics.length);
      const told = topics.length > 0 && topics.every((t) => t.asked >= enough);
      petals = [];
      const parts = topics.map((t, i) => {
        const a = -Math.PI / 2 + i * 2 * half;
        const pc = percent(t);
        const beside = everyone(t);
        const words = t.asked
          ? `${name(t.id)}: ${t.right} от ${t.asked}${t.asked >= enough ? `, ${pc}%` : ""}${beside === null ? "" : `, средно за всички ${beside}%`}`
          : `${name(t.id)}: още няма въпроси`;
        const g = svg("g", { class: `petal ch-${t.id}`, role: "button", tabindex: 0, "aria-label": words });
        // All of its part of the circle is its to tap, out past its drawing, no gap left between two.
        const [from, to] = [at(outer + 46, a - half), at(outer + 46, a + half)];
        g.append(
          svg("path", { class: "petal-tap", d: `M${mid} ${mid}L${from}A${outer + 46} ${outer + 46} 0 0 1 ${to}Z` }),
        );
        g.append(svg("path", { class: "petal-ring", d: petalPath(outer, a, half) }));
        if (t.asked >= enough) {
          const body = svg("path", { class: t.right ? "petal-body" : "petal-body none" });
          const to = t.right / t.asked;
          const r = labelRadius(to, beside);
          const label = svg(
            "text",
            { x: mid + r * Math.cos(a), y: mid + r * Math.sin(a) + 7, "text-anchor": "middle" },
            String(pc),
          );
          petals.push({ id: t.id, body, label, a, now: was.get(t.id) ?? 0, to, r });
          g.append(body);
          if (beside !== null) {
            const r = arc(beside);
            const w = half - 9 / r;
            const d = `M${at(r, a - w)}A${r} ${r} 0 0 1 ${at(r, a + w)}`;
            g.append(svg("path", { class: "petal-all under", d }), svg("path", { class: "petal-all", d }));
          }
          g.append(label);
        } else {
          for (let n = 0; n < t.asked; n++) {
            const [x, y] = at(inner + 24 + n * 26, a).split(" ") as [string, string];
            g.append(svg("circle", { class: n < t.right ? "petal-dot" : "petal-dot none", cx: x, cy: y, r: 8 }));
          }
        }
        const art = sticker(t.id);
        const [x, y] = [mid + (outer + 19) * Math.cos(a) - 24, mid + (outer + 19) * Math.sin(a) - 24];
        for (const [k, v] of Object.entries({ x, y, width: 48, height: 48 })) art.setAttribute(k, String(v));
        g.append(art);
        g.addEventListener("click", () => pick(t.id));
        g.addEventListener("keydown", (e) => {
          const key = (e as KeyboardEvent).key;
          if (key !== "Enter" && key !== " ") return;
          e.preventDefault();
          pick(t.id);
        });
        return g;
      });
      whole = { now: whole.now, to: percent(all) };
      under.textContent = told ? "верни" : `${all.right} от ${all.asked}`;
      under.setAttribute("y", String(told ? mid + 26 : mid + 5));
      el.replaceChildren(...parts, ...(told ? [total, under] : all.asked ? [under] : []));
      move();
    },
  };
}
