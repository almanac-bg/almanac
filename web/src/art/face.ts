// A player's face, always on a dark disc: given, never shared. Every face has a number, and a player gets a number nobody has (the game
// keeps who has which), so no two players ever have the same face; one who wants another gets another free one. A number is a face by its parts: one of
// twenty-four compositions, each laid out by hand so that every face is balanced at every size; two or three of the arena's
// bright colours, from pairs that stand apart; a turn or a mirror that looks different; and the dark disc's tint. The
// numbers go most different first: the first 624 each differ from all the others in shape or colours, then the third
// colour, then the turn, then the tint (the six tints are mixed in from the very first face). Each shape stands on a hard shadow straight down, as the arena's lettering does, and some are
// the petals of АЛМАНАХ's rosette, so the faces are of the family. Never a letter, never slanted, nothing pointed.

/** A face's own run of numbers (mulberry32), for its small variation. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The discs' tints, lit from the top left as the first АЛМАНАХ's: always dark, but each its own hue, so that two
 * faces alike in all but the disc still tell apart, even small: violet, blue, sea, wine, pine, bronze. */
const tints: [string, string][] = [
  ["#33246b", "#110a2b"],
  ["#133b7a", "#061431"],
  ["#0e5654", "#032120"],
  ["#5e1838", "#210712"],
  ["#1b5027", "#07190b"],
  ["#5c3512", "#211105"],
];

/** The arena's bright colours, all but its yellow, which is the player's own mark. */
const LIME = "#c6ff3d";
const PINK = "#ff4fa3";
const CYAN = "#5ec8ff";
const ORANGE = "#ff7a2f";
const VIOLET = "#8b6cff";
const WHITE = "#f4f1ff";
const BLUE = "#2f5bff";
const paints = [LIME, PINK, CYAN, ORANGE, VIOLET, WHITE, BLUE];
/** The pairs that stand apart, by hue and by lightness. */
const pairs: [string, string][] = [
  [LIME, PINK],
  [LIME, VIOLET],
  [LIME, BLUE],
  [PINK, CYAN],
  [PINK, WHITE],
  [PINK, BLUE],
  [CYAN, ORANGE],
  [CYAN, VIOLET],
  [ORANGE, VIOLET],
  [ORANGE, WHITE],
  [ORANGE, BLUE],
  [WHITE, BLUE],
  [WHITE, VIOLET],
];

/** A colour's shadow: the colour in the dark, so a shape reads as cut out and set on the disc. */
function dark(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const k = (v: number) =>
    Math.round(v * 0.42)
      .toString(16)
      .padStart(2, "0");
  return `#${k(n >> 16)}${k((n >> 8) & 255)}${k(n & 255)}`;
}

/** A shape, drawn in a colour (its fill, or a ring's stroke). */
type Mark = { draw: (c: string) => string; c: string };

