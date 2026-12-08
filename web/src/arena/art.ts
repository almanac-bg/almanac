// The Арена's pictures: the boards' cup, Microsoft's Fluent Emoji in their 3D style (192 px WebP, MIT: its licence in
// vendor/fluent3d), and the jokers' icons: „50 на 50“ from Phosphor's filled set (MIT: vendor/phosphor), „Двойно“
// drawn here as a struck ×2 (no library has the joker's own sign).

import trophyImg from "./vendor/fluent3d/1f3c6.webp";

/** The boards' cup, a data URL. */
export const trophy = trophyImg;

const double = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.6 6.6h3.6l2 3.3 2-3.3h3.6l-3.7 5.6 3.9 5.6h-3.6l-2.2-3.5-2.2 3.5H2.4l3.9-5.6zM15.4 10c.2-2.2 1.8-3.6 4-3.6 2.3 0 3.8 1.4 3.8 3.3 0 1.5-.8 2.6-2.4 3.9l-1.5 1.3h4v2.9h-8.2v-2.4l3.9-3.4c1-.9 1.3-1.4 1.3-2 0-.6-.4-1-1-1-.7 0-1.1.5-1.1 1.2z"/></svg>`;

// Phosphor's circle-half (fill)
const half = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24ZM40,128a88.1,88.1,0,0,1,88-88V216A88.1,88.1,0,0,1,40,128Z"/></svg>`;

/** The jokers' icons, whole SVGs filled with the current colour. */
export const icons: Record<string, string> = { double, half };
