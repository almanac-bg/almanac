// Pictures: the game's illustrations — the chapters and the streak's flame — drawn by hand as paths on a
// 64 × 64 grid, in one style, so that they belong together (web/DESIGN.md, Pictures).
//
// The style: flat shapes with depth, no outlines, lit from the top left. Every picture is painted from one ramp of
// its tone (the chapter's) with the night ink and white, so a picture always sits in the colours around
// it and follows the theme. The inks are classes coloured in app.css (.pic):
//
//   k0 night ink · k1 deep · k2 shade · k3 the tone itself · k4 light · k5 pale · kw white
//   ks a shadow over what's below · kh a light over it · kt a tint of the tone (a ground behind a picture)
//   l0–l5 the same inks as strokes (round ends, no fill): only for what is a line in life
//
// The rules a picture is drawn to (the light, how it reads small) are in DESIGN.md. A player's face isn't one of
// these: art/face.ts draws it.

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
/** A four-pointed sparkle. */
const sparkle = (cx: number, cy: number, R: number) => {
  const k = R * 0.16;
  return `M${cx} ${n(cy - R)}Q${n(cx + k)} ${n(cy - k)} ${n(cx + R)} ${cy}Q${n(cx + k)} ${n(cy + k)} ${cx} ${n(cy + R)}Q${n(cx - k)} ${n(cy + k)} ${n(cx - R)} ${cy}Q${n(cx - k)} ${n(cy - k)} ${cx} ${n(cy - R)}Z`;
};
/** A soft shadow under a shape: the same path, set down and right a little. */
const lift = (d: string, dy = 2.5): Layer => ["ks", d, `transform="translate(1 ${dy})"`];

// ---- Marks: pictures of what isn't a player or a chapter: the streak's flame.

const marks: Record<string, Layer[]> = {
  flame: [
    lift(
      "M32 6C34 15 46 21 46 37C46 47 40 54 32 54C24 54 18 47 18 38C18 31 21 26 25 22C25.5 27 27.5 30 30.5 31C29 24 29 14 32 6Z",
    ),
    [
      "k4",
      "M32 6C34 15 46 21 46 37C46 47 40 54 32 54C24 54 18 47 18 38C18 31 21 26 25 22C25.5 27 27.5 30 30.5 31C29 24 29 14 32 6Z",
    ],
    ["ks", "M32 6C34 15 46 21 46 37C46 47 40 54 32 54C38 50 41.5 44 40.5 36C39.5 26 33 18 32 6Z"],
    [
      "k5",
      "M32 22C33.5 29 41 32 41 41C41 47 37 51 32 51C27 51 23 47 23 42C23 37 25.5 34 28 32C28.5 36 30 37.5 32 38C31 33 30.5 27 32 22Z",
    ],
    [
      "kw",
      "M32 36C33 40 36.5 41.5 36.5 45.5C36.5 48.5 34.5 50.5 32 50.5C29.5 50.5 27.5 48.5 27.5 45.5C27.5 42.5 30.5 40.5 32 36Z",
    ],
    ["k5", C(15, 21, 1.6) + C(49.5, 15, 1.3) + C(51, 27, 1)],
  ],
};

// ---- Chapters: one picture each, on a soft disc of the chapter's tone, over the card (not on a tile of the tone), so
// the tone itself (k3) is the picture's main colour.

const ground: Layer = ["kt", C(32, 32, 30)];
/** A petal of the game's rosette (the logo: favicon.svg, ui.ts's rosette, the perfect game's mark), upright: turned about the
 * centre for the others, and pushed apart, the two on the right one way, the two on the left the other (the mark leans). */
export const petal = "M32 30.2C24.5 24.7 21.5 14.7 26 9.9c3.2-3.4 8.8-3.4 12 0 4.5 4.8 1.5 14.8-6 20.3z";

