// Pictures: the game's illustrations — the avatars and the chapters — drawn by hand as paths on a
// 64 × 64 grid, in one style, so that they belong together.
//
// Flat shapes, lit from the top left. Each chapter uses a ramp of its own colour, each portrait its animal's
// coat, with the night ink and white in both. The inks are classes coloured in app.css (.pic):
//
//   k0 night ink · k1 deep · k2 shade · k3 midtone · k4 light · k5 pale · kw white
//   ks a shadow over what's below · kh a light over it
//   l0–l5 the same inks as strokes (round ends, no fill): only for what is a line in life (a whisker, an antler)
//   ka kb an avatar's own accents (an iris, a beak) · #rrggbb a chapter illustration's fixed accent

import { facet, petal, petals } from "./mark.ts";

type Layer = [ink: string, d: string, attrs?: string];

const n = (v: number) => Math.round(v * 100) / 100;
/** A circle as a path. */
const C = (x: number, y: number, r: number) =>
  `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
/** An ellipse as a path. */
const E = (x: number, y: number, rx: number, ry: number) =>
  `M${n(x - rx)} ${n(y)}a${rx} ${ry} 0 1 0 ${n(2 * rx)} 0a${rx} ${ry} 0 1 0 ${n(-2 * rx)} 0Z`;
/** Both sides of a symmetric part: `f` draws one, with x(dx) measured from the middle; it's drawn again mirrored. */
const both = (f: (x: (dx: number) => number) => string) => f((dx) => n(32 + dx)) + f((dx) => n(32 - dx));
const at = (cx: number, cy: number, r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${n(cx + r * Math.cos(a))} ${n(cy + r * Math.sin(a))}`;
};
/** A four-pointed sparkle. */
const sparkle = (cx: number, cy: number, R: number) => {
  const k = R * 0.16;
  return `M${cx} ${n(cy - R)}Q${n(cx + k)} ${n(cy - k)} ${n(cx + R)} ${cy}Q${n(cx + k)} ${n(cy + k)} ${cx} ${n(cy + R)}Q${n(cx - k)} ${n(cy + k)} ${n(cx - R)} ${cy}Q${n(cx - k)} ${n(cy - k)} ${cx} ${n(cy - R)}Z`;
};

// ---- Avatars (play.Shapes). The portraits fill the tile. Keep the markings that identify a face at 20px.
// Add the class "fine" only to details that can drop out of the picture at 40px and below.

/** Mirror a shape about the centre of the tile. Draw the highlights separately so both eyes catch the same light. */
const pair = (ink: string, d: string): Layer[] => [
  [ink, d],
  [ink, d, 'transform="translate(64) scale(-1 1)"'],
];
const stroke = (ink: string, w: number, d: string): Layer => [ink, d, `stroke-width="${w}"`];

const gaze = (y: number, r: number, ...xs: number[]): Layer[] => [
  ["k0", xs.map((x) => E(x, y, r, n(r * 1.1))).join("")],
  ["kw", xs.map((x) => C(x - 0.31 * r, y - 0.38 * r, r * 0.37)).join("")],
];

const stars = (x: number, y: number): Layer => [
  "kw fine",
  sparkle(x, y, 3.8) + sparkle(64 - x, y + 12, 2.4) + C(x + 6, y - 5, 1.1),
];
const whiskers = (y: number): Layer =>
  stroke(
    "l5 fine",
    1.2,
    both((x) => `M${x(12)} ${y}L${x(28)} ${y - 3}M${x(12)} ${y + 3}L${x(27)} ${y + 6}`),
  );
const tufts: Layer = [
  "ks fine",
  "M0 64V35Q7 38 7 53Q8 40 17 38Q18 52 11 64ZM64 64V31Q54 37 56 50Q53 41 48 41Q46 54 53 64Z",
];
const ripples: Layer = ["kh fine", "M0 39L22 40L0 42ZM64 45L40 46L64 48ZM0 56L26 57L0 59ZM64 54L50 55L64 56Z"];

/** The hoopoe's fan. Turn each black-tipped feather about the same point. */
const crest = [-65, -47, -29, -11, 7, 25, 43].flatMap((a, i): Layer[] => {
  const turn = `transform="rotate(${a} 29 30)"`;
  return [
    ["k1", "M25 14L24 8C24 1 34 1 34 8L33 14Z", turn],
    [i % 2 ? "k3" : "k4", "M29 33L24 10L34 10Z", turn],
  ];
});

