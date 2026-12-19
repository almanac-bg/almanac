// The avatar's choice: how a player shows to others. An avatar is a face, so an animal, every one anyone's from the
// first day (play.Shapes); never a seal, on it or as it. A choice made rarely, so it's a
// sheet over Профил (pickAvatar), opened by tapping the player's own avatar. It shows the
// animals, each with its name, the one worn ringed; a tap wears it, and once it's kept the sheet goes.

import { api, errorText } from "../lib/api.ts";
import { h, signal } from "../lib/dom.ts";
import { hyphenate } from "../lib/words.ts";
import { look, setLook } from "../state.ts";
import { avatar, inSight, shapeNames, sheet } from "../ui.ts";

/** The avatars on a sheet over Профил. A tap wears one at once (the bar's and Профил's with
 * it: state.ts, look) and, once the server has kept it, puts the sheet away; refused, the one worn before is back and
 * the sheet says why. Esc, „Затвори“ or a tap beside it puts it away. */
export function pickAvatar(): void {
  const worn = (s: string) => s === (look() || "fox");
  const box = sheet({ class: "avatar-sheet", title: "Аватар" }, (close) => {
    const error = signal("");
    const busy = signal(false);
    const wear = async (id: string) => {
      if (busy.peek()) return;
      busy.set(true);
      error.set("");
      const was = look();
      setLook(id); // at once: the server says no only to what isn't one
      try {
        const r = await api<{ avatar: string }>("PATCH", "/api/me/look", { avatar: id });
        setLook(r.avatar);
        close();
      } catch (err) {
        setLook(was);
        error.set(errorText(err));
      } finally {
        busy.set(false);
      }
    };
    return [
      h(
        "ul",
        { class: "picker" },
        Object.entries(shapeNames).map(([s, name]) =>
          h(
            "li",
            null,
            h(
              "button",
              {
                class: "pick",
                type: "button",
                disabled: busy,
                "aria-label": name,
                "aria-pressed": () => worn(s),
                onclick: () => wear(s),
              },
              avatar(s),
              h("span", { class: "pick-name" }, hyphenate(name)),
            ),
          ),
        ),
      ),
      () => error() && h("p", { class: "bad", role: "alert", ref: inSight }, error()),
    ];
  });
  // The one worn in sight, on a sheet that scrolls (a small phone, large text); the focus stays on „Затвори“, the
  // sheet's first control, so a tap doesn't ring the one worn twice.
  box.querySelector('.pick[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
}
