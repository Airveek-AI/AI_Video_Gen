import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  addOp, loadTray, LEVELS, MAX_HISTORY, MAX_ITEMS, opProblem, opsOf, saveTray, specOf, specProblem, summaryOf, targetLabel, timeHint, trayKey,
} from "../app/_lib/edit-tray.ts";
import { parseTimeline } from "../app/_lib/timeline.ts";

const tl = parseTimeline(JSON.parse(readFileSync(new URL("./fixtures/timeline.json", import.meta.url), "utf8")));
const add = (items, op) => { const result = addOp(items, op, tl); assert.equal(result.error, null, result.error ?? ""); return result.items; };
const refused = (items, op) => { const result = addOp(items, op, tl); assert.ok(result.error, "expected a refusal"); assert.equal(result.items.length, items.length); return result.error; };
const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), map }; };

test("same scene and field replaces the earlier text item; restoring the original drops it", () => {
  let items = add([], { op: "text", at: "0-13", field: "title", value: "One" });
  items = add(items, { op: "text", at: "0-13", field: "kicker", value: "Two" });
  items = add(items, { op: "text", at: "0-13", field: "title", value: "Three" });
  assert.deepEqual(opsOf(items).map((op) => op.value), ["Two", "Three"]);
  items = add(items, { op: "text", at: "0-13", field: "title", value: "Something big is coming this December" });
  assert.equal(items.length, 1);
  assert.equal(items[0].line, "Scene 1 kicker");
});

test("text limits come from the fixture's texts", () => {
  const max = tl.scenes[0].texts[0].max;
  add([], { op: "text", at: "0-13", field: "title", value: "x".repeat(max) });
  assert.match(refused([], { op: "text", at: "0-13", field: "title", value: "x".repeat(max + 1) }), /40 characters/);
  assert.match(refused([], { op: "text", at: "0-13", field: "title", value: "  " }), /empty/);
  add([], { op: "text", at: "0-13", field: "sub", value: "" });
  for (const scene of tl.scenes) for (const text of scene.texts) {
    if (text.max <= 90) add([], { op: "text", at: scene.words, field: text.field, value: "y".repeat(text.max) });
    if (scene.can.includes("text")) assert.ok(addOp([], { op: "text", at: scene.words, field: text.field, value: "y".repeat(text.max + 1) }, tl).error);
  }
  assert.ok(refused([], { op: "text", at: "23-27", field: "title", value: "a" }));
  assert.ok(refused([], { op: "text", at: "0-13", field: "bogus", value: "a" }));
  assert.ok(refused([], { op: "text", at: "99-100", field: "title", value: "a" }));
  assert.ok(refused([], { op: "text", at: "0-13", field: "title", value: "a<b" }));
});

test("layout replaces per scene and a no-change drops; remove_scene drops that scene's text and layout items", () => {
  let items = add([], { op: "layout", at: "0-13", value: "full" });
  items = add(items, { op: "layout", at: "0-13", value: "takeover" });
  assert.equal(items.length, 1);
  assert.equal(items[0].line, "Scene 1: takeover layout");
  items = add(items, { op: "layout", at: "0-13", value: "split" });
  assert.equal(items.length, 0);
  items = add(items, { op: "text", at: "14-22", field: "value", value: "2027" });
  items = add(items, { op: "layout", at: "14-22", value: "full" });
  items = add(items, { op: "text", at: "0-13", field: "title", value: "Keep" });
  items = add(items, { op: "remove_scene", at: "14-22" });
  assert.deepEqual(opsOf(items).map((op) => op.op), ["text", "remove_scene"]);
  assert.equal(items[1].line, "Remove scene 2");
  assert.match(refused(items, { op: "text", at: "14-22", field: "value", value: "1" }), /removed/);
  assert.equal(add(items, { op: "remove_scene", at: "14-22" }).length, 2);
});

test("a later fix on the same words replaces the earlier one; fix limits and the original text", () => {
  let items = add([], { op: "fix", words: "15-16", text: "Oshwal Centre" });
  items = add(items, { op: "fix", words: "15-16", text: "Oshwal Center" });
  assert.equal(items.length, 1);
  assert.equal(items[0].line, "Caption: “Oswald Center” → “Oshwal Center”");
  assert.equal(add(items, { op: "fix", words: "15-16", text: "Oswald Center" }).length, 0);
  assert.ok(refused([], { op: "fix", words: "15-18", text: "x" }));
  assert.ok(refused([], { op: "fix", words: "15", text: "x".repeat(61) }));
  assert.ok(refused([], { op: "fix", words: "15", text: " " }));
  assert.ok(refused([], { op: "fix", words: "80", text: "x" }));
});