const avatars: Record<string, Layer[]> = {
  // Fox: a lifted muzzle, with the far ear behind the brow.
  fox: [
    ["kh fine", `${C(42, 14, 10)}M0 31L8 19L26 64H0ZM64 14L44 64H64Z`],
    ["ks fine", "M0 48L8 39L17 64H0ZM64 31L44 64H64Z"],
    ["k1", "M18 37L10 64H58Q57 50 42 39Z"],
    ["k3", "M26 41Q11 46 7 62L14 58L11 64H44Z"],
    ["k5", "M23 45Q23 56 34 64H51L48 60L53 61Q52 53 43 43Z"],
    ["ks", "M19 44Q35 55 49 52L40 41Z"],
    ["k1", "M33 21Q42 8 52 5Q55 15 50 28Z"],
    ["k0", "M39 21Q46 12 51 9L48 27Z"],
    ["k3", "M10 33L13 27Q8 16 8 5Q18 6 27 16Q41 13 48 24L54 34L57 36L40 45L14 38Z"],
    ["k1", "M8 5Q14 5 20 10L9 16Z"],
    ["k0", "M11 10Q19 13 24 22L17 28Q12 21 11 10Z"],
    ["k4", "M14 16L21 23L17 26Z M23 19Q35 11 46 21Q34 17 26 24L27 20Z"],
    ["k2", "M10 32Q24 24 36 40L20 39Z M48 26Q50 33 55 35L46 42Q51 35 48 26Z"],
    ["k5", "M4 35Q19 27 36 37Q43 42 57 35C51 52 33 58 7 42L15 41Z"],
    ["ka fine", "M7 42Q18 46 24 43Q45 57 57 35C51 52 33 58 7 42Z"],
    ["k5", "M22 27Q25 22 32 25Q30 27 22 27ZM43 24Q47 21 49 27Z"],
    ...gaze(31.5, 3.2, 29, 46),
    ["k0", "M50 36Q47 33 58 34Q61 35 57 39Q54 42 50 36Z"],
    stroke("l0", 1.65, "M36 42Q45 48 54 39"),
    ["kh fine", E(53.5, 35.6, 2, 0.8)],
  ],
  // The bee fits between the bear’s ear and the tuft on its brow.
  bear: [
    ["kh fine", C(22, 18, 17)],
    ["k1", "M1 64Q6 45 30 41Q55 38 65 64Z"],
    ["k3", "M37 53Q57 48 61 64H34Z"],
    ["k4", "M13 52L26 52L42 52Q24 69 13 52Z"],
    ["k2", C(14, 22, 9) + C(50, 20, 10)],
    ["k1", C(14, 22, 5.5) + C(50, 20, 6)],
    ["k2", "M7 37Q8 15 29 14L27 11L35 14L40 13L39 16Q53 18 56 32L60 36L57 37Q60 54 31 56Q2 56 7 37Z"],
    ["k3", "M7 37Q9 15 29 14L27 11L35 14L40 13L39 16Q52 17 51 33Q50 49 29 49Q8 49 7 37Z"],
    ["k4", "M11 26Q15 16 29 16L25 20L28 20Q18 21 11 28ZM44 15Q52 6 58 18Q53 12 44 15Z"],
    ["k5", `${E(25, 41, 15, 12)}M13 27Q14 22 20 25Q18 27 13 27ZM32 24Q38 21 40 27Q33 27 32 24Z`],
    ...gaze(31.5, 3.1, 15.5, 36),
    ["k0", "M17 36Q19 32 28 34Q33 36 25 41Q19 43 17 36ZM17 44Q25 46 33 40C32 51 21 54 17 44Z"],
    ["ka", "M21 48Q25 44 30 46Q26 52 21 48Z"],
    ["kw fine", E(16, 7, 2, 2.4) + E(20, 6, 2, 2.7)],
    ["k0 fine", E(18, 10, 4.4, 2.7)],
    ["k4 fine", "M17 7.3H19V12.7H17Z"],
    ["kh fine", C(12, 9, 0.9) + C(9, 8, 0.75) + C(6.5, 9, 0.6) + E(22, 35.5, 2.6, 0.9)],
  ],
  // Cat: a ginger tabby, with a sideways glance.
  cat: [
    stars(28, 8.5),
    ["k2", "M7 64Q11 43 32 44Q56 42 60 64Z"],
    ["k5", "M24 49Q19 55 19 64H46Q47 54 39 48Z"],
    ["k3", "M7 33L6 10Q6 5 10 7L25 16Q33 14 40 16L54 5Q57 3 57 8L56 32Q63 52 32 53Q2 51 7 33Z"],
    ["k4", "M8 32Q11 16 32 15Q46 15 51 29L27 44L9 38Z"],
    ...pair("k1", "M10 12L21 20Q15 22 11 28Z"),
    ...pair("kb", "M12 17L18 21L12 25Z"),
    ["k2", "M26 16L32 27L36 15Q32 14 26 16ZM19 18L25 25L23 16ZM40 16L39 24L45 18Z"],
    ...pair("k2", "M7 33L15 37L7 38ZM8 41L16 41L10 45Z"),
    ["k5", "M32 34Q35 41 43 40Q54 39 48 46Q42 53 32 53Q16 53 14 44Q13 40 20 40Q29 40 32 34Z"],
    ...pair("k0", "M9 27Q25 25 29 31Q29 41 20 39Q14 38 13 32Z"),
    ...pair("ka", "M15 30Q21 28 27 32Q27 39 20 38Q15 37 15 30Z"),
    ["k0", E(19, 33, 2.4, 4.3) + E(41, 33, 2.4, 4.3)],
    ["kw", C(18.5, 31.5, 1.25) + C(40.4, 31.8, 1.25)],
    ["ks", "M16 47.5Q32 54 47 47.5Q42 53 32 53Q21 53 16 47.5Z"],
    ["k1", "M28 39Q32 37 36 39L32 43Z"],
    stroke("l1", 1.5, "M25 44Q29 47 32 42Q35 47 40 43"),
    whiskers(42),
  ],
  // Hare: one ear listening, one at rest.
  hare: [
    ["kh fine", C(12, 21, 11)],
    tufts,
    ["k2", "M12 64Q14 44 31 44Q51 44 55 64Z"],
    ["k5", "M18 64Q21 51 30 49Q41 52 42 64Z"],
    ["k3", "M18 32C10 13 14 2 19 3Q28 4 28 29ZM32 29Q37 2 52 10Q64 18 58 26Q50 29 46 17L42 34Z"],
    ["k1", "M14 14Q14 2 19 3Q23 3 26 13L19 9ZM49 23Q55 24 59 19Q61 30 51 26Z"],
    ["ka", "M20 30Q15 12 19 10Q23 9 25 30ZM35 29Q40 14 49 12Q43 17 41 30Z"],
    ["k3", "M29 22Q46 21 49 37L54 43L50 42Q53 55 30 56Q4 54 11 40Q13 23 29 22Z"],
    ["k4", "M12 36Q16 20 32 22L37 19L35 24L39 26Q24 23 12 36Z"],
    ["ks", "M10 44Q28 57 50 43Q52 57 30 57Q9 55 10 44Z"],
    ["k5", "M28 29C30 46 41 39 48 44L43 45L48 47Q47 55 30 55Q13 55 10 45Q27 40 28 29Z"],
    ["k1", "M22.5 48Q28 49 33.5 48Q28 55 22.5 48Z"],
    ["kw", "M25 48H30V53H25Z"],
    ...gaze(36, 3.55, 19, 38),
    ["ka", "M24 43Q28 41 32 43Q28 49 24 43Z"],
    stroke("l1", 1.4, "M22 47Q25 49 28 46Q31 49 34 47"),
    ["ks fine", "M27 48H28V53H27Z"],
    whiskers(44),
  ],
  // Hedgehog: the pale heart framed by two rows of quills.
  hedgehog: [
    ["kh fine", C(35, 21, 19)],
    [
      "k1",
      "M0 64L6 55L0 56L5 46L0 44L6 36L1 32L9 27L5 20L14 19L13 11L23 14L27 5L34 11L43 5L45 14L55 11L53 21L63 21L58 29L64 32L59 41L64 44L60 51L65 63V64Z",
    ],
    [
      "k2",
      "M6 57L11 45L5 46L13 35L8 32L18 29L15 21L25 24L28 14L34 22L43 15L42 25L54 23L51 34L59 36L52 43L58 49L51 60Z",
    ],
    [
      "k3 fine",
      "M9 35L16 32L14 38ZM19 19L17 14L23 18ZM31 24L28 17L34 23ZM47 21L50 15L50 20ZM54 30L61 25L57 31ZM13 51L8 53L11 47Z",
    ],
    ["k3", "M11 64Q15 46 32 46Q49 46 54 64Z"],
    ["k5", "M20 64Q23 54 32 53Q41 55 44 64Z"],
    ...pair("k3", "M16 42Q5 29 13 27Q20 25 22 36Z"),
    ["k4", "M12 44C12 28 25 20 32 33C39 20 52 28 52 44Q50 53 32 59Q14 53 12 44Z"],
    ["k5", "M12 44C10 32 24 23 32 37C40 23 54 32 52 44C50 53 40 52 32 57C24 52 14 53 12 44Z"],
    ...gaze(40, 3.4, 22, 42),
    ...pair("ka", E(18, 46, 3.8, 2.1)),
    ["k1", "M27 50Q32 47 37 50Q37 55 32 55Q27 55 27 50Z"],
    ["kh fine", E(31, 50.5, 2, 0.8)],
    ["k3 fine", C(24, 46, 1) + C(40, 46, 1) + C(27, 44, 0.8) + C(37, 44, 0.8)],
  ],
  // Dog: one ear flying out, the piebald patch on the other side.
  dog: [
    ["kh fine", "M-2 17Q2 12 7 13Q11 2 22 10Q28 10 28 17ZM39 22Q45 13 51 16Q57 5 66 13V22Z"],
    ["k1", "M6 64Q7 44 34 43L55 64Z"],
    ["k5", "M20 64L22 45L42 42Q52 51 54 64Z"],
    ["ks", E(31, 49, 17, 7)],
    ["k3", "M9 41Q9 15 31 14Q54 11 54 36Q54 50 35 54Q12 56 9 41Z"],
    ["k4", "M12 31Q15 11 38 14L44 11L41 17L46 18Q38 23 12 31Z"],
    ["k5", "M26 15L33 14Q32 31 47 34Q53 35 54 40Q55 51 36 54Q15 56 14 44C13 37 24 34 27 31Q30 28 26 15Z"],
    [
      "k1",
      "M48 18Q55 15 63 26C65 32 58 42 53 40Q50 39 50 33Q51 24 46 21Z M18 17C13 16 1 25 2 32Q8 50 14 46Q18 44 16 37Q14 29 20 21Z",
    ],
    ["k2", "M3 32Q5 20 18 18Q8 24 8 38ZM49 19Q57 17 63 27Q58 22 51 23Z"],
    ["k2", E(42, 27, 8.5, 10)],
    ["k4", E(41, 21, 3, 1.8)],
    ...gaze(29, 3.8, 23, 42),
    ["k0", "M27 38Q24 32 37 33Q44 34 35 40Q33 42 27 38ZM24 41Q36 46 46 38C44 50 42 53 35 53Q28 52 24 41Z"],
    ["ka", "M31 48C31 45 41 43 42 47Q45 56 39 57Q32 58 31 48Z"],
    ["ks fine", "M36 45.6L38 53L38 45.3Z"],
    ["kh fine", E(32, 35, 3, 1)],
    ["k3 fine", C(22, 39, 1) + C(18, 41, 1) + C(21.5, 43, 0.9)],
  ],
  deer: [
    ["kh fine", C(32, 27, 22)],
    tufts,
    ["k2", "M12 64Q23 50 21 41H43Q41 52 54 64Z"],
    ["k5", "M22 44L26 61L29 59L32 64L39 49Z"],
    stroke(
      "l1",
      3,
      both((x) => `M${x(6)} 26Q${x(17)} 14 ${x(13)} 5M${x(13)} 16Q${x(18)} 16 ${x(21)} 9M${x(13)} 11L${x(8)} 7`),
    ),
    ...pair("k3", "M24 28Q15 19 2 21Q4 35 20 34Z"),
    ...pair("k1", "M18 29Q14 24 6 24Q11 32 19 32Z"),
    ["k2", "M14 34C14 17 50 17 50 34Q47 47 32 53Q17 47 14 34Z"],
    ["k3", "M14 34C14 15 50 15 50 34Q45 40 32 48Q19 40 14 34Z"],
    ...pair("k5", "M14 30Q25 26 28 45L21 43Q16 39 14 30Z"),
    ["k5", E(32, 47, 10, 8) + C(32, 25, 2) + C(26, 27, 1.3) + C(38, 27, 1.3)],
    ...pair("k0", "M15 32L22 33L24 37Q19 37 15 32Z"),
    ...gaze(36, 3.3, 22, 42),
    ["k0", "M26 45C26 42 38 41 38 45Q37 49 32 50Q27 49 26 45Z"],
    ["k4 fine", C(20, 59, 1.5) + C(16, 63, 1) + C(44, 59, 1.5) + C(48, 63, 1)],
    ["ks", "M24 52Q32 57 40 52Q32 63 24 52Z"],
    ["kh fine", E(31, 44.5, 2.4, 1)],
  ],
  // Stork: the long red bill over the water.
  stork: [
    ["kb", C(44, 19, 12)],
    ["kh fine", "M0 14L47 15L0 16ZM64 20L47 21L64 23Z"],
    ["ks fine", "M0 27Q21 39 64 30V64H0Z"],
    ripples,
    ["k4", "M4 64Q6 54 15 48Q23 43 19 29L34 28Q28 35 39 45Q46 53 46 64Z"],
    ["k5", "M7 64Q9 56 22 47Q28 42 21 29L34 28Q30 34 39 43L46 48L42 48Q51 56 51 64Z"],
    ["k4", "M18 25L37 22Q32 32 34 37L24 40Z"],
    ["ka", "M31 19L63 28L35 29Z"],
    ["k1", "M33 24L63 28L33 27Z"],
    ["k5", "M11 28C11 9 33 4 38 22Q39 31 30 33L13 37L17 32L9 33Z"],
    ["k1", "M18 26Q25 17 33 20L38 24Q34 22 30 26Q25 24 18 26Z"],
    ...gaze(22.5, 3.7, 28),
    ["k1", "M0 64Q1 45 21 49Q30 50 35 64Z"],
    ["k3 fine", "M6 57L14 56L10 61Z"],
    ["k2", "M3 57Q14 45 24 54Q19 52 11 57L17 57L7 63Z"],
  ],
  frog: [
    ["kh fine", C(32, 30, 23)],
    tufts,
    ["k1", E(32, 62, 24, 17)],
    ["k5", E(32, 62, 16, 14)],
    ...pair("k2", C(18, 25, 12)),
    ["k2", "M4 40Q4 22 32 22Q60 22 60 40Q60 53 32 53Q4 53 4 40Z"],
    ["k3", "M4 40Q4 23 32 23Q60 23 60 40Q54 49 32 49Q9 49 4 40Z"],
    ...pair("k3", C(18, 24, 11.3)),
    ["k4", "M8 24Q12 8 27 19Q14 14 8 24ZM25 31Q33 25 40 31Z"],
    ...pair("k5", C(18, 24, 8.2)),
    ...pair("ka", C(19, 24.8, 6.6)),
    ...gaze(25, 5, 19.5, 44.5),
    ["k5", "M5 42Q9 37 18 40Q32 46 46 40Q55 37 59 42Q55 55 32 55Q9 55 5 42Z"],
    ...pair("kb", E(11, 37, 4.2, 2.5)),
    ["k1", `M14 39Q32 46 50 39Q32 60 14 39Z${C(29, 35, 1)}${C(35, 35, 1)}`],
    ["kb", "M23 46Q32 43 41 46Q32 52 23 46Z"],
    ["k2", "M0 57L34 61L64 55V64H0Z"],
    ["k3", E(15, 59, 9, 3) + E(49, 59, 9, 3)],
    stroke("l1 fine", 1.3, "M11 62L13 59M17 62L17 59M53 62L51 59M47 62L47 59"),
  ],
  mouse: [
    ["kh fine", C(28, 27, 23)],
    ["k2", "M5 64Q9 42 27 43Q47 43 50 64Z"],
    ["k5", "M23 64Q25 51 35 50Q47 50 50 64Z"],
    ["k2", C(47, 20, 13) + C(16, 21, 14)],
    ["k3", C(16, 20, 13)],
    ["ka", C(16, 20, 9) + C(47, 20, 9)],
    ["ks fine", "M8 23Q12 10 23 17Q12 4 8 23ZM44 13Q53 12 55 22Q57 9 44 13Z"],
    ["k3", "M12 38Q15 16 31 18Q46 18 51 38L56 42Q45 57 29 54Q8 53 12 38Z"],
    ["k4", "M15 35Q19 17 30 18L35 14L34 18L40 21Q27 20 15 35Z"],
    ["k5", "M13 44Q22 48 34 39Q38 36 45 39L55 42Q48 54 34 55Q17 55 13 44Z"],
    ["ka", E(22, 42, 4, 2)],
    ...gaze(35, 3.8, 27, 45),
    stroke("l1", 1.5, "M34 48Q40 52 47 44"),
    stroke("l5 fine", 1.2, "M4 41L16 42.4M6 51L18 49M48 44L61 39M48 46L60 50"),
    ["kb", E(51, 41.5, 4.7, 3.7)],
    ["kh fine", E(50, 40.5, 2, 0.8)],
  ],
  // Squirrel: the tail curls back towards the ear, the nut tucked in both paws.
  squirrel: [
    ["k2", "M29 64Q44 54 39 30C30 4 55 0 62 12Q65 20 57 26Q71 42 54 64Z"],
    ["k2", "M36 25H45V50H36Z"],
    ["k3", "M40 64Q52 53 46 34C41 20 42 10 59 12Q51 15 55 27L58 23Q56 30 63 39L59 37Q64 53 49 64Z"],
    ["k4", "M47 24Q46 10 59 12Q50 14 53 29L55 27Q61 40 56 48Q56 39 49 31L49 35Z"],
    ["k2", "M10 26Q6 16 12 7L13 12L16 9L21 23ZM11 64Q15 41 32 41Q46 42 48 64Z"],
    ["k3", "M24 24L33 4L34 10L37 7L38 27Q47 53 22 51Q2 51 5 38Q10 19 24 24Z"],
    ["k1", "M28 22L34 13L35 25ZM11 23L13 15L17 22Z"],
    ["k4", "M9 29Q15 17 28 23L24 25L27 27Q18 25 9 29Z"],
    ["k5", "M5 37Q15 43 24 39Q36 34 40 38Q40 50 23 50Q3 50 5 37ZM14 64L20 47Q31 46 34 64Z"],
    ...gaze(33, 3.4, 12, 28),
    ["k0", "M4 38Q6 35 12 38Q9 45 4 38Z"],
    stroke("l1", 1.6, "M11 43Q16 49 22 43"),
    ["kb", E(21, 59, 9, 10)],
    ["ka", "M10 57Q10 51 18 51L17 49L20 48L21 51Q31 50 32 57Q22 60 10 57Z"],
    ["kh fine", "M13 55Q17 51 23 53Z"],
    ["k3", E(11, 60, 5, 4) + E(34, 60, 7, 5)],
  ],
  sheep: [
    stars(9.5, 9.5),
    ["k5", C(15, 63, 12) + C(29, 60, 12) + C(47, 63, 13)],
    ["k4", E(32, 35, 25, 24)],
    ["k5", C(16, 35, 11) + C(49, 36, 11) + E(32, 43, 23, 15)],
    ...pair("k1", "M18 29Q8 24 1 35Q10 42 20 35Z"),
    ...pair("k4", "M15 33Q10 30 5 35L15 35Z"),
    ["k1", "M13 29Q32 17 51 29Q49 56 32 56Q15 56 13 29Z"],
    ["k2", "M15 31L46 32Q45 51 31 53Q18 53 15 31Z"],
    ["k4", C(17, 26, 10) + C(33, 26, 10) + C(46, 27, 9)],
    ["k5", C(17, 23, 10) + C(28, 16, 10) + C(41, 17, 10) + C(47, 24, 10) + C(30, 23, 11)],
    ["k4", "M23 20C21 9 38 9 35 20Q32 26 27 20Q34 22 32 17Q28 11 23 20Z"],
    stroke("l5", 2.3, "M19 39Q23 34 27 39M37 39Q41 34 45 39"),
    ["k3", E(21, 43, 2.8, 1.6) + E(43, 43, 2.8, 1.6)],
    ["k4", "M28 44Q32 42 36 44L32 47Z"],
    stroke("l0", 1.6, "M27 48Q32 54 37 48"),
  ],
  // Turtle: the dome of the shell behind the raised chin.
  turtle: [
    ["kh fine", C(18, 19, 12)],
    ripples,
    ["ka", "M0 64V41Q17 20 38 39L39 64Z"],
    ["kb", "M2 42L11 38L17 43L13 54L1 55ZM18 33L27 35L30 44L20 42L14 37ZM1 58L14 57L19 64H0ZM17 55L21 45L33 48V64H23Z"],
    ["k2", "M6 64Q8 53 24 52L22 32L47 36Q40 52 59 64Z"],
    ["k5", "M30 43L44 41Q44 54 54 64H35Z"],
    ["ks fine", "M31 49L45 51L46 53ZM33 55L47 57L49 60Z"],
    ["k3", "M19 30Q19 8 43 12Q54 12 56 26Q68 39 48 46Q21 54 19 30Z"],
    ["k4", "M19 30Q19 8 43 12Q58 16 56 28Q51 16 41 22Q22 17 19 30Z"],
    ["k5", "M23 37Q30 34 40 36Q47 38 60 32Q61 45 45 48Q26 51 23 37Z"],
    ["k2", C(24, 30, 2) + C(27, 34, 1.3) + C(44, 17, 1.8) + C(37, 16, 1.3)],
    ...gaze(28, 3.8, 34, 51),
    stroke("l1", 1.9, "M36 37Q45 44 56 37"),
    ["k1", C(43, 33, 1) + C(47, 33, 1)],
  ],
  badger: [
    ["kh fine", C(33, 24, 21)],
    tufts,
    ["k1", "M0 64Q7 44 31 45Q57 44 64 64Z"],
    ["k2", "M32 64L43 50Q56 52 61 64Z"],
    ...pair("k5", C(13, 20, 8.5)),
    ...pair("k1", C(13, 21, 6.6)),
    ["k4", "M6 37Q5 13 32 13Q56 13 58 37L61 43L55 42Q46 56 32 58Q18 56 9 42L3 43Z"],
    ["k5", "M6 37Q6 13 32 13Q49 12 55 27L58 37L50 34Q48 53 32 56Q12 53 11 35Z"],
    ...pair("k1", "M11 24Q14 19 20 15Q29 20 28 48L19 43Q9 35 11 24Z"),
    ...pair("k2", "M14 24L24 27L26 39Q13 35 14 24Z"),
    ...pair("ka", C(20, 31, 4.7)),
    ...gaze(31, 3.5, 20, 44),
    ...pair("k1", "M13 24L27 29L26 24Z"),
    ["k3 fine", "M28 15Q32 13 36 15L32 20Z"],
    ["k0", "M24 47C24 43 40 43 40 47Q39 53 32 54Q25 53 24 47Z"],
    ["kh fine", E(30, 46.6, 3.3, 1.1)],
  ],
  // Lynx: long black ear pencils, pale whisker pads and flared cheek ruffs.
  lynx: [
    ["kh fine", C(32, 27, 22)],
    ["k1", "M6 64Q10 42 32 42Q54 42 58 64Z"],
    ["k5", "M17 47L26 64L28 60L32 66L38 58L41 62L46 48Z"],
    ...pair("k0", "M19 26Q9 21 9 4L15 12L15 7L23 24Z"),
    ...pair("k3", "M12 14Q20 11 29 22L17 36Z"),
    ...pair("k1", "M15 17L24 22L17 26Z"),
    ["k3", "M32 17Q52 16 55 34L61 44L56 43L56 54L45 51L32 55L17 50L8 54L9 43L3 44L10 34Q13 17 32 17Z"],
    ["k4", "M10 34Q13 17 32 17Q53 16 55 34L48 31L32 46L15 31Z"],
    ...pair("k1", "M9 35L18 40L11 39L19 45L8 42ZM19 25L25 28L22 22ZM26 20L30 25L30 19Z"),
    ...pair("k5", "M6 39L18 42L14 36L28 39L30 47L23 56L20 52L10 58L13 50Z"),
    ["k2", "M22 51L32 60L41 51Z"],
    ["k5", E(32, 46, 12, 9)],
    ...pair("k0", "M12 28Q21 26 29 33C30 43 13 42 12 28Z"),
    ...pair("ka", "M15 31Q25 31 27 34C25 40 17 39 15 31Z"),
    ...gaze(34, 2.7, 22, 42),
    ["kb", "M27 42Q32 40 37 42L32 47Z"],
    stroke("l1", 1.5, "M26 48Q30 50 32 46Q34 50 38 48"),
    ["k1 fine", C(23, 44, 1) + C(41, 44, 1) + C(26, 46, 0.8) + C(38, 46, 0.8)],
    stroke("l1 fine", 0.95, "M8 43L20 45M11 50L21 48M56 43L44 45M53 50L43 48"),
  ],
  // Eagle owl: a fan of pale feathers leading to each eye.
  owl: [
    ["k5", "M25 4A9 9 0 1 0 38 13Q25 18 25 4Z"],
    stars(44, 10),
    ["kw fine", C(10, 8, 1.1) + C(37, 6, 0.8)],
    ["k1", "M7 64Q6 35 32 35Q58 35 57 64Z"],
    ["k3", "M16 64L20 41H44L48 64Z"],
    ["k5 fine", "M20 53L25 56L30 53L25 60ZM34 53L39 56L44 53L39 60ZM27 60L32 62L37 60L32 66Z"],
    ["k2", "M9 29L5 10L21 18Q32 14 43 18L59 10L55 29Q62 53 32 53Q2 53 9 29Z"],
    ...pair("k3", "M32 29Q19 11 8 25Q-2 42 17 49L16 53L32 48Z"),
    ...pair("k5", "M32 31Q20 14 9 29Q4 44 24 48L32 43Z"),
    ...pair("k1", C(20, 34, 11)),
    ...pair("ka", C(20, 34, 9)),
    ...gaze(34, 5.9, 21, 43),
    ...pair("k4", "M32 30Q24 22 15 22L5 10L15 15L13 11L25 20Z"),
    ["k3 fine", "M27 18L32 20L37 18L32 24Z"],
    ["k0", "M27 42L32 39L37 42L32 50Z"],
    ["k4", "M28 42L32 40V48Z"],
  ],
  // Otter: nose up, two small paws breaking the surface.
  otter: [
    ["kh fine", "M0 10L26 7L0 7ZM64 11L36 8L64 7Z"],
    ["ks fine", "M0 37Q16 42 64 32V64H0Z"],
    ripples,
    ["k2", "M7 64Q9 40 33 40Q56 38 59 64Z"],
    ["k5", E(32, 59, 17, 14)],
    ["ks", E(32, 48, 17, 6)],
    ...pair("k3", C(10, 22, 6.6)),
    ...pair("k1", C(10, 22, 3.8)),
    ["k2", E(32, 31.5, 26, 19.5)],
    ["k3", E(31, 29, 25, 19)],
    ["k4", "M11 23Q20 6 39 12L30 13L35 15Q22 14 11 23Z"],
    ["k5", "M7 34Q13 37 22 32Q32 24 42 32Q49 36 56 33Q55 50 32 50Q11 50 7 34Z"],
    ...gaze(27, 3.4, 18, 46),
    ["k0", "M24 33C22 27 42 26 40 33Q32 42 24 33Z"],
    ["kh fine", E(30, 31, 3, 1.2)],
    stroke("l1", 1.6, "M32 37V40M23 39Q27 44 32 40Q37 44 41 39"),
    ...pair("k2", C(16, 39, 1) + C(21, 36, 1) + C(20, 42, 1)),
    stroke(
      "l5 fine",
      1.2,
      both((x) => `M${x(21)} 36L${x(28)} 34M${x(20)} 41.5L${x(27)} 43`),
    ),
    ...pair("k2", "M8 61C10 50 15 49 18 53C23 50 25 56 26 61Z"),
    ["k3", E(16, 57, 3, 4) + E(48, 57, 3, 4)],
    ["ka", "M0 57L34 61L64 58V64H0Z"],
  ],
  // Woodpecker: the chisel of its bill just clear of the trunk.
  woodpecker: [
    ["kh fine", C(38, 25, 20)],
    ["k2", "M0 14Q6 21 9 64H0Z"],
    ["k3 fine", "M0 27L6 50L1 44Z"],
    ["k1", "M23 64Q31 54 28 40V24Q28 16 34 14Q54 6 56 32L54 37Q53 47 64 53V64Z"],
    ["k5", "M24 30L42 30L38 44Q37 55 48 64H19Q32 47 24 30Z"],
    ["k4", "M28 36L40 39Q38 49 27 53Q30 45 28 36Z"],
    ["k1", "M25 25L7 34L25.4 33Z"],
    ["k3", "M24 26L7 34L29 29Z"],
    ["k5", "M24 25Q29 14 43 19Q49 21 52 28Q44 25 41 32L51 39Q39 41 37 34Q31 38 25 32Z"],
    ["kb", "M23 26Q29 8 59 15L49 22Q39 13 23 26Z"],
    ["ka", "M23 26C26 9 39 3 55 5L49 9L62 13Q53 13 50 21Q39 13 23 26Z"],
    ["kh fine", "M28 17Q35 6 49 7L42 11Q36 11 28 17Z"],
    ...gaze(26, 3.7, 34),
    ["k1", "M37 64Q34 44 49 43Q57 43 65 54V64Z"],
    ["k5", E(45, 50, 4, 2.4) + E(51, 55, 4.2, 2.6) + E(43, 60, 3.4, 2.2)],
  ],
  // Hoopoe: the striped wing echoes the black tips of its crest.
  hoopoe: [
    ["kh fine", "M0 43Q13 35 22 41L18 45ZM41 13Q50 2 59 12L64 11V17L39 16Z"],
    ...crest,
    ["k3", "M3 64Q6 48 16 42L19 29L39 30Q36 43 50 53L46 52L54 64Z"],
    ["k4", "M20 31L38 32Q39 49 48 55L44 54L50 64H26Z"],
    ["k1", "M39 26Q57 28 63 48Q54 35 39 34Z"],
    ["k3", "M12 41Q14 15 31 16Q44 17 45 32Q40 44 26 45Z"],
    ["k4", "M16 33Q17 16 31 16Q42 17 44 28L30 26L26 30L23 28Z"],
    ["k5", "M17 36L31 28L45 31Q43 38 33 41L26 40L30 38Z"],
    ...gaze(28, 3.8, 35),
    ["k1", "M1 64Q6 41 18 42Q28 43 32 64Z"],
    ["ka", "M4 54Q12 43 27 50L30 56Q16 49 3 58ZM2 61Q18 53 31 61L32 64Q19 59 7 64H1Z"],
    ["kh fine", "M46 29Q56 32 60 40Q50 31 46 32Z"],
    ["k2 fine", "M34 47L37 53L38 47ZM34 55L37 61L38 55Z"],
  ],
  bat: [
    ["k5", C(32, 25, 21)],
    ["kw fine", sparkle(4, 26, 2.8) + sparkle(60, 22, 2.4) + C(19, 5, 1.1)],
    ["k1", "M9 64Q16 41 32 41Q48 41 55 64Z"],
    ["k3", E(32, 63, 12, 16)],
    ...pair("k1", "M13 30Q1 23 10 4Q25 6 27 26Z"),
    ...pair("ka", "M14 27Q7 17 12 9Q22 13 23 25Z"),
    ["k2", "M6 38Q9 21 21 20L32 23L43 20Q55 21 58 38Q51 56 32 54Q13 56 6 38Z"],
    ...pair("k3", "M32 46Q32 24 20 25C3 26 10 49 32 49Z"),
    ["k4", E(32, 43, 11, 7)],
    ...gaze(34, 4.7, 21, 43),
    ["k1", "M23 43Q32 46 41 43Q32 55 23 43Z"],
    ...pair("k5", "M25 44L29 45L28 50Z"),
    ["ka", "M28 40Q32 38 36 40Q32 45 28 40Z"],
    ...pair("k1", "M0 64V42L7 31Q8 49 28 59L26 64Z"),
    ...pair("k2", "M5 42L8 59L11 56L20 62Q9 52 5 42Z"),
  ],
  // Fire salamander: the two broken yellow stripes continue down the back.
  salamander: [
    ["kh fine", "M2 32Q13 10 23 4Q21 23 2 32ZM24 23Q35 2 51 3Q44 19 24 23Z"],
    ["ks fine", "M0 64V28Q13 36 14 54L22 44L44 53Q48 29 64 18V64Z"],
    ["k1", "M5 64Q14 42 39 42Q59 42 64 64Z"],
    ["ka", `M12 61C14 52 31 51 28 58Q27 64 12 61ZM46 51C55 49 61 63 55 63Q45 57 46 51Z${C(36, 63, 4)}`],
    ["k1", C(19, 24, 9.5) + C(45, 24, 9.5)],
    ["k1", E(32, 35, 28, 18)],
    ["k2", "M4 36Q5 21 20 22Q29 15 44 21Q59 24 60 36Q41 53 4 36Z"],
    ["k3", "M6 38Q34 52 58 39Q54 50 32 51Q13 51 6 38Z"],
    [
      "ka",
      "M24 18C28 13 35 20 29 23Q21 28 24 18ZM36 18C46 14 43 28 36 24Q32 21 36 18ZM6 34Q14 31 16 37Q16 42 8 40ZM49 36Q57 30 60 36Q59 44 49 39Z",
    ],
    ...pair("ka", C(18, 28, 7.2)),
    ...gaze(28, 5.5, 18, 46),
    ["k0", C(29, 35, 1.4) + C(35, 35, 1.4)],
    stroke("l0", 2, "M16 40Q34 49 48 38"),
    ["k4 fine", "M27 30.5Q32 27 37 30.5Q32 29 27 30.5Z"],
    ["k5 fine", E(17, 18, 2, 0.8) + E(47, 18, 2, 0.8)],
  ],
  // Wolf: the lifted muzzle against a full moon.
  wolf: [
    ["ka", C(21, 21, 17)],
    ["ks fine", "M0 39L19 55L64 26V64H0Z"],
    ["kw fine", C(47, 6, 1.2) + sparkle(41, 9, 2.8) + sparkle(6, 43, 3.8)],
    ["k1", "M12 64L22 38L17 29L26 27L37 19L43 13L44 22L57 11L52 28Q57 33 60 41L55 39L64 54L56 52L61 64Z"],
    ["k2", "M12 64L22 39L16 27L25 29L15 15L37 18L56 11L51 28L57 36L52 35L58 47L51 44L54 56L41 49L45 64Z"],
    ["k3", "M15 15L37 18L56 11L43 29L47 36L35 33L33 40Z"],
    ["k1", "M40 23L52 16L46 27Z"],
    ["k4", "M15 15L33 16L43 21L34 20L40 24L28 21L21 23Z"],
    ["k5", "M12 25L27 29L15 16Q20 21 32 26Q41 29 44 38L38 36L45 48L37 44L39 56L33 51L32 64H11L20 46L15 47L21 37Z"],
    ["k0", "M11 24L22 26L15 18L20 18L30 33Z"],
    ["k0", "M11 13Q7 16 15 21Q19 19 20 15Q16 10 11 13Z"],
    stroke("l0", 1.9, "M29 22Q32 26 36 25"),
    ["k4", "M11 24L24 34L21 37Z M11 64L20 46L20 54L28 48L22 64Z"],
  ],
  // Rooster: a high comb and the wattle under the beak.
  rooster: [
    ["kh fine", `${C(43, 26, 18)}M0 16L19 30L0 24ZM0 36L16 38L0 43Z`],
    ["k1", "M0 64Q6 42 21 39L41 38L54 64Z"],
    ["k2", "M0 64Q3 45 21 41L17 53L25 52L22 64Z"],
    ["k3 fine", "M5 59L15 48L11 58L14 56L10 64H4Z"],
    ["kb", E(45, 43, 8, 11)],
    ["ka", "M20 24C1 17 10 2 21 13C18 1 32 0 33 10C34 1 50 2 45 14Q58 8 50 24ZM43 34C62 48 36 57 43 34Z"],
    ["kb", "M20 19Q37 21 45 15L46 26L18 26Z"],
    ["k4", "M5 48Q13 37 15 26Q19 11 38 16Q55 18 47 36L37 42L38 58L31 52L27 63L24 52L16 59L17 47L11 51L13 43Z"],
    ["k5", "M12 36Q18 19 29 19L21 34L22 38L18 45L18 38ZM29 41Q30 29 46 28L38 36L33 49Z"],
    ["ka", E(36, 28, 12, 10)],
    ["k5", C(37, 27, 6.6)],
    ...gaze(27, 4.1, 38),
    ["k1", "M46 26L61 34H45Z"],
    ["k5", "M46 25Q56 25 61 34L45 32Z"],
    ["k4", "M45 34L61 34L46 38Z"],
  ],
  // Dolphin: a rising arc, with the fin and the wave breaking its silhouette.
  dolphin: [
    ["ka", C(41, 21, 16)],
    ["kh fine", "M0 14L28 15L0 17ZM64 20L42 21L64 22Z"],
    ["k2", "M0 40Q24 47 64 41V64H0Z"],
    ripples,
    ["k2", "M1 64L9 35Q14 26 3 17Q18 15 24 25L26 48Z"],
    ["k3", "M0 64Q3 19 28 14Q49 9 51 27L57 27Q66 27 55 38Q30 48 31 64Z"],
    ["k4", "M8 41Q14 11 36 13Q48 14 50 24Q44 17 37 20L40 17Q21 18 8 41Z"],
    ["k5", "M18 64Q19 40 36 34Q45 39 60 31Q59 38 44 42Q28 51 32 64Z"],
    stroke("l1", 1.7, "M37 33Q45 40 60 31"),
    ...gaze(28, 4, 39),
    ["k2", "M16 44Q25 49 18 60C29 58 32 51 29.5 46.5Q28 44.5 24 44.5Z"],
    ["k4", "M0 46Q7 46 10 57L13 54L16 60Q39 65 51 53L47 59L64 56V64H0Z"],
    ["k5", `M0 53Q7 53 10 62Q47 64 54 56L52 60L64 56V64H0Z${C(51, 48, 2.4)}${C(56, 44, 1.4)}`],
  ],
};

