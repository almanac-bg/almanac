// The Арена's sound, made in the browser. Two pieces loop, each where it belongs, and nothing plays under a question:
// - „Площад“, outside a game (the arena's front, the player's page, the boards, after a result): unhurried, in D major,
//   90 a minute, 32 bars in four parts (the theme, a turn, the theme again with bells, a quiet bridge), so it doesn't
//   wear; it goes on from page to page, and comes back softly a few seconds after a game's last call.
// - „Сбор“, while the room fills: A minor, 118 a minute, built by the room itself: a plucked arpeggio that opens as seats
//   fill, then the bass, the beat, the claps; a full room is a roll and one hit in A major (minor's answer, and the
//   dominant of the round's call in D), then quiet for the round.
//   Each new player's bell is in its key and on its beat.
// In a game the questions are played in quiet, with the clock's ticks, the others' answers and the hits of the moment;
// the Арена's theme, its own five notes, sounds at the moments that matter: short and higher at each round's start, low
// and in minor for the final, as a fanfare for a win, slow and soft for a fall.

let ctx: BaseAudioContext | null = null;
let master: GainNode;
let filt: BiquadFilterNode;
let musicBus: GainNode;
let drums: GainNode;
let duck: GainNode;
let sfxBus: GainNode;
let verb: GainNode;
let echo: GainNode;
let delay: DelayNode;
let noiseBuf: AudioBuffer;
let on = true;
try {
  on = localStorage.getItem("arena-sound") !== "off";
} catch {}

export const soundOn = () => on;

export function setSound(v: boolean): void {
  on = v;
  try {
    localStorage.setItem("arena-sound", v ? "on" : "off");
  } catch {}
  if (ctx) master.gain.setTargetAtTime(v ? 0.85 : 0, ctx.currentTime, 0.05);
  rest();
}

let woken = false;
/** Opens the audio and builds its mix, still silent: both take a tenth of a second and more, so they are done as the
 * page settles, not on the first tap (usually ИГРАЙ), which only lets it sound. */
export function prepare(): void {
  if (ctx) return;
  build(new AudioContext());
  timer = window.setInterval(tick, 25);
}

/** Starts the audio on a tap (browsers allow sound only after one). */
export function wake(): void {
  prepare();
  woken = true;
  rest();
  tick();
}

/** The audio sleeps while nothing can be heard (the sound off, the page hidden) and wakes again with it: an open output
 * and a clock running every 25 ms cost a phone its battery. */
function rest(): void {
  if (!(ctx instanceof AudioContext) || !woken) return;
  const quiet = !on || document.hidden;
  clearInterval(timer);
  if (quiet) {
    const c = ctx;
    // after the sound's own fade
    setTimeout(() => (!on || document.hidden) && c.state === "running" && c.suspend(), 200);
  } else {
    if (ctx.state !== "running") ctx.resume();
    timer = window.setInterval(tick, 25);
  }
}
document.addEventListener("visibilitychange", rest);

/** The mix: music and effects into a gentle compressor; a room and an echo that the instruments send to. */
function build(c: BaseAudioContext): void {
  ctx = c;
  {
    master = ctx.createGain();
    master.gain.value = on ? 0.85 : 0;
    master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.connect(master);
    filt = ctx.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.value = 20000;
    filt.Q.value = 0.5;
    filt.connect(comp);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.42;
    musicBus.connect(filt);
    drums = ctx.createGain();
    drums.gain.value = 0.85;
    drums.connect(musicBus);
    duck = ctx.createGain();
    duck.connect(musicBus);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.6;
    sfxBus.connect(comp);
    // A room: a soft reverb from decaying noise, darkened; and an echo, its time set by the piece.
    const len = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4;
        d[i] = lp * (1 - i / len) ** 3;
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    verb = ctx.createGain();
    verb.gain.value = 0.5;
    verb.connect(conv);
    conv.connect(musicBus);
    delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const dlf = ctx.createBiquadFilter();
    dlf.frequency.value = 2200;
    echo = ctx.createGain();
    echo.gain.value = 0.22;
    echo.connect(delay);
    delay.connect(dlf);
    dlf.connect(fb);
    fb.connect(delay);
    dlf.connect(musicBus);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }
}

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

