// The grades risen in a result's news, in words (news.ts, risen): a list the Bulgarian way, each chapter with its own
// „по“ (held to the name by a no-break space, here a space) and „и“ only before the last, since four chapters' names
// have an „и“ of their own („Кино и телевизия“).
import assert from "node:assert/strict";
import { test } from "node:test";

// The page ui.ts loads into, as little of it as it reads as it loads.
Object.assign(globalThis, {
  location: { pathname: "/", search: "", hash: "" },
  document: { addEventListener: () => {}, getElementById: () => null, documentElement: { dataset: {} } },
});
const { risen } = await import("./news.ts");

const words = (...ranks: [number, string][]) =>
  risen(
    ranks.map(([to, chapter]) => ({ name: "", chapter, to })),
    (c) => `[${c}]`,
  )
    .join("")
    .replaceAll("\u00a0", " ");

test("one chapter, two and three, each with its „по“ and „и“ only before the last", () => {
  assert.equal(words([1, "history"]), "Среден 3 по [history]");
  assert.equal(words([1, "history"], [1, "movies"]), "Среден 3 по [history] и по [movies]");
  assert.equal(words([1, "history"], [1, "movies"], [1, "sports"]), "Среден 3 по [history], по [movies] и по [sports]");
  const raw = risen([{ name: "", chapter: "history", to: 2 }], (c) => c).join("");
  assert.equal(raw, "Добър\u00a04 по\u00a0history", "„по“ never at a line's end, nor a grade's number");
});

test("each grade once with its chapters, „а“ before the last grade", () => {
  assert.equal(
    words([2, "history"], [1, "geography"], [1, "science"]),
    "Добър 4 по [history], а Среден 3 по [geography] и по [science]",
  );
  assert.equal(
    words([3, "music"], [2, "history"], [1, "science"]),
    "Много добър 5 по [music], Добър 4 по [history], а Среден 3 по [science]",
  );
});