// ---- Chapters. The same objects in the book, on a seal and in the picture of a shared score.
// The main colour follows the chapter on a half-filled tile. Enamel, paper and metal keep their colours.
const gold = "#ffbd23";
const amber = "#f47719";
const coral = "#ff5163";
const cream = "#fff1a7";
const mint = "#72f6d4";
const sky = "#51ceff";
const iris = "#7554df";
const indigo = "#38276e";
const teal = "#087693";

const bulb = "M22 47C22 40 11 37 11 24A21 21 0 0 1 53 24C53 37 42 40 42 47Z";
const flask = "M23 10H41V23L58 48Q63 59 51 59H13Q1 59 6 48L23 23Z";
const brew = "M16 33C27 26 35 42 48 33L58 48Q63 59 51 59H13Q1 59 6 48Z";
const handles = both((x) => `M${x(7)} 14Q${x(34)} 7 ${x(16)} 33`);
const vase = "M23 8H41V17C41 20 51 21 51 33Q51 46 38 55H26Q13 46 13 33C13 21 23 20 23 17Z";
const coast =
  "M12 19L21 18L25 22L33 22L35 27L40 28L31 36L31 41L25 44.5L21 35L15 34L10 27ZM15 15L22 10L28 11L33 6A20 20 0 0 1 45 16.3L42 18L41 25L37 19L30 20L25 15L20 16Z";
