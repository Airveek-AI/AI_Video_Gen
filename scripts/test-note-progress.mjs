import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { hitTest, hoverName, progressLine, splitStep, stateOfNote } from "../app/_lib/notes.ts";
import { parseTimeline } from "../app/_lib/timeline.ts";

test("a plain step has no progress", () => {
  assert.deepEqual(splitStep("Changing your video"), { text: "Changing your video", progress: null });
  assert.deepEqual(splitStep(null), { text: null, progress: null });
});

test("the step text and the progress after it are split", () => {
  const { text, progress } = splitStep('Changing your video\n{"done":["n1"],"skipped":["n2"],"current":"n3","total":4}');
  assert.equal(text, "Changing your video");
  assert.deepEqual(progress, { done: ["n1"], partly: [], skipped: ["n2"], current: "n3", total: 4 });
  assert.equal(stateOfNote(progress, "n1"), "applied");
  assert.equal(stateOfNote(progress, "n2"), "skipped");
  assert.equal(stateOfNote(progress, "n3"), "working");
  assert.equal(stateOfNote(progress, "n4"), "waiting");
  assert.equal(progressLine(progress, "captions"), "Applying 3 of 4 · captions");
});

test("broken progress keeps the text and gives none", () => {
  for (const tail of ["{", "[]", '{"done":["x"],"total":2}', '{"done":[],"total":0}', '{"done":[],"current":5,"total":2}']) {
    const out = splitStep(`Rendering your change\n${tail}`);
    assert.equal(out.text, "Rendering your change");
    assert.equal(out.progress, null);
  }
});

test("the sound picture is kept when it is 0..100 numbers, else dropped", () => {
  const base = JSON.parse(readFileSync(new URL("./fixtures/timeline-sfx.json", import.meta.url), "utf8"));
  const wave = Array.from({ length: 240 }, (_, i) => i % 101);
  assert.equal(parseTimeline(base).wave, null);
  assert.deepEqual(parseTimeline({ ...base, wave }).wave, wave);
  assert.equal(parseTimeline({ ...base, wave: [1, 2, 300, 4, 5, 6, 7, 8, 9] }).wave, null);
});

test("hover names follow the hit test", () => {
  const tl = parseTimeline(JSON.parse(readFileSync(new URL("./fixtures/timeline-sfx.json", import.meta.url), "utf8")));
  assert.equal(hoverName(hitTest(tl, 0.1, 5, 5)), null);
  const hit = { element: "captions", scene: null, words: "0", text: "", t0: 0, t1: 1, box: null };
  assert.equal(hoverName(hit), "Caption");
  assert.equal(hoverName({ ...hit, element: "speaker" }), "Your face");
});
