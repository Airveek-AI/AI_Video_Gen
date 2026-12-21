import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dragSelection, labelOf, partName, parseRange, parseTimeline, sceneAt, timelineVersionOf, wordAt, wordsIn } from "../app/_lib/timeline.ts";

const raw = () => JSON.parse(readFileSync(new URL("./fixtures/timeline.json", import.meta.url), "utf8"));
const timeline = () => parseTimeline(raw());

test("the fixture parses and keeps its scenes, words and sections", () => {
  const tl = timeline();
  assert.ok(tl);
  assert.equal(tl.scenes.length, 4);
  assert.equal(tl.scenes[0].texts[0].max, 40);
  assert.equal(tl.words.find((word) => word.fixed)?.to, 25);
  assert.equal(tl.cuts[0].words, "40-42");
  assert.equal(tl.strip?.tiles, 14);
});

test("parseTimeline rejects other versions, bad numbers and a missing plan", () => {
  assert.equal(parseTimeline({ ...raw(), v: 2 }), null);
  assert.equal(parseTimeline({ ...raw(), v: undefined }), null);
  assert.equal(timelineVersionOf({ v: 2 }), 2);
  const noPlan = raw(); delete noPlan.plan;
  assert.equal(parseTimeline(noPlan), null);
  assert.equal(parseTimeline({ ...raw(), plan: "XYZ" }), null);
  assert.equal(parseTimeline({ ...raw(), plan: "" }), null);
  assert.equal(parseTimeline({ ...raw(), duration: -1 }), null);
  assert.equal(parseTimeline({ ...raw(), duration: "13" }), null);
  assert.equal(parseTimeline({ ...raw(), duration: Number.NaN }), null);
  assert.equal(parseTimeline({ ...raw(), mode: "other" }), null);
  const badScene = raw(); badScene.scenes[0].t0 = 9;
  assert.equal(parseTimeline(badScene), null);
  const badWord = raw(); badWord.words[3].t1 = "x";
  assert.equal(parseTimeline(badWord), null);
  const badText = raw(); badText.scenes[0].texts[0].max = -2;
  assert.equal(parseTimeline(badText), null);
  const badAbility = raw(); badAbility.scenes[0].can.push("fly");
  assert.equal(parseTimeline(badAbility), null);
  for (const value of [null, [], "x", 7]) assert.equal(parseTimeline(value), null);
});

test("a free video has an empty plan and no scenes; a malformed side section is dropped, not fatal", () => {
  const free = parseTimeline({ v: 1, plan: "", duration: 9, mode: "free", editable: false, scenes: [], words: [] });
  assert.ok(free);
  assert.equal(free.editable, false);
  assert.equal(free.captions, null);
  assert.equal(free.cuts.length, 0);
  const loose = raw(); loose.sound = { music: 3 }; loose.brand = "x";
  const tl = parseTimeline(loose);
  assert.equal(tl.sound, null);
  assert.equal(tl.brand, null);
});

test("sceneAt: start inclusive, end exclusive, the very end is the last scene, gaps and outside are null", () => {
  const tl = timeline();
  assert.equal(sceneAt(tl, 0.05).n, 1);
  assert.equal(sceneAt(tl, 5.39).n, 1);
  assert.equal(sceneAt(tl, 5.4).n, 2);
  assert.equal(sceneAt(tl, 13.2).n, 4);
  assert.equal(sceneAt(tl, 0.01), null);
  assert.equal(sceneAt(tl, 13.21), null);
  assert.equal(sceneAt(tl, Number.NaN), null);
  assert.equal(sceneAt({ scenes: [] }, 1), null);
});

test("wordAt: edges, gaps between words, merged words", () => {
  const tl = timeline();
  assert.equal(wordAt(tl, 0.12).i, 0);
  assert.equal(wordAt(tl, 0.5), null);
  assert.equal(wordAt(tl, 0.52).i, 1);
  const merged = tl.words.find((word) => word.fixed);
  assert.equal(wordAt(tl, merged.t0 + 0.1), merged);
  const last = tl.words[tl.words.length - 1];
  assert.equal(wordAt(tl, last.t1), last);
  assert.equal(wordAt(tl, last.t1 + 1), null);
  assert.equal(wordAt(tl, -1), null);
  assert.equal(wordAt({ words: [] }, 0), null);
});

test("wordsIn returns the kept words in a range, including merged ones that overlap it", () => {
  const tl = timeline();
  assert.deepEqual(wordsIn(tl, 15, 16).map((word) => word.text), ["Oswald", "Center"]);
  assert.deepEqual(wordsIn(tl, 25, 25).map((word) => word.text), ["for everyone"]);
  assert.deepEqual(wordsIn(tl, 24, 26).map((word) => word.i), [24, 26]);
  assert.deepEqual(wordsIn(tl, 16, 15).length, 2);
  assert.equal(wordsIn(tl, 90, 95).length, 0);
});