const arm = "M5 18L55 3L58 13L8 28Z";
const stripes = "M15 15L23 12.6L20 24.4L12 26.8ZM32 9.9L40 7.5L37 19.3L29 21.7ZM49 4.8L55 3L56 6L54 14.2L46 16.6Z";
const clap = "M6 26H58V53Q58 59 52 59H12Q6 59 6 53Z";
const play = "M26 37L43 46L26 55Z";
const melody = "M32 29L59 21V48H54V31L37 36V54H32Z";
const notes = E(29, 54, 8, 6) + E(51, 48, 8, 6);
const pad = "M19 16H45Q57 16 60 34L62 47C63 59 51 63 44 52L40 46H24L20 52C13 63 1 59 2 47L4 34Q7 16 19 16Z";
const dpad = "M15 22H21V28H27V34H21V40H15V34H9V28H15Z";
const feather = "M23 39Q13 24 39 10L37 17Q44 8 59 3Q59 15 53 24L45 26L51 27Q42 40 23 39Z";
const pot = "M14 37H38V43Q45 44 45 55Q45 60 39 60H13Q7 60 7 55Q7 44 14 43Z";
const wing = "M31 33C24 39 1 34 2 13Q3 3 19 14Q27 19 31 33Z";
const tail = "M31 32C24 27 5 34 11 47L13 56L17 51Q24 57 31 32Z";
const body = E(32, 34, 2.7, 16) + C(32, 20, 3.8);
const feelers = "M31 20Q30 10 23 7M33 20Q34 10 41 7";
const rosette = (size: number, offset: number): Layer[] =>
  petals.map((turn, i) => [
    ["#ef506c", "#2789ff", "#11b890", "#ffb40a"][i] ?? "k1",
    petal,
    `transform="translate(${offset} ${offset}) scale(${size}) ${turn}"`,
  ]);

