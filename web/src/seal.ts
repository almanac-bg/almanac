// The seal (печат) is a chapter's grade, drawn: wax in the chapter's colour, its lip in beads, and pressed into it
// the grade a teacher writes, 3 to 6 (DECISIONS.md, „The Алманах“). Before a first grade, an empty ring dashed in ink.
// It reads at 24px, its smallest.
//
//   level 1  Среден 3        from 5 facts in ink
//   level 2  Добър 4         from 20
//   level 3  Много добър 5   from 50
//   level 4  Отличен 6       from 150, the highest
//
// How far the chapter has come towards its next grade isn't on the seal: it's said beside it, over a slim bar of the
// way (ui.ts, standing). This file only draws (the paths, as strings, on a 64 × 64 grid); ui.ts (seal) puts the grade
// in its middle, and app.css colours it (.seal: --tv, the chapter's vivid).

/** The four grades' words, level 1 to 4 (play.Ranks). */
export const rankNames = ["Среден", "Добър", "Много добър", "Отличен"];

/** The grade a level is, as a teacher writes it: 3 to 6 (0 for none). */
export const gradeOf = (level: number): number => (level >= 1 && level <= rankNames.length ? level + 2 : 0);

/** A level's grade in words: „Много добър 5“; "" for none. */
export function rankName(level: number): string {
  const g = gradeOf(level);
  return g ? `${rankNames[level - 1]} ${g}` : "";
}

const f = (v: number) => Math.round(v * 100) / 100;

/** The wax: a disc and the 28 beads of its lip, a little uneven, as wax pressed by hand. */
export const wax = (() => {
  let d = "M4 32a28 28 0 1 0 56 0a28 28 0 1 0 -56 0Z";
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * 2 * Math.PI;
    const r = 28.4 + (i % 3 === 0 ? 0.8 : i % 2 ? -0.3 : 0.3);
    const x = 32 + r * Math.sin(a);
    const y = 32 - r * Math.cos(a);
    d += `M${f(x - 2.6)} ${f(y)}a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0Z`;
  }
  return d;
})();

/** Where the grade is pressed in: a disc a little darker than the wax. */
export const press = "M11 32a21 21 0 1 0 42 0a21 21 0 1 0 -42 0Z";

/** Before a grade: the ring a seal will fill. */
export const empty = "M6 32a26 26 0 1 0 52 0a26 26 0 1 0 -52 0Z";
