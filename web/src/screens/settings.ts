// Настройки: the name and tag (saved as they're left), the account and its email, reminders, and the data the game
// keeps; and this device's sound settings, with a profile or without one.

import { gameSettings, switchRow } from "../game/controls.ts";
import { type ApiError, api, errorText } from "../lib/api.ts";
import { type Child, effect, h, onCleanup, type Signal, signal, untracked, when } from "../lib/dom.ts";
import { reportProblem } from "../lib/errors.ts";
import { calm } from "../lib/prefs.ts";
import {
  needsHomeScreen,
  type PushKind,
  type PushPrefs,
  pushable,
  pushOn,
  pushPrefs,
  setPushPref,
  turnOff,
  turnOn,
} from "../lib/push.ts";
import { go, title } from "../lib/router.ts";
import { notice, type User, user } from "../state.ts";
import { back, emailWords, inSight } from "../ui.ts";
import { type MailPrefs, mailAsk } from "./keep.ts";
import { noEmail, signIn } from "./signin.ts";

/** Signed out just now: said here, where it was done, and only here (Днес, next, doesn't say it again). */
let signedOut: Signal<boolean>;
/** What came of a code put in here just now (signIn: a game kept, a profile signed in to), said under the profile. */
let signedIn: Signal<string>;

export function settings() {
  title("Настройки");
  notice.set("");
  signedOut = signal(false);
  signedIn = signal("");
  return h(
    "section",
    { class: "screen narrow" },
    h("div", { class: "intro" }, () => (user() ? back("/me", "Профил") : null), h("h1", null, "Настройки")),
    // Sound settings are available with or without a profile.
    when(
      () => user(),
      () =>
        h(
          "div",
          { class: "settings" },
          nameForm(),
          reminders(),
          gameSettings(),
          account(),
          h(
            "section",
            null,
            h("h2", null, "Данните ти"),
            h("p", null, h("a", { class: "link tap", href: "/privacy" }, "Какво пазим и защо")),
            deleteAccount(),
          ),
        ),
      () =>
        h(
          "div",
          { class: "settings" },
          h(
            "section",
            { class: "stack" },
            () =>
              signedOut()
                ? h(
                    "p",
                    { class: "lead", role: "status" },
                    "Излезе от профила си. Влез пак с имейла си или започни да играеш.",
                  )
                : h(
                    "p",
                    { class: "lead" },
                    noEmail
                      ? "Още нямаш профил. Започни да играеш."
                      : "Още нямаш профил. Влез с имейл или започни да играеш.",
                  ),
            signIn({ form: "settings", done: (said) => signedIn.set(said) }),
          ),
          gameSettings(),
        ),
    ),
  );
}

/** Keep the field and the explanation together. With large text scrollIntoView can align just the
 * explanation, as the page's scroll padding and the label's scroll margin both allow for the footer. */
function focusInvalid(input: HTMLInputElement): void {
  input.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    const label = input.closest("label");
    if (!label || document.activeElement !== input) return;
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const foot = document.querySelector(".places-foot")?.getBoundingClientRect();
    const bottom = Math.min(top + (viewport?.height ?? innerHeight), foot?.height ? foot.top : innerHeight);
    const box = label.getBoundingClientRect();
    // Keep room for the focus outline. If the full label won't fit, start with the input itself.
    const first = box.height + 8 <= bottom - top ? box.top : input.getBoundingClientRect().top;
    const by = Math.min(first - top - 4, Math.max(0, box.bottom - bottom + 4));
    if (by) window.scrollBy({ top: by, behavior: calm.peek() ? "auto" : "smooth" });
  });
}