// The pentagons and seams bend around the football. One face points a little past the top.
function football(small: boolean): Layer[] {
  const point = (r: number, a: number) => at(37, 29, r, a);
  const corners = [-104, -32, 40, 112, 184];
  const R = small ? 10 : 8;
  let panels = `M${corners.map((a) => point(R, a)).join("L")}Z`;
  let seams = "";
  for (const a of corners) {
    const mid = point(small ? 14 : 16, a);
    panels += `M${mid}L${point(21, a - 22)}L${point(24, a - 13)}A24 24 0 0 1 ${point(24, a + 13)}L${point(21, a + 22)}Z`;
    seams += `M${point(R, a)}L${mid}M${point(21, a + 22)}Q${point(23, a + 36)} ${point(21, a + 50)}`;
  }
  return [
    ["#a2c6fa", C(37, 29, 24)],
    ["kw", "M16 40A24 24 0 0 1 54 12Q58 48 16 40Z"],
    stroke("l0", small ? 2.4 : 1.4, seams),
    ["k0", panels],
    ["ks", "M56 14A24 24 0 0 1 18 44Q53 51 56 14Z"],
  ];
}

const chapters: Record<string, Layer[]> = {
  // A spark where the two wires nearly touch.
  general: [
    [amber, bulb],
    ["k3", "M22 44C21 40 11 36 11 24A21 21 0 0 1 50 13Q54 31 37 44Z"],
    ["k4", C(28, 21, 15)],
    ["kw", "M16 23Q17 10 30 8Q20 13 20 23Z"],
    [amber, "M8 11L2 6L5 3L10 9ZM53 9L59 3L62 7L55 11ZM5 37L11 34L12 36L7 41Z"],
    [gold, sparkle(57.5, 35, 5) + sparkle(5, 23, 4)],
    stroke("l0", 2.5, "M28 46V36L23 31M36 46V36L41 31"),
    [amber, sparkle(32, 26, 13)],
    ["kw", sparkle(32, 25, 10)],
    ["k0", "M21 45H43V51Q43 56 38 57Q32 66 26 57Q21 56 21 51Z"],
    [iris, "M21 47H43V50L21 52ZM22 54L42 52V54L24 56Z"],
    ["kh", "M24 45H29V56L24 54Z"],
  ],
  // A wave of reagent, with bubbles rising through the neck and drifting out.
  science: [
    [sky, flask],
    ["k5", "M27 11H37V24L51 46H13L27 24Z"],
    ["kw", "M28 13H32V24L22 36L28 23Z"],
    [teal, brew],
    ["k3", "M16 33C27 26 35 42 48 33L53 41Q57 54 46 54H13Q7 54 11 46Z"],
    [mint, "M16 33Q24 26 33 32T48 33Q42 42 29 36T13 38Z"],
    ["kw", C(23, 43, 4) + C(37, 49, 2)],
    ["kh", "M24 28L16 47Q11 54 10 48Z"],
    ["k1", "M23 6H41A4 4 0 0 1 41 14H23A4 4 0 0 1 23 6Z"],
    ["k3", "M23 6H38Q41 6 39 10H21Q19 7 23 6Z"],
    [coral, C(34, 20, 2) + C(48, 22, 4.6) + C(56, 12, 3) + C(49, 4, 1.8)],
    [cream, C(47, 21, 1.6) + C(55, 11, 1)],
    [gold, sparkle(11, 20, 6)],
  ],
  // A terracotta amphora. Two palmettes meet at a gold sun.
  history: [
    stroke("l0", 4.8, handles),
    [gold, vase],
    ["k3", "M30 9H41V17C41 20 51 21 51 33Q51 46 38 55H29Q18 43 18 33Q18 26 27 19Z"],
    ["ks", "M40 17H41C41 20 51 21 51 33Q51 46 38 55H32Q48 37 40 17Z"],
    ["k0", "M20 4H44V10H20ZM23 14H41V17H23ZM14 27Q32 33 50 27Q53 36 48 43Q32 47 16 43Q11 36 14 27ZM25 54H39L44 60H20Z"],
    [gold, `M19 30L26 37L19 41L22 37ZM45 30L38 37L45 41L42 37Z${C(32, 37, 6)}`],
    [cream, `${sparkle(32, 37, 5)}M21 24Q24 21 30 19L25 25Z`],
    ["kh", "M21 5H29V9H21ZM19 45L24 46L29 53Z"],
    [amber, "M21 58H43L44 60H20Z"],
  ],
  // The cradle passes behind the globe, at the same tilt as the polar axis.
  geography: [
    ["k0", "M29 51H36V57H43Q48 57 48 62H17Q17 57 22 57H29Z"],
    [amber, "M38 1A27.86 27.86 0 0 1 18 53L21 45L25 46L23 50A23.54 23.54 0 0 0 40 7L38 10L35 9Z"],
    [gold, "M38 1Q55 8 56 27Q52 10 37 4Z"],
    [teal, C(28, 27, 22)],
    ["k3", C(27, 25, 20)],
    [sky, "M6 27Q9 5 31 6Q47 15 28 31Q15 39 6 27Z"],
    ["#29b55f", coast],
    ["#ade944", "M12 19L21 18L25 22H33L28 27L15 28L10 27ZM15 15L22 10L28 11L33 6Q37 7.2 40.4 10.3L32 13L25 12L20 16Z"],
    ["ks", "M44 12A22 22 0 0 1 11 41Q43 51 44 12Z"],
    ["kw", "M12 22Q14 12 26 10Q18 13 15 22Z"],
    [gold, "M18 59H35L32 61H17Z"],
  ],
  // The top jaw of the clapper catches the light while the stripes below point the other way.
  movies: [
    [indigo, clap],
    ["k3", "M6 32H58V42L11 56Q6 56 6 51Z"],
    ["ks", "M6 35H58V38H6Z"],
    ["k0", "M6 26H58V35H6ZM8 17.1L55 3L58 13L8 28Z"],
    ["#c6daff", `${stripes}M14 26H22L28 35H20ZM31 26H39L45 35H37ZM48 26H56L58 29V35H54Z`],
    [indigo, "M5 20Q5 16 10 17L21 32Q21 36 17 36H5Z"],
    ["k4", C(10, 23, 2) + C(10, 31, 2)],
    [gold, play],
    [cream, "M26 37L43 46H26Z"],
    ["kw", sparkle(16, 44, 4)],
    [gold, sparkle(48, 21, 5)],
  ],

  // Light caught in a spinning record. The beamed notes stand clear of its rim.
  music: [
    ["k0", C(26, 27, 23)],
    [indigo, C(26, 27, 20)],
    ["k0", C(26, 27, 16)],
    ["k3", "M5 26A21 21 0 0 1 17 8L22 18Q17 20 17 26Z"],
    [
      "kh",
      "M7.4 31A19 19 0 0 0 9.5 36.5L16.5 32.5A11 11 0 0 1 15.2 29.3ZM31.9 8.9A19 19 0 0 1 38.7 12.9L33.4 18.8A11 11 0 0 0 29.4 16.5Z",
    ],
    [coral, C(26, 27, 9)],
    [cream, C(26, 27, 3)],
    [iris, melody],
    [iris, notes],
    ["k3", `M32 29L59 21V26L32 34Z${E(28, 52, 6, 3)}${E(50, 46, 6, 3)}`],
    ["kw", E(26, 51, 2, 1) + E(48, 45, 2, 1)],
    [gold, sparkle(52, 11, 7) + sparkle(12, 50, 4)],
  ],
  sports: [
    [coral, "M1 22Q20 21 33 8L53 45Q27 60 3 60L15 51L1 54L14 38L6 40L14 29Z"],
    ["k3", "M2 32L26 18L42 46L11 56L22 44L4 47L19 32Z"],
    [cream, "M10 44L34 23L36 42L18 51L24 42Z"],
    ...football(false),
    ["kh", "M17 25Q20 10 37 8Q25 14 22 25Z"],
  ],
  technology: [
    [iris, "M29 20V14H21Q15 14 15 8V3H20V7Q20 10 23 10H30Q35 10 35 15V20Z"],
    ["k0", pad],
    ["k3", "M19 16H45Q57 16 60 34Q61 50 51 51L41 40H23L13 51Q3 50 4 34Q7 16 19 16Z"],
    ["k5", "M10 21Q14 16 19 16H44L37 21Z"],

    ["k0", dpad + C(45.5, 24.4, 4.3) + C(52.3, 31.2, 4.3) + C(38.7, 31.2, 4.3) + C(45.5, 38, 4.3)],
    [coral, C(45.5, 24.4, 2.9)],
    [sky, C(38.7, 31.2, 2.9)],
    [gold, C(52.3, 31.2, 2.9)],
    [iris, `${C(45.5, 38, 2.9)}M53 3V7H57V11H53V15H49V11H45V7H49V3Z`],
    ["kh", "M15 22H21V28H15Z"],
  ],
  literature: [
    ["k3", feather],
    ["#c52f71", "M23 39Q40 30 59 3Q59 15 53 24L45 26L51 27Q42 40 23 39Z"],
    ["k5", "M24 28Q24 22 35 16L32 22ZM42 16L54 8L41 20Z"],
    [indigo, "M20 40L54 10L26 40Z"],
    ["k0", pot],
    [indigo, "M15 43H33Q38 46 38 52Q38 56 34 56H13Q10 56 10 53Q10 46 15 43Z"],
    [amber, "M12 37H40V42H12Z"],
    [gold, `M12 37H31V40H12Z${sparkle(26, 51, 7)}`],
    ["kw", "M11 53Q10 45 17 45Q13 48 14 53Z"],
    [gold, sparkle(11, 21, 6) + sparkle(54, 41, 4)],
  ],
  nature: [
    ...pair("k0", tail + wing),
    ...pair("k3", "M29 31Q6 35 5 12Q18 9 29 31ZM28 35Q20 57 14 45Q10 34 28 35Z"),
    ...pair(teal, "M29 31Q12 30 8 16L16 19L16 16ZM28 35L17 39L20 46Z"),
    ...pair(mint, "M27 29Q15 26 12 20ZM27 25L14 13Q21 15 27 25Z"),
    ...pair(gold, C(18, 42, 4) + C(9, 15, 2.6)),
    ...pair("k0", C(18, 42, 2.1)),
    ...pair("kw", C(9, 23, 1.3) + C(14, 28, 1.6)),
    ["kw", C(17, 41, 1) + C(45, 41, 1)],
    stroke("l0", 2, feelers),
    ["k0", body + C(23, 7, 2.2) + C(41, 7, 2.2)],
    ["kh", E(31, 29, 1, 6)],
  ],
  // All topics in one rosette, retaining the golden upper left petal.
  mix: [
    ...rosette(0.48, 8),
    ...petals.map((turn): Layer => ["ks", facet, `transform="translate(8 8) scale(.48) ${turn}"`]),
    [gold, sparkle(32, 9, 5) + sparkle(55, 32, 3)],
    [indigo, sparkle(10, 32, 4) + sparkle(32, 54, 3)],
  ],
};

