// Профил: who you are in the game, in its budget's order (DESIGN.md, Places): your face (a tap on it, its ↻ on it, gives
// another nobody has), your name and tag, and the streak as it is now under them, as
// another's page has it; your seals, one list, a row a chapter with its rank, its progress to the next and its ink, the
// most ink first, the book's whole ink beside „Оценки“; and Настройки, last. One column, on a big screen too. A guest
// is asked to keep their game, and the way in for a profile from elsewhere is apart from it (the sign-in page:
// screens/signin.ts, signInPage). Nobody on this device yet: that page instead. No lifetime totals but
// the book's ink (DECISIONS.md: ink, summed, earned only by the day's issue). No way to the page
// as others see it (/players/<tag>, which opens this page for one's own tag): it is this one without what's one's own
// (the face's ↻, Настройки, the week's forgiving on the streak).

import { takeAnother } from "../art/face.ts";
import { ApiError, api, errorText, lastOf, setIfNew } from "../lib/api.ts";
import { type Child, h, type Signal, signal, when } from "../lib/dom.ts";
import { go, title } from "../lib/router.ts";
import { myFace, notice, user } from "../state.ts";
import { avatar, type ChapterRank, failure, type Look, nameWords, profileHead, sealsSection } from "../ui.ts";
import { keepGame } from "./keep.ts";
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
        const tag = user.peek()?.tag;
        const theirs = tag ? `/api/players/${encodeURIComponent(tag)}` : "";
        const data = signal<Stats | null>(lastOf<Stats>("/api/me/stats") ?? null);
        const ranks = signal<ChapterRank[] | null>(
          theirs ? (lastOf<{ ranks?: ChapterRank[] }>(theirs)?.ranks ?? null) : null,
        );
        // Профил that couldn't load (no line): said, with the way to try again (the whole page, afresh).
        const failed = signal<unknown>(null);
        loadStats().then(
          (s) => setIfNew(data, s),
          (err) => {
            if (!data.peek()) failed.set(err);
          },
        );
        // The ranks, as others see them on the player's page (not the book's: opening it is counted as opening the
        // book).
        if (theirs)
          api<{ ranks?: ChapterRank[] }>("GET", theirs).then(
            (p) => setIfNew(ranks, p.ranks ?? []),
            () => {
              if (!ranks.peek()) ranks.set([]);
            },
          );
        else ranks.set([]);
        return [
          h(
            "div",
            { class: "me-intro" },
            said ? h("p", { class: "muted", role: "status" }, said) : null,
            head(data),
            () => (failed() && !data() ? failure(failed(), () => go("/me", true)) : null),
            // A guest keeps their game with an email, or signs in to a profile they have elsewhere: one line of ways
            // (not loose ones before anything else). Either way in, Профил again, as the profile has it.
            () => (user()?.email ? null : keepGame(() => go("/me", true))),
            () => seals(ranks(), data()),
          ),
          h(
            "div",
            { class: "me-side" },
            h(
              "a",
              { class: "me-settings", href: "/settings" },
              h("span", { class: "i i-gear", "aria-hidden": "true" }),
              h(
                "span",
                { class: "me-settings-text" },
                h("strong", null, "Настройки"),
                h("span", { class: "muted" }, "Изглед, звук, напомняне, име, имейл и профил"),
              ),
              h("span", { class: "i i-right me-settings-i", "aria-hidden": "true" }),
            ),
          ),
        ];
      },
      // No player here (signed out on another page since): the way in.
      () => h("p", null, h("a", { class: "link", href: "/signin" }, "Вход")),
    ),
  );
}

/** Who you are: your face, and on it a way to another (a tap on it: nextFace); your name and tag, the streak as it is
 * now under them (said to you: „Играеш от …“). The same head as another's page (ui.ts, profileHead), but for what the
 * week forgives: yours, on the streak for a pointer resting on it. */
function head(data: () => Stats | null): Child {
  const busy = signal(false);
  // Another face fades in; the one there as the page opens is simply there.
  let fresh = false;
  return profileHead(
    // The face is the button: ↻ on its corner says so (on a big screen as the pointer comes over it, with the
    // tooltip; on a phone always), never a word beside it. A tap gives another at once, one nobody has.
    h(
      "button",
      {
        class: "me-avatar",
        type: "button",
        "aria-label": "Друго лице",
        title: "Друго лице",
        "aria-busy": () => busy(),
        onclick: () => {
          fresh = true;
          void nextFace(busy);
        },
      },
      () => {
        const face = avatar(myFace(), { size: "l", name: user.peek()?.name });
        if (fresh) face.classList.add("fresh");
        return face;
      },
      h("span", { class: "me-avatar-edit", "aria-hidden": "true" }, h("span", { class: "i i-again" })),
    ),
    () => nameWords(user()?.name ?? "Профил"),
    () => user()?.tag,
    () => data()?.streak,
    () => forgives(data()),
    true,
  );
}

/** Another face for the player, one nobody has (art/face.ts, takeAnother): the server says whether it's free, the next
 * tried if it isn't; the bar's face and this one change once it's theirs. A tap while one is asked for waits. */
async function nextFace(busy: Signal<boolean>): Promise<void> {
  const was = myFace();
  if (busy.peek() || was === undefined) return;
  busy.set(true);
  try {
    const face = await takeAnother(
      was,
      [],
      async (n) => (await api<Look>("PATCH", "/api/me/face", { face: n })).face ?? n,
      (e) => e instanceof ApiError && e.status === 409,
    );
    const u = user.peek();
    if (u && u.face !== face) user.set({ ...u, face });
  } catch (e) {
    notice.set(errorText(e));
  } finally {
    busy.set(false);
  }
}

/** What the week forgives, while a streak runs: two days missed, or that it has forgiven all it can. */
function forgives(s: Stats | null): string | undefined {
  if (!s?.streak) return undefined;
  return s.spare
    ? "До два пропуснати дни в седмицата не прекъсват серията."
    : "Тази седмица простените дни са използвани: следващият пропуснат ден прекъсва серията.";
}

/** The seals, as another's page has them (ui.ts, sealsSection): a row a chapter with a rank, its ink as the book has it
 * now (the number its Алманах card shows: Stats.ink); a view, no choice. Before any: what brings the first. */
function seals(ranks: ChapterRank[] | null, s: Stats | null): Child {
  if (!ranks) return null;
  return sealsSection(
    ranks.map((r) => ({ ...r, ink: s?.ink?.[r.chapter] ?? r.ink })),
    [
      h("p", { class: "seals-none" }, "Още нямаш оценка."),
      h(
        "p",
        { class: "small" },
        "Първата оценка по тема, Среден 3, идва с петия ѝ факт с мастило. Всеки верен отговор в броя на деня записва един.",
      ),
    ],
  );
}