function nameForm(): Child {
  const name = signal("");
  const tag = signal("");
  const busy = signal(false);
  // The account's, and again when it's another (a guest who signs in to the account they had): never the last one's.
  // Changed elsewhere meanwhile (another tab, another device: fresh.ts), a field not typed in takes the new one: left
  // with the old, it would be saved back over it as the screen is left (saveIfChanged).
  let had: User | null = null;
  effect(() => {
    const u = user();
    untracked(() => {
      const other = u?.id !== had?.id;
      const takes = (typed: string, was?: string) => other || (!busy.peek() && typed.trim() === was);
      if (takes(name.peek(), had?.name)) name.set(u?.name ?? "");
      if (takes(tag.peek(), had?.tag)) tag.set(u?.tag ?? "");
      had = u;
    });
  });
  type Field = "name" | "tag";
  const note = signal<{ text: string; bad?: boolean; field?: Field } | null>(null);
  // A field's error takes the place of its hint, where the player is editing. The footer can cover a note below Save.
  const hint = (field: Field, words: string) => () => {
    const n = note();
    const id = `${field}-how`;
    return n?.field === field
      ? h("small", { id, class: "bad", role: "alert" }, n.text)
      : h("small", { id, class: "muted" }, words);
  };
  let form: HTMLFormElement | null = null;
  let nameField: HTMLInputElement | undefined;
  let tagField: HTMLInputElement | undefined;
  let queued = false;
  // A name or tag changed and not saved yet.
  const changed = () => {
    const u = user.peek();
    return !!u && (name.peek().trim() !== u.name || tag.peek().trim() !== u.tag);
  };
  // What's typed is the news now: the last answer's words („Запазено.“, or why not) go with the first key.
  const typed = (field: Signal<string>) => (e: Event) => {
    const el = e.target as HTMLInputElement;
    // The @ is already beside the field. A full tag copied from a profile fits too.
    if (field === tag && el.value.startsWith("@")) el.value = el.value.slice(1);
    field.set(el.value);
    note.set(null);
  };
  const save = async () => {
    if (busy.peek()) {
      queued = true;
      return;
    }
    const owner = user.peek()?.id;
    if (!owner) return;
    const fields = { name: name.peek(), tag: tag.peek() };
    const edited = () => fields.name !== name.peek() || fields.tag !== tag.peek();
    busy.set(true);
    note.set(null);
    try {
      const r = await api<{ user: User }>("PATCH", "/api/me", fields);
      if (user.peek()?.id !== owner) return;
      user.set(r.user);
      if (edited()) return;
      name.set(r.user.name);
      tag.set(r.user.tag);
      note.set({ text: "Запазено." });
    } catch (err) {
      if (user.peek()?.id !== owner || edited()) return;
      // Why not, in the server's words (the rule, said the same everywhere), and the field it's about, to change.
      const code = (err as ApiError).code ?? "";
      const field = code === "bad_tag" || code === "tag_taken" ? "tag" : code.endsWith("_name") ? "name" : undefined;
      note.set({ text: errorText(err), bad: true, field });
      if (field) {
        const input = field === "tag" ? tagField : nameField;
        if (input) focusInvalid(input);
      }
    } finally {
      busy.set(false);
      if (queued) {
        queued = false;
        if (user.peek()?.id === owner && edited() && changed()) void save();
      }
    }
  };
  // Saved as the form is left, and as the screen is: a name changed is never dropped by going elsewhere (one the
  // server refuses isn't saved, and nothing else with it).
  const saveIfChanged = () => {
    if (busy.peek() || changed()) void save();
  };
  onCleanup(saveIfChanged);
  return h(
    "form",
    {
      class: "stack",
      ref: (el) => {
        form = el as HTMLFormElement;
      },
      onsubmit: (e: SubmitEvent) => {
        e.preventDefault();
        void save();
      },
      onfocusout: (e: FocusEvent) => {
        // Not while moving between the form's own fields and its button.
        if (!form?.contains(e.relatedTarget as Node | null)) saveIfChanged();
      },
    },
    h(
      "label",
      { class: "field" },
      h("span", null, "Име"),
      h("input", {
        name: "name",
        "aria-label": "Име",
        "aria-describedby": "name-how",
        "aria-invalid": () => note()?.field === "name",
        autocomplete: "nickname",
        ref: (el) => {
          nameField = el as HTMLInputElement;
        },
        // Room past the rule's 30, so that a longer name is refused in words (the server's), never cut short and saved.
        maxlength: 60,
        value: name,
        oninput: typed(name),
      }),
      // Seen by everyone (the boards, a duel, a link's preview): no more than a player means to show.
      hint("name", "Всички в играта виждат това име. Можеш да използваш прякор или малкото си име."),
    ),
    h(
      "label",
      { class: "field" },
      h("span", null, "Потребителско име"),
      h(
        "span",
        { class: "tag-input" },
        h("span", { "aria-hidden": "true" }, "@"),
        h("input", {
          name: "tag",
          "aria-label": "Потребителско име",
          "aria-describedby": "tag-how",
          "aria-invalid": () => note()?.field === "tag",
          autocomplete: "username",
          autocapitalize: "none",
          spellcheck: false,
          maxlength: 60,
          value: tag,
          ref: (el) => {
            tagField = el as HTMLInputElement;
          },
          oninput: typed(tag),
        }),
      ),
      // One player's only, but never private: it's on their page for anyone to see (account.NormalTag's rule after).
      hint(
        "tag",
        "Вижда се в профила ти. Използвай от 3 до 20 знака с латински букви, цифри, точки и долни черти. Започни с буква. Избягвай две точки поред или точка накрая.",
      ),
    ),
    h("button", { class: "btn", disabled: busy }, "Запази"),
    () => {
      const n = note();
      if (!n || n.field) return null;
      return n.bad
        ? h("p", { class: "bad", role: "alert", ref: inSight }, n.text)
        : h("p", { class: "muted", role: "status" }, n.text);
    },
  );
}

