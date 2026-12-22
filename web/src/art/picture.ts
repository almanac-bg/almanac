// A picture from the game's illustrations (art/pictures.ts): an <svg> of one of them.

import { pictures, smallPictures } from "./pictures.ts";

const svgNS = "http://www.w3.org/2000/svg";

/** Two cards for a statement. Equal weight for both answers, and no illustration that could suggest one. */
export function statementCards(): SVGSVGElement {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "statement-cards");
  svg.setAttribute("viewBox", "0 0 144 106");
  svg.setAttribute("aria-hidden", "true");
  const card = (x: number, tilt: number, mark: string) => `
    <g transform="translate(${x} 12) rotate(${tilt} 30 40)">
      <rect x="-2" y="1" width="64" height="86" rx="12" stroke="white" stroke-width="5"/>
      <rect y="6" width="60" height="78" rx="10" stroke="currentColor" stroke-width="4" fill="var(--t-general)"/>
      <rect width="60" height="78" rx="10" stroke="currentColor" stroke-width="4" fill="white"/>
      <path d="M3 63L57 14V68Q57 75 50 75H10Q3 75 3 68Z" fill="var(--surface-2)"/>
      <path d="M11 12h6M43 66h6" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
      <path d="${mark}" stroke="currentColor" stroke-width="8" fill="none" stroke-linejoin="round" stroke-linecap="round"/>
    </g>`;
  svg.innerHTML = card(13, -12, "M14 39l11 11 21-23") + card(71, 12, "M18 27l24 24m0-24L18 51");
  return svg;
}

/** A seal knows the width of its art. On a responsive tile, let CSS choose as the tile changes size. */
export function picture(id: string, cls = "", width?: number): SVGSVGElement {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("class", cls ? `pic ${cls}` : "pic");
  svg.setAttribute("aria-hidden", "true");
  const full = pictures[id] ?? "";
  const small = smallPictures[id];
  if (!small) svg.innerHTML = full;
  else if (width !== undefined) svg.innerHTML = width < 23 ? small : full;
  else svg.innerHTML = `<g class="pic-full">${full}</g><g class="pic-small">${small}</g>`;
  return svg;
}

/** Cut a drawing out with a white edge, `extra` of the 64 wide on both sides together. Stroke a copy of the silhouette
 * underneath so the glints, markings and seams inside keep their original widths. */
function cutOut(art: SVGElement, extra: number): void {
  const rim = document.createElementNS(svgNS, "g");
  rim.setAttribute("stroke", "white");
  rim.setAttribute("stroke-linejoin", "round");
  rim.setAttribute("stroke-linecap", "round");
  for (const path of art.querySelectorAll("path:not(.kh, .ks)")) {
    const edge = path.cloneNode() as SVGPathElement;
    const line = path.classList[0]?.startsWith("l");
    const width = line ? Number(path.getAttribute("stroke-width") ?? 2) : 0;
    edge.removeAttribute("class");
    edge.setAttribute("stroke-width", String(width + extra));
    edge.setAttribute("fill", line ? "none" : "white");
    rim.append(edge);
  }
  art.prepend(rim);
}

/** A chapter's drawing on a sheet of its own colour, with a white edge. */
export function sticker(chapter: string): SVGSVGElement {
  const svg = picture(`chapter-${chapter}`, `sticker ch-${chapter}`, 64);
  cutOut(svg, 4.5);
  return svg;
}

/** The same for a tile half in its own colour. The small drawing's edge is wider, to be about a pixel there. */
export function tileSticker(chapter: string): SVGSVGElement {
  const svg = picture(`chapter-${chapter}`);
  for (const art of svg.querySelectorAll<SVGGElement>(":scope > g")) cutOut(art, art.matches(".pic-small") ? 7.5 : 4.5);
  return svg;
}
