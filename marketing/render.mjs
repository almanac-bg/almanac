// The pictures for the social networks, drawn from the game's own art: `node marketing/render.mjs` after `npm ci`.
// It writes site.png (from site.svg), post.png, story.png, friends.png and the repository's social preview again.
// Run it after a change to the book, the wordmark or a chapter's drawing, so that none of them keeps an older look.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { pictures } from "../web/src/art/pictures.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const inline = (path, style) => read(path).replace("<svg ", `<svg style="position:absolute;${style}" `);

const word = (style) => inline("web/src/art/wordmark.svg", style);
const mono = (style) => inline("marketing/wordmark-mono.svg", style);
const book = (style) => inline("marketing/cover-art.svg", `height:auto;${style}`);
const text = (style, words) => `<div class="text" style="${style}">${words}</div>`;

/** A four-pointed star, `r` from its middle to a tip. */
const star = (x, y, r, fill) =>
  `<path transform="translate(${x} ${y}) scale(${r})" fill="${fill}" d="M0 -1Q.16 -.16 1 0Q.16 .16 0 1Q-.16 .16 -1 0Q-.16 -.16 0 -1Z"/>`;

const petal = "M0 0H21Q34 0 40 14L47 46H36Q24 46 16 31Z";
const mark = (x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${size / 100})" fill="#16132b">${["", "translate(100 0) scale(-1 1)", "translate(0 100) scale(1 -1)", "translate(100 100) scale(-1 -1)"].map((t) => `<path d="${petal}" transform="${t}"/>`).join("")}</g>`;

/** A duel's card in a chapter's colour, with the chapter's drawing in the middle. */
const card = (chapter, x, y, tilt) => `
  <g transform="translate(${x} ${y}) rotate(${tilt} 145 190)">
    <rect x="-1" y="8" width="292" height="386" rx="33" fill="#16132b"/>
    <rect width="290" height="380" rx="32" fill="var(--t-${chapter})" stroke="#16132b" stroke-width="8"/>
    ${mark(24, 24, 40)}${mark(226, 316, 40)}
    <rect x="57" y="102" width="176" height="176" rx="48" fill="#fff"/>
    <svg class="pic ch-${chapter}" style="--tone:var(--tv)" x="72" y="117" width="146" height="146" viewBox="0 0 64 64">${pictures[`chapter-${chapter}`]}</svg>
  </g>`;

const paper = "#fff9ea";
const drawings = [
  {
    file: "marketing/post.png",
    size: [1080, 1350],
    ground: paper,
    body: [
      word("left:80px;top:76px;width:410px;height:56px"),
      text("right:80px;top:76px;font-size:50px;font-weight:800", "almanac.bg"),
      book("left:190px;top:190px;width:700px"),
      text("inset:938px 0 auto;font-size:112px", "10 въпроса на ден."),
      text("inset:1076px 0 auto;font-size:60px;font-weight:800", "Едни и същи за цяла България."),
      `<div style="position:absolute;inset:1210px 0 0;background:#16132b"></div>`,
      text(`inset:1244px 0 auto;font-size:62px;font-weight:800;color:${paper}`, "Играй днешния брой"),
    ],
  },
  {
    file: "marketing/story.png",
    size: [1080, 1920],
    ground: paper,
    body: [
      word("left:321px;top:238px;width:438px;height:60px"),
      book("left:140px;top:370px;width:800px"),
      text("inset:1194px 0 auto;font-size:112px", "10 въпроса на ден."),
      text("inset:1326px 0 auto;font-size:61px;font-weight:800", "Едни и същи за цяла България."),
      text("inset:1530px 0 auto;font-size:76px;font-weight:800", "almanac.bg"),
    ],
  },
  {
    file: "marketing/friends.png",
    size: [1080, 1080],
    ground: "#c2b5ff",
    body: [
      mono("left:68px;top:62px;width:364px;height:50px"),
      text("right:68px;top:62px;font-size:47px;font-weight:800", "almanac.bg"),
      `<svg style="position:absolute;inset:0" viewBox="0 0 1080 1080" width="1080" height="1080">
        ${star(147, 278, 35, paper)}${star(536, 207, 27, "#16132b")}${star(932, 567, 40, paper)}${star(991, 517, 16, paper)}
        ${card("general", 218, 243, -14)}${card("science", 571, 243, 14)}
        <path d="M572 309L463 455H526L508 506L618 406H545Z" fill="${paper}" stroke="#16132b" stroke-width="7" stroke-linejoin="round"/>
      </svg>`,
      text("inset:706px 0 auto;font-size:116px", "Кой от двама ви"),
      text("inset:842px 0 auto;font-size:84px", "ще събере повече точки?"),
      text("inset:964px 0 auto;font-size:52px;font-weight:800", "10 въпроса · Дуел с приятел"),
    ],
  },
  {
    // GitHub shows it only once it's uploaded: the repository's Settings, Social preview.
    file: ".github/social-preview.png",
    size: [1280, 640],
    ground: paper,
    body: [
      word("left:80px;top:72px;width:352px;height:48px"),
      text("left:74px;top:176px;font-size:116px;line-height:1.06;text-align:left", "10 въпроса<br>на ден."),
      text("left:80px;top:448px;font-size:42px;font-weight:800", "Едни и същи за цяла България."),
      text("left:80px;top:530px;font-size:42px;font-weight:800", "almanac.bg"),
      book("left:712px;top:72px;width:520px"),
    ],
  },
];

const browser = await chromium.launch();
const page = await browser.newPage();
const shoot = async (file, [width, height]) => {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(root, file) });
};

await page.goto(String(pathToFileURL(join(root, "marketing/site.svg"))));
await shoot("internal/card/site.png", [1200, 630]);

// A document in web/src, so that the style's own fonts load beside it.
await page.goto(String(pathToFileURL(join(root, "web/src/app.css"))));
for (const { file, size, ground, body } of drawings) {
  await page.setContent(`<!doctype html><html lang="bg"><style>${read("web/src/app.css")}</style><style>
    body { margin: 0; background: ${ground}; }
    .text { position: absolute; color: #16132b; font: 900 100px / 1.1 "Sofia Sans"; letter-spacing: -0.01em; text-align: center; white-space: nowrap; }
  </style><body>${body.join("")}</body></html>`);
  await shoot(file, size);
}
await browser.close();