function account(): Child {
  return h(
    "section",
    { class: "stack" },
    when(
      () => user()?.email,
      () => [
        h("h2", null, "Профилът ти"),
        () => signedIn() && h("p", { class: "muted", role: "status" }, signedIn()),
        h(
          "p",
          null,
          "Влизаш с ",
          h("strong", null, () => emailWords(user()?.email ?? "")),
          ".",
        ),
        signOut(),
        signOutOthers(),
      ],
      () => [
        h("h2", null, "Запази играта си"),
        h(
          "p",
          { class: "muted" },
          // Where no email is asked for, none is offered: the line under it says why, and the way.
          noEmail
            ? "Засега играта ти е само на това устройство."
            : "Засега играта ти е само на това устройство. Добави имейл, за да играеш от всяко устройство. Ако вече имаш профил, влез с имейла си и ще добавим играта към него.",
        ),
        signIn({ form: "settings-keep", done: (said) => signedIn.set(said) }),
      ],
    ),
  );
}

/** Mail for whom no notification reaches, on any device (a player with an email, proved by its code): the day's
 * reminder (server/daymail.go), a switch. A guest where
 * notifications can't come here (`ask`) is offered the reminder by mail, which keeps their game with the email too
 * (mailAsk), which says what came of it above the switches once it's on. */