function env(g: GainNode, t: number, a: number, peak: number, d: number): void {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

interface OscOpts {
  a?: number;
  to?: number;
  detune?: number;
}

function osc(type: OscillatorType, f: number, t: number, dur: number, peak: number, out: AudioNode, o: OscOpts = {}) {
  if (!ctx) return null;
  const s = ctx.createOscillator();
  const g = ctx.createGain();
  s.type = type;
  s.frequency.setValueAtTime(f, t);
  if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  if (o.detune) s.detune.value = o.detune;
  env(g, t, o.a ?? 0.005, peak, dur);
  s.connect(g);
  g.connect(out);
  s.start(t);
  s.stop(t + (o.a ?? 0.005) + dur + 0.05);
  return s;
}

function noise(
  t: number,
  dur: number,
  peak: number,
  out: AudioNode,
  type: BiquadFilterType,
  f: number,
  q = 0.7,
  a = 0.002,
) {
  if (!ctx) return;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const bf = ctx.createBiquadFilter();
  bf.type = type;
  bf.frequency.value = f;
  bf.Q.value = q;
  const g = ctx.createGain();
  env(g, t, a, peak, dur);
  s.connect(bf);
  bf.connect(g);
  g.connect(out);
  // from anywhere in the two seconds, round again at their end: a long burst is never cut off
  s.loop = true;
  s.start(t, Math.random() * 1.5);
  s.stop(t + a + dur + 0.05);
}

/** A filter that opens and closes once, for a note: into `out`, and into the room and the echo by `wet`. */
function voice(
  t: number,
  from: number,
  peakF: number,
  to: number,
  dur: number,
  q: number,
  out: AudioNode,
  wet = 0,
  ech = 0,
) {
  const f = (ctx as AudioContext).createBiquadFilter();
  f.type = "lowpass";
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(peakF, t + 0.015);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  f.connect(out);
  if (wet) {
    const w = (ctx as AudioContext).createGain();
    w.gain.value = wet;
    f.connect(w);
    w.connect(verb);
  }
  if (ech) {
    const e = (ctx as AudioContext).createGain();
    e.gain.value = ech;
    f.connect(e);
    e.connect(echo);
  }
  return f;
}

// ---------- the drums ----------

function kick(t: number, v = 1, depth = 0.35): void {
  osc("sine", 140, t, 0.38, 0.9 * v, drums, { to: 44 });
  osc("triangle", 900, t, 0.008, 0.12 * v, drums, { to: 200 });
  // the pump: what isn't drums ducks under the kick
  duck.gain.cancelScheduledValues(t);
  duck.gain.setValueAtTime(depth, t);
  duck.gain.linearRampToValueAtTime(1, t + 0.22);
}

function snare(t: number, v = 1): void {
  noise(t, 0.16, 0.3 * v, drums, "bandpass", 2400, 0.8);
  noise(t, 0.22, 0.14 * v, verb, "bandpass", 2000);
  osc("triangle", 210, t, 0.08, 0.25 * v, drums, { to: 170 });
}

function boomDrum(t: number, v = 1): void {
  osc("sine", 72, t, 1.1, 0.55 * v, drums, { to: 46 });
  noise(t, 0.6, 0.12 * v, verb, "lowpass", 300);
  noise(t, 0.3, 0.12 * v, drums, "bandpass", 850, 0.7); // heard on a phone too
}

// ---------- the instruments ----------

/** A deep round bass: a sine and a whisper of its octave. */
function subBass(t: number, m: number, dur: number, v = 1): void {
  osc("sine", hz(m), t, dur, 0.42 * v, duck, { a: 0.01 });
  osc("triangle", hz(m + 12), t, dur * 0.6, 0.05 * v, duck, { a: 0.01 });
}

/** An electric piano, by FM: a sine moved by a sine of its own pitch (the body) and a quick high one (the bell). */
function epiano(t: number, m: number, dur: number, v = 1): void {
  if (!ctx) return;
  const f = hz(m);
  const car = ctx.createOscillator();
  car.frequency.value = f;
  const amp = ctx.createGain();
  env(amp, t, 0.004, 0.075 * v, dur);
  const mod = ctx.createOscillator();
  mod.frequency.value = f;
  const mg = ctx.createGain();
  mg.gain.setValueAtTime(f * 1.6, t);
  mg.gain.exponentialRampToValueAtTime(f * 0.15, t + Math.min(dur, 0.9));
  const bell = ctx.createOscillator();
  bell.frequency.value = f * 14;
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(f * 1.2, t);
  bg.gain.exponentialRampToValueAtTime(1, t + 0.08);
  mod.connect(mg);
  mg.connect(car.frequency);
  bell.connect(bg);
  bg.connect(car.frequency);
  car.connect(amp);
  amp.connect(duck);
  const w = ctx.createGain();
  w.gain.value = 0.35;
  amp.connect(w);
  w.connect(verb);
  for (const o of [car, mod, bell]) {
    o.start(t);
    o.stop(t + dur + 0.1);
  }
}

/** A warm pad: detuned saws, well filtered, slow to swell, half in the room. */
function pad(t: number, notes: number[], dur: number, bright: number, v = 1): void {
  if (!ctx) return;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 500 + bright * 1400;
  f.Q.value = 0.3;
  f.connect(duck);
  const w = ctx.createGain();
  w.gain.value = 0.7;
  f.connect(w);
  w.connect(verb);
  for (const m of notes)
    for (const det of [-11, 0, 11])
      osc("sawtooth", hz(m), t, dur, 0.016 * v, f, { a: Math.min(0.6, dur * 0.3), detune: det });
}

/** Strings, played short: two saws and a filter, a little room. */
function strings(t: number, m: number, dur: number, v = 1): void {
  const f = voice(t, 900, 3200, 1100, dur, 0.6, duck, 0.4);
  osc("sawtooth", hz(m), t, dur, 0.04 * v, f, { a: 0.008, detune: -7 });
  osc("sawtooth", hz(m), t, dur, 0.04 * v, f, { a: 0.008, detune: 7 });
}

/** A brass stab: saws through a filter that blows open and closes. */
function brass(t: number, notes: number[], dur: number, v = 1): void {
  for (const m of notes) {
    const f = voice(t, 300, 2600, 700, dur, 1.2, duck, 0.3);
    osc("sawtooth", hz(m), t, dur, 0.05 * v, f, { a: 0.02, detune: -5 });
    osc("sawtooth", hz(m), t, dur, 0.04 * v, f, { a: 0.02, detune: 6 });
  }
}

type LeadKind = "saw" | "whistle" | "brass";

/** The melody's voice, with a slow vibrato. */
function lead(t: number, m: number, dur: number, kind: LeadKind, v = 1): void {
  if (!ctx) return;
  let s: OscillatorNode | null = null;
  if (kind === "saw") {
    const f = voice(t, 1800, 3400, 1600, dur, 1, duck, 0.25, 0.6);
    s = osc("sawtooth", hz(m), t, dur, 0.05 * v, f, { a: 0.012 });
    osc("sawtooth", hz(m), t, dur, 0.04 * v, f, { a: 0.012, detune: 10 });
    osc("triangle", hz(m - 12), t, dur, 0.04 * v, f, { a: 0.012 });
  } else if (kind === "whistle") {
    const f = voice(t, 3000, 3000, 2400, dur, 0.3, duck, 0.6, 0.6);
    s = osc("sine", hz(m), t, dur, 0.1 * v, f, { a: 0.03 });
    osc("triangle", hz(m + 12), t, dur, 0.012 * v, f, { a: 0.03 });
  } else {
    const f = voice(t, 500, 3000, 1200, dur, 1.5, duck, 0.35, 0.25);
    s = osc("sawtooth", hz(m), t, dur, 0.055 * v, f, { a: 0.03 });
    osc("sawtooth", hz(m), t, dur, 0.045 * v, f, { a: 0.03, detune: 8 });
  }
  if (s && dur > 0.25) {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = 5.5;
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(14, t + Math.min(dur, 0.5));
    lfo.connect(lg);
    lg.connect(s.detune);
    lfo.start(t);
    lfo.stop(t + dur + 0.05);
  }
}

// ---------- the theme ----------

type Note = [number, number, number]; // semitones from the key, beat, length in beats

/** The Арена's theme: up a chord to a long fifth, a turn through the sixth, home on the fifth. */
const theme: Note[] = [
  [-5, 0, 0.5],
  [0, 0.5, 0.5],
  [4, 1, 0.5],
  [7, 1.5, 1.5],
  [4, 3, 0.5],
  [9, 3.5, 0.5],
  [7, 4, 2.5],
];
const minor = (n: number) => (n === 4 ? 3 : n === 9 ? 8 : n);
const triad = (key: number, m = false) => [key, key + (m ? 3 : 4), key + 7];

export type Sting = "round" | "final" | "win" | "out";
let voices: GainNode[] = [];

/** Stops what a sting still has to play (the arena's call when the player is already in a game). */
export function hush(): void {
  if (!ctx) return;
  const c = ctx;
  for (const g of voices) {
    g.gain.setTargetAtTime(0, c.currentTime, 0.05);
    setTimeout(() => g.disconnect(), 400);
  }
  voices = [];
}

/** A moment's music. `n` is the round, for "round": each round's call is a tone higher than the last. */
export function sting(kind: Sting, n = 0): void {
  if (!ctx) return;
  const c = ctx;
  hush();
  // this sting's own lines into the mix, so that hush() can take them away
  const bus = c.createGain();
  bus.connect(musicBus);
  voices.push(bus);
  duck = c.createGain();
  duck.connect(bus);
  drums = c.createGain();
  drums.gain.value = 0.85;
  drums.connect(bus);
  const t0 = c.currentTime + 0.05;
  if (kind === "round") {
    const key = 62 + n * 2;
    const b = 0.13;
    theme.slice(0, 4).forEach(([s, at], i) => {
      brass(t0 + at * b, [key + s, key + s - 12], i === 3 ? b * 4 : b * 0.8, i === 3 ? 1.1 : 0.9);
      kick(t0 + at * b, 0.7, 0.8);
    });
    snare(t0 + 1.5 * b, 0.9);
    subBass(t0 + 1.5 * b, key - 24, b * 5, 0.9);
    noise(t0 + 1.5 * b, 1, 0.05, drums, "highpass", 6000, 0.5);
  } else if (kind === "final") {
    const key = 50;
    const b = 0.3;
    for (const [s, at, len] of theme) lead(t0 + at * b, key + minor(s) + 12, len * b * 0.95, "brass", 1.1);
    // an octave over it, soft: the call is low, and a phone plays little under 500 Hz
    for (const [s, at, len] of theme) lead(t0 + at * b, key + minor(s) + 24, len * b * 0.95, "brass", 0.5);
    for (const at of [0, 1.5, 3.5, 4]) boomDrum(t0 + at * b, at === 4 ? 1.1 : 0.8);
    pad(t0, triad(key - 12, true), b * 7, 0.25, 1.5);
    subBass(t0, key - 24, b * 7, 1);
    for (let i = 0; i < 8; i++) strings(t0 + (4 + i * 0.25) * b, key + 7 + (i % 2 ? 5 : 0), b * 0.22, 0.6);
  } else if (kind === "win") {
    const key = 65;
    const b = 0.2;
    for (const [s, at, len] of theme) lead(t0 + at * b, key + s + 12, len * b * 0.95, "brass", 1.1);
    for (const [s, at, len] of theme) strings(t0 + at * b, key + s, len * b * 0.9, 0.8);
    for (const at of [0, 1.5, 3, 4]) kick(t0 + at * b, 1, 0.7);
    for (const at of [1, 2, 3.5]) snare(t0 + at * b, 0.7);
    for (let i = 0; i < 6; i++) snare(t0 + (3 + i / 6) * b, 0.2 + i * 0.1);
    pad(t0 + 4 * b, [...triad(key - 12), key, key + 4], b * 8, 0.8, 1.5);
    subBass(t0 + 4 * b, key - 24, b * 6, 1);
    noise(t0 + 4 * b, 2.2, 0.08, drums, "highpass", 5500, 0.5);
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => {
      bellAt(hz(key + 12 + s), t0 + (4.5 + i * 0.22) * b, 0.6, 0.55);
    });
  } else {
    const key = 57;
    const b = 0.36;
    for (const [s, at, len] of theme.slice(0, 4)) epiano(t0 + at * b, key + minor(s), len * b * 1.4, 1.1);
    for (const m of triad(key - 12, true)) epiano(t0 + 1.5 * b, m, b * 5, 0.8);
    subBass(t0 + 1.5 * b, key - 24, b * 4, 0.6);
  }
}

