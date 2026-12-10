import assert from "node:assert/strict";
import { test } from "node:test";
// A shared link's question, in words (link.ts).
import { bigLine, dareWords, goWords, issueMarks, knownWords, linkFact, scoreWords } from "./link.ts";

const r = { right: true };
const w = { right: false };

test("a run dealt from a link's question has its trail put back in the issue's order, a place not reached empty", () => {
  // Dealt 3, 0, 1, 2, 4…: the first mark is the issue's fourth.
  assert.deepEqual(issueMarks([r, w, w, r, w], 3), [w, w, r, r, w]);
  assert.deepEqual(issueMarks([r, w], 3), [w, undefined, undefined, r]);
  assert.deepEqual(issueMarks([r, w, r], 0), [r, w, r]);
  assert.deepEqual(issueMarks([w, r], undefined), [w, r]);
});

test("how many know it: „само“ under half, no number for too few", () => {
  assert.equal(knownWords(41), "Само 41 % го знаят.");
  assert.equal(knownWords(50), "50 % го знаят.");
  assert.equal(knownWords(-1), "");
});

test("the link's result: the line, the score to reach where the rest can reach it, the way on by name or number", () => {
  const maria = { n: 4, known: 41, name: "Мария", rights: 7, of: 10 };
  assert.equal(bigLine(maria, true), "Позна го. Знаят го само 41 %.");
  assert.equal(bigLine({ ...maria, known: -1 }, true), "Позна го.");
  assert.equal(bigLine(maria, false), "Мария го знаеше. Ти още не.");
  assert.equal(bigLine({ ...maria, name: "" }, false), "Някой го знаеше. Ти още не.");
  assert.equal(scoreWords(maria, true, 9), " изкара 7 от 10 днес. Останалите 9 те чакат.");
  assert.equal(scoreWords(maria, false, 9), " изкара 7 от 10 днес. Ще стигнеш ли 7 в другите 9?");
  assert.equal(scoreWords({ ...maria, rights: 10 }, false, 9), " изкара 10 от 10 днес. Останалите 9 те чакат.");
  assert.equal(goWords(maria, 9), "Играй срещу Мария");
  assert.equal(goWords({ ...maria, name: "" }, 9), "Играй останалите 9");
  assert.equal(dareWords(maria), " го знаеше. Само 41 % го знаят. А ти?");
  assert.equal(dareWords({ ...maria, known: -1 }), " го знаеше. А ти?");
});

test("the link's fact as the server says the book has it: ink, pencil, or neither", () => {
  assert.equal(linkFact({ ink: true }), "ink");
  assert.equal(linkFact({ pencil: true }), "pencil");
  assert.equal(linkFact({}), "plain");
});
