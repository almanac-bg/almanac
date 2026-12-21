// The clock's sound and the pause after an answer are local choices. Motion and text size follow the device.

import { signal } from "./dom.ts";

const tickKey = "almanac.tick";
const nextKey = "almanac.autoNext";

function read(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "on";
  } catch {
    return fallback; // storage refused (a private window): the default, for this visit
  }
}

function keep(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // Not kept: the choice holds for this visit.
  }
}

const calmQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

/** Less motion: no animations or transitions but the timer's. The device's own setting, and only it: the game asks
 * nothing of its own (Настройки had a switch nobody used). The script's movements ask it here; the style's, by the
 * same media query (app.css, at its end). */
export const calm = signal(!!calmQuery?.matches);
calmQuery?.addEventListener("change", (e) => calm.set(e.matches));
/** The clock's last seconds of a question (the other sounds have their own switch). */
export const tickOn = signal(read(tickKey, true));
/** Only between questions. The clock of a question already on screen is the server's as always. */
export const autoNext = signal(read(nextKey, true));

export function setAutoNext(on: boolean): void {
  autoNext.set(on);
  keep(nextKey, on);
}

/** How wide the page's column is in the text's own size (em): with large text on a phone, few words to a line. Under
 * 17 (none at the usual size, the narrowest phone's column is 18), rows that need more room give way to columns
 * (`tight` on <html>: app.css, Large text); under 13.5, the bar of places shows its pictures alone (`tighter`). Measured
 * here rather than asked by a container query in rem, which Chromium doesn't always ask again as the text's size
 * changes. Again as the column's width changes (a phone turned, a window resized) and as the text's size does. */
export function measure(): void {
  // The screen's column (app.ts: the frame's <main>), or the page before the frame is drawn.
  const app = document.getElementById("main") ?? document.getElementById("app");
  if (!app) return;
  const root = document.documentElement;
  const box = getComputedStyle(app);
  const width = app.clientWidth - Number.parseFloat(box.paddingLeft) - Number.parseFloat(box.paddingRight);
  const em = width / Number.parseFloat(getComputedStyle(root).fontSize);
  if (!(em > 0)) return; // not laid out (a page hidden at its start): as it was
  root.classList.toggle("tight", em < 17);
  root.classList.toggle("tighter", em < 13.5);
}

export function setTick(on: boolean): void {
  tickOn.set(on);
  keep(tickKey, on);
}

/** Follow changes to the window's size and to preferences shared with other tabs. */
export function watchPreferences(): void {
  window.addEventListener("storage", ({ key }) => {
    if (key === null || key === tickKey) tickOn.set(read(tickKey, true));
    if (key === null || key === nextKey) autoNext.set(read(nextKey, true));
  });
  measure();
  const app = document.getElementById("app");
  if (app && typeof ResizeObserver === "function") new ResizeObserver(measure).observe(app);
}
