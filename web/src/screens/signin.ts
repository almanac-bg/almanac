// Signing in by email, with a code: on a page of its own (`/signin`, „Вход“: signInPage), in Настройки, on Днес
// (come from the game's mail, signed out), on Профил (a guest keeping their game), and wherever a game asks for a
// profile (a duel with a friend). The same code keeps a guest's game with the email, or signs in to the profile the
// email has (which the guest's game here then joins): what came of it is said (lib/keep.ts, keptWords) to `done`.

import { type ApiError, api } from "../lib/api.ts";
import { type Child, h, onCleanup, signal, when } from "../lib/dom.ts";
import { embedded } from "../lib/embedded.ts";
import { keptWords } from "../lib/keep.ts";
import { pushable, pushOn } from "../lib/push.ts";
import { entry, go, leave, title } from "../lib/router.ts";
import { notice, setLook, type User, user } from "../state.ts";
import { back, emailWords, inSight } from "../ui.ts";

export interface SignInOptions {
  /** Which form it is, of the game's („settings“, „remind-mail“…): a code it sent is kept by it, for a reload to come
   * back to the step that takes it there, and only there. */
  form: string;
  /** Its first button gold (Настройки), or plain (Днес, a card's). */
  primary?: boolean;
  /** The first button's words, which send the code: „Прати ми код“ unless said. */
  send?: string;
  /** The line under the first step: what the code is for. */
  note?: string;
  /** The code taken: what came of it in words (keptWords), and the player now, told before the player is set, so that
   * what draws the screen anew as they are can say it. */
  done?: (said: string, now: User) => void;
  /** The email field takes the focus as the form shows: on the sign-in page, which is there for nothing else. */
  focus?: boolean;
}

/** Whether this browser is one where no email or code is asked for (Meta's, TikTok's: lib/embedded.ts, forms): there
 * a screen offers no email at all, only the one line that says so (noEmailLine). */
export const noEmail = !!embedded && !embedded.forms;

/** The one line said where no email is asked for (noEmail), in place of every way in by email. */
export const noEmailLine = "Тук не може да се влиза с имейл. Отвори играта в браузъра на телефона и я запази там.";

/** The sign-in page (`/signin`: „Вход“, in the bar and on the cover): under the bar's mark alone (app.ts: no places,
 * no „Вход“), the way back to where the visitor came from (else Днес), and the form, nothing else. Signed in, back
 * there, what came of it said where that page says such things (Днес, Профил: notice). A player signed in already has
 * nothing to do here: Профил. Sent from the Арена (`?to=arena`, a page of its own): back there, signed in. */