const chapters: Record<string, Layer[]> = {
  general: [
    ground,
    ["l3", "M32 2.5V6.5M12.5 10.5L15.5 13.5M51.5 10.5L48.5 13.5M5.5 28H9.5M54.5 28H58.5", 'stroke-width="2.6"'],
    [
      "k3",
      "M32 10C42.5 10 49 18 49 27C49 34 45 38 41.5 42C40 43.8 39.5 45.5 39.5 47.5H24.5C24.5 45.5 24 43.8 22.5 42C19 38 15 34 15 27C15 18 21.5 10 32 10Z",
    ],
    ["k4", "M32 14C40 14 45 20 45 27C45 32 42 35.5 39 39H25C22 35.5 19 32 19 27C19 20 24 14 32 14Z"],
    ["k5", C(32, 26, 7)],
    ["l1", "M27.5 41V34.5L29.7 31.5L32 34.5L34.3 31.5L36.5 34.5V41", 'stroke-width="1.8"'],
    ["kw", "M21.5 23.5C22.5 18.5 26 15.5 30 15C27 17.5 24.5 20.5 23.6 24.6Z"],
    ["k1", "M24 47H40V51Q40 53 38 53H26Q24 53 24 51Z"],
    ["k2", "M25 54H39V56.6Q39 58.6 37 58.6H27Q25 58.6 25 56.6Z"],
    ["k0", "M28.5 59H35.5Q34 61.6 32 61.6Q30 61.6 28.5 59Z"],
  ],
  science: [
    ground,
    ["k4", C(45, 21, 2.6) + C(50.5, 12.5, 1.9) + C(45.5, 5.5, 1.3)],
    ["kw", "M27.5 12V24L14 47C12 51 14.5 55.5 19 55.5H45C49.5 55.5 52 51 50 47L36.5 24V12Z"],
    ["k3", "M20.4 36H43.6L50 47C52 51 49.5 55.5 45 55.5H19C14.5 55.5 12 51 14 47Z"],
    ["k2", "M38.5 36H43.6L50 47C52 51 49.5 55.5 45 55.5H39C44.5 52.5 46 48 42.6 42.4Z"],
    ["k4", "M20.4 36H43.6L44.8 38H19.2Z"],
    ["k5", C(25.5, 47.5, 2.3) + C(32.5, 43, 1.5) + C(36.5, 49.5, 1.9)],
    ["kh", "M29.4 13.5H31.6V24.6L22 41H19.6L29.4 24.2Z"],
    ["ks", "M34 12H36.5V24L43.6 36H40.4L34 25Z"],
    ["k1", "M25 6.5H39Q40.6 6.5 40.6 8.1V10.4Q40.6 12 39 12H25Q23.4 12 23.4 10.4V8.1Q23.4 6.5 25 6.5Z"],
  ],
  history: [
    ground,
    ["l1", both((x) => `M${x(6.5)} 14C${x(15.5)} 13 ${x(17.5)} 18.5 ${x(13)} 25.5`), 'stroke-width="3"'],
    [
      "k3",
      "M26.5 9H37.5V11C37.5 14 36.5 15 36.5 17C36.5 19 47 23 47 34C47 44 40 51 35 56H29C24 51 17 44 17 34C17 23 27.5 19 27.5 17C27.5 15 26.5 14 26.5 11Z",
    ],
    ["ks", "M36.5 17C36.5 19 47 23 47 34C47 44 40 51 35 56H31.5C36.5 50 42 43 42 34C42 25 36 21 36.5 17Z"],
    ["k1", "M17.6 30H46.4C46.7 31.3 46.9 32.6 47 34V37.5H17V34C17.1 32.6 17.3 31.3 17.6 30Z"],
    ["k5", [21, 26.5, 32, 37.5, 43].map((x) => `M${x} 31.4L${x + 2.2} 33.75L${x} 36.1L${x - 2.2} 33.75Z`).join("")],
    ["kh", "M21.5 40C21.8 44.5 24.5 48.5 28 51.5C24 50 20.5 45.5 20 40Z"],
    ["k4", "M22 28C22.6 24 25.5 21.5 28.5 20.5C26.5 23 25 25.5 24.6 28Z"],
    [
      "k1",
      "M24.5 5.6H39.5Q40.6 5.6 40.6 6.7V8.4Q40.6 9.5 39.5 9.5H24.5Q23.4 9.5 23.4 8.4V6.7Q23.4 5.6 24.5 5.6ZM28 55.5H36L38 60.5H26Z",
    ],
  ],
  geography: [
    ground,
    ["l1", "M32 8A23.5 23.5 0 0 1 32 55", 'stroke-width="3"'],
    ["k3", C(30, 31.5, 19)],
    [
      "k1",
      "M16.5 25C18.5 18 25.5 14.5 30 16.5C33 18.5 29 21.5 31 25C33 28 28 31 24 30C21 33 23 38.5 20 41C15.5 37.5 14.5 30.5 16.5 25ZM35 34.5C38 31.5 43 32.5 45 35.5C46 40.5 42 45.5 38 47.5C36 44.5 37 40.5 34 38.5ZM36.5 15C39.5 14 43.5 17 44.5 20.5C41.5 21.5 38.5 19.5 36.5 15Z",
    ],
    ["ks", "M42.2 16.9A19 19 0 0 1 15.4 43.7A21.5 21.5 0 0 0 42.2 16.9Z"],
    ["kh", E(23, 21.5, 5, 2.6), 'transform="rotate(-35 23 21.5)"'],
    ["k2", C(32, 8, 2) + C(32, 55, 2)],
    ["k1", "M29.5 55H34.5V58.5H29.5ZM21 58.5H43Q45 58.5 45 60.5V62H19V60.5Q19 58.5 21 58.5Z"],
  ],
  movies: (() => {
    const arm = 'transform="rotate(-12 12 26.5)"';
    const board = "M12 29H52V52Q52 55 49 55H15Q12 55 12 52Z";
    return [
      ground,
      lift(board, 2),
      ["k1", board],
      ["k5", "M15.5 29H21.5L18 35.5H12V32ZM27.5 29H33.5L30 35.5H24ZM39.5 29H45.5L42 35.5H36ZM51.5 29H52V35.5H48Z"],
      ["k1", "M12 19H52V25.5H12Z", arm],
      [
        "k5",
        "M14.5 19H20.5L17 25.5H12V22ZM26.5 19H32.5L29 25.5H23ZM38.5 19H44.5L41 25.5H35ZM50.5 19H52V21.5L49.8 25.5H47Z",
        arm,
      ],
      ["k5", C(13.8, 27.3, 1.5)],
      ["l3", "M17.5 42H31M17.5 48H26.5", 'stroke-width="2.4"'],
      ["k3", "M37.5 39.5L46.5 45L37.5 50.5Z"],
      ["kh", "M12 35.5H52V37.3H12Z"],
    ] as Layer[];
  })(),
  music: (() => {
    // A record, and before it two notes on one beam: their heads, then their stems and the beam.
    const heads = E(39.6, 52, 4.4, 3.3) + E(53.2, 48, 4.4, 3.3);
    const stems = "M41.7 31H44V52H41.7ZM55.3 27H57.6V48H55.3ZM41.7 30.5L57.6 26.5V31.5L41.7 35.5Z";
    return [
      ground,
      ["k0", C(27, 30, 20.5)],
      ["l1", C(27, 30, 16.8) + C(27, 30, 13.6) + C(27, 30, 10.4), 'stroke-width="0.9"'],
      ["kh", "M10.5 22A18 18 0 0 1 19.5 13.6L21 16.5A15 15 0 0 0 13.5 23.5Z"],
      ["k3", C(27, 30, 7.2)],
      ["k5", C(27, 30, 1.6)],
      lift(heads + stems, 1.6),
      ["k3", heads],
      ["k3", stems],
      ["kw", E(38.2, 51, 1.6, 0.9) + E(51.8, 47, 1.6, 0.9)],
    ] as Layer[];
  })(),
  // A football as it is: a ball of twelve five-sided patches (and twenty six-sided ones between them), one of the
  // twelve turned a little up and left of the middle, seen from far (so what's near the rim is narrow).
  sports: (() => {
    const cx = 32;
    const cy = 31;
    const R = 23;
    const g = (1 + Math.sqrt(5)) / 2;
    type P = [number, number, number];
    const [ax, ay] = [0.42, -0.2];
    // The twelve corners of the solid the patches sit on, turned to face us.
    const corners: P[] = [];
    for (const a of [-1, 1])
      for (const b of [-g, g])
        for (const [x, y, z] of [
          [0, a, b],
          [a, b, 0],
          [b, 0, a],
        ] as P[]) {
          const [y1, z1] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
          corners.push([x * Math.cos(ay) + z1 * Math.sin(ay), y1, z1 * Math.cos(ay) - x * Math.sin(ay)]);
        }
    const near = (p: P, q: P) => Math.abs(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) - 2) < 0.01;
    /** A third of the way from one corner to its neighbour, on the ball, as a point of the picture: one that's
     * behind the ball is set on its rim. */
    const third = (p: P, q: P) => {
      const v = [0, 1, 2].map((i) => (p[i] ?? 0) + ((q[i] ?? 0) - (p[i] ?? 0)) / 3) as P;
      const k = v[2] > 0 ? Math.hypot(...v) : Math.hypot(v[0], v[1]);
      return `${n(cx + (R * v[0]) / k)} ${n(cy + (R * v[1]) / k)}`;
    };
    let patches = "";
    let seams = "";
    for (const p of corners) {
      if (p[2] < -0.3) continue;
      // Its five neighbours, in order around it: each next to the one before.
      const round = corners.filter((q) => near(p, q)).slice(0, 1);
      while (round.length < 5)
        round.push(corners.find((q) => near(p, q) && !round.includes(q) && near(q, round[round.length - 1] ?? p)) ?? p);
      patches += `M${round.map((q) => third(p, q)).join("L")}Z`;
      for (const q of round)
        if (q[2] > 0.3 && corners.indexOf(q) > corners.indexOf(p)) seams += `M${third(p, q)}L${third(q, p)}`;
    }
    return [
      ground,
      ["ks", E(32, 58.5, 15, 2.6)],
      ["kw", C(cx, cy, R)],
      ["l3", seams, 'stroke-width="1.2"'],
      ["k1", patches],
      ["ks", "M49.6 16A23 23 0 0 1 16.1 47.6A25 25 0 0 0 49.6 16Z"],
    ] as Layer[];
  })(),
  technology: [
    ground,
    lift(
      "M18 20H46C53 20 57 26 58.5 34L60 43C61 49.5 57 54 52 54C48 54 46 51 44 48L41.5 44H22.5L20 48C18 51 16 54 12 54C7 54 3 49.5 4 43L5.5 34C7 26 11 20 18 20Z",
    ),
    [
      "k3",
      "M18 20H46C53 20 57 26 58.5 34L60 43C61 49.5 57 54 52 54C48 54 46 51 44 48L41.5 44H22.5L20 48C18 51 16 54 12 54C7 54 3 49.5 4 43L5.5 34C7 26 11 20 18 20Z",
    ],
    ["kh", "M18 23H46C50 23 53 25 54.5 28H9.5C11 25 14 23 18 23Z"],
    [
      "ks",
      "M5 40C10 46 16 47 22.5 44L20 48C18 51 16 54 12 54C7 54 3 49.5 4 43ZM59 40C54 46 48 47 41.5 44L44 48C46 51 48 54 52 54C57 54 61 49.5 60 43Z",
    ],
    ["k1", "M15 30.5H19V34.5H23V38.5H19V42.5H15V38.5H11V34.5H15Z"],
    ["k1", C(45, 31.5, 2.7) + C(50.5, 37, 2.7)],
    ["k5", C(39.5, 37, 2.7) + C(45, 42.5, 2.7)],
    ["k2", "M27.5 33H31V35.2H27.5ZM33 33H36.5V35.2H33Z"],
    ["k4", sparkle(51, 9.5, 5.5)],
  ],
  literature: [
    ground,
    ["k3", "M33.6 32.9C27.8 26 37.9 11.8 48 8.5Z"],
    ["k2", "M33.6 32.9C42.4 34.6 49.9 19 48 8.5Z"],
    ["l5", "M43.5 27.1L41.5 23.4M46.7 20.9L45 17.4M35.7 18.5L39.9 18.4", 'stroke-width="1.1"'],
    ["l1", "M30 39L48 8.5", 'stroke-width="1.4"'],
    ["k2", "M26.5 33.5H37.5Q38.5 33.5 38.5 34.5V39H25.5V34.5Q25.5 33.5 26.5 33.5Z"],
    lift(
      "M24.5 38.5H39.5C43 38.5 45 40.5 45.6 43.5L47 52.5C47.5 55.8 45.2 58.5 42 58.5H22C18.8 58.5 16.5 55.8 17 52.5L18.4 43.5C19 40.5 21 38.5 24.5 38.5Z",
    ),
    [
      "k1",
      "M24.5 38.5H39.5C43 38.5 45 40.5 45.6 43.5L47 52.5C47.5 55.8 45.2 58.5 42 58.5H22C18.8 58.5 16.5 55.8 17 52.5L18.4 43.5C19 40.5 21 38.5 24.5 38.5Z",
    ],
    ["k3", "M22.6 45.5H41.4L42.4 52.5H21.6Z"],
    ["l1", "M27 49H37", 'stroke-width="1.4"'],
    ["kh", "M20.6 42.6C21.2 41 22.2 40.4 23.4 40.4L21.6 55.6H19.6Z"],
  ],
  nature: [
    ground,
    [
      "k3",
      both(
        (x) =>
          `M${x(2)} 30C${x(6)} 16 ${x(18)} 8 ${x(25)} 11C${x(30)} 13 ${x(28)} 24 ${x(22)} 29C${x(16)} 33 ${x(8)} 33 ${x(2)} 30Z`,
      ),
    ],
    [
      "k2",
      both(
        (x) =>
          `M${x(2)} 33C${x(10)} 33 ${x(19)} 36 ${x(20)} 44C${x(21)} 51 ${x(14)} 56 ${x(9)} 54C${x(4)} 52 ${x(2)} 44 ${x(2)} 33Z`,
      ),
    ],
    ["kh", both((x) => `M${x(4)} 28C${x(8)} 18 ${x(16)} 12 ${x(22)} 13C${x(15)} 16 ${x(9)} 21 ${x(6)} 29Z`)],
    ["k5", both((x) => C(x(19), 18.5, 3.3) + C(x(12), 44, 2.5))],
    ["k4", both((x) => C(x(24.5), 15, 1.4) + C(x(9), 25, 1.6))],
    ["k0", E(32, 32, 2.4, 15.5) + C(32, 15, 3.1)],
    ["l0", "M31 12.5C29 7.5 26 5.5 22.5 5.5M33 12.5C35 7.5 38 5.5 41.5 5.5", 'stroke-width="1.4"'],
    ["k0", C(22.5, 5.5, 1.5) + C(41.5, 5.5, 1.5)],
  ],
  // „Микс“, every chapter at once: the game's own rosette, leaning, four answers and one of them right (the upper right,
  // gold on the mark), the lightest.
  mix: [
    ground,
    ...[45, 135, 225, 315].map(
      (deg): Layer => [
        deg === 45 ? "k4" : "k2",
        petal,
        `transform="translate(${deg === 45 || deg === 315 ? 1.8 : -1.8} 0) rotate(${deg} 32 32)"`,
      ],
    ),
  ],
};

const draw = (layers: Layer[]) =>
  layers.map(([ink, d, attrs]) => `<path class="${ink}" d="${d}"${attrs ? ` ${attrs}` : ""}/>`).join("");

/** Every picture's paths, by its id: "chapter-<id>" or the streak's "flame". */
export const pictures: Record<string, string> = {
  ...Object.fromEntries(Object.entries(chapters).map(([id, l]) => [`chapter-${id}`, draw(l)])),
  ...Object.fromEntries(Object.entries(marks).map(([id, l]) => [id, draw(l)])),
};
