/** The last Х of АЛМАНАХ. Mirror its upper left leaf about the centre, gold last for the perfect game. */
export const petal = "M0 0H21Q34 0 40 14L47 46H36Q24 46 16 31Z";
export const facet = "M0 0L47 46H36Q24 46 16 31Z";
export const petals = [
  "translate(100 0) scale(-1 1)",
  "translate(100 100) scale(-1 -1)",
  "translate(0 100) scale(1 -1)",
  "translate(0 0)",
];

/** The perfect score. Each leaf, its crease and its glint land as one, with the gold leaf last. */
export const perfect = petals
  .map(
    (turn, i) =>
      `<g transform="${turn}"><g class="petal${i === 3 ? " gold" : ""}">
    <path d="${petal}" stroke="white" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/>
    <path d="${facet}" fill="${i === 3 ? "#ef811c" : "#423278"}"/>
    <path d="M8 3H21Q30 3 33 11L23 7Z" fill="white" opacity=".5"/>
    <path d="M-5 29Q-4 38 4 39Q-4 40 -5 49Q-6 40 -14 39Q-6 38 -5 29Z" fill="white"/>
    <path d="M13 -13L18 -16L23 -6L18 -5Z" fill="#16132b"/>
  </g></g>`,
  )
  .join("");