// The shapes, in a 100 × 100 box whose middle is the disc's.
const circle = (x: number, y: number, r: number) => (c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const ring = (x: number, y: number, r: number, w: number) => (c: string) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
/** The rosette's petal, as the mark draws it: its tip at the middle, turned by `a` degrees, `s` times the mark's. */
const petal =
  (a: number, s: number, dx = 0, dy = 0) =>
  (c: string) =>
    `<path d="M32 30.2C24.5 24.7 21.5 14.7 26 9.9c3.2-3.4 8.8-3.4 12 0 4.5 4.8 1.5 14.8-6 20.3z" fill="${c}" transform="translate(${50 + dx} ${50 + dy}) rotate(${a}) scale(${s}) translate(-32 -32)"/>`;
/** A quarter disc from the top left corner, turned about the middle to another. */
const quarter =
  (r: number, a = 0) =>
  (c: string) =>
    `<path d="M0 0H${r}A${r} ${r} 0 0 1 0 ${r}Z" fill="${c}" transform="rotate(${a} 50 50)"/>`;
/** A dome standing on the line y, its round side up. */
const dome = (y: number, r: number) => (c: string) =>
  `<path d="M${50 - r} ${y}A${r} ${r} 0 0 1 ${50 + r} ${y}Z" fill="${c}"/>`;
/** A thick arch standing on the line y. */
const arch = (y: number, r: number, inner: number) => (c: string) =>
  `<path d="M${50 - r} ${y}A${r} ${r} 0 0 1 ${50 + r} ${y}H${50 + inner}A${inner} ${inner} 0 0 0 ${50 - inner} ${y}Z" fill="${c}"/>`;
const bar = (a: number, off: number, h: number) => (c: string) =>
  `<rect x="-30" y="${50 - h / 2}" width="160" height="${h}" fill="${c}" transform="rotate(${a} 50 50) translate(0 ${off})"/>`;
/** A long pill across the middle, turned by `a` degrees. */
const pill = (a: number, w: number, h: number) => (c: string) =>
  `<rect x="${50 - w / 2}" y="${50 - h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="${c}" transform="rotate(${a} 50 50)"/>`;
const half = (c: string) => `<rect x="0" y="0" width="50" height="100" fill="${c}"/>`;
/** A square with round corners, centred on (x, y). */
const tile = (x: number, y: number, size: number) => (c: string) =>
  `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" rx="${size / 4}" fill="${c}"/>`;
/** A half disc on the line through (x, y): its round side up, or down. */
const semi = (x: number, y: number, r: number, up: boolean) => (c: string) =>
  `<path d="M${x - r} ${y}A${r} ${r} 0 0 ${up ? 1 : 0} ${x + r} ${y}Z" fill="${c}"/>`;

/** The compositions: each a balance of a large shape, a second, and a small one; `v` (0 to 1) varies it a little. */
/** `turns` and `mirror`: only those that draw a picture of their own (a mirror of the rosette is one of its turns). */
const compositions: {
  make: (a: string, b: string, z: string, v: number) => Mark[];
  turns?: number[];
  mirror?: false;
}[] = [
  // the rosette, one petal in the other colour, as the mark's one gold petal
  { make: (a, b) => [45, 135, 225, 315].map((t, i) => ({ draw: petal(t, 1.42), c: i === 0 ? b : a })), mirror: false },
  // a sun half risen
  {
    make: (a, b, z, v) => [
      { draw: circle(50 + Math.round((v - 0.5) * 16), 54, 19), c: b },
      { draw: dome(100, 56), c: a },
      { draw: circle(75, 26, 7), c: z },
    ],
  },
  // two quarters from opposite corners, a dot between
  {
    make: (a, b, z) => [
      { draw: quarter(66), c: a },
      { draw: quarter(48, 180), c: b },
      { draw: circle(66, 36, 8), c: z },
    ],
  },
  // a ring and a moon over it
  {
    make: (a, b, _z, v) => [
      { draw: ring(43, 48, 22, 15), c: a },
      { draw: circle(66, 62, 15 + Math.round(v * 5)), c: b },
    ],
  },
  // three stripes
  {
    make: (a, b) => [
      { draw: bar(45, -27, 15), c: a },
      { draw: bar(45, 0, 15), c: b },
      { draw: bar(45, 27, 15), c: a },
    ],
    turns: [0, 90],
    mirror: false,
  },
  // a long petal and a sun
  {
    make: (a, b, z) => [
      { draw: circle(30, 30, 16), c: b },
      { draw: petal(45, 2, -14, 14), c: a },
      { draw: circle(76, 74, 7), c: z },
    ],
  },
  // an arch over a ball; never upside down, where it would smile
  {
    make: (a, b, z) => [
      { draw: arch(70, 36, 19), c: a },
      { draw: circle(50, 70, 13), c: b },
      { draw: circle(50, 22, 7), c: z },
    ],
    turns: [0, 90, 270],
    mirror: false,
  },
  // a target, off the middle
  {
    make: (a, b, z, v) => {
      const o = 4 + Math.round(v * 6);
      return [
        { draw: circle(50 + o, 50 + o, 36), c: a },
        { draw: circle(50 + o, 50 + o, 23), c: b },
        { draw: circle(50 + o, 50 + o, 10), c: z },
      ];
    },
    mirror: false,
  },
  // half and half, a ball across the line
  {
    make: (a, b, z) => [
      { draw: half, c: a },
      { draw: circle(50, 54, 21), c: b },
      { draw: circle(76, 26, 7), c: z },
    ],
  },
  // three balls, large to small
  {
    make: (a, b, z) => [
      { draw: circle(40, 60, 24), c: a },
      { draw: circle(68, 34, 14), c: b },
      { draw: circle(82, 66, 7), c: z },
    ],
  },
  // an eclipse: a ball passing over a larger one
  {
    make: (a, b, _z, v) => [
      { draw: circle(44, 54, 30), c: a },
      { draw: circle(64 + Math.round(v * 6), 40, 22), c: b },
    ],
  },
  // a pill across, a dot beside it
  {
    make: (a, b) => [
      { draw: pill(45, 70, 26), c: a },
      { draw: circle(72, 28, 9), c: b },
    ],
    mirror: false,
  },
  // ---- the second twelve: other rhythms than a large shape and a dot ----
  // two hills and a sun over them; hills stand on the ground, so no turn, only a mirror
  {
    make: (a, b, z) => [
      { draw: semi(38, 76, 29, true), c: a },
      { draw: semi(70, 76, 20, true), c: b },
      { draw: circle(70, 30, 9), c: z },
    ],
    turns: [0],
  },
  // two rounded tiles, one over the other's corner, a dot
  {
    make: (a, b, z) => [
      { draw: tile(38, 40, 38), c: a },
      { draw: tile(62, 64, 34), c: b },
      { draw: circle(76, 24, 8), c: z },
    ],
  },
  // a window: four rounded squares, one in the other colour
  {
    make: (a, b) => [
      { draw: tile(33, 33, 27), c: b },
      { draw: tile(67, 33, 27), c: a },
      { draw: tile(33, 67, 27), c: a },
      { draw: tile(67, 67, 27), c: a },
    ],
    mirror: false,
  },
  // four dots, the diagonals alike
  {
    make: (a, b) => [
      { draw: circle(31, 31, 14), c: a },
      { draw: circle(69, 31, 14), c: b },
      { draw: circle(31, 69, 14), c: b },
      { draw: circle(69, 69, 14), c: a },
    ],
    // turned, it is the same four in the other colours
    turns: [0],
    mirror: false,
  },
  // a rainbow: two arches, one in the other, a dot under them
  {
    make: (a, b, z) => [
      { draw: arch(64, 38, 25), c: a },
      { draw: arch(64, 24, 12), c: b },
      { draw: circle(50, 80, 7), c: z },
    ],
    turns: [0, 90, 270],
    mirror: false,
  },
  // a wave: a half disc up, a half disc down
  {
    make: (a, b) => [
      { draw: semi(29, 52, 21, true), c: a },
      { draw: semi(71, 48, 21, false), c: b },
    ],
    // a half turn is the other colours
    turns: [0, 90],
  },
  // a flower of dots round a ball
  {
    make: (a, b) => [
      { draw: circle(50, 50, 16), c: b },
      ...[0, 60, 120, 180, 240, 300].map((t) => ({
        draw: circle(
          50 + Math.round(31 * Math.cos((t * Math.PI) / 180)),
          50 + Math.round(31 * Math.sin((t * Math.PI) / 180)),
          7,
        ),
        c: a,
      })),
    ],
    // turned, only the dots move round: to the eye the same flower
    turns: [0],
    mirror: false,
  },
  // a ball in a bowl, a dot over them; a bowl stands, so no turn
  {
    make: (a, b, z) => [
      { draw: circle(50, 46, 17), c: b },
      { draw: semi(50, 54, 31, false), c: a },
      { draw: circle(76, 24, 8), c: z },
    ],
    turns: [0],
  },
  // a large quarter from a corner, a ring in the other
  {
    make: (a, b) => [
      { draw: quarter(74), c: a },
      { draw: ring(70, 70, 14, 9), c: b },
    ],
    mirror: false,
  },
  // three balls on a diagonal
  {
    make: (a, b, z) => [
      { draw: circle(29, 71, 13), c: a },
      { draw: circle(50, 50, 13), c: b },
      { draw: circle(71, 29, 13), c: z },
    ],
    mirror: false,
  },
  // a bow: two petals tip to tip, a dot at the knot
  {
    make: (a, b, z) => [
      { draw: petal(270, 1.5), c: a },
      { draw: petal(90, 1.5), c: b },
      { draw: circle(50, 50, 8), c: z },
    ],
    // a half turn is the other colours
    turns: [0, 90],
    mirror: false,
  },
  // an orbit: a thin ring, a ball on it, a ball in the middle
  {
    make: (a, b, z) => [
      { draw: ring(50, 50, 30, 10), c: a },
      { draw: circle(50, 50, 13), c: z },
      { draw: circle(72, 28, 11), c: b },
    ],
    mirror: false,
  },
];

/** How far a shadow falls, in the box's hundredths. */
const DROP = 4.5;

/** A face's parts: composition, the two colours in order, the third, a turn, a mirror, the tint, and the small variation. */
export interface Spec {
  c: number;
  a: string;
  b: string;
  z: string;
  turn: number;
  mirror: boolean;
  t: number;
  v: number;
}

/** A face drawn from its parts: the picture (an SVG) and its disc's tint. */
export function drawFace(s: Spec): { svg: string; d1: string; d2: string } {
  const comp = compositions[s.c] as (typeof compositions)[number];
  const marks = comp.make(s.a, s.b, s.z, s.v);
  // a quarter turn and a mirror, about the middle
  const place = `rotate(${s.turn} 50 50)${s.mirror ? " matrix(-1 0 0 1 100 0)" : ""}`;
  // each shape on its own shadow, straight down whatever the turn, the later ones' shadows falling on the earlier
  const body = marks
    .map(
      (m) =>
        `<g transform="translate(0 ${DROP})"><g transform="${place}">${m.draw(dark(m.c))}</g></g><g transform="${place}">${m.draw(m.c)}</g>`,
    )
    .join("");
  const [d1, d2] = tints[s.t] as [string, string];
  return { svg: `<svg viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`, d1, d2 };
}

/** Each composition's turns and mirrors that look different from one another (checked by drawing every face: faces.mjs):
 * [degrees, mirrored]. */
const orients: [number, boolean][][] = compositions.map((c) =>
  (c.turns ?? [0, 90, 180, 270]).flatMap(
    (t) =>
      (c.mirror === false
        ? [[t, false]]
        : [
            [t, false],
            [t, true],
          ]) as [number, boolean][],
  ),
);

/** Whether a composition has a third colour. */
const third = compositions.map((c) => c.make("#a", "#b", "#z", 0.5).some((m) => m.c === "#z"));

/** The faces in the order they are given, most different first: blocks of a kind, each a turn (o) and a third colour (z),
 * all of them six times over (k), each face's tint turning by one from pass to pass, so every face meets every tint
 * once, and the first faces given already stand on discs of all six hues. A block is only made when a face in it is
 * asked for (every page draws faces, a few of the 62400). */
type Code = [c: number, p: number, z: number, o: number, t: number];
const most = Math.max(...orients.map((o) => o.length));
const kinds = paints.length - 2;
/** How many faces the block of turn o and third colour z holds (the same in every pass). */
const blockSize = (o: number, z: number): number =>
  compositions.reduce(
    (n, _, c) => n + (o < (orients[c] as unknown[]).length && (z === 0 || third[c]) ? pairs.length * 2 : 0),
    0,
  );
const blocks = new Map<number, Code[]>();
function block(k: number, o: number, z: number): Code[] {
  const key = (k * most + o) * kinds + z;
  let made = blocks.get(key);
  if (made) return made;
  made = [];
  for (let p = 0; p < pairs.length * 2; p++)
    for (let c = 0; c < compositions.length; c++)
      if (o < (orients[c] as unknown[]).length && (z === 0 || third[c]))
        made.push([c, p, z, o, (k + c + p + z + o) % tints.length]);
  // shuffled within its kind, the same way every time, so faces given one after another differ in colour too
  const r = prng(1 + k * 100 + o * 10 + z);
  for (let i = made.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [made[i], made[j]] = [made[j] as Code, made[i] as Code];
  }
  blocks.set(key, made);
  return made;
}
/** The code of face n (0 ≤ n < faceCount()). */
function codeAt(n: number): Code {
  let i = n;
  for (let k = 0; k < tints.length; k++)
    for (let o = 0; o < most; o++)
      for (let z = 0; z < kinds; z++) {
        const size = blockSize(o, z);
        if (i < size) return block(k, o, z)[i] as Code;
        i -= size;
      }
  throw new RangeError(`no face ${n}`);
}
let count = 0;

/** How many different faces there are. */
export function faceCount(): number {
  if (!count) for (let o = 0; o < most; o++) for (let z = 0; z < kinds; z++) count += tints.length * blockSize(o, z);
  return count;
}

/** The face with number `n` (0 the first). */
export function faceSpec(n: number): Spec {
  const all = faceCount();
  const [c, p, z, o, t] = codeAt(((n % all) + all) % all);
  const pair = pairs[p >> 1] as [string, string];
  const [a, b] = p & 1 ? ([pair[1], pair[0]] as [string, string]) : pair;
  const [turn, mirror] = (orients[c] as [number, boolean][])[o] as [number, boolean];
  return { c, a, b, z: paints.filter((x) => x !== a && x !== b)[z] as string, turn, mirror, t, v: prng(n + 1)() };
}

/** The compositions the player has just been shown, newest last: another face is none of them. */
const shownLately: number[] = [];

/** Another face for the player to ask for: a long step through the numbers each time, round to the start at the end,
 * until one unlike what they had: a composition not shown in the last eight, and other colours. `skip`: those taken. */
function anotherFace(from: number, skip: Set<number>): number {
  const all = faceCount();
  let n = from;
  const was = faceSpec(from);
  for (let tries = 0; tries < all; tries++) {
    n = (n + 4099) % all;
    if (skip.has(n)) continue;
    const s = faceSpec(n);
    if (!shownLately.includes(s.c) && s.a !== was.a && s.a !== was.b && s.b !== was.a && s.b !== was.b) return n;
  }
  return n;
}

/** Another face for the player, one nobody has: `ask` has the server give them face n, and the next is tried while
 * it says someone has it (`isTaken`), eight times at most; nor one of `taken` (the others the page shows: theirs stays
 * theirs). The face they have now, at the end. */
export async function takeAnother(
  from: number,
  taken: Iterable<number>,
  ask: (n: number) => Promise<number>,
  isTaken: (e: unknown) => boolean,
): Promise<number> {
  shownLately.push(faceSpec(from).c);
  if (shownLately.length > 8) shownLately.shift();
  const skip = new Set([from, ...taken]);
  for (let i = 0; i < 8; i++) {
    const n = anotherFace(from, skip);
    try {
      return await ask(n);
    } catch (e) {
      if (!isTaken(e)) throw e;
      skip.add(n);
    }
  }
  return from;
}

/** A face for someone the page has no number for: drawn from their name, the same every time. */
export function faceFromName(name: string): number {
  let n = 0;
  for (const c of name) n = (n * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return n % faceCount();
}