test("highlight on then off cancels; same state again replaces; already-highlighted is a no-op", () => {
  let items = add([], { op: "highlight", words: "18", on: true });
  assert.equal(items[0].line, "Highlight “launch”");
  assert.equal(add(items, { op: "highlight", words: "18", on: true }).length, 1);
  assert.equal(add(items, { op: "highlight", words: "18", on: false }).length, 0);
  assert.equal(add([], { op: "highlight", words: "13", on: true }).length, 0);
  assert.equal(add([], { op: "highlight", words: "13", on: false }).length, 1);
});

test("a cut removes fixes, highlights and zooms inside it and replaces the same cut; restore cancels a queued cut", () => {
  let items = add([], { op: "fix", words: "15-16", text: "Oshwal Center" });
  items = add(items, { op: "highlight", words: "19", on: true });
  items = add(items, { op: "zoom", word: 28, type: "push" });
  items = add(items, { op: "highlight", words: "30", on: true });
  items = add(items, { op: "cut", words: "14-22" });
  assert.deepEqual(opsOf(items).map((op) => op.op), ["zoom", "highlight", "cut"]);
  items = add(items, { op: "cut", words: "14-22" });
  assert.equal(items.filter((item) => item.op.op === "cut").length, 1);
  assert.match(refused(items, { op: "fix", words: "16", text: "x" }), /cut/);
  items = add(items, { op: "restore", words: "14-22" });
  assert.deepEqual(opsOf(items).map((op) => op.op), ["zoom", "highlight"]);
});

test("restore must match an existing cut; zoom edits and music and captions replace", () => {
  assert.ok(refused([], { op: "restore", words: "1-2" }));
  assert.equal(add([], { op: "restore", words: "40-42" }).length, 1);
  assert.equal(add([], { op: "zoom", word: 27, type: "punch" }).length, 0);
  assert.equal(add([], { op: "zoom", word: 27, type: "push" }).length, 1);
  assert.equal(add([], { op: "zoom", word: 27, type: null }).length, 1);
  let items = add([], { op: "zoom", word: 28, type: "punch" });
  items = add(items, { op: "zoom", word: 28, type: null });
  assert.equal(items.length, 0);
  items = add([], { op: "music", mood: "calm", level: "low" });
  items = add(items, { op: "music", mood: "warm", level: null });
  items = add(items, { op: "captions", position: "low" });
  items = add(items, { op: "captions", position: "middle" });
  assert.equal(items.length, 2);
  assert.equal(items[0].op.mood, "warm");
  const off = parseTimeline({ ...JSON.parse(readFileSync(new URL("./fixtures/timeline.json", import.meta.url), "utf8")), settings: { music: false } });
  assert.match(addOp([], { op: "music", mood: "calm", level: null }, off).error, /Music is off/);
  assert.equal(LEVELS.medium, 0.12);
});

test("the tray holds at most 20 edits", () => {
  let items = [];
  const free = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20];
  for (const i of free) items = add(items, { op: "highlight", words: String(i), on: true });
  assert.equal(items.length, MAX_ITEMS);
  assert.match(refused(items, { op: "highlight", words: "22", on: true }), /20 changes/);
  assert.equal(add(items, { op: "highlight", words: "3", on: false }).length, 19);
});

test("timeHint says about 30 s, or a minute when the whole film re-renders", () => {
  assert.equal(timeHint([]), "");
  assert.equal(timeHint(add([], { op: "text", at: "0-13", field: "title", value: "A" })), "about 30 s");
  assert.equal(timeHint(add([], { op: "zoom", word: 28, type: "push" })), "about a minute");
  assert.equal(timeHint(add([], { op: "cut", words: "1-2" })), "about a minute");
});

test("summaryOf follows the three shapes and never passes 1000 characters", () => {
  let items = add([], { op: "fix", words: "15", text: "Oshwal" });
  items = add(items, { op: "text", at: "14-22", field: "label", value: "New" });
  items = add(items, { op: "layout", at: "14-22", value: "full" });
  assert.equal(summaryOf(items, null, tl), "Quick edits: caption “Oswald” → “Oshwal”; scene 2 label; scene 2 layout full");
  const target = { kind: "scene", words: "0-13", scene: "w0-13", t0: 0.05, t1: 5.4 };
  assert.equal(summaryOf([], { text: "make it shorter", target }, tl), "Text at 0:00–0:05: make it shorter");
  assert.equal(summaryOf([], { text: "make it shorter", target: null }, tl), "make it shorter");
  assert.match(summaryOf(items.slice(0, 2), { text: "tighter", target: null }, tl), /^tighter \+ 2 quick edits: caption/);
  assert.equal(summaryOf(items.slice(0, 1), { text: "tighter", target: null }, tl).includes("1 quick edit:"), true);
  assert.ok(Array.from(summaryOf(items, { text: "w".repeat(1000), target }, tl)).length <= MAX_HISTORY);
  assert.equal(targetLabel({ kind: "words", words: "15-16", t0: 9, t1: 10 }, tl), "Caption “Oswald Center” · 0:09");
  assert.equal(targetLabel({ kind: "moment", words: "1-2", t0: 8, t1: 12 }, tl), "0:08–0:12");
});

