import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  cardsFor, changedRanges, editTime, fieldName, graphicText, layoutName, parentOf, pathOfOp, playFrom, trayLine,
} from "../app/_lib/edit-guide.ts";
import { parseTimeline } from "../app/_lib/timeline.ts";

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const v1 = parseTimeline(load("timeline.json"));
const v2 = parseTimeline(load("timeline-v2.json"));
const item = (op) => ({ op });
const near = (actual, wanted) => assert.ok(Math.abs(actual - wanted) < 0.001, `${actual} is not ${wanted}`);

test("cardsFor: a designed video shows the six cards", () => {
  assert.deepEqual(cardsFor(v1).map((card) => card.id), ["captions", "text", "cut", "music", "zoom", "ask"]);
  assert.equal(cardsFor(v1)[0].title, "Words I say");
  assert.deepEqual(cardsFor(v1)[2].lanes, ["captions", "text"]);
});

test("cardsFor: captions mode has no Text on screen; no words leaves Music and Something else", () => {
  const captions = { ...v1, scenes: [] };
  assert.deepEqual(cardsFor(captions).map((card) => card.id), ["captions", "cut", "music", "zoom", "ask"]);
  assert.deepEqual(cardsFor({ ...v1, scenes: [], words: [] }).map((card) => card.id), ["music", "ask"]);
});

test("cardsFor: the Music card carries the off state", () => {
  assert.equal(cardsFor(v1).find((card) => card.id === "music").off, false);
  assert.equal(cardsFor({ ...v1, settings: { ...v1.settings, music: false } }).find((card) => card.id === "music").off, true);
});

test("fieldName: every field the editor allows has a plain name, and no id leaks", () => {
  const fields = ["title", "kicker", "sub", "value", "label", "text", "by", "line", "button", "cta", "left.text", "right.text", "left.label", "right.label"];
  for (let n = 0; n < 4; n += 1) fields.push(`items.${n}.text`, `items.${n}.sub`);
  for (const field of fields) {
    const name = fieldName(field);
    assert.match(name, /^[A-Z][a-z]/, field);
    assert.ok(!/[._]|items/.test(name), `${field} -> ${name}`);
  }
  assert.equal(fieldName("value"), "Big number");
  assert.equal(fieldName("items.1.sub"), "Point 2, small line");
  assert.equal(layoutName("split"), "Half screen");
  assert.equal(layoutName("takeover"), "Big card");
  assert.equal(layoutName("full"), "Over my video");
});

test("graphicText: big text first, the line under it second, animated graphics by their name", () => {
  assert.deepEqual(graphicText(v1.scenes[1]), { main: "2026", second: "Oswald Center launch" });
  assert.deepEqual(graphicText(v1.scenes[2]), { main: "Counter", second: "" });
});

test("editTime: one case per change; music and caption position are the whole film", () => {
  assert.deepEqual(editTime({ op: "text", at: "14-22", field: "label", value: "X" }, v1), { t0: 5.4, t1: 9.7 });
  assert.deepEqual(editTime({ op: "layout", at: "0-13", value: "full" }, v1), { t0: 0.05, t1: 5.4 });
  assert.deepEqual(editTime({ op: "remove_scene", at: "23-27" }, v1), { t0: 9.7, t1: 11.8 });
  assert.deepEqual(editTime({ op: "fix", words: "15-16", text: "X" }, v1), { t0: 6.12, t1: 6.86 });
  assert.deepEqual(editTime({ op: "highlight", words: "15", on: true }, v1), { t0: 6.12, t1: 6.46 });
  assert.deepEqual(editTime({ op: "zoom", word: 27, type: "punch" }, v1), { t0: 10.92, t1: 11.26 });
  assert.deepEqual(editTime({ op: "cut", words: "5-6" }, v1), { t0: 2.12, t1: 2.86 });
  near(editTime({ op: "restore", words: "40-42" }, v1).t0, 11.6);
  assert.equal(editTime({ op: "music", mood: "calm", level: null }, v1), null);
  assert.equal(editTime({ op: "captions", position: "low" }, v1), null);
});

test("changedRanges: a text change gives the scene, a fix gives the word", () => {
  const text = changedRanges(v1, v2, { ops: [{ op: "text", at: "14-22", field: "label", value: "Oswald Center opens" }], ask: null });
  assert.deepEqual(text, [{ t0: 4.66, t1: 8.96 }]);
  const fix = changedRanges(v1, v2, { ops: [{ op: "fix", words: "15", text: "Oswold" }], ask: null });
  near(fix[0].t0, 5.38);
  near(fix[0].t1, 5.72);
});

test("changedRanges: a cut is the new cut's time; a removed scene is the gap", () => {
  const cut = changedRanges(v1, v2, { ops: [{ op: "cut", words: "5-6" }], ask: null });
  assert.deepEqual(cut, [{ t0: 1.12, t1: 3.12 }]);
  const gone = { ...v2, scenes: v2.scenes.filter((scene) => scene.id !== "w14-22") };
  const gap = changedRanges(v1, gone, { ops: [{ op: "remove_scene", at: "14-22" }], ask: null });
  assert.deepEqual(gap, [{ t0: 4.66, t1: 5.16 }]);
});