/** Before an answer or a cut: a rising sweep for `sec` seconds, then a short silence for what comes. */
export function riser(sec: number): void {
  if (!ctx) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const bf = ctx.createBiquadFilter();
  bf.type = "bandpass";
  bf.Q.value = 2;
  bf.frequency.setValueAtTime(400, t);
  bf.frequency.exponentialRampToValueAtTime(6000, t + sec);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22, t + sec);
  g.gain.setValueAtTime(0.0001, t + sec + 0.01);
  s.connect(bf);
  bf.connect(g);
  g.connect(sfxBus);
  s.start(t);
  s.stop(t + sec + 0.05);
}

const N = (semi: number) => 220 * 2 ** (semi / 12);
let lastJoin = -1;
const S = () => (ctx ? ctx.currentTime : 0);
/** A soft bell: a sine and its octave, a touch of room. */
function bellAt(f: number, t: number, dur: number, v: number): void {
  osc("sine", f, t, dur, 0.14 * v, sfxBus);
  osc("sine", f * 2, t, dur * 0.5, 0.04 * v, sfxBus);
  osc("sine", f, t, dur, 0.05 * v, verb);
}

export const sfx = {
  tap: () => osc("sine", 1100, S(), 0.04, 0.08, sfxBus),
  /** The n-th seat taken: each a step higher up A minor (its first five notes, which sit over all four of „Сбор“'s
   * chords), so the filling room climbs; while „Сбор“ plays, on its next sixteenth. */
  join: (n = 1) => {
    const k = Math.floor((Math.max(1, n) - 1) / 2);
    // two who sit down together are two bells, a sixteenth apart, not one twice as loud
    let t = onBeat();
    if (t <= lastJoin + 0.01) t = lastJoin + (loop?.kind === "room" ? loop.s16 : 0.12);
    lastJoin = t;
    bellAt(hz(69 + 12 * Math.floor(k / 5) + ([0, 2, 3, 5, 7][k % 5] as number)), t, 0.16, 0.6);
  },
  pip: () => osc("sine", 1800 + Math.random() * 400, S(), 0.03, 0.025, sfxBus),
  whoosh: () => noise(S(), 0.35, 0.1, sfxBus, "bandpass", 1400, 0.6, 0.12),
  count: () => bellAt(N(24), S(), 0.25, 0.9),
  /** After 3, 2, 1: the start, an octave over the count and held, on a low beat, so it is plainly not a fourth count. */
  start: () => {
    const t = S();
    for (const [s, v] of [
      [36, 1],
      [43, 0.5],
      [48, 0.35],
    ] as const)
      bellAt(N(s), t, 0.9, v);
    osc("sine", 120, t, 0.28, 0.35, sfxBus, { to: 55 });
  },
  go: () => {
    const t = S();
    for (const [i, s] of [12, 19, 24, 31].entries()) bellAt(N(s), t + i * 0.04, 0.35, 0.7);
  },
  tick: () => {
    const t = S();
    osc("sine", 1300, t, 0.025, 0.06, sfxBus);
    osc("sine", 70, t, 0.1, 0.2, sfxBus, { to: 50 });
  },
  lock: () => {
    const t = S();
    bellAt(N(19), t, 0.08, 0.7);
    bellAt(N(26), t + 0.045, 0.12, 0.5);
  },
  right: () => {
    const t = S();
    for (const [i, s] of [19, 23, 26, 31].entries()) bellAt(N(s), t + i * 0.05, 0.3, 0.8);
  },
  wrong: () => {
    const t = S();
    osc("triangle", 220, t, 0.3, 0.12, sfxBus, { to: 140 });
    osc("triangle", 207, t + 0.12, 0.35, 0.1, sfxBus, { to: 120 });
    // the same two, two octaves up and soft: a phone's speaker gives back little under 500 Hz, and without them a wrong
    // answer was 20 dB quieter there than a right one
    osc("triangle", 880, t, 0.3, 0.1, sfxBus, { to: 560 });
    osc("triangle", 828, t + 0.12, 0.35, 0.08, sfxBus, { to: 480 });
  },
  points: () => osc("sine", N(31), S(), 0.04, 0.04, sfxBus),
  /** The cut: a deep low hit. */
  boom: () => {
    const t = S();
    osc("sine", 100, t, 1, 0.6, sfxBus, { to: 34 });
    noise(t, 0.7, 0.18, sfxBus, "lowpass", 700);
    // its body where a phone can play it
    noise(t, 0.4, 0.45, sfxBus, "bandpass", 900, 0.7);
  },
  fall: () => osc("sine", 1000, S(), 0.7, 0.04, sfxBus, { to: 160 }),
  level: () => {
    for (const [i, s] of [0, 7, 12, 19, 24].entries()) bellAt(N(s + 15), S() + i * 0.06, 0.25, 0.7);
  },
  /** A point in a final the player watches: two even notes, neither theirs nor lost. */
  mark: () => {
    const t = S();
    bellAt(N(22), t, 0.22, 0.7);
    bellAt(N(29), t + 0.08, 0.3, 0.6);
  },

  /** „Двойно“ taken: two bright notes, up. */
  double: () => {
    const t = S();
    bellAt(N(26), t, 0.15, 0.8);
    bellAt(N(38), t + 0.07, 0.35, 0.8);
  },
};

