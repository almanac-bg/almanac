// The seal (печат) is a chapter's rank, drawn: a badge of its own, never the logo (the rosette's four petals). Its
// colour and its glyph are the chapter's; its silhouette is the rank, one change a rank, soft (a medal's scallops, a
// ribbon), never a gear's teeth; it reads at 24px, its smallest.
//
//   1 Бележка   an open ring
//   2 Страница  a solid disc
//   3 Тетрадка  six shallow scallops
//   4 Книга     the six scallops, a gold and ink ring inside them
//   5 Том       ten shallow scallops and a ribbon's tail
//   6 Летопис   the ten scallops, a gold rim and two tails
//   7 and up    Летопис with its number on a tab („Летопис · 2“), from 32px
//
// How far the chapter has come towards its next rank isn't on the seal: it's said beside it, over a slim bar of the way
// (ui.ts, standing), on Профил's seals, a chapter's page and card, and the result's line; on an avatar, nothing.
//
// This file only draws (the paths, as strings, on a 48 × 48 grid); ui.ts (seal) puts the chapter's glyph in its
// middle, and app.css colours it (.seal: --tv, the chapter's vivid; the inks from the tokens).

/** The six ranks a chapter's ink reaches, in order. */
export const rankNames = ["Бележка", "Страница", "Тетрадка", "Книга", "Том", "Летопис"];

/** A rank's name: 1–6 by the list, then „Летопис · 2“ and on for each further hundred. */
export function rankName(rank: number): string {
  return rank <= 6 ? (rankNames[rank - 1] ?? "") : `Летопис · ${rank - 5}`;
}

const f = (v: number) => Math.round(v * 100) / 100;

// Raise the medal to clear the ribbon on Том and Летопис.
const center = (rank: number) => (rank >= 5 ? 21 : 23.5);

/** Where the glyph goes on the 48 grid: its corners (a ray, the tip of the quill) stay inside the white centre. */
export const glyphBox = (rank: number) => ({ x: 12.5, y: center(rank) - 11.5, size: 23 });

/** One curve per scallop. Its tips meet in a valley, with the arc halfway to the control point at its crown. */
function scallops(cy: number, n: number, radius: number, depth: number): string {
  const a = Math.PI / n;
  const inner = radius - depth;
  const outer = 2 * radius - inner * Math.cos(a);
  const point = (i: number, r: number) => `${f(24 + r * Math.sin(a * i))} ${f(cy - r * Math.cos(a * i))}`;
  let d = `M${point(-1, inner)}`;
  for (let i = 0; i < 2 * n; i += 2) d += `Q${point(i, outer)} ${point(i + 1, inner)}`;
  return `${d}Z`;
}

/** One painted part of a seal, in app.css's seal inks. */
export interface SealPart {
  d: string;
  fill: "vivid" | "core" | "none" | "shadow" | "shine" | "gold";
  stroke?: "vivid" | "ink" | "outline";
  width?: number;
}

/** The parts of a rank's seal, back to front. The chapter drawing goes in the white centre. */
export function sealParts(rank: number): SealPart[] {
  const cy = center(rank);
  const circle = (r: number) => `M${24 - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  const parts: SealPart[] = [];
  // A pair of forked ribbon ends, with the folds caught under the medal.
  if (rank >= 5) {
    const ribbon = (x: number) => {
      const point = (dx: number, y: number) => `${24 + x * dx} ${y}`;
      parts.push(
        {
          d: `M${point(2, 31)}L${point(13, 29)}L${point(20, 45)}L${point(13, 43)}L${point(9, 47)}Z`,
          fill: "vivid",
          stroke: "outline",
          width: 1.2,
        },
        {
          d: `M${point(2, 31)}L${point(13, 29)}L${point(17, 38)}L${point(9, 47)}Z`,
          fill: "shadow",
        },
      );
    };
    if (rank >= 6) ribbon(-1);
    ribbon(1);
  }
  if (rank === 1) {
    parts.push(
      { d: circle(20), fill: "none", stroke: "vivid", width: 3.5 },
      { d: circle(21.5), fill: "none", stroke: "outline", width: 1 },
    );
  } else {
    const face = rank === 2 ? circle(21) : rank < 5 ? scallops(cy, 6, 22, 3.3) : scallops(cy, 10, 20, 2.1);
    parts.push({ d: face, fill: "vivid", stroke: "outline", width: 1.15 });
    // A broad glint and the opposing shadow, within the valleys of the scallops.
    parts.push(
      { d: `M7 ${cy + 2}a17 17 0 0 1 20 -19l-7 12Z`, fill: "shine" },
      { d: `M41 ${cy - 2}a17 17 0 0 1 -20 19l7 -12Z`, fill: "shadow" },
    );
    if (rank === 4 || rank >= 6) parts.push({ d: circle(16.6), fill: "gold", stroke: "ink", width: 1.5 });
  }
  parts.push({ d: circle(14.5), fill: "core" });
  return parts;
}
