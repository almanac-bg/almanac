// The Арена's server: JSON in, JSON out, the player from the session cookie, the same player as the rest of the game's
// (one with a profile: anyone else is sent to sign in). The server keeps everything that
// counts (internal/play, the Арена's files): the match's questions and clock, the others' answers, the points, the
// places, the опит, the boards; the page only shows them. A step of a match is tried again while the line is down for
// a moment, and a reveal asked for before the question's time is over for everyone waits and asks again.

/** A point on the опит line: when (ms), how much after it, the place in the match, what it moved, and the place in
 * Bulgaria it was worth then. */
export interface Played {
  at: number;
  exp: number;
  place: number;
  d: number;
  rank: number | null;
}

/** Everything counted about the player's matches. */
export interface Stats {
  reached: [number, number, number]; // matches that reached the second round, the third, the final
  places: number[]; // newest first
  answers: number;
  right: number;
  timed: number; // answers given in time
  time: number; // their seconds, together
  fastest: number; // the fastest right answer, in seconds
  streak: number; // the most right in a row in one match
  cats: Record<string, [number, number]>; // right, asked
  doubles: [number, number]; // „Двойно“ taken, and right with it
  halves: number;
  points: number;
  bestRound: number;
  firsts: number; // questions where the player was the fastest right answer of all
  log: Played[]; // oldest first
}

export interface Me {
  name: string;
  face: number;
  exp: number;
  /** The опит as counted (exp is it whole), and whether in the first matches, when it moves twice as fast. */
  rating: number;
  new: boolean;
  /** The place in Bulgaria; null before the first match. */
  place: number | null;
  players: number;
  games: number;
  wins: number;
  finals: number;
  best: number;
  /** What leaving a match cost, said on the front page until the next match. */
  note: string | null;
}

export interface Home {
  me: Me;
  stats: Stats;
  online: number;
  /** The room gathering now: its seats taken, and the people in it (not the server's players); null with none open. */
  room: { n: number; people: { name: string; face: number; exp: number }[] } | null;
  /** The others the front page's ring shows: the server's players' names, and faces no player has (they come into the
   * room by them). */
  ring: { name: string; face: number }[];
}

export interface Seat {
  seat: number;
  name: string;
  exp: number;
  /** A person in their first matches. */
  new?: boolean;
  you?: boolean;
  /** Its face (none: one of the server's players in a room from before they had faces, drawn from the name). */
  face?: number;
  /** A person's seat, not one of the server's players. */
  person?: boolean;
  /** When it sat down, in ms since the room opened. */
  at: number;
}

/** A room gathering for a match: the seats taken so far, and when it starts (ms from now). */
export interface Room {
  id: string;
  seat: number;
  seats: Seat[];
  startsIn: number;
  /** No other person in the room: „Почни веднага“ is the player's to tap. */
  alone: boolean;
  started?: boolean;
}

export interface Question {
  cat: string;
  text: string;
  options: string[];
  tf: boolean;
}

export interface Next {
  over?: boolean;
  /** Not every person has asked yet: ask again after this many ms. */
  wait?: number;
  /** The question's number in the match: the answer, the half and the reveal say which question they are for. */
  n: number;
  /** When the question starts for everyone, in ms from now (below nought: it started that long ago). */
  startsIn?: number;
  round: number;
  k: number;
  final: boolean;
  q: Question;
  /** When each of the server's players answers (null: it lets the clock run out). */
  plans: { seat: number; at: number | null }[];
}

export interface Done {
  place: number;
  move: number;
  from: number;
  exp: number;
  /** The опит as counted after it (exp is it whole). */
  rating: number;
  rank: number | null;
  rankFrom: number | null;
}

export interface Pick {
  seat: number;
  pick: number | null;
  right: boolean;
  at: number | null;
  gain: number;
}

export interface Reveal {
  right: number;
  picks: Pick[];
  first: boolean;
  point: number | null;
  pts: [number, number] | null;
  duel: [number, number] | null;
  cut: { seat: number; place: number }[] | null;
  winner: number | null;
  done: Done | null;
  /** The people who have left the match (or were taken out of it, gone quiet): their places, at the last of those in. */
  left?: { seat: number; place: number }[];
}

export interface BoardRow {
  place: number;
  name: string;
  face: number;
  exp: number;
  you: boolean;
}

export interface Board {
  players: number;
  top: BoardRow[];
  me: { place: number; exp: number } | null;
  around: BoardRow[];
  up?: number;
  /** The place `up` more опит would reach (places can be shared), with `up`. */
  upTo?: number;
  win?: number;
  friends: Omit<BoardRow, "place">[];
}

/** An error the player can read: the server's own words, or the line's. */
export class ArenaError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    // the name the error reporter knows for a request that failed and has said so (lib/errors.ts)
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const offline = "Няма връзка със сървъра. Провери връзката си с интернет и опитай пак.";
const ours = "Нещо се обърка при нас. Опитай пак.";
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One call; `timeout`: how long its answer is waited for before it's taken as no line (none: as long as the browser
 * waits). */
