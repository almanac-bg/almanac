// The specs' test: Playwright's, and two more things on every test. An error the page throws and no one catches (an
// exception or a rejected promise: what the page reports to /api/errors, and the server logs as "client error") fails
// the test that saw it, instead of passing with a line in the log nobody reads. A problem the page caught itself and
// reported (`reportProblem`, where "caught") is the page working as meant, and passes. And the other players a test
// opens (browser.newContext: a friend, a second device) go with it: Playwright closes only the test's own context, so
// each stayed open in the worker's browser for every test after, the game running in it (its clock, its asking, the
// stage's light), and WebKit, a dozen of them deep after friends.spec, drew a frame a second and let a page's first
// load wait out the test (CI, December 2026). And no page plays a sound aloud: Chromium and Firefox are muted by their
// launch (playwright.config.ts), but WebKit has no such switch, and its runs played the game's tones through the
// speakers of the Mac running them. Every live context's output goes through a gain of nought: the audio still runs
// and every tone still starts (what layout.spec counts).
import { test as base, expect } from "@playwright/test";

/** A page's audio, sent through a gain of nought (run in the page, before its scripts). */
function silence() {
  const muted = new WeakMap<BaseAudioContext, GainNode>();
  const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "destination")?.get;
  if (!real) return;
  Object.defineProperty(BaseAudioContext.prototype, "destination", {
    configurable: true,
    get(this: BaseAudioContext) {
      // Offline rendering only writes a buffer, never to the speakers. Keep its samples measurable (feel.spec).
      if (this instanceof OfflineAudioContext) return real.call(this);
      let gain = muted.get(this);
      if (!gain) {
        gain = new GainNode(this, { gain: 0 });
        gain.connect(real.call(this));
        muted.set(this, gain);
      }
      return gain;
    },
  });
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    this.muted = true;
    return play.call(this);
  };
}

export * from "@playwright/test";

export const test = base.extend<{ pageFaults: undefined; others: undefined; silent: undefined }>({
  silent: [
    async ({ context, browser }, use) => {
      await context.addInitScript(silence);
      // The other players a test opens hear nothing either.
      const { newContext } = browser;
      browser.newContext = async (o) => {
        const c = await newContext.call(browser, o);
        await c.addInitScript(silence);
        return c;
      };
      await use(undefined);
      browser.newContext = newContext;
    },
    { auto: true },
  ],
  pageFaults: [
    async ({ context }, use) => {
      const faults: string[] = [];
      context.on("request", (req) => {
        if (req.method() !== "POST" || new URL(req.url()).pathname !== "/api/errors") return;
        const r = req.postDataJSON() as { message?: string; where?: string } | null;
        if (r?.where !== "caught") faults.push(`${r?.message} (at ${r?.where})`);
      });
      await use(undefined);
      expect(faults, "errors the page threw").toEqual([]);
    },
    { auto: true },
  ],
  others: [
    async ({ browser }, use) => {
      const before = new Set(browser.contexts());
      await use(undefined);
      await Promise.all(browser.contexts().map((c) => (before.has(c) ? null : c.close())));
    },
    { auto: true },
  ],
});
