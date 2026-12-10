import assert from "node:assert/strict";
import { test } from "node:test";
import { askToKeep, keptWords, remindAnswered, remindAsks } from "./keep.ts";

test("a guest is asked to keep their game from the second day, and at once in an app's own browser", () => {
  const guest = { days: 1, embedded: false };
  assert.equal(askToKeep(guest), false); // a first day: not yet
  assert.equal(askToKeep({ ...guest, days: 2 }), true);
  assert.equal(askToKeep({ ...guest, embedded: true }), true); // Messenger's browser: the first day
  assert.equal(askToKeep({ ...guest, days: 2, email: "a@b.bg" }), false); // kept already
  assert.equal(askToKeep({ ...guest, embedded: true, email: "a@b.bg" }), false);
});

test("the code put in says what came of it: a guest's game kept, or the profile it joined", () => {
  const guest = { id: 7, name: "Таралеж 123" };
  assert.equal(
    keptWords(guest, { ...guest, email: "ana@example.bg" }),
    "Готово. Играта ти е запазена с имейла ana@example.bg. Влизай с него на всяко устройство.",
  );
  const ana = { id: 3, name: "Ана", email: "ana@example.bg" };
  assert.equal(keptWords(guest, ana), "Влезе като Ана. Играта оттук е добавена към профила ти.");
  assert.equal(keptWords(null, ana), "Влезе като Ана.");
  // An email with no profile, signed in to from a browser with no guest: a new profile, its email said (a slip in it
  // isn't taken for a lost book).
  const made = { id: 9, name: "Син остров", email: "ana@exmaple.bg" };
  assert.equal(keptWords(null, made, true), "Нов профил: Син остров. С имейла ana@exmaple.bg досега нямаше профил.");
  assert.equal(keptWords(ana, made, true), "Нов профил: Син остров. С имейла ana@exmaple.bg досега нямаше профил.");
});

test("the reminder's asks as kept: anything unreadable is none yet", () => {
  const old = remindAsks(JSON.stringify({ n: 1, day: "2026-11-17", shown: "2026-11-18" }));
  assert.equal(old.n, 1);
  assert.equal(old.day, "2026-11-17");
  assert.deepEqual(remindAsks("not json"), remindAsks(null));
});

test("„Не сега“ to the reminder by mail holds the ask to keep the game that day; a yes ends the asking", () => {
  const day = "2026-11-18";
  const a = remindAsks(null);
  const no = remindAnswered(a, "mail", day, false);
  assert.equal(no.mailNo, day);
  assert.equal(no.n, 1);
  assert.equal(no.day, day);
  assert.equal(remindAnswered(a, "push", day, false).mailNo, undefined, "a notification's „Не сега“ isn't the email's");
  assert.equal(remindAsks(JSON.stringify(no)).mailNo, day, "kept over a reload");
  assert.equal(remindAnswered(no, "mail", "2026-11-19", true).n, 3);
});