// At 12–24px the outline and one identifying detail carry the whole drawing.
const smallChapters: Record<string, Layer[]> = {
  general: [
    ["k3", bulb],
    ["kw", sparkle(32, 23, 14)],
    ["k0", "M20 46H44V55H39Q32 67 25 55H20Z"],
  ],
  science: [
    [sky, flask],
    [teal, `${brew}M19 4H45V14H19Z`],
    [mint, C(23, 44, 5)],
    [coral, C(53, 19, 5)],
  ],
  history: [
    stroke("l0", 6, handles),
    ["k3", vase],
    ["k0", "M19 4H45V12H19ZM14.2 27H49.8Q51.6 34 49 40H15Q12.4 34 14.2 27ZM24 53H40L45 60H19Z"],
    [gold, C(32, 33, 5)],
  ],
  geography: [
    [amber, "M38 1A28 28 0 0 1 18 53L21 46A21 21 0 0 0 35 8Z"],
    ["k3", C(28, 27, 22)],
    ["#a6ef47", coast],
    ["k0", "M28 52H36V56H46V62H17V56H28Z"],
  ],
  movies: [
    [indigo, clap + arm],
    ["k4", stripes],
    [gold, "M24 30L46 42L24 54Z"],
  ],
  music: [
    ["k0", C(26, 27, 23)],
    [coral, C(26, 27, 10)],
    [iris, "M29 27L59 18.5V48H52V32L37 36.5V54H29Z"],
    [iris, notes],
  ],
  sports: [["k3", "M1 22L37 12V50L2 60L12 45L1 47L13 31Z"], ...football(true)],
  technology: [
    ["k3", pad],
    ["k0", dpad + C(42, 27, 5) + C(52, 37, 5)],
  ],
  literature: [
    ["#e23888", feather],
    ["kw", "M26 37L51 12L31 37Z"],
    [indigo, pot],
    [gold, "M18 45H34V53H18Z"],
  ],
  nature: [
    ...pair("k3", wing + tail),
    ...pair(teal, C(14, 22, 6)),
    ...pair(gold, C(19, 41, 5)),
    stroke("l0", 4, feelers),
    ["k0", body],
  ],
  mix: rosette(0.56, 4),
};

const draw = (layers: Layer[]) =>
  layers
    .map(
      ([ink, d, attrs]) =>
        `<path ${ink.startsWith("#") ? "fill" : "class"}="${ink}" d="${d}"${attrs ? ` ${attrs}` : ""}/>`,
    )
    .join("");

/** Every picture's paths, by its id: an avatar's shape ("fox") or "chapter-<id>". */
export const pictures: Record<string, string> = {
  ...Object.fromEntries(Object.entries(avatars).map(([id, l]) => [id, draw(l)])),
  ...Object.fromEntries(Object.entries(chapters).map(([id, l]) => [`chapter-${id}`, draw(l)])),
};

export const smallPictures: Record<string, string> = Object.fromEntries(
  Object.entries(smallChapters).map(([id, layers]) => [`chapter-${id}`, draw(layers)]),
);