// ---------- the music that loops ----------

export type Piece = "home" | "room";

interface Loop {
  kind: Piece;
  bus: GainNode;
  duck: GainNode;
  drums: GainNode;
  /** The sixteenth to play next, from the piece's start, and when. */
  step: number;
  next: number;
  s16: number;
  /** The room: the sixteenth its fill began; the piece has played its last note. */
  fill: number;
  done: boolean;
}

const BPM: Record<Piece, number> = { home: 90, room: 118 };
const VOL: Record<Piece, number> = { home: 1, room: 0.9 };
let loop: Loop | null = null;
let want: Piece | null = null;
let wantAt = 0;
let timer = 0;
/** How full the room is, 0 to 1. */
let full = 0;

/** What plays now, outside a sting: a piece, after `after` seconds (a result's call first), or nothing. */
export function music(kind: Piece | null, after = 0): void {
  want = kind;
  wantAt = after > 0 ? performance.now() + after * 1000 : 0;
  if (kind === "room") full = 0;
  tick();
}

/** The room fills: the piece follows, its layers coming in at a quarter, a half and three quarters. */
export function roomLevel(f: number): void {
  full = Math.min(1, Math.max(0, f));
}

/** The room is full: a roll from the next sixteenth, a hit, and quiet (a second, then the round's call). */
export function roomFull(): void {
  full = 1;
  if (loop?.kind === "room" && loop.fill < 0) loop.fill = loop.step;
}

