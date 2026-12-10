// АЛМАНАХ's web client: its frame — the stage's lights, the bar (the rosette and the name, the three places in its
// middle on a big screen, the player's avatar in the corner: their Алманах), the three places as words in a bar
// across the foot of a phone's screen — and the screen the router puts under it. A game has the whole screen: the frame steps
// aside while one is under way. A new visitor's cover (the day alone: screens/today.ts) and the sign-in page
// (`/signin`) have the frame bare: the mark where it always is, no places (and on the sign-in page no „Вход“).

import { keepFresh } from "./fresh.ts";
import { computed, effect, h, mount } from "./lib/dom.ts";
import { reportErrors } from "./lib/errors.ts";
import { applyPrefs } from "./lib/prefs.ts";
import { preparePush } from "./lib/push.ts";
import { path, start } from "./lib/router.ts";
import { prepareSound } from "./lib/sound.ts";
import { almanac, chapter as bookChapter } from "./screens/almanac.ts";
import { evening } from "./screens/evening.ts";
import { friends } from "./screens/friends.ts";
import { group } from "./screens/group.ts";
import { missing } from "./screens/missing.ts";
import { recall } from "./screens/play.ts";
import { playerProfile } from "./screens/player.ts";
import { settings } from "./screens/settings.ts";
import { signInPage } from "./screens/signin.ts";
import { sharedDay, today } from "./screens/today.ts";
import { cover, friendsNews, myFace, playing, user, watchNews } from "./state.ts";
import { avatar, rosette } from "./ui.ts";

/** The three places (DECISIONS.md, „The direction“): where each goes, its name, and which paths are part of it. A game
 * of the day is played on Днес, and its board is on its result; Повторение too, after it, and Вечерта, the day's hall
 * at 21:00. */
const places: [href: string, label: string, here: (p: string) => boolean][] = [
  ["/", "Днес", (p) => p === "/" || p === "/recall" || p === "/evening"],
  ["/almanac", "Алманах", (p) => /^\/almanac(\/|$)/.test(p)],
  ["/friends", "Приятели", (p) => /^\/(friends|players|groups)(\/|$)/.test(p)],
];

reportErrors();
applyPrefs();
keepFresh();

/** The places as links (the bar's on a big screen, the foot's on a phone), words alone: the one here underlined in the
 * player's yellow; a dot on Приятели while something has come there since the player last looked (friendsNews). */
const placeLinks = () =>
  places.map(([href, label, here]) =>
    h(
      "a",
      {
        href,
        "aria-current": () => (here(path()) ? "page" : null),
        // News in Приятели since the player last looked: a dot on it.
        class: () => (href === "/friends" && friendsNews() ? "news" : ""),
      },
      label,
      () => (href === "/friends" && friendsNews() ? h("span", { class: "sr" }, " (има ново)") : null),
    ),
  );

const root = document.getElementById("app");
if (root) draw(root);

/** The frame and the screen under it, started. */
function draw(root: HTMLElement): void {
  const main = h("main", { id: "main" });
  // The bar's corner: the player's face, the way to their Алманах (the v7 mockup's), on every page; Настройки is on
  // its title page (screens/almanac.ts). Without a profile yet (or on the cover, not signed in), the way in; on the way in itself, nothing. Drawn again only
  // when which of these it is changes, or the face: a link drawn anew on every change to the player went from under a
  // press when a name, saved as the press left Настройки, came back before the release, and the click went nowhere.
  const corner = computed(() => {
    if (path() === "/signin") return null;
    const u = user();
    if (!u || (cover() && !u.email)) return "in";
    return "me";
  });
  const face = computed(myFace);
  mount(root, () => [
    // The stage's light: three beams from above, tinted by the heat (app.css, .lights); a game keeps them.
    h("div", { class: "lights", "aria-hidden": "true" }, h("i"), h("i"), h("i")),
    h(
      "header",
      { class: "frame" },
      h(
        "div",
        { class: "bar" },
        h("a", { href: "/", class: "brand", "aria-label": "АЛМАНАХ, днешният брой" }, rosette(), "АЛМАНАХ"),
        h("nav", { class: "places", "aria-label": "Основна навигация" }, placeLinks()),
        () => {
          const c = corner();
          if (c === "in") return h("a", { class: "bar-in", href: "/signin" }, "Влез");
          if (c === "me")
            return h("a", { class: "bar-me", href: "/almanac", "aria-label": "Твоят Алманах" }, () => avatar(face()));
          return null;
        },
      ),
    ),
    main,
    h("nav", { class: "places-foot", "aria-label": "Основна навигация" }, placeLinks()),
  ]);
  start(
    main,
    [
      { path: /^\/$/, view: today },
      { path: /^\/recall$/, view: recall },
      { path: /^\/evening$/, view: evening },
      { path: /^\/almanac$/, view: almanac },
      { path: /^\/almanac\/([a-z]+)$/, view: bookChapter },
      { path: /^\/friends$/, view: friends },
      { path: /^\/groups\/([a-z2-9]{8})$/, view: group },
      { path: /^\/settings$/, view: settings },
      { path: /^\/d\/([0-9]{1,5})-([a-z2-9]{8})$/, view: sharedDay },
      { path: /^\/signin$/, view: signInPage },
      { path: /^\/players\/([A-Za-z0-9_.]{3,20})$/, view: playerProfile },
    ],
    missing,
  );
  // In a game the frame steps aside (app.css): the question gets the screen.
  effect(() => document.documentElement.classList.toggle("playing", playing()));
  // The frame bare, no places: a new visitor's cover (Днес at its own address), the sign-in page, and whatever else
  // shows as the cover (a link's result for a guest: game/run.ts, as the v7 mockup draws the stranger's).
  // Днес without a player is the cover from the first frame: not once the day has loaded (cover), or the places would
  // flash in and out on the way back from the sign-in page.
  effect(() =>
    document.documentElement.classList.toggle("bare", (!user() && path() === "/") || path() === "/signin" || cover()),
  );
  watchNews();
  prepareSound();
  preparePush();
}