async function once<T>(method: string, path: string, body?: unknown, timeout?: number): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: timeout ? AbortSignal.timeout(timeout) : undefined,
    });
  } catch {
    throw new ArenaError("offline", offline, 0);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    if (res.ok) throw new ArenaError("offline", offline, 0);
  }
  if (!res.ok) {
    const e = (data ?? {}) as { error?: string; message?: string };
    throw new ArenaError(e.error ?? "server", e.message ?? ours, res.status);
  }
  return data as T;
}

/** A call, tried again while the line is down for a moment (`tries`): only for what the server takes twice as once.
 * The Арена is for players with a profile: one signed out (or a guest of the day's issue) goes to sign in, and comes
 * back here. */
async function call<T>(method: string, path: string, body?: unknown, tries = 1): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await once<T>(method, path, body);
    } catch (e) {
      if (e instanceof ArenaError && (e.status === 401 || e.code === "profile_needed")) {
        location.replace("/signin?to=arena");
        throw e;
      }
      const down = e instanceof ArenaError && (e.status === 0 || e.status >= 500);
      if (!down || i + 1 >= tries) throw e;
      await sleep(400 * 2 ** i);
    }
  }
}

export const arena = {
  /** `look`: the player has the front page open (a room opening waits for one who just came); not the refresh. */
  home: (look = false) =>
    look ? call<Home>("GET", "/api/arena?look=1", undefined, 3) : call<Home>("GET", "/api/arena", undefined, 3),
  board: () => call<Board>("GET", "/api/arena/board", undefined, 3),
  face: (face: number) => call<{ face: number }>("PATCH", "/api/me/face", { face }),
  start: (seated: string[], faces: number[]) => call<Room>("POST", "/api/arena/matches", { seated, faces }),
  room: (id: string) => call<Room>("GET", `/api/arena/matches/${encodeURIComponent(id)}/room`, undefined, 3),
  startNow: (id: string) => call<Room>("POST", `/api/arena/matches/${encodeURIComponent(id)}/start`, {}, 2),
  answered: (id: string) =>
    call<{ seats: number[]; gone?: number[] }>(
      "GET",
      `/api/arena/matches/${encodeURIComponent(id)}/answered`,
      undefined,
      1,
    ),
  next: (id: string) => call<Next>("POST", `/api/arena/matches/${encodeURIComponent(id)}/next`, {}, 4),
  half: (id: string, n: number) =>
    call<{ gone: number[] }>("POST", `/api/arena/matches/${encodeURIComponent(id)}/half`, { n }, 3),
  /** An answer, sent again while it doesn't get through (no line, the server for a moment, whether the browser knows it
   * or not) and the question still takes it (`open`): within a second each time, each send's reply waited for a
   * moment (longer each time: a slow line's still comes), so that a dead line is tried again in time. The server takes
   * it twice as once. */
  async answer(id: string, n: number, pick: number, at: number, double: boolean, open: () => boolean): Promise<object> {
    for (let i = 0; ; i++) {
      try {
        const path = `/api/arena/matches/${encodeURIComponent(id)}/answer`;
        return await once<object>("POST", path, { n, pick, at, double }, Math.min(1500 * 1.5 ** i, 6000));
      } catch (e) {
        const down = e instanceof ArenaError && (e.status === 0 || e.status >= 500);
        if (!down || !open()) throw e;
        await sleep(Math.min(250 * 2 ** i, 1000));
      }
    }
  },
  /** The outcome, once the question's time is over for everyone: asked again while the server says it's too early. */
  async reveal(id: string, n: number): Promise<Reveal> {
    for (let i = 0; ; i++) {
      try {
        return await call<Reveal>("POST", `/api/arena/matches/${encodeURIComponent(id)}/reveal`, { n }, 4);
      } catch (e) {
        if (!(e instanceof ArenaError && e.code === "too_early") || i >= 80) throw e;
        await sleep(250);
      }
    }
  },
  finish: (id: string) =>
    call<{ done: Done; places: { seat: number; place: number }[] }>(
      "POST",
      `/api/arena/matches/${encodeURIComponent(id)}/finish`,
      {},
      4,
    ),
  leave: (id: string) =>
    call<{ done: Done | null }>("POST", `/api/arena/matches/${encodeURIComponent(id)}/leave`, {}, 3),
  /** Leaving as the page goes (closed, reloaded): the browser sends it after the page is gone. */
  leaveAsGone(id: string): void {
    try {
      // no body: a JSON one is refused by some browsers in a beacon, and leaving needs none
      navigator.sendBeacon(`/api/arena/matches/${encodeURIComponent(id)}/leave`);
    } catch {
      // nothing to do: the server counts a match left open as left when the player comes back
    }
  },
};
