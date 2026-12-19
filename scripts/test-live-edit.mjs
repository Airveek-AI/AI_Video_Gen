import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyLiveOps, cueId } from "../app/_lib/live-edit.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/live-short.json", import.meta.url), "utf8"));
const scenes = fixture.sceneWords.map((words, k) => ({ words, n: k + 1 }));
// The live pack's extras beside the zooms: strengths, the least gap, and the zooms the plan asked for (the build kept two of three).
const withExtras = (short) => ({ ...short, camera: { ...short.camera, punch: 1.14, push: 1.1, zoomGap: 5, wanted: [{ t: 2.462, type: "punch" }, { t: 5.124, type: "push" }, { t: 17.218, type: "punch" }] } });
const base = { short: withExtras(fixture.base.short), cues: fixture.base.cues, music: { lib: "calm-1", level: 0.1, duck: [] } };
const without = (short, ...keys) => JSON.parse(JSON.stringify(short, (name, value) => (keys.includes(name) ? undefined : value)));

for (const item of fixture.cases) {
  test(`golden: ${item.title} matches the engine's compose`, () => {
    const result = applyLiveOps(base, item.ops, scenes);
    assert.deepEqual(result.live, item.ops.map(() => true));
    assert.equal(result.approx, item.approx);
    // A zoom also moves the face inside the graphics' windows (geo): the preview keeps the old one.
    // Without a logo, `bugHidden` (where the logo may sit) shows nothing; the preview leaves it as it was.
    const strip = (short) => without(short, "bugHidden", "punch", "push", "zoomGap", "wanted", ...(item.approx ? ["geo"] : []));
    assert.deepEqual(strip(result.state.short), strip(item.expect.short));
    assert.deepEqual(result.state.cues.map((cue) => [cue.id, cue.t, cue.gain]), item.expect.cues.map((cue) => [cue.id, cue.t, cue.gain]));
  });
}

test("the base state is never changed", () => {
  const before = JSON.stringify(base);
  applyLiveOps(base, [{ op: "text", at: "14-26", field: "label", value: "x" }, { op: "remove_scene", at: "38-60" }, { op: "zoom", word: 30, type: "punch" }], scenes);
  assert.equal(JSON.stringify(base), before);
});

test("edits that need the server are left out and change nothing", () => {
  const ops = [
    { op: "cut", words: "3-4" },
    { op: "layout", at: "14-26", value: "full" },
    { op: "captions", position: "low" },
    { op: "fix", words: "8-9", text: "two words made one" }, // merging words regroups the captions
    { op: "text", at: "99-100", field: "title", value: "no such scene" },
    { op: "text", at: "14-26", field: "kicker", value: "a field this card has not got" },
    { op: "text", at: "14-26", field: "value", value: "" },
    { op: "remove_scene", at: "65-67" }, // the end card stays
    { op: "highlight", words: "400", on: true },
    { op: "zoom", word: 400, type: "punch" },
    { op: "sfx", at: "x474", do: "swap" },
    { op: "sfx_add", word: 3, kind: "pop" },
    { op: "music", mood: "calm", level: null },
  ];
  const result = applyLiveOps(base, ops, scenes);
  assert.deepEqual(result.live, ops.map(() => false));
  assert.deepEqual(result.state, base);
  assert.equal(result.approx, false);
});

test("a zoom too close to another is dropped by the build, as the final file does; without the plan's list it is left to the server", () => {
  const near = base.short.groups.flatMap((g) => g.words).find((w) => w.start > 3.0 && w.start < 3.9);
  assert.ok(near);
  const op = [{ op: "zoom", word: near.i, type: "punch" }];
  const withList = applyLiveOps(base, op, scenes);
  assert.deepEqual(withList.live, [true]);
  assert.deepEqual(withList.state.short.camera.zooms, base.short.camera.zooms);
  const bare = structuredClone(base);
  delete bare.short.camera.wanted;
  assert.deepEqual(applyLiveOps(bare, op, scenes).live, [false]);
});

test("a fix keeps the closing punctuation of the word it replaces", () => {
  const punctuated = structuredClone(base);
  punctuated.short.groups[0].words[2].text = "here,";
  const word = punctuated.short.groups[0].words[2];
  const result = applyLiveOps(punctuated, [{ op: "fix", words: String(word.i), text: "there" }], scenes);
  assert.equal(result.state.short.groups[0].words[2].text, "there,");
});

test("sound edits: remove, quieter (-6 dB), and the id of a cue", () => {
  const quiet = applyLiveOps(base, [{ op: "sfx", at: "x577", do: "quieter" }, { op: "sfx", at: "x474", do: "remove" }, { op: "sfx", at: "x9999", do: "remove" }], scenes);
  assert.deepEqual(quiet.live, [true, true, false]);
  assert.equal(quiet.state.cues.find((cue) => cue.id === "x577").gain, 0.15);
  assert.equal(quiet.state.cues.some((cue) => cue.id === "x474"), false);
  assert.equal(cueId(5.774), "x577");
  assert.equal(base.cues.find((cue) => cue.id === "x577").gain, 0.3);
});

test("music level: a level is live, a new mood is not, and no music is nothing to change", () => {
  const level = applyLiveOps(base, [{ op: "music", mood: null, level: "low" }, { op: "music", mood: "warm", level: "high" }], scenes);
  assert.deepEqual(level.live, [true, false]);
  assert.equal(level.state.music.level, 0.07, "the engine's word for low");
  assert.deepEqual(applyLiveOps({ ...base, music: null }, [{ op: "music", mood: null, level: "low" }], scenes).live, [false]);
});

test("edits stack: a removed graphic is not there for the next edit, and later ones still land", () => {
  const ops = [{ op: "remove_scene", at: "14-26" }, { op: "text", at: "14-26", field: "label", value: "gone" }, { op: "text", at: "38-60", field: "title", value: "Still here" }, { op: "remove_scene", at: "38-60" }];
  const result = applyLiveOps(base, ops, scenes);
  assert.deepEqual(result.live, [true, false, true, true]);
  assert.deepEqual(result.state.short.scenes.map((scene) => scene.type), ["title", "keyword", "end"]);
});

test("a version whose scene list does not match the timeline refuses text and remove edits", () => {
  const result = applyLiveOps(base, [{ op: "text", at: "14-26", field: "label", value: "x" }, { op: "fix", words: "9", text: "Pharma" }], scenes.slice(0, 3));
  assert.deepEqual(result.live, [false, true]);
});