test("specOf builds a spec that passes the Edge rules, and refuses what they refuse", () => {
  let items = add([], { op: "fix", words: "15-16", text: "Oshwal Centre" });
  items = add(items, { op: "text", at: "0-13", field: "kicker", value: "Health" });
  items = add(items, { op: "layout", at: "14-22", value: "full" });
  items = add(items, { op: "remove_scene", at: "23-27" });
  items = add(items, { op: "highlight", words: "18", on: true });
  items = add(items, { op: "zoom", word: 28, type: "punch" });
  items = add(items, { op: "cut", words: "1-2" });
  items = add(items, { op: "restore", words: "40-42" });
  items = add(items, { op: "music", mood: "calm", level: "high" });
  items = add(items, { op: "captions", position: "low" });
  assert.equal(items.length, 10);
  const target = { kind: "scene", words: "0-13", scene: "w0-13", t0: 0.05, t1: 5.4 };
  for (const ask of [null, { text: "  make it shorter  ", target }, { text: "x", target: null }]) {
    const result = specOf(tl.plan, items, ask, tl);
    assert.equal(result.error, null);
    assert.equal(specProblem(result.spec), null);
    assert.deepEqual(Object.keys(result.spec), ["v", "base", "ops", "ask"]);
    assert.ok(Array.from(result.text).length <= 1000);
  }
  assert.equal(specOf(tl.plan, [], { text: "   ", target: null }, tl).spec, null);
  assert.equal(specOf(tl.plan, [], null, tl).spec, null);
  assert.ok(specOf("nothex", items, null, tl).error);
  assert.ok(specOf(tl.plan, [], { text: "x".repeat(1001), target: null }, tl).error);
  assert.ok(specOf(tl.plan, [], { text: "x", target: { ...target, t0: 9, t1: 1 } }, tl).error);
});

test("specProblem mirrors the Edge validator on bad shapes", () => {
  const ok = { v: 1, base: "9f2c4a1b7e0d3c55", ops: [{ op: "layout", at: "1", value: "full" }], ask: null };
  assert.equal(specProblem(ok), null);
  assert.ok(specProblem({ ...ok, extra: 1 }));
  assert.ok(specProblem({ ...ok, v: 2 }));
  assert.ok(specProblem({ ...ok, ops: Array.from({ length: 21 }, () => ok.ops[0]) }));
  assert.ok(specProblem({ ...ok, ops: [{ op: "layout", at: "1", value: "full", more: 1 }] }));
  assert.ok(specProblem({ ...ok, ops: [{ op: "layout", at: "5-1", value: "full" }] }));
  assert.ok(specProblem({ ...ok, ops: [{ op: "text", at: "1", field: "title", value: "a>b" }] }));
  assert.ok(specProblem({ ...ok, ops: [{ op: "text", at: "1", field: "items.4.text", value: "a" }] }));
  assert.equal(specProblem({ ...ok, ops: [{ op: "text", at: "1", field: "items.3.sub", value: "" }] }), null);
  assert.ok(specProblem({ ...ok, ops: [{ op: "text", at: "1", field: "title", value: "x".repeat(91) }] }));
  assert.ok(specProblem({ ...ok, ops: [{ op: "highlight", words: "1-4", on: true }] }));
  assert.ok(specProblem({ ...ok, ops: [{ op: "cut", words: "1-401" }] }));
  assert.equal(specProblem({ ...ok, ops: [{ op: "cut", words: "0-399" }] }), null);
  assert.ok(specProblem({ ...ok, ops: [{ op: "zoom", word: 1.5, type: null }] }));
  assert.ok(specProblem({ ...ok, ops: [], ask: null }));
  assert.ok(specProblem({ ...ok, ops: [], ask: { text: " ", target: null } }));
  assert.ok(specProblem({ ...ok, ops: [], ask: { text: "a", target: { kind: "scene", words: "1" } } }));
  const wide = Array.from({ length: 20 }, () => ({ op: "text", at: "1", field: "title", value: "漢".repeat(90) }));
  assert.equal(specProblem({ ...ok, ops: wide }), null);
  assert.ok(specProblem({ ...ok, ops: wide, ask: { text: "漢".repeat(1000), target: null } }), "a v1 spec keeps the engine's limit of 8192 bytes");
  assert.ok(opProblem({ op: "nope" }));
});