/** The time of the room's next sixteenth, for a bell to land on its beat; now, without it. */
function onBeat(): number {
  const now = S();
  if (!ctx || loop?.kind !== "room" || loop.done) return now;
  let t = loop.next;
  while (t - loop.s16 >= now) t -= loop.s16;
  return t;
}

function begin(kind: Piece): Loop {
  const c = ctx as BaseAudioContext;
  const bus = c.createGain();
  const fade = kind === "home" ? 2.5 : 0.05;
  bus.gain.setValueAtTime(0, c.currentTime);
  bus.gain.linearRampToValueAtTime(VOL[kind], c.currentTime + fade);
  bus.connect(musicBus);
  const d = c.createGain();
  d.connect(bus);
  const dr = c.createGain();
  dr.gain.value = 0.85;
  dr.connect(bus);
  // the echo in time with the piece: a dotted eighth
  delay.delayTime.setValueAtTime((60 / BPM[kind]) * 0.75, c.currentTime);
  return {
    kind,
    bus,
    duck: d,
    drums: dr,
    step: 0,
    next: c.currentTime + 0.08,
    s16: 60 / BPM[kind] / 4,
    fill: -1,
    done: false,
  };
}

function end(l: Loop, fade: number): void {
  const c = ctx as BaseAudioContext;
  const g = l.bus.gain;
  g.cancelScheduledValues(c.currentTime);
  g.setValueAtTime(g.value, c.currentTime);
  g.linearRampToValueAtTime(0, c.currentTime + fade);
  setTimeout(() => l.bus.disconnect(), (fade + 3) * 1000);
}

