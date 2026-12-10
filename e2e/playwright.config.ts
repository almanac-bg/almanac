// The browser tests: the game played as players play it, in Chromium, WebKit (Safari's engine) and Firefox, at a
// phone's size. They start the program on the public sample bank with a fresh database (where the real bank is here,
// with its longest orders and pairs added: bank.ts).
//
//   npx playwright test -c e2e                     all three engines
//   npx playwright test -c e2e --project=webkit    one (with `=`: a spec after it would read as a project)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { chromium, defineConfig, devices } from "@playwright/test";
import { testBank } from "./bank.ts";

// Each checkout (a worktree per session) gets a port of its own, so that several can run their tests at once;
// E2E_PORT and E2E_DB choose others.
const own =
  createHash("sha256")
    .update(import.meta.dirname)
    .digest()
    .readUInt16BE(0) % 800;
const port = Number(process.env.E2E_PORT) || 8100 + own;
const db = process.env.E2E_DB || "test-results/e2e.db";
// A fresh database each run. Playwright reads this file again in every worker: only the main process clears it, or a
// worker starting late would delete the database under the running server.
if (!process.env.TEST_WORKER_INDEX) {
  for (const f of [db, `${db}-wal`, `${db}-shm`, "test-results/mail"]) rmSync(f, { recursive: true, force: true });
  mkdirSync("test-results", { recursive: true });
}
const bankDir = testBank(!process.env.TEST_WORKER_INDEX);

// Chromium's tests run in Playwright's own Chromium, or, on a Mac without it, in Brave; BROWSER_PATH names another.
const brave = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const chromiumPath =
  process.env.BROWSER_PATH ||
  (!process.env.CI && !existsSync(chromium.executablePath()) && existsSync(brave) ? brave : undefined);

// The game's sounds stay in the browser: a test's taps would otherwise play them aloud on the machine running it. The
// audio still runs and every tone still starts (what layout.spec counts); only the speakers get nothing. WebKit has no
// such switch.
const quiet = { args: ["--mute-audio"] };
const quietFirefox = { "media.volume_scale": "0.0" };

export default defineConfig({
  testDir: ".",
  outputDir: "../test-results/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // On CI a test runs once more after failing, so the log tells a flaky test from a broken one; but one that passes
  // only on its retry still fails the run (and its trace is kept): main's red is the only place anyone sees it.
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 60_000,
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure", locale: "bg-BG" },
  projects: [
    { name: "chromium", use: { ...devices["Pixel 7"], launchOptions: { ...quiet, executablePath: chromiumPath } } },
    // WebKit plays with the device's less motion, as a player may: without a graphics card (CI has none) it draws the
    // stage's endless sweep of light anew in every frame, which a phone's graphics card only moves, and every page on
    // the stage went to a frame a second; the specs took five times as long and „Веднага“ ran out before its tap
    // (December 2026). The motion itself is played in Chromium and Firefox, and in WebKit where a spec asks for it.
    { name: "webkit", use: { ...devices["iPhone 15"], reducedMotion: "reduce" } },
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
        viewport: { width: 390, height: 844 },
        launchOptions: { firefoxUserPrefs: quietFirefox },
      },
    },
  ],
  webServer: {
    command: "go run ./cmd/build && go run ./cmd/almanac serve",
    cwd: "..",
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DEV: "1",
      ADDR: `127.0.0.1:${port}`,
      PUBLIC_URL: `http://127.0.0.1:${port}`,
      BANK_DIR: bankDir,
      DB_PATH: db,
      MAIL_DIR: "test-results/mail",
      // How players answered a question shows from its first answer, not its tenth or twentieth.
      CROWD_FROM: "1",
    },
  },
});
