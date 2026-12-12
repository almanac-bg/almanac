// Sharing the day: the share sheet where there is one (with the card where it takes a picture), else the text copied,
// else the text to copy by hand; the link asked for once; the text the issue, the score, the streak and the tiles.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardFile, cardPath, type SharedDay, shareCard, shareDay, shareWords, squares } from "./share.ts";

(globalThis as { location?: unknown }).location = { pathname: "/" };

const day: SharedDay = {
  issue: 9,
  points: 750,
  streak: 23,
  marks: [
    { right: true },
    { right: true },
    { right: false, close: true },
    { right: true },
    { right: false },
    { right: true },
    { right: true },
    { right: false },
    { right: true },
    { right: true },
  ],
};
const text = "АЛМАНАХ · Брой 9 · 750 точки · серия 23 дни\n■■◩■□■■□■■\nhttps://almanac.bg/d/9-k4f2m7qa";

/** The server, giving the link; what was asked of it. */
function serve(): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (path: string, init: RequestInit) => {
    asked.push(`${init.method} ${path}`);
    return new Response(JSON.stringify({ text: "the server's", url: "https://almanac.bg/d/9-k4f2m7qa" }), {
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return asked;
}

/** A browser that can share (`share`: what its sheet does; `files`: whether it takes a picture) and copy (`copy`). */
function browser(share?: (data: ShareData) => Promise<void>, copy?: (t: string) => Promise<void>, files = false): void {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      share,
      canShare: (d: ShareData) => files || !d.files,
      clipboard: { writeText: copy ?? (() => Promise.reject(new Error("no"))) },
    },
  });
}

test("the text: the issue, the score, the streak from three days, the tiles, the link whole (its scheme too: every messenger links it)", () => {
  assert.equal(shareWords(day, "https://almanac.bg/d/9-k4f2m7qa"), text);
  assert.equal(
    shareWords({ ...day, streak: 2 }, "https://almanac.bg/d/9-x").split("\n")[0],
    "АЛМАНАХ · Брой 9 · 750 точки",
  );
  // A national day says its date and name after the issue.
  assert.equal(
    shareWords({ ...day, national: "3 март · Освобождението" }, "https://almanac.bg/d/9-x").split("\n")[0],
    "АЛМАНАХ · Брой 9 · 3 март · Освобождението · 750 точки · серия 23 дни",
  );
  assert.equal(squares([{ right: true }, { right: false, void: true }, { right: false }]), "■□");
  // Близо is the upper left half (U+25E9), as the tiles draw it: apart from ■ at a glance, unlike the left half ◧.
  assert.equal(squares([{ right: false, close: true }]), "◩");
});

test("shared with the sheet where there is one, the link asked for once", async () => {
  const asked = serve();
  const sent: ShareData[] = [];
  browser(async (d) => void sent.push(d));
  assert.equal(await shareDay(1, day), "shared");
  assert.equal(await shareDay(1, day), "shared");
  assert.deepEqual(sent, [{ text }, { text }]);
  assert.deepEqual(asked, ["POST /api/runs/1/share"]);
});

test("the text never goes with the card (an app given both may drop the link); the card goes alone, where it can", async () => {
  serve();
  const card = new File(["png"], "almanah.png", { type: "image/png" });
  const sent: ShareData[] = [];
  browser(async (d) => void sent.push(d), undefined, true);
  await shareDay(4, day);
  assert.equal(await shareCard(card), "shared");
  browser(async (d) => void sent.push(d), undefined, false);
  assert.equal(await shareCard(card), "cancelled");
  assert.deepEqual(sent, [{ text }, { files: [card] }]);
});

test("the card is the server's, by the issue, the shape as play.Share spells it and the points; none where it isn't given", async () => {
  const marks = [{ right: true }, { right: false, close: true }, { right: false, void: true }, { right: false }];
  assert.equal(cardPath(9, marks, 150), "/card/9-1230-150.png");
  const asked: string[] = [];
  globalThis.fetch = (async (path: string) => {
    asked.push(path);
    return new Response("png", { headers: { "Content-Type": "image/png" } });
  }) as typeof fetch;
  const file = await cardFile(9, marks, 150);
  assert.deepEqual([file?.name, file?.type, asked], ["almanah-9.png", "image/png", ["/card/9-1230-150.png"]]);
  globalThis.fetch = (async () => new Response("no", { status: 404 })) as typeof fetch;
  assert.equal(await cardFile(9, marks, 150), null);
  // Past the server's budget, the site's picture in the card's place: a preview shows it, but it isn't the day's.
  globalThis.fetch = (async () =>
    new Response("png", { headers: { "Content-Type": "image/png", "X-Stand-In": "1" } })) as typeof fetch;
  assert.equal(await cardFile(9, marks, 150), null);
});

test("the sheet closed without a choice is nothing; refused, the text is copied", async () => {
  serve();
  const abort = Object.assign(new Error("closed"), { name: "AbortError" });
  const copied: string[] = [];
  browser(
    () => Promise.reject(abort),
    async (t) => void copied.push(t),
  );
  assert.equal(await shareDay(2, day), "cancelled");
  assert.equal(copied.length, 0);
  const refused = Object.assign(new Error("no"), { name: "NotAllowedError" });
  browser(
    () => Promise.reject(refused),
    async (t) => void copied.push(t),
  );
  assert.equal(await shareDay(2, day), "copied");
  assert.deepEqual(copied, [text]);
});

test("without a sheet the text is copied, and where it can't be, given to copy by hand", async () => {
  serve();
  const copied: string[] = [];
  browser(undefined, async (t) => void copied.push(t));
  assert.equal(await shareDay(3, day), "copied");
  assert.deepEqual(copied, [text]);
  browser();
  assert.deepEqual(await shareDay(3, day), { text });
});
