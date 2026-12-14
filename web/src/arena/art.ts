import { petal, petals } from "../art/mark.ts";

// The boards' cup: two loops, a gold bowl with the wordmark's Х, and the same hard shadow as the faces.
const trophy = `<svg viewBox="0 0 64 64">
  <path fill="#131345" d="M12 9H52Q52 42 37 44V49H46Q50 49 50 53V61H14V53Q14 49 18 49H27V44Q12 42 12 9Z"/>
  <path fill="none" stroke="#ffac20" stroke-width="6" stroke-linejoin="round" d="M18 12H5Q5 32 22 32M46 12H59Q59 32 42 32"/>
  <path fill="#ff8d1d" d="M27 34H37V43L43 50H21L27 43Z"/>
  <path fill="#ffcd12" d="M14 6H50V18C50 32 42 40 32 40S14 32 14 18Z"/>
  <path fill="#ff981a" d="M44 8H50V18Q50 38 32 40Q44 34 44 8Z"/>
  <rect x="11" y="4" width="42" height="7" rx="3.5" fill="#ffed74"/>
  <g fill="#492462" transform="translate(22 13) scale(.2)">
    ${petals.map((turn) => `<path d="${petal}" transform="${turn}"/>`).join("")}
  </g>
  <rect x="15" y="48" width="34" height="9" rx="3" fill="#ffc400"/>
  <rect x="21" y="48" width="22" height="5" rx="2" fill="#fff19c"/>
</svg>`;

// „Двойно“, drawn as a struck ×2.
const double = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.6 6.6h3.6l2 3.3 2-3.3h3.6l-3.7 5.6 3.9 5.6h-3.6l-2.2-3.5-2.2 3.5H2.4l3.9-5.6zM15.4 10c.2-2.2 1.8-3.6 4-3.6 2.3 0 3.8 1.4 3.8 3.3 0 1.5-.8 2.6-2.4 3.9l-1.5 1.3h4v2.9h-8.2v-2.4l3.9-3.4c1-.9 1.3-1.4 1.3-2 0-.6-.4-1-1-1-.7 0-1.1.5-1.1 1.2z"/></svg>`;

// „50 на 50“: Phosphor's circle-half (fill), MIT, vendor/phosphor.
const half = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24ZM40,128a88.1,88.1,0,0,1,88-88V216A88.1,88.1,0,0,1,40,128Z"/></svg>`;

export const icons: Record<string, string> = { trophy, double, half };