export function signInPage(): Child {
  title("Вход");
  // come from the Арена (/arena, a page of its own, for players with a profile): back there once signed in
  const arena = new URLSearchParams(location.search).get("to") === "arena";
  if (user.peek()?.email) {
    if (arena) location.replace("/arena");
    else go("/me", true);
    return null;
  }
  const from = entry().from ?? "/";
  return h(
    "section",
    { class: "screen narrow" },
    h("div", { class: "intro" }, back(from, "Назад"), h("h1", null, "Влез в профила си")),
    arena ? h("p", { class: "lead" }, "За игра в Арена ти трябва профил с потвърден имейл.") : null,
    signIn({
      form: "signin",
      focus: true,
      done: (said) => {
        if (arena) {
          // in place of this page: Back from the Арена never comes to a form already used
          location.replace("/arena");
          return;
        }
        if (/^\/(me)?([?#]|$)/.test(from)) notice.set(said);
        // Once the player is set (signIn sets them after this), so that the page come back to draws them as they are.
        queueMicrotask(() => leave(from));
      },
    }),
    // Where an email is asked for, what's kept and why is a tap away, a guest's too (Настройки has it for a player).
    h("p", null, h("a", { class: "link tap", href: "/privacy?from=signin" }, "Какво пазим и защо")),
  );
}

/** Signing in by email, with a code (SignInOptions). Never in Meta's or TikTok's own browsers (lib/embedded.ts,
 * forms): what's typed there the app can read, so the way is the phone's own browser. */
export function signIn({
  form,
  primary = true,
  send: sendWords = "Прати ми код",
  note = "За всеки вход ти пращаме нов код. Не ти трябва парола.",
  done,
  focus = false,
}: SignInOptions): Child {
  if (noEmail) return h("p", { class: "muted" }, noEmailLine);
  // A code sent from this form a little while ago, in this tab: a reload comes back to the step that takes it.
  const was = sentBefore(form);
  const email = signal(was?.email ?? "");
  const code = signal("");
  const sent = signal(!!was);
  // How long the code sent is: the server says (account.CodeDigits, or LongCodeDigits).
  const digits = signal(was?.digits ?? 6);
  const busy = signal(false);
  const error = signal("");
  const invalid = signal(false);
  const clearError = () => {
    invalid.set(false);
    error.set("");
  };
  // The code sent can't be used any more (its tries used up, or its time): a new one is the way on.
  const dead = signal(false);
  // The seconds until another code may go (account.CodeEvery), counted down beside „прати нов код“.
  const wait = signal(0);
  let ticking: ReturnType<typeof setInterval> | undefined;
  const countDown = (seconds: number) => {
    clearInterval(ticking);
    const until = Date.now() + seconds * 1000;
    const tick = () => {
      wait.set(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
      if (!wait.peek()) clearInterval(ticking);
    };
    tick();
    ticking = setInterval(tick, 1000);
  };
  onCleanup(() => clearInterval(ticking));
  if (was) countDown(Math.max(0, Math.ceil((was.again - Date.now()) / 1000)));

  const run = async (fn: () => Promise<void>) => {
    if (busy.peek()) return;
    busy.set(true);
    clearError();
    try {
      await fn();
    } catch (err) {
      const e = err as ApiError;
      error.set(e.message);
      if (e.code === "code_tries" || e.code === "code_expired") {
        invalid.set(true);
        dead.set(true);
      } else if (e.code === "bad_code" || e.code === "bad_email") {
        invalid.set(true);
        const field = sent.peek() ? codeField : emailField;
        field?.focus();
        field?.select();
      }
    } finally {
      busy.set(false);
    }
  };
  const send = () =>
    run(async () => {
      const address = email.peek().trim();
      const r = await api<{ again?: number; digits?: number }>("POST", "/api/auth/code", { email: address });
      email.set(address);
      countDown(r.again ?? 60);
      digits.set(r.digits ?? 6);
      code.set("");
      dead.set(false);
      if (sent.peek()) queueMicrotask(() => codeField?.focus());
      else sent.set(true);
      keepSent({
        email: address,
        digits: digits.peek(),
        at: Date.now(),
        again: Date.now() + (r.again ?? 60) * 1000,
        form,
      });
    });

  const errorLine = () => error() && h("p", { class: "bad", role: "alert", ref: inSight }, error());
  // What's missing, said the game's way in the error line (not the browser's bubble), and the field it's about.
  const missing = (words: string, field?: HTMLInputElement) => {
    invalid.set(true);
    error.set(words);
    field?.focus();
  };
  let codeField: HTMLInputElement | undefined;
  let emailField: HTMLInputElement | undefined;

  return when(
    () => sent(),
    () =>
      h(
        "form",
        {
          class: "stack",
          // The whole step in sight, „Потвърди“ clear of the places at a phone's foot.
          ref: inSight,
          onsubmit: (e: SubmitEvent) => {
            e.preventDefault();
            if (busy.peek() || dead.peek()) return;
            if (code.peek().length !== digits.peek()) return missing(`Кодът е от ${digits.peek()} цифри.`, codeField);
            run(async () => {
              const r = await api<{ user: User; avatar?: string; daysLeft?: number }>("POST", "/api/auth/verify", {
                email: email.peek(),
                code: code.peek(),
              });
              keepSent(null);
              done?.(keptWords(user.peek(), r.user, r.daysLeft), r.user);
              setLook(r.avatar ?? "", r.user.id);
              user.set(r.user);
              // The browser has a new session, and its notifications went along with it (account.Verify); any it
              // turned on before they were kept with a session are told again, to be kept with this one.
              if (pushable()) pushOn().catch(() => {});
            });
          },
        },
        h("p", null, "Пратихме код на ", h("strong", null, emailWords(email.peek())), ". Въведи го тук:"),
        h(
          "label",
          { class: "field" },
          h("span", null, "Код"),
          h("input", {
            // A long code (past many wrong ones for the address: account.LongCodeDigits) in a smaller hand, to fit.
            class: () => (digits() > 6 ? "code long" : "code"),
            inputmode: "numeric",
            autocomplete: "one-time-code",
            placeholder: () => `${digits()} цифри`,
            readonly: busy,
            disabled: dead,
            "aria-invalid": invalid,
            value: code,
            // Only the digits, however it was typed or pasted (a long code comes in fours, with spaces).
            oninput: (e: Event) => {
              const el = e.target as HTMLInputElement;
              el.value = el.value.replace(/\D/g, "").slice(0, digits.peek());
              code.set(el.value);
              clearError();
            },
            ref: (el) => {
              codeField = el as HTMLInputElement;
              queueMicrotask(() => el.focus({ preventScroll: true }));
            },
          }),
        ),
        // A dead code takes no more tries: the way on is a new one, at once.
        () =>
          dead()
            ? h("button", { type: "button", class: "btn primary", onclick: send, disabled: busy }, "Прати нов код")
            : h("button", { class: "btn primary", disabled: busy }, "Потвърди"),
        errorLine,
        h(
          "p",
          { class: "muted" },
          () =>
            dead()
              ? null
              : [
                  "Не получи код? Провери папката за спам или ",
                  h(
                    "button",
                    { type: "button", class: "link", onclick: send, disabled: () => busy() || wait() > 0 },
                    "поискай нов код",
                  ),
                  () => (wait() ? ` след ${wait()}\u00a0с` : ""),
                  ". ",
                ],
          h(
            "button",
            {
              type: "button",
              class: "link",
              disabled: busy,
              onclick: () => {
                keepSent(null);
                clearError();
                dead.set(false);
                code.set("");
                sent.set(false);
                emailField?.focus();
              },
            },
            "Смени имейла",
          ),
        ),
      ),
    () =>
      h(
        "form",
        {
          class: "stack",
          onsubmit: (e: SubmitEvent) => {
            e.preventDefault();
            if (!email.peek().trim()) return missing("Напиши имейла си.", emailField);
            send();
          },
        },
        h(
          "label",
          { class: "field" },
          h("span", null, "Имейл"),
          h("input", {
            type: "email",
            autocomplete: "email",
            readonly: busy,
            "aria-invalid": invalid,
            value: email.peek(),
            oninput: (e: Event) => {
              email.set((e.target as HTMLInputElement).value);
              clearError();
            },
            ref: (el) => {
              emailField = el as HTMLInputElement;
              if (focus) requestAnimationFrame(() => emailField?.focus());
            },
          }),
        ),
        h("button", { class: primary ? "btn primary" : "btn", disabled: busy }, sendWords),
        errorLine,
        h("p", { class: "muted" }, note),
      ),
  );
}

/** A code sent, as this tab keeps it (sessionStorage) so that a reload comes back to the step that takes it: the
 * address, the code's length, when it went and when another may, and which form sent it (SignInOptions.form). */
interface Sent {
  email: string;
  digits: number;
  at: number;
  again: number;
  form: string;
}

const sentKey = "almanac.signin";

/** How long a code sent is taken back to after a reload: inside its own life (account.CodeTTL, fifteen minutes). */
const sentFor = 14 * 60_000;

/** The code this form sent a little while ago in this tab, if any. */
function sentBefore(form: string): Sent | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(sentKey) ?? "null") as Sent | null;
    return s && s.form === form && typeof s.email === "string" && Date.now() - s.at < sentFor ? s : null;
  } catch {
    return null; // no storage: the form starts at the address
  }
}

/** Keeps the code sent (or, with null, forgets it: taken, or another address). */
function keepSent(s: Sent | null): void {
  try {
    if (s) sessionStorage.setItem(sentKey, JSON.stringify(s));
    else sessionStorage.removeItem(sentKey);
  } catch {
    // not kept: a reload starts at the address
  }
}
