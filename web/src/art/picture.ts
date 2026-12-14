// A picture from the game's illustrations (art/pictures.ts): an <svg> of one of them.

import { pictures, smallPictures } from "./pictures.ts";

const svgNS = "http://www.w3.org/2000/svg";

/** A seal knows the width of its art. On a responsive tile, let CSS choose as the tile changes size. */
export function picture(id: string, cls = "", width?: number): SVGSVGElement {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("class", cls ? `pic ${cls}` : "pic");
  svg.setAttribute("aria-hidden", "true");
  const full = pictures[id] ?? "";
  const small = smallPictures[id];
  if (!small) svg.innerHTML = full;
  else if (width !== undefined) svg.innerHTML = width <= 24 ? small : full;
  else svg.innerHTML = `<g class="pic-full">${full}</g><g class="pic-small">${small}</g>`;
  return svg;
}