function byMail(ask: () => boolean) {
  type Prefs = MailPrefs;
  const prefs = signal<Prefs | null>(null);
  const error = signal("");
  // Each change here (a switch, the guest's ask turning the reminder on) makes the prefs asked for before it stale:
  // their answer, coming after, would put a switch back.
  let asked = 0;
  const now = (p: Prefs) => {
    asked++;
    prefs.set(p);
  };
  const load = () => {
    const n = ++asked;
    if (user.peek()?.email)
      api<Prefs>("GET", "/api/mail/prefs").then(
        (p) => n === asked && prefs.set(p),
        () => {},
      );
    else prefs.set(null);
  };
  // Again as an email is added (a guest signing in here), or the player signs out.
  effect(() => {
    user()?.email;
    untracked(load);
  });
  const set = (kind: "day") => async (on: boolean) => {
    const was = prefs.peek();
    if (!was) return;
    error.set("");
    // What the guest's ask said of turning it on is past once the switch is changed: the switch says how it is.
    turning.set(false);
    now({ ...was, [kind]: on });
    try {
      now(await api<Prefs>("PATCH", "/api/mail/prefs", { kind, on }));
    } catch (err) {
      now(was);
      error.set(errorText(err));
    }
  };
  // The guest's ask: once it's turning the reminder on (their email given and proved), it stays to say what came of
  // it (the game kept, the reminder on), over the switches that come with the email.
  const turning = signal(false);
  const guestAsk = mailAsk({ folded: true, turning: () => turning.set(true), yes: now });
  const row: Child = [
    () => (turning() || (!user()?.email && ask()) ? guestAsk : null),
    () =>
      prefs()?.can
        ? [
            switchRow(
              "Напомняне по имейл",
              "Веднъж на ден, около часа, в който играеш, ако броят още те чака.",
              () => prefs()?.day ?? false,
              set("day"),
            ),
            () => error() && h("p", { class: "bad", role: "alert" }, error()),
          ]
        : null,
  ];
  return { row, load };
}

/** Notifications, always (where they can't come, it says why): on or off on this device, and which kinds the player
 * gets (on every device they have them on); and for whom no notification reaches, mail (byMail). */
function reminders(): Child {
  const head = h("h2", null, "Известия");
  if (needsHomeScreen() || !pushable()) {
    const mail = byMail(() => true);
    return h(
      "section",
      { class: "stack" },
      head,
      h(
        "p",
        { class: "muted" },
        needsHomeScreen()
          ? "На iPhone и iPad първо добави АЛМАНАХ към началния екран от „Сподели“ → „Добави към началния екран“. После отвори играта оттам и включи известията."
          : "Този браузър не поддържа известия. Напомнянията идват на устройствата, на които са включени.",
      ),
      mail.row,
    );
  }
  const on = signal<boolean | null>(null);
  // Refused by the browser (before, or just now): the mail is offered instead.
  const denied = () => typeof Notification !== "undefined" && Notification.permission === "denied";
  const refused = signal(denied());
  const mail = byMail(() => on() === false && refused());
  const prefs = signal<PushPrefs | null>(null);
  const error = signal("");
  const load = () => pushPrefs().then(prefs.set, () => {});
  pushOn().then(
    (v) => {
      on.set(v);
      if (v) load();
    },
    () => on.set(false),
  );
  const toggle = async () => {
    error.set("");
    try {
      if (on.peek()) {
        await turnOff();
        on.set(false);
      } else {
        const why = await turnOn();
        if (why) {
          error.set(why);
          refused.set(denied());
        } else {
          on.set(true);
          load();
        }
      }
      mail.load(); // notifications on a device take the mail's place, and off give it back
    } catch (err) {
      reportProblem(`reminders: ${(err as Error).name}: ${(err as Error).message}`);
      error.set("Не успяхме да променим настройките за известията. Опитай пак.");
    }
  };
  const kind = (k: PushKind, label: string, about: string) =>
    switchRow(
      label,
      about,
      () => prefs()?.[k] ?? false,
      async (v) => {
        const was = prefs.peek();
        if (!was) return;
        error.set("");
        prefs.set({ ...was, [k]: v });
        try {
          prefs.set(await setPushPref(k, v));
        } catch (err) {
          prefs.set(was);
          error.set(errorText(err));
        }
      },
    );
  return h(
    "section",
    { class: "stack" },
    head,
    () =>
      on() === null
        ? null
        : on()
          ? [
              h("p", { class: "muted" }, "Известията са включени на това устройство. Избери кои да получаваш."),
              () =>
                // The section's own rows, spaced as Звук's switches are.
                prefs()
                  ? [
                      kind("day", "Днешният брой", "Веднъж на ден, около часа, в който играеш, ако още те чака."),
                      kind("friends", "Приятели", "Покани за приятелство и дуели."),
                    ]
                  : null,
              // The night's quiet (server/pushes.go): what's due then comes at 8:00.
              h("p", { class: "muted" }, "От 22:00 до 8:00 не пращаме известия."),
              h("button", { class: "link", onclick: toggle }, "Спри известията"),
            ]
          : [
              h(
                "p",
                { class: "muted" },
                "Избери дали да получаваш напомняния за днешния брой и покани за приятелство и дуели.",
              ),
              h("button", { class: "btn", onclick: toggle }, "Включи известията"),
            ],
    () => error() && h("p", { class: "bad", role: "alert" }, error()),
    mail.row,
  );
}