test("parseRange accepts a or a-b and nothing else", () => {
  assert.deepEqual(parseRange("5"), { a: 5, b: 5 });
  assert.deepEqual(parseRange("5-9"), { a: 5, b: 9 });
  for (const bad of ["9-5", "a", "5-", "-5", "1-2-3", "123456", "", 5, null]) assert.equal(parseRange(bad), null);
});

test("labelOf is at most 60 characters and falls back to the texts and the part name", () => {
  const tl = timeline();
  assert.equal(labelOf(tl.scenes[0]), "Something big is coming this December");
  const long = { label: "x".repeat(100), texts: [], part: null };
  assert.equal(Array.from(labelOf(long)).length, 60);
  assert.equal(labelOf({ label: "", part: null, texts: [{ field: "label", text: "Left", min: 0, max: 9 }, { field: "sub", text: "Right", min: 0, max: 9 }] }), "Left · Right");
  assert.equal(labelOf({ label: "", part: null, texts: [{ field: "value", text: "42", min: 0, max: 9 }, { field: "label", text: "Users", min: 0, max: 9 }] }), "42");
  assert.equal(labelOf({ label: "", part: "k-counter", texts: [] }), "Counter");
  assert.equal(labelOf({ label: "k-counter · 0", part: "k-counter", texts: [] }), "Counter");
  assert.equal(labelOf({ label: "k-counter · 0", part: "k-counter", texts: [{ field: "value", text: "7th", min: 0, max: 9 }] }), "Counter · 7th");
  assert.equal(labelOf({ label: "k-ring · 0", part: "k-ring", texts: [{ field: "value", text: "0", min: 0, max: 9 }] }), "Progress ring · 0");
  assert.equal(labelOf({ label: "k-route", part: "k-route", texts: [] }), "Map route");
  assert.equal(labelOf({ label: "", part: "k-photo-grid", texts: [] }), "Photo Grid");
  assert.equal(labelOf({ label: "k-tag · 0", part: null, texts: [] }), "Tag");
  assert.equal(partName("k-notification"), "Notification");
  for (const id of ["k-button","k-calendar","k-card","k-chart","k-chat","k-checklist","k-cursor","k-document","k-phone","k-search","k-window"]) assert.ok(!/k-/.test(labelOf({ label: "", part: id, texts: [] })));
});

test("sfx: missing gives null, a good list parses, a bad item or more than 80 give null", () => {
  assert.equal(timeline().sfx, null);
  const withSfx = raw();
  withSfx.sfx = [{ id: "x523", name: "Soft pop", t: 5.23, dur: 0.4, kind: "pop" }, { id: "x1000", name: "Bell chime", t: 10, dur: 1.2, kind: "ding" }];
  assert.deepEqual(parseTimeline(withSfx).sfx.map((cue) => cue.id), ["x523", "x1000"]);
  const bad = (patch) => { const value = raw(); value.sfx = [{ id: "x523", name: "Soft pop", t: 5.23, dur: 0.4, kind: "pop", ...patch }]; return parseTimeline(value).sfx; };
  assert.equal(bad({ t: 14 }), null);
  assert.equal(bad({ dur: 0.01 }), null);
  assert.equal(bad({ dur: 6 }), null);
  assert.equal(bad({ kind: "boom" }), null);
  assert.equal(bad({ id: "523" }), null);
  assert.equal(bad({ name: "x".repeat(21) }), null);
  const many = raw();
  many.sfx = Array.from({ length: 80 }, (_, i) => ({ id: `x${i}`, name: "Pop", t: 1, dur: 0.2, kind: "pop" }));
  assert.equal(parseTimeline(many).sfx.length, 80);
  many.sfx.push({ id: "x99", name: "Pop", t: 1, dur: 0.2, kind: "pop" });
  assert.equal(parseTimeline(many).sfx, null);
  const notList = raw(); notList.sfx = "x";
  assert.equal(parseTimeline(notList).sfx, null);
  assert.ok(parseTimeline(notList), "a bad sfx list never blocks editing");
});

test("a drag in Select mode picks the words it covers and leaves the playhead where it was let go", () => {
  const tl = timeline();
  // Left to right, 1.4 s to 2.9 s: words 3..6; the playhead stays at the release point, not the first word (1.32 s).
  assert.deepEqual(dragSelection(tl, 1.4, 2.9), { a: 3, b: 6, at: 2.9 });
  // Right to left: the same words, the playhead at the release point (the start of the range).
  assert.deepEqual(dragSelection(tl, 2.9, 1.4), { a: 3, b: 6, at: 1.4 });
  // Under 0.3 s is a click: no selection.
  assert.equal(dragSelection(tl, 1.4, 1.6), null);
  // Past the last word: no words, no selection.
  assert.equal(dragSelection(tl, tl.duration + 1, tl.duration + 3), null);
});