/** Every 25 ms: starts or ends a piece as wanted, and plays what falls in the next eighth of a second. */
function tick(): void {
  const c = ctx;
  if (!c || !(c instanceof AudioContext)) return;
  const have = loop && !loop.done ? loop.kind : null;
  if (want !== have && (!wantAt || performance.now() >= wantAt)) {
    if (loop) end(loop, want === "room" ? 0.3 : loop.done ? 1.5 : 1.2);
    loop = want ? begin(want) : null;
  }
  const l = loop;
  if (!l) return;
  // behind (a hidden page's slow timers): skip ahead rather than play the backlog at once
  while (l.next < c.currentTime - 0.05) {
    l.step++;
    l.next += l.s16;
  }
  while (!l.done && l.next < c.currentTime + 0.12) {
    if (on && !document.hidden) play(l);
    l.step++;
    l.next += l.s16;
  }
}

function play(l: Loop): void {
  const d = duck;
  const dr = drums;
  duck = l.duck;
  drums = l.drums;
  try {
    (l.kind === "home" ? home : room)(l, l.step, l.next);
  } finally {
    duck = d;
    drums = dr;
  }
}

/** A note held for `dur` (not one that dies away): up in `a`, easing a little, gone in `r` after. */
function held(
  type: OscillatorType,
  f: number,
  t: number,
  dur: number,
  peak: number,
  out: AudioNode,
  a = 0.01,
  r = 0.08,
) {
  const c = ctx as BaseAudioContext;
  const s = c.createOscillator();
  const g = c.createGain();
  s.type = type;
  s.frequency.value = f;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.setTargetAtTime(peak * 0.7, t + a, Math.max(0.05, dur * 0.5));
  g.gain.setTargetAtTime(0, t + dur, r / 3);
  s.connect(g);
  g.connect(out);
  s.start(t);
  s.stop(t + dur + r * 2 + 0.05);
}

/** The pieces' bass: a held sine for the body, and a filtered saw over it, so a phone's small speaker hears the line. */
function bass(t: number, m: number, dur: number, v = 1): void {
  held("sine", hz(m), t, dur, 0.2 * v, duck);
  const f = (ctx as BaseAudioContext).createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(900, t);
  f.frequency.setTargetAtTime(380, t, 0.08);
  f.Q.value = 0.7;
  f.connect(duck);
  held("sawtooth", hz(m), t, dur, 0.06 * v, f);
}

/** A bell for the music (not the effects): a sine, its octave, in the room. */
function mbell(t: number, m: number, dur: number, v = 1): void {
  osc("sine", hz(m), t, dur, 0.05 * v, duck);
  osc("sine", hz(m + 12), t, dur * 0.4, 0.012 * v, duck);
  osc("sine", hz(m), t, dur, 0.03 * v, verb);
}

function hat(t: number, v: number, open = false): void {
  noise(t, open ? 0.14 : 0.035, v, drums, "highpass", open ? 7000 : 8500, 0.7);
}

/** A plucked note: a saw and a square through a filter that closes at once. */
function pluck(t: number, m: number, dur: number, cut: number, v = 1): void {
  const f = voice(t, cut * 0.6, cut, Math.max(200, cut * 0.25), dur, 3, duck, 0.15, 0.25);
  osc("sawtooth", hz(m), t, dur, 0.032 * v, f, { a: 0.002 });
  osc("square", hz(m + 12), t, dur * 0.5, 0.008 * v, f, { a: 0.002 });
}

// The balance, measured part by part (each instrument's level while it plays, against the others): the tune on top,
// the chords and the bass under it, the drums light.
const mix = { bass: 0.55, ep: 3.2, pad: 3.2, tune: 4.5, bell: 3, snare: 7, hat: 4.5 };

// „Площад“: D major. A chord: its bass, its four notes (the root left to the bass).
interface Chord {
  b: number;
  v: number[];
}
const D: Chord = { b: 38, v: [54, 57, 61, 64] }; // D maj9
const Bm: Chord = { b: 35, v: [54, 57, 59, 62] }; // B m7
const G: Chord = { b: 43, v: [55, 59, 62, 66] }; // G maj7
const Asus: Chord = { b: 45, v: [55, 57, 62, 64] }; // A7 sus4
const A: Chord = { b: 45, v: [55, 57, 61, 64] }; // A7
const Em: Chord = { b: 40, v: [55, 59, 62, 64] }; // E m7
const Fsm: Chord = { b: 42, v: [54, 57, 61, 64] }; // F♯ m7
/** 32 bars: the theme (A), a turn (B), the theme with bells (A'), a quiet bridge (C). */
const form: Chord[] = [
  ...[D, Bm, G, Asus, D, Bm, G, A],
  ...[Em, Fsm, G, A, Bm, Fsm, G, Asus],
  ...[D, Bm, G, A, D, Bm, G, A],
  ...[G, A, Fsm, Bm, Em, Fsm, G, Asus],
];
/** The theme's answer, over D and Bm: down from the sixth to the root of B. */
const answer: Note[] = [
  [9, 0, 1],
  [7, 1, 0.5],
  [4, 1.5, 0.5],
  [2, 2, 1],
  [4, 3, 0.5],
  [2, 3.5, 0.5],
  [-3, 4, 3],
];
/** The turn's tune, bars 4–7 of B. */
const turn: Note[] = [
  [9, 0, 1.5],
  [7, 1.5, 0.5],
  [9, 2, 1],
  [12, 3, 1],
  [11, 4, 2],
  [9, 6, 1],
  [7, 7, 1],
  [7, 8, 1.5],
  [4, 9.5, 0.5],
  [2, 10, 2],
  [4, 12, 1],
  [2, 13, 3],
];