/** Deleting the profile: everything goes, after a second, explicit yes. */
function deleteAccount(): Child {
  const asking = signal(false);
  const busy = signal(false);
  const error = signal("");
  return () =>
    asking()
      ? h(
          "div",
          {
            class: "stack",
            // The ask, at the page's foot: brought into view whole, its button clear of a phone's places.
            ref: inSight,
          },
          h("p", null, "Профилът, името и всичките ти игри ще бъдат изтрити завинаги."),
          h(
            "button",
            {
              class: "btn danger",
              disabled: busy,
              onclick: async () => {
                if (busy.peek()) return;
                busy.set(true);
                error.set("");
                try {
                  // This browser's notifications go too: kept, they'd come back to whoever plays here next, unasked
                  // (pushOn tells the server of them again). The server forgets them with the player.
                  if (pushable()) await turnOff().catch(() => {});
                  await api("DELETE", "/api/me");
                  // Nothing is left here: Днес, as for someone new, says so once.
                  notice.set("Профилът е изтрит.");
                  user.set(null);
                  go("/", true);
                } catch (err) {
                  error.set(errorText(err));
                } finally {
                  busy.set(false);
                }
              },
            },
            "Изтрий профила",
          ),
          h(
            "button",
            {
              class: "link tap",
              disabled: busy,
              onclick: () => {
                asking.set(false);
                error.set("");
              },
            },
            "Отказ",
          ),
          () => error() && h("p", { class: "bad", role: "alert" }, error()),
        )
      : h("button", { class: "link tap danger", onclick: () => asking.set(true) }, "Изтрий профила");
}

/** „Излез“, and under it why not, when the server didn't hear it (no line): the session it didn't end goes on, and a
 * reload would find the player still in, so the page never says they're out. */
function signOut(): Child {
  const error = signal("");
  const busy = signal(false);
  const run = async () => {
    busy.set(true);
    error.set("");
    try {
      await api("POST", "/api/auth/signout", {});
    } catch (err) {
      error.set(errorText(err));
      return;
    } finally {
      busy.set(false);
    }
    signedOut.set(true);
    user.set(null);
    // This browser's notifications were the account's: they stop with it. The server forgot them with the session
    // (account.SignOut); the browser lets go of its subscription here.
    if (pushable()) turnOff(false).catch(() => {});
  };
  return [
    h("button", { class: "link tap", onclick: run, disabled: busy }, "Излез"),
    () => error() && h("p", { class: "bad", role: "alert" }, error()),
  ];
}

/** Signing out of the profile everywhere else (a phone lost, a computer left signed in): this device stays in. */
function signOutOthers(): Child {
  const said = signal("");
  const bad = signal(false);
  const busy = signal(false);
  const run = async () => {
    busy.set(true);
    try {
      await api("POST", "/api/auth/signout-others", {});
      bad.set(false);
      said.set("Готово. Излезе от профила си на всички други устройства.");
      // Notifications turned on here before they were kept with this session ended with the others: told again,
      // they're kept (push.ts).
      if (pushable()) pushOn().catch(() => {});
    } catch (err) {
      bad.set(true);
      said.set(errorText(err));
    } finally {
      busy.set(false);
    }
  };
  return [
    h("button", { class: "link tap", onclick: run, disabled: busy }, "Излез от другите устройства"),
    () => said() && h("p", { class: bad() ? "bad" : "muted", role: "status" }, said()),
  ];
}