test("the tray survives a reload only for the same plan, and drops bad or stale items", () => {
  const storage = memory();
  const items = add(add([], { op: "text", at: "0-13", field: "title", value: "Hi" }), { op: "highlight", words: "18", on: true });
  saveTray("v1", tl.plan, items, storage);
  assert.ok(storage.map.has(trayKey("v1")));
  assert.deepEqual(opsOf(loadTray("v1", tl, storage)), opsOf(items));
  assert.equal(loadTray("v1", { ...tl, plan: "0000000000000000" }, storage).length, 0);
  storage.setItem(trayKey("v2"), "{not json");
  assert.deepEqual(loadTray("v2", tl, storage), []);
  storage.setItem(trayKey("v3"), JSON.stringify({ plan: tl.plan, ops: [{ op: "text", at: "0-13", field: "title", value: "ok" }, { op: "text", at: "0-13", field: "title", value: 5 }, { op: "bogus" }, { op: "text", at: "0-13", field: "kicker", value: "k".repeat(30) }] }));
  assert.equal(loadTray("v3", tl, storage).length, 1);
  saveTray("v1", tl.plan, [], storage);
  assert.equal(storage.map.has(trayKey("v1")), false);
  assert.doesNotThrow(() => saveTray("v1", tl.plan, items, { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } }));
  assert.deepEqual(loadTray("v1", tl, null), []);
});

const tlSfx = parseTimeline(JSON.parse(readFileSync(new URL("./fixtures/timeline-sfx.json", import.meta.url), "utf8")));

test("sound effect ops: shape, cue must exist, the latest on a cue wins, sfx_add on a word", () => {
  assert.equal(opProblem({ op: "sfx", at: "x523", do: "remove" }), null);
  assert.equal(opProblem({ op: "sfx", at: "x523", do: "swap" }), null);
  assert.equal(opProblem({ op: "sfx", at: "x523", do: "quieter" }), null);
  assert.ok(opProblem({ op: "sfx", at: "523", do: "remove" }));
  assert.ok(opProblem({ op: "sfx", at: "x523", do: "louder" }));
  assert.equal(opProblem({ op: "sfx_add", word: 8, kind: "whoosh" }), null);
  assert.ok(opProblem({ op: "sfx_add", word: 8, kind: "rise" }));
  assert.ok(opProblem({ op: "sfx_add", word: -1, kind: "pop" }));
  assert.equal(opProblem({ op: "media", words: "1-3", asset: "0b9c63e4-3f8e-4b5b-9d3b-6a8e3b0f6f11" }), null);
  assert.ok(opProblem({ op: "media", words: "1-3", asset: "nope" }));
  assert.equal(opProblem({ op: "brand" }), null);
  assert.ok(opProblem({ op: "brand", extra: 1 }));
  assert.ok(opProblem({ op: "restyle", style: "t-x" }));
  const put = (items, op) => { const result = addOp(items, op, tlSfx); assert.equal(result.error, null); return result.items; };
  let items = put([], { op: "sfx", at: "x523", do: "quieter" });
  items = put(items, { op: "sfx", at: "x523", do: "remove" });
  assert.deepEqual(opsOf(items), [{ op: "sfx", at: "x523", do: "remove" }]);
  assert.match(addOp([], { op: "sfx", at: "x999", do: "remove" }, tlSfx).error, /gone/);
  assert.match(addOp([], { op: "sfx", at: "x523", do: "remove" }, tl).error, /gone/);
  assert.match(addOp([], { op: "sfx", at: "x523", do: "remove" }, { ...tlSfx, settings: { ...tlSfx.settings, sfx: false } }).error, /off/);
  items = put(items, { op: "sfx_add", word: 8, kind: "pop" });
  items = put(items, { op: "sfx_add", word: 8, kind: "ding" });
  assert.deepEqual(opsOf(items).map((op) => op.kind ?? op.do), ["remove", "ding"]);
  assert.match(addOp([], { op: "sfx_add", word: 900, kind: "pop" }, tlSfx).error, /word/);
  assert.equal(timeHint(items), "about 30 s");
});
