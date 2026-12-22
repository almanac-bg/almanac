// Профил: who you are in the game, in its budget's order: your avatar (a tap on it, its pencil on
// it, opens the animals on a sheet: screens/avatar.ts), your name and tag, as
// another's page has them; your seals, one list, a row a chapter with its rank, its progress to the next and its ink, the
// most ink first, the book's whole ink beside „Печати“; Статистики (screens/statistics.ts), and Настройки, last. One column, on a big screen too. A guest
// is asked to keep their game, and the way in for a profile from elsewhere is apart from it (the sign-in page:
// screens/signin.ts, signInPage). Nobody on this device yet: that page instead. No lifetime totals but
// the book's ink (ink, summed, earned only by the day's issue). No way to the page
// as others see it (/players/<tag>, which opens this page for one's own tag): it is this one without what's one's own
// (the avatar's pencil, Настройки).

import { api, lastOf, passing, setIfNew } from "../lib/api.ts";
import { type Child, effect, h, signal, untracked, when } from "../lib/dom.ts";
import { go, title } from "../lib/router.ts";
import { look, notice, user } from "../state.ts";
import { avatar, type ChapterRank, failure, inkRule, nameWords, profileHead, sealsSection } from "../ui.ts";
import { pickAvatar } from "./avatar.ts";
import { keepGame } from "./keep.ts";
import { redraw } from "./signin.ts";
import { loadStats, type Stats } from "./stats.ts";

export function me() {
  title("Профил");
  // Nobody on this device yet: nothing of theirs to show, the way in instead (screens/signin.ts, signInPage).
  if (!user.peek()) {
    go("/signin", true);
    return null;
  }
  // A game just kept here (keepGame), or a profile signed in to from here (signInPage): said once, at the top.
  const said = notice.peek();
  notice.set("");
  return h(
    "section",
    { class: "screen me" },
    when(
      () => user(),
      () => {
        // Come back to, Профил as it was last shown, at once, and anew in place where it has changed (api.ts, lastOf).
        const data = signal<Stats | null>(lastOf<Stats>("/api/me/stats") ?? null);
        const ranks = signal<ChapterRank[] | null>(null);
        const ranksFailed = signal<unknown>(null);
        // Профил that couldn't load (no line): said, with the way to try again (the whole page, afresh).
        const failed = signal<unknown>(null);
        loadStats().then(
          (s) => setIfNew(data, s),
          (err) => {
            if (!data.peek()) failed.set(err);
          },
        );
        // The ranks, as others see them on the player's page (not the book's: opening it is counted as opening the
        // book). Asked again as the tag changes: one changed in Настройки is saved as it's left, and the new tag comes
        // after this page has opened with the old one, which is no one's by then. Only the latest asking is heard, and
        // one that fails (no line, the old tag) never says there are no seals.
        let asked = 0;
        effect(() => {
          const tag = user()?.tag;
          untracked(() => {
            const n = ++asked;
            ranksFailed.set(null);
            if (!tag) return ranks.set([]);
            const theirs = `/api/players/${encodeURIComponent(tag)}`;
            const had = lastOf<{ ranks?: ChapterRank[] }>(theirs)?.ranks;
            if (had) setIfNew(ranks, had);
            api<{ ranks?: ChapterRank[] }>("GET", theirs).then(
              (p) => n === asked && setIfNew(ranks, p.ranks ?? []),
              (err) => {
                if (n === asked && !ranks.peek() && passing(err)) ranksFailed.set(err);
              },
            );
          });
        });
        return [
          h(
            "div",
            { class: "me-intro" },
            said ? h("p", { class: "muted", role: "status" }, said) : null,
            head(pickAvatar),
            () => {
              const err = failed() || ranksFailed();
              return err ? failure(err, () => go("/me", true), null) : null;
            },
            // A guest keeps their game with an email, or signs in to a profile they have elsewhere: one line of ways
            // (not loose ones before anything else). Either way in, Профил again, as the profile has it.
            () => (user()?.email ? null : keepGame(redraw)),
            () => seals(ranks(), data()),
          ),
          h(
            "div",
            { class: "me-side" },
            sideRow("/stats", "i-stats", "Статистики", "Твоята роза на знанията, рекорди и сравнения"),
            sideRow("/settings", "i-gear", "Настройки", "Име, известия, звук и имейл"),
          ),
        ];
      },
      // No player here (signed out on another page since): the way in.
      () => h("p", null, h("a", { class: "link", href: "/signin" }, "Вход")),
    ),
  );
}

/** A row to a page of one's own: Статистики, Настройки. */
const sideRow = (href: string, icon: string, name: string, about: string): Child =>
  h(
    "a",
    { class: "me-settings", href },
    h("span", { class: `i ${icon}`, "aria-hidden": "true" }),
    h("span", { class: "me-settings-text" }, h("strong", null, name), h("span", { class: "muted" }, about)),
    h("span", { class: "i i-right me-settings-i", "aria-hidden": "true" }),
  );

/** Who you are: your avatar, and a pencil on it (a tap on the avatar opens the animals: `pick`); your name and tag.
 * The same head as another's page (ui.ts, profileHead). */
function head(pick: () => void): Child {
  return profileHead(
    // The avatar is the button: a pencil on its corner says so (on a big screen as the pointer comes over it, with the
    // tooltip; on a phone always), never a word beside it.
    h(
      "button",
      { class: "me-avatar", type: "button", "aria-label": "Смени аватара", title: "Смени аватара", onclick: pick },
      () => avatar(look(), { size: "l", name: user.peek()?.name }),
      h("span", { class: "me-avatar-edit", "aria-hidden": "true" }, h("span", { class: "i i-pencil" })),
    ),
    () => nameWords(user()?.name ?? "Профил"),
    () => user()?.tag,
  );
}

/** The seals, as another's page has them (ui.ts, sealsSection): a row a chapter with a rank, its ink as the book has it
 * now (the number its Алманах card shows: Stats.ink); a view, no choice. Before any: what brings the first. */
function seals(ranks: ChapterRank[] | null, s: Stats | null): Child {
  if (!ranks) return null;
  return sealsSection(
    ranks.map((r) => ({ ...r, ink: s?.ink?.[r.chapter] ?? r.ink })),
    [
      h("p", { class: "seals-none" }, "Още нямаш печат."),
      h("p", { class: "small" }, inkRule, " Първият такъв факт по всяка тема ти носи печат."),
    ],
  );
}