function home(_l: Loop, s: number, t: number): void {
  const beat = 60 / BPM.home;
  const intro = 2;
  const bar = Math.floor(s / 16);
  const st = s % 16;
  // two bars of chords alone, the first time
  if (bar < intro) {
    const ch = bar ? Bm : D;
    if (st === 0) {
      pad(t, ch.v, beat * 4.1, 0.15, 0.9 * mix.pad);
      for (const m of ch.v) epiano(t + 0.03 * ch.v.indexOf(m), m, beat * 3.6, 0.5 * mix.ep);
      bass(t, ch.b, beat * 3.8, 0.6 * mix.bass);
    }
    if (bar === 1 && st >= 8 && st % 2 === 0)
      mbell(t, (ch.v[(st - 8) / 2] as number) + 12, beat * 1.2, (0.5 + (st - 8) * 0.05) * mix.bell);
    return;
  }
  const b = bar - intro;
  const cyc = Math.floor(b / 32);
  const at = b % 32;
  const part = Math.floor(at / 8); // 0 A, 1 B, 2 A', 3 C
  const pb = at % 8;
  const ch = form[at] as Chord;
  const nextCh = form[(at + 1) % 32] as Chord;
  const key = 74;
  const sing = (notes: Note[], from: number, by: "whistle" | "ep", v: number, up = 0) => {
    // the notes that begin in this sixteenth, `from` beats into the part
    for (const [n, nb, len] of notes) {
      if (Math.round((from + nb) * 4) !== pb * 16 + st) continue;
      if (by === "whistle") lead(t, key + n + up, len * beat * 0.95, "whistle", v * mix.tune);
      else epiano(t, key + n + up, len * beat * 1.1, v * 1.6 * mix.tune);
      if (part === 2) mbell(t, key + n + up + 12, len * beat, 0.45 * mix.bell);
    }
  };
  // the pad, always, under everything
  if (st === 0) pad(t, ch.v, beat * 4.05, part === 3 ? 0.25 : 0.12, (part === 3 ? 1.1 : 0.55) * mix.pad);
  if (part === 3) {
    // the bridge: no drums but at its end, the chord rolled up in eighths, the bass held
    if (st % 2 === 0) {
      const v = ch.v;
      const arp = [v[0], v[1], v[2], v[3], (v[0] as number) + 12, v[3], v[2], v[1]] as number[];
      epiano(t, (arp[st / 2] as number) + 12, beat * 0.9, (st === 0 ? 0.7 : 0.5) * mix.ep);
    }
    if (st === 0) bass(t, ch.b, beat * 3.9, 0.75 * mix.bass);
    if (pb === 0 && st === 0) mbell(t, (ch.v[3] as number) + 24, beat * 3, 0.5 * mix.bell);
    if (pb === 6 && st % 8 === 0) kick(t, 0.35, 0.85);
    if (pb === 7) {
      if (st % 4 === 0) kick(t, 0.45, 0.8);
      if (st >= 8) snare(t, (0.06 + (st - 8) * 0.03) * mix.snare);
    }
    return;
  }
  // the bass
  const busy = part === 1;
  if (st === 0) bass(t, ch.b, beat * (busy ? 1 : 1.4), 0.85 * mix.bass);
  if (busy && (st === 6 || st === 8)) bass(t, ch.b + (st === 6 ? 12 : 0), beat * (st === 6 ? 0.45 : 1), 0.7 * mix.bass);
  if (!busy && st === 10) bass(t, ch.b, beat * 0.45, 0.7 * mix.bass);
  if (st === 14)
    bass(t, nextCh.b === ch.b ? ch.b + 7 : nextCh.b + (nextCh.b > ch.b ? -2 : 2), beat * 0.25, 0.55 * mix.bass);
  // the electric piano's chords
  const comp = busy ? [0, 3, 8, 11, 14] : [0, 6, 10];
  const ci = comp.indexOf(st);
  if (ci >= 0) {
    const len = busy ? (st === 14 ? 0.3 : 0.6) : [1.4, 0.4, 1.2][ci];
    const v = busy ? [0.7, 0.45, 0.6, 0.45, 0.4][ci] : [0.8, 0.5, 0.6][ci];
    ch.v.forEach((m, i) => {
      epiano(t + i * 0.008, m, beat * (len as number), (v as number) * 0.55 * mix.ep);
    });
  }
  // the drums, light
  if (st === 0 || st === 8) kick(t, 0.42, 0.8);
  if (busy && st === 10) kick(t, 0.22, 0.9);
  if (st === 4 || st === 12) snare(t, 0.16 * mix.snare);
  if (st % 4 === 2) hat(t, 0.035 * mix.hat);
  else if (part !== 0 && st % 2 === 1) hat(t, 0.014 * mix.hat);
  // the tunes
  if (part === 0 || part === 2) {
    const by = cyc % 2 === (part === 0 ? 0 : 1) ? "whistle" : "ep";
    if (pb < 2) sing(theme, 0, by, 0.6);
    if (pb >= 4 && pb < 6) sing(answer, 16, by, 0.6);
    if (part === 2 && pb >= 6) sing(theme.slice(4), 24 - 3, "ep", 0.55);
  }
  if (part === 1) {
    if (pb % 2 === 0 && st === 0 && pb < 4) mbell(t, (ch.v[3] as number) + 12, beat * 2, 0.55 * mix.bell);
    if (pb >= 4) sing(turn, 16, cyc % 2 ? "whistle" : "ep", 0.55);
  }
}

