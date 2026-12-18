import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addOp } from "../app/_lib/edit-tray.ts";
import { parseTimeline } from "../app/_lib/timeline.ts";
import { extendRange, highlightOp, isHighlighted, pendingOf, phraseRange, phrasesOf, rangeText, shortRangeProblem, stepWord, textOfRange } from "../app/_lib/transcript.ts";

const tl = parseTimeline(JSON.parse(readFileSync(new URL("./fixtures/timeline.json", import.meta.url), "utf8")));
const add = (items, op) => { const result = addOp(items, op, tl); assert.equal(result.error, null, result.error ?? ""); return result.items; };

test("phrases group the kept words by the timeline's phrase ranges", () => {
  const groups = phrasesOf(tl);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map((group) => [group[0].i, group[group.length - 1].i]), [[0, 13], [14, 22], [23, 31]]);
  assert.equal(groups.flat().length, tl.words.length);
});

test("words outside every phrase are still shown, in order", () => {
  const groups = phrasesOf({ words: tl.words, phrases: [[0, 13]] });
  assert.equal(groups.flat().length, tl.words.length);
  assert.deepEqual(groups.flat().map((word) => word.i), tl.words.map((word) => word.i));
  assert.equal(phrasesOf({ words: [], phrases: [] }).length, 0);
});

test("phraseRange finds the phrase, including through a merged word", () => {
  assert.deepEqual(phraseRange(tl, 5), { a: 0, b: 13 });
  assert.deepEqual(phraseRange(tl, 25), { a: 23, b: 31 });
  assert.equal(phraseRange(tl, 999), null);
});

test("range text and the 1-3 word limit", () => {
  assert.equal(rangeText(4, 4), "4");
  assert.equal(rangeText(9, 4), "4-9");
  assert.equal(shortRangeProblem(4, 6), null);
  assert.match(shortRangeProblem(4, 7), /1 to 3/);
  assert.equal(textOfRange(tl, 23, 25), "2026 for everyone");
});

test("stepWord moves one kept word, skips the merged range and stops at the ends", () => {
  assert.equal(stepWord(tl, 23, 1).i, 24);
  assert.equal(stepWord(tl, 24, 1).i, 26);
  assert.equal(stepWord(tl, 25, 1).i, 26);
  assert.equal(stepWord(tl, 26, -1).i, 24);
  assert.equal(stepWord(tl, 0, -1).i, 0);
  assert.equal(stepWord(tl, 31, 1).i, 31);
  assert.equal(stepWord(tl, null, 1).i, 0);
  assert.equal(stepWord(tl, null, -1).i, 31);
  assert.equal(stepWord({ words: [] }, null, 1), null);
});

test("extendRange keeps merged words whole and accepts either order", () => {
  assert.deepEqual(extendRange(tl, 22, 24), { a: 22, b: 25 });
  assert.deepEqual(extendRange(tl, 26, 24), { a: 24, b: 26 });
  assert.deepEqual(extendRange(tl, 5, 5), { a: 5, b: 5 });
});

test("pending fixes and highlights follow the tray", () => {
  let tray = add([], { op: "fix", words: "24-25", text: "for all" });
  tray = add(tray, { op: "highlight", words: "13", on: false });
  tray = add(tray, { op: "highlight", words: "26", on: true });
  const pending = pendingOf(tl, tray);
  assert.deepEqual(pending.fix.get(24), { text: "for all", first: true });
  const word13 = tl.words.find((word) => word.i === 13);
  const word26 = tl.words.find((word) => word.i === 26);
  assert.equal(isHighlighted(word13, pending), false);
  assert.equal(isHighlighted(word26, pending), true);
  assert.equal(isHighlighted(tl.words.find((word) => word.i === 23), pending), true);
});

test("highlightOp turns on, and off only when every word is already highlighted", () => {
  assert.deepEqual(highlightOp(tl, [], 26, 26), { op: "highlight", words: "26", on: true });
  assert.deepEqual(highlightOp(tl, [], 23, 23), { op: "highlight", words: "23", on: false });
  assert.deepEqual(highlightOp(tl, [], 23, 24), { op: "highlight", words: "23-24", on: true });
  const tray = add([], { op: "highlight", words: "26", on: true });
  assert.equal(highlightOp(tl, tray, 26, 26).on, false);
});

test("the ops the panel builds pass the tray's own checks", () => {
  assert.equal(addOp([], highlightOp(tl, [], 5, 6), tl).error, null);
  assert.equal(addOp([], { op: "fix", words: "5-8", text: "x" }, tl).error !== null, true);
});
