// The Арена's server: JSON in, JSON out, the player from the session cookie, the same player as the rest of the game's
// (a guest is made at once for a browser that has none, as the game's own pages do). The server keeps everything that
// counts (internal/play, the Арена's files): the match's questions and clock, the others' answers, the points, the
// places, the опит, the boards; the page only shows them. A step of a match is tried again while the line is down for
// a moment, and a reveal asked for before the question's time is over for everyone waits and asks again.

/** A point on the опит line: when (ms), how much after it, the place in the match (0: a day away took some), what it
 * moved, and the place in Bulgaria it was worth then. */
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
  /** The place in Bulgaria; null before the first match. */
  place: number | null;
  players: number;
  games: number;
  wins: number;
  finals: number;
  best: number;
  /** Time away, said once: the days, and the опит it took. */
  away: [number, number] | null;
  /** What leaving a match cost, said on the front page until the next match. */
  note: string | null;
}

export interface Home {
  me: Me;
  stats: Stats;
  online: number;
}

export interface Seat {
  seat: number;
  name: string;
  exp: number;
  you: boolean;
}

export interface Question {
  cat: string;
  text: string;
  options: string[];
  tf: boolean;
}

export interface Next {
  over?: boolean;
  round: number;
  k: number;
  final: boolean;
  q: Question;
  plans: { seat: number; at: number }[];
}

export interface Done {
  place: number;
  move: number;
  from: number;
  exp: number;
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

async function once<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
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

/** A call, with a guest made first when the browser has no player yet, and tried again while the line is down for a
 * moment (`tries`): only for what the server takes twice as once. */
async function call<T>(method: string, path: string, body?: unknown, tries = 1): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await once<T>(method, path, body);
    } catch (e) {
      if (e instanceof ArenaError && e.status === 401 && i === 0) {
        await once("POST", "/api/guest");
        continue;
      }
      const down = e instanceof ArenaError && (e.status === 0 || e.status >= 500);
      if (!down || i + 1 >= tries) throw e;
      await sleep(400 * 2 ** i);
    }
  }
}

export const arena = {
  home: () => call<Home>("GET", "/api/arena", undefined, 3),
  board: () => call<Board>("GET", "/api/arena/board", undefined, 3),
  face: (face: number) => call<{ face: number }>("POST", "/api/arena/face", { face }),
  start: (seated: string[]) => call<{ id: string; seats: Seat[] }>("POST", "/api/arena/matches", { seated }),
  next: (id: string) => call<Next>("POST", `/api/arena/matches/${encodeURIComponent(id)}/next`, {}, 4),
  half: (id: string) => call<{ gone: number[] }>("POST", `/api/arena/matches/${encodeURIComponent(id)}/half`, {}, 3),
  answer: (id: string, pick: number, at: number, double: boolean) =>
    call<object>("POST", `/api/arena/matches/${encodeURIComponent(id)}/answer`, { pick, at, double }, 4),
  /** The outcome, once the question's time is over for everyone: asked again while the server says it's too early. */
  async reveal(id: string): Promise<Reveal> {
    for (let i = 0; ; i++) {
      try {
        return await call<Reveal>("POST", `/api/arena/matches/${encodeURIComponent(id)}/reveal`, {}, 4);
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