// „Сбор“: A minor, Am – F – Dm – E, a bar each. Its balance, measured as the other's.
const rmix = { pluck: 6, pad: 2.5, bass: 0.5, kick: 0.6, snare: 3.2, hat: 3.5, strings: 6.5, hit: 3.5 };
const roomChords: Chord[] = [
  { b: 45, v: [57, 60, 64] },
  { b: 41, v: [57, 60, 65] },
  { b: 38, v: [57, 62, 65] },
  { b: 40, v: [56, 59, 64] },
];
const arpOrder = [0, 2, 1, 3, 0, 2, 1, 3, 0, 2, 1, 3, 1, 2, 3, 2];

function room(l: Loop, s: number, t: number): void {
  const beat = 60 / BPM.room;
  const st = s % 16;
  const ch = roomChords[Math.floor(s / 16) % 4] as Chord;
  const notes = [...ch.v, (ch.v[0] as number) + 12];
  const f = full;
  // the fill: six sixteenths of snare, rising, then the hit: A major after the bars of A minor, and a fifth over the
  // round's call in D, which answers it
  if (l.fill >= 0) {
    const k = s - l.fill;
    if (k < 6) {
      snare(t, (0.2 + k * 0.13) * rmix.snare);
      if (k % 2 === 0) kick(t, 0.6 + k * 0.06, 0.6);
      pluck(t, (notes[k % 4] as number) + 12, beat * 0.3, 2400 + k * 900, 0.9 * rmix.pluck);
      return;
    }
    kick(t, 1.2, 0.3);
    boomDrum(t, 1);
    noise(t, 2, 0.1, drums, "highpass", 5000, 0.5);
    brass(t, [57, 61, 64, 69], beat * 3, rmix.hit);
    bass(t, 45, beat * 3, rmix.bass * 1.5);
    mbell(t, 73, beat * 4, 2);
    l.done = true;
    want = null;
    return;
  }
  // always: the arpeggio, its filter opening as the room fills; a dark pad
  pluck(t, (notes[arpOrder[st] as number] as number) + 12, beat * 0.28, 700 + f * 3400, (0.7 + f * 0.3) * rmix.pluck);
  if (st === 0) pad(t, ch.v, beat * 4.05, 0.15 + f * 0.4, 0.7 * rmix.pad);
  if (f >= 0.25) {
    if (st === 0) bass(t, ch.b, beat * 0.45, 0.9 * rmix.bass);
    else if (st % 4 === 2) bass(t, ch.b, beat * 0.35, 0.7 * rmix.bass);
  }
  if (f >= 0.5) {
    if (st % 4 === 0) kick(t, 0.75 * rmix.kick, 0.55);
    if (st % 4 === 2) hat(t, 0.05 * rmix.hat, true);
  }
  if (f >= 0.75) {
    if (st === 4 || st === 12) snare(t, 0.45 * rmix.snare);
    if (st % 2 === 1) hat(t, 0.02 * rmix.hat);
    if (st === 0 || st === 10) for (const m of ch.v) strings(t, m + 12, beat * 0.35, (st ? 0.35 : 0.45) * rmix.strings);
  }
}

/** For checking by ear and by numbers: a piece, or a sting, played into a buffer instead of the speakers. */
export async function render(what: Piece | Sting, sec: number, sr = 44100): Promise<AudioBuffer> {
  const off = new OfflineAudioContext(2, Math.ceil(sr * sec), sr);
  build(off);
  if (what === "home" || what === "room") {
    const l = begin(what);
    full = 0;
    while (l.next < sec && !l.done) {
      if (what === "room") {
        // a room that fills over six seconds, then the roll
        if (l.next < 6) roomLevel(l.next / 6);
        else if (l.fill < 0) l.fill = l.step;
      }
      play(l);
      l.step++;
      l.next += l.s16;
    }
  } else sting(what, 0);
  const buf = await off.startRendering();
  ctx = null;
  return buf;
}