test("changedRanges: music only is the whole film; nothing changed is empty", () => {
  assert.equal(changedRanges(v1, v1, { ops: [{ op: "music", mood: "calm", level: "low" }], ask: null }), "whole");
  assert.deepEqual(changedRanges(v1, v1, { ops: [], ask: { text: "shorter", target: null } }), []);
  assert.deepEqual(changedRanges(v1, v1, { ops: [], ask: null }), []);
});

test("changedRanges: a typed ask with no target finds the changed parts by comparing", () => {
  const found = changedRanges(v1, v2, { ops: [], ask: { text: "tidy", target: null } });
  assert.ok(Array.isArray(found));
  assert.ok(found.some((range) => range.t0 <= 4.66 && range.t1 >= 8.96), "the scene with new text is in it");
  assert.ok(found.some((range) => range.t0 <= 1.12 && range.t1 >= 3.12), "the cut is in it");
  const target = { kind: "scene", words: "14-22", scene: "w14-22", t0: 5.4, t1: 9.7 };
  assert.deepEqual(changedRanges(v1, v2, { ops: [], ask: { text: "x", target } }), [{ t0: 4.66, t1: 8.96 }]);
});

test("changedRanges: sound or caption changes found by comparing count as the whole film", () => {
  const quieter = { ...v1, sound: { ...v1.sound, level: 0.06 } };
  assert.equal(changedRanges(v1, quieter, { ops: [], ask: { text: "quieter", target: null } }), "whole");
});

test("playFrom: 1.5 s before the first change, never below 0, whole film starts at 0", () => {
  assert.equal(playFrom([{ t0: 9, t1: 10 }, { t0: 4.5, t1: 6 }]), 3);
  assert.equal(playFrom([{ t0: 0.4, t1: 1 }]), 0);
  assert.equal(playFrom("whole"), 0);
  assert.equal(playFrom([]), 0);
});

test("parseTimeline: proxy and frames are optional and frames must match the scenes", () => {
  assert.equal(v1.proxy, null);
  assert.equal(v1.frames, null);
  const raw = load("timeline.json");
  const ok = parseTimeline({ ...raw, proxy: { w: 540, h: 960, bytes: 3200000 }, frames: { w: 108, h: 192, at: [1.2, 6.6, 10.7, 12.2] } });
  assert.deepEqual(ok.proxy, { w: 540, h: 960, bytes: 3200000 });
  assert.equal(ok.frames.at.length, 4);
  const wrong = parseTimeline({ ...raw, frames: { w: 108, h: 192, at: [1.2, 6.6] } });
  assert.equal(wrong.frames, null);
  assert.equal(parseTimeline({ ...raw, proxy: "nope" }).proxy, null);
});

test("trayLine: the wording of each row and the time", () => {
  assert.deepEqual(trayLine(item({ op: "text", at: "14-22", field: "label", value: "Oswald Center opens" }), v1, 1),
    { n: 1, at: "0:05", text: "Text on screen · “Oswald Center launch” → “Oswald Center opens”" });
  assert.deepEqual(trayLine(item({ op: "fix", words: "15", text: "Oswold" }), v1, 2), { n: 2, at: "0:06", text: "Caption · “Oswald” → “Oswold”" });
  assert.deepEqual(trayLine(item({ op: "music", mood: "calm", level: "low" }), v1, 3), { n: 3, at: "All", text: "Music · calm and quieter" });
  assert.equal(trayLine(item({ op: "music", mood: null, level: "high" }), v1, 1).text, "Music · louder");
  assert.equal(trayLine(item({ op: "captions", position: null }), v1, 1).text, "Captions · as the style sets it");
  assert.equal(trayLine(item({ op: "zoom", word: 27, type: "push" }), v1, 1).text, "Slow zoom · “joins”");
  assert.equal(trayLine(item({ op: "remove_scene", at: "0-13" }), v1, 1).text, "Remove graphic · “Something big is coming thi…”");
});

test("the guide's paths: back goes one step up, and a change opens its own step", () => {
  assert.equal(parentOf("text.w14-22"), "text");
  assert.equal(parentOf("captions.fix"), "captions");
  assert.equal(parentOf("notes"), "notes");
  assert.equal(parentOf("home"), "home");
  assert.equal(parentOf("cut.words"), "cut");
  assert.equal(parentOf("music"), "home");
  assert.equal(parentOf("home"), "home");
  assert.equal(pathOfOp({ op: "text", at: "14-22", field: "label", value: "x" }, v1), "text.w14-22");
  assert.equal(pathOfOp({ op: "fix", words: "1", text: "x" }, v1), "captions.fix");
  assert.equal(pathOfOp({ op: "remove_scene", at: "14-22" }, v1), "cut.graphic");
});
