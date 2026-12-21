import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { specProblem, MAX_SPEC_BYTES } from "../app/_lib/edit-tray.ts";
import {
  addNote, atOfOp, clearSent, sentFromReport, sentOf, describeAt, failureText, failureView, foldTyped, loadSent, saveSent, hitTest, loadNotes, nameOf, noteFromOp, noteThumb, parseReport, phraseAt, pinAt, quickOf, quickPlan, retargetNote, saveNotes, specOf,
  tagOf, targetOfHit, timeHintNotes, versionName, versionTitle,
} from "../app/_lib/notes.ts";
import { parseTimeline } from "../app/_lib/timeline.ts";

const json = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const tl = parseTimeline(json("timeline-sfx.json"));
const tlNext = parseTimeline(json("timeline-v2.json"));
const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), map }; };
const pin = (t, x, y, element) => ({ t, x, y, element });
const note = (text, at, extra = {}) => ({ text, kind: "other", kindBy: "rules", at, target: null, asset: null, ops: [], quickOff: false, ...extra });
const card = pin(8, 540, 1100, "card");
const cardNote = (text) => note(text, card, { target: targetOfHit(hitTest(tl, 8, 540, 1100)) });

test("hitTest: card, captions, speaker, video, the 24 px slop and no boxes", () => {
  assert.equal(hitTest(tl, 8, 540, 1100).element, "card");
  assert.equal(hitTest(tl, 8, 540, 1100).scene.id, "w14-22");
  assert.equal(hitTest(tl, 8, 540, 1500).element, "captions");
  assert.equal(hitTest(tl, 8, 540, 500).element, "speaker");
  assert.equal(hitTest(tl, 8, 540, 1700).element, "video");
  // Inside the 24 px slop of the card's top edge (y 954), and just outside it.
  assert.equal(hitTest(tl, 8, 540, 935).element, "card");
  assert.equal(hitTest(tl, 8, 540, 928).element, "speaker");
  assert.equal(hitTest(tl, 8, 30, 85).element, "topic");
  const bare = { ...tl, scenes: [], captions: null, topic: null, logo: null };
  assert.equal(hitTest(bare, 8, 540, 1100).element, "video");
  assert.equal(hitTest({ ...tl, logo: { box: { x: 900, y: 1700, w: 120, h: 120 } } }, 8, 950, 1750).element, "logo");
});

test("targets follow the hit: card, captions, speaker and video", () => {
  const cardTarget = targetOfHit(hitTest(tl, 8, 540, 1100));
  assert.deepEqual(cardTarget, { kind: "element", element: "card", scene: "w14-22", words: "14-22", t0: 5.4, t1: 9.7 });
  assert.equal(targetOfHit(hitTest(tl, 8, 540, 1500)).element, "captions");
  assert.equal(targetOfHit(hitTest(tl, 8, 540, 500)).element, "speaker");
  const video = targetOfHit(hitTest(tl, 8, 540, 1700));
  assert.equal(video.kind, "moment");
  assert.match(video.words, /^\d+(-\d+)?$/);
  assert.equal(describeAt(tl, card), "Text on screen “2026 · Oswald Center launch”");
  assert.equal(describeAt(tl, pin(8, 540, 500, "speaker")), "Your face");
  assert.equal(describeAt(tl, { t0: 15, t1: 24, lane: "music" }), "0:15–0:24");
  assert.ok(phraseAt(tl, 8));
});

test("tagOf: each keyword row, the element and lane fallbacks, the user's pick wins", () => {
  const speaker = pin(3, 540, 500, "speaker");
  assert.equal(tagOf("cut this pause", null), "cut");
  assert.equal(tagOf("remove this", card), "text");
  assert.equal(tagOf("zoom in closer", null), "zoom");
  assert.equal(tagOf("calmer music please", null), "music");
  assert.equal(tagOf("a soft whoosh here", null), "sfx");
  assert.equal(tagOf("show my photo", null), "picture");
  assert.equal(tagOf("fix the spelling", null), "captions");
  assert.equal(tagOf("make the title bigger", null), "text");
  assert.equal(tagOf("make it nicer", card), "text");
  assert.equal(tagOf("make it nicer", pin(3, 5, 1500, "captions")), "captions");
  assert.equal(tagOf("make it nicer", speaker), "zoom");
  assert.equal(tagOf("make it nicer", { t0: 1, t1: 3, lane: "sfx" }), "sfx");
  assert.equal(tagOf("make it nicer", { t0: 1, t1: 3, lane: "music" }), "music");
  assert.equal(tagOf("make it nicer", pin(3, 5, 5, "logo")), "picture");
  assert.equal(tagOf("make it nicer", pin(3, 5, 5, "video")), "other");
  assert.equal(tagOf("cut it", card, "music"), "music");
  assert.equal(tagOf("remove it", { t0: 5.23, t1: 5.63, lane: "sfx" }), "sfx");
});

test("quickOf: card text, say, remove; captions fix; cut; zoom; music; sound chip; picture", () => {
  const ops = (text, at, extra) => quickOf({ text, at, kind: "other", asset: null, quickOff: false, target: null, ...extra }, tl);
  assert.deepEqual(ops("“Oswald Center launch” → “3–5 Dec”", card), [{ op: "text", at: "14-22", field: "label", value: "3–5 Dec" }]);
  assert.deepEqual(ops("change launch to opening.", card), [{ op: "text", at: "14-22", field: "label", value: "Oswald Center opening" }]);
  assert.deepEqual(ops('"2026" to "2027"', card), [{ op: "text", at: "14-22", field: "value", value: "2027" }]);
  assert.deepEqual(ops("remove this graphic", card), [{ op: "remove_scene", at: "14-22" }]);
  assert.deepEqual(ops("delete it", card), [{ op: "remove_scene", at: "14-22" }]);
  // "should say" needs a scene with exactly one text field.
  const single = { ...tl, scenes: tl.scenes.map((scene) => (scene.id === "w28-31" ? { ...scene, texts: scene.texts.slice(0, 1) } : scene)) };
  const one = pin(12, 540, 1100, "card");
  assert.deepEqual(quickOf({ text: "should say “Join now”", at: one, kind: "other", asset: null, quickOff: false, target: null }, single), [{ op: "text", at: "28-31", field: "line", value: "Join now" }]);
  assert.equal(ops("should say “x”", card), null);
  // Mixed text, a quoted A that sits in two fields and a value that is too long are not quick.
  assert.equal(ops("make it say 3-5 Dec and bigger", card), null);
  assert.equal(ops("“launch” → “x”", pin(3, 540, 1100, "card"), { target: { kind: "element", element: "card", scene: "w0-13", words: "0-13", t0: 0, t1: 5 } }), null);
  assert.equal(ops(`“2026” → “${"y".repeat(20)}”`, card), null);
  const long = quickPlan({ text: `“Oswald Center launch” → “${"y".repeat(50)}”`, at: card, kind: "other", asset: null, quickOff: false, target: null }, tl);
  assert.equal(long.ops, null);
  assert.match(long.reason, /40 characters/);
  assert.equal(ops("remove this graphic", card, { quickOff: true }), null);
  // Captions.
  const cap = pin(6, 540, 1500, "captions");
  const phrase = tl.words.filter((word) => word.t0 >= 5.4 && word.t1 <= 9.7).slice(0, 3);
  const quickFix = ops(`“${phrase[1].text}” → “Fixed”`, cap);
  assert.equal(quickFix[0].op, "fix");
  assert.equal(quickFix[0].text, "Fixed");
  assert.equal(ops(`${phrase[1].text} should be Fixed`, cap)[0].op, "fix");
  assert.equal(ops("“zzz” → “Fixed”", cap), null);
  // Cut.
  assert.deepEqual(ops("cut this", { t0: 2.5, t1: 3.3, lane: null }), [{ op: "cut", words: "6-7" }]);
  assert.equal(ops("Cut this part.", cap)[0].op, "cut");
  assert.equal(ops("cut this", card), null);
  // Zoom.
  const face = pin(3.4, 540, 500, "speaker");
  assert.deepEqual(ops("zoom in", face), [{ op: "zoom", word: 8, type: "punch" }]);
  assert.deepEqual(ops("Slow zoom here!", face), [{ op: "zoom", word: 8, type: "push" }]);
  assert.deepEqual(ops("closer", pin(3.4, 540, 1700, "video")), [{ op: "zoom", word: 8, type: "punch" }]);
  assert.equal(ops("zoom in", cap), null);
  // Music.
  assert.deepEqual(ops("make the music calmer", { t0: 15, t1: 24, lane: "music" }), [{ op: "music", mood: "calm", level: null }]);
  assert.deepEqual(ops("quieter", face), [{ op: "music", mood: null, level: "low" }]);
  assert.deepEqual(ops("music louder", face), [{ op: "music", mood: null, level: "high" }]);
  assert.equal(quickOf({ text: "calmer", at: face, kind: "music", asset: null, quickOff: false, target: null }, { ...tl, settings: { ...tl.settings, music: false } }), null);
  // Sound effect chip: a range that starts at the cue.
  const chip = { t0: 5.23, t1: 5.63, lane: "sfx" };
  assert.deepEqual(ops("remove it", chip), [{ op: "sfx", at: "x523", do: "remove" }]);
  assert.deepEqual(ops("no sound here", chip), [{ op: "sfx", at: "x523", do: "remove" }]);
  assert.deepEqual(ops("softer", chip), [{ op: "sfx", at: "x523", do: "quieter" }]);
  assert.deepEqual(ops("a different sound", chip), [{ op: "sfx", at: "x523", do: "swap" }]);
  assert.equal(ops("remove it", { t0: 7, t1: 7.4, lane: "sfx" }), null);
  // Picture with a chosen picture: any text.
  const asset = "0b9c63e4-3f8e-4b5b-9d3b-6a8e3b0f6f11";
  assert.deepEqual(ops("here please", cap, { kind: "picture", asset }), [{ op: "media", words: phraseAt(tl, 6).words, asset }]);
});

test("addNote: limits, merging, quick ops, replacing in place", () => {
  let notes = [];
  const add = (input, replace) => { const result = addNote(notes, input, tl, replace); assert.equal(result.error, null, result.error ?? ""); notes = result.notes; };
  const quick = (op, text = "quick") => ({ ...note(text, null), ops: [op] });
  add(quick({ op: "text", at: "14-22", field: "label", value: "One" }));
  add(quick({ op: "text", at: "14-22", field: "label", value: "Two" }));
  assert.equal(notes.length, 1, "the same field replaces the earlier note");
  assert.equal(notes[0].ops[0].value, "Two");
  add(note("make it warmer", null));
  add(note("zoom here", null), notes[1].id);
  assert.equal(notes[1].text, "zoom here");
  assert.deepEqual(notes.map((item) => item.id), ["n2", "n3"].map((id, at) => notes[at].id));
  const refuse = (input) => { const result = addNote(notes, input, tl); assert.ok(result.error); assert.equal(result.notes.length, notes.length); return result.error; };
  assert.match(refuse(note("   ", null)), /Write what/);
  assert.match(refuse(note("x".repeat(281), null)), /280/);
  assert.match(refuse(quick({ op: "sfx", at: "x999", do: "remove" })), /gone/);
  assert.match(refuse(quick({ op: "text", at: "14-22", field: "label", value: "x".repeat(41) })), /40 characters/);
  // Ten AI notes, then twenty notes.
  let list = [];
  for (let i = 0; i < 10; i += 1) { const r = addNote(list, note(`ask ${i}`, null), tl); assert.equal(r.error, null); list = r.notes; }
  assert.equal(addNote(list, note("one more", null), tl).error, "You can send up to 10 notes for the AI at once. Apply these first.");
  for (let i = 0; i < 10; i += 1) { const r = addNote(list, { ...note(`q ${i}`, null), ops: [{ op: "zoom", word: i, type: "punch" }] }, tl); assert.equal(r.error, null, r.error ?? ""); list = r.notes; }
  assert.equal(list.length, 20);
  assert.equal(addNote(list, { ...note("q", null), ops: [{ op: "zoom", word: 20, type: "punch" }] }, tl).error, "You can add up to 20 notes. Apply these first.");
});

test("guided edits become quick notes with the kind and place of the edit", () => {
  const made = noteFromOp({ op: "fix", words: "15", text: "Oswold" }, tl);
  assert.equal(made.kind, "captions");
  assert.equal(made.text, "Caption · “Oswald” → “Oswold”");
  assert.equal(made.at.lane, "captions");
  assert.equal(noteFromOp({ op: "music", mood: "calm", level: null }, tl).at, null);
  assert.equal(atOfOp({ op: "text", at: "14-22", field: "label", value: "x" }, tl).element, "card");
  assert.equal(noteFromOp({ op: "sfx", at: "x523", do: "remove" }, tl).kind, "sfx");
});

test("specOf: v2 limits, every op names its note, a chat ask becomes n0, specProblem agrees", () => {
  const base = tl.plan;
  const made = (input) => { const result = addNote([], input, tl); assert.equal(result.error, null); return result.notes; };
  const notes = [...made({ ...cardNote("“2026” → “2027”"), ops: [{ op: "text", at: "14-22", field: "value", value: "2027" }] })];
  const ai = addNote(notes, cardNote("make it smaller"), tl).notes;
  const result = specOf(base, ai, { text: "make the whole thing shorter", target: null });
  assert.equal(result.error, null);
  assert.equal(result.spec.v, 2);
  assert.equal(result.spec.ask, null);
  assert.deepEqual(result.spec.notes.map((item) => [item.id, item.ai]), [["n0", true], ["n1", false], ["n2", true]]);
  assert.deepEqual(result.spec.ops.map((op) => op.note), ["n1"]);
  assert.deepEqual(result.spec.notes[1].spot, { x: 540, y: 1100 });
  assert.equal(specProblem(result.spec), null);
  assert.match(result.text, /^3 notes: /);
  // A note that is not one of the spec's, or an AI-free note with no op, is refused.
  assert.notEqual(specProblem({ ...result.spec, ops: [{ ...result.spec.ops[0], note: "n9" }] }), null);
  assert.notEqual(specProblem({ ...result.spec, ops: [] }), null);
  assert.notEqual(specProblem({ ...result.spec, extra: 1 }), null);
  assert.notEqual(specProblem({ ...result.spec, ask: { text: "x", target: null } }), null);
  assert.notEqual(specProblem({ ...result.spec, notes: [] }), null);
  assert.notEqual(specProblem({ ...result.spec, ops: [{ op: "restyle", style: "t-x", note: "n1" }] }), null);
  // Ten AI notes fit; eleven do not. Twenty-one notes do not.
  const tenAi = Array.from({ length: 10 }, (_, i) => ({ id: `n${i + 1}`, text: "a".repeat(280), kind: "text", kindBy: "rules", target: { kind: "element", element: "card", scene: "w14-22", words: "14-22", t0: 5.4, t1: 9.7 }, spot: { x: 540, y: 1100 }, asset: null, ai: true }));
  const big = { v: 2, base, ops: [], notes: tenAi, ask: null };
  assert.equal(specProblem(big), null);
  assert.ok(new TextEncoder().encode(JSON.stringify(big)).length < MAX_SPEC_BYTES, "ten AI notes of 280 characters fit in 10 KB");
  assert.notEqual(specProblem({ ...big, notes: [...tenAi, { ...tenAi[0], id: "n11" }] }), null);
  assert.notEqual(specProblem({ ...big, notes: Array.from({ length: 21 }, (_, i) => ({ ...tenAi[0], id: `n${i + 1}`, ai: i < 10 })) }), null);
  assert.notEqual(specProblem({ ...big, notes: [{ ...tenAi[0], text: "a".repeat(281) }] }), null);
  assert.equal(specProblem({ v: 1, base, ops: [{ op: "captions", position: "low" }], ask: null }), null);
  assert.notEqual(specOf(base, [], null).error, null);
  assert.equal(MAX_SPEC_BYTES, 10240);
});

test("parseReport: valid, extra keys ignored, a bad status gives null, ids outside the spec are dropped", () => {
  const report = parseReport(json("report.json"));
  assert.equal(report.name, "Title pops");
  assert.deepEqual(report.notes.map((item) => item.status), ["applied", "partly", "skipped"]);
  assert.equal(report.extra, "Also tightened the pause at 0:12.");
  assert.deepEqual(parseReport(json("report.json"), ["n1", "n3"]).notes.map((item) => item.id), ["n1", "n3"]);
  const bad = json("report.json");
  bad.notes[0].status = "done";
  assert.equal(parseReport(bad), null);
  for (const value of [null, [], "x", {}, { v: 2, name: "x", notes: [] }, { v: 1, name: "x".repeat(33), notes: [] }, { v: 1, name: "x", notes: [{ id: "x1", status: "applied", why: "", kind: "text" }] }]) {
    assert.equal(parseReport(value), null);
  }
});

test("versionName and versionTitle", () => {
  const report = parseReport(json("report.json"));
  assert.equal(versionName({ parent: null, report: null }), "Original");
  assert.equal(versionName({ parent: "a", report }), "Title pops");
  assert.equal(versionName({ parent: "a", report: null }), "Change");
  assert.equal(versionTitle("v2", { parent: "a", report }), "v2 · Title pops");
  assert.equal(versionTitle("v1", { parent: null, report: null }), "v1 · Original");
  assert.equal(versionTitle("v2", { parent: "a", report: null }), "v2");
});

test("nameOf mirrors the engine's quick-only names", () => {
  assert.equal(nameOf([{ op: "text", at: "1", field: "title", value: "x" }]), "Text changed");
  assert.equal(nameOf([{ op: "fix", words: "1", text: "x" }, { op: "cut", words: "2" }]), "Caption fixed, part cut");
  assert.equal(nameOf([{ op: "music", mood: "calm", level: null }]), "Music calmer");
  assert.equal(nameOf([{ op: "music", mood: null, level: "low" }]), "Music quieter");
  assert.equal(nameOf([{ op: "sfx", at: "x1", do: "remove" }]), "Sound removed");
  assert.equal(nameOf([{ op: "fix", words: "1", text: "x" }, { op: "cut", words: "2" }, { op: "zoom", word: 1, type: "punch" }]), "3 quick fixes");
});

test("time hint: 30 s quick, 40 s with the AI, a minute for the whole film", () => {
  const quick = addNote([], { ...note("q", null), ops: [{ op: "sfx", at: "x523", do: "remove" }] }, tl).notes;
  assert.equal(timeHintNotes(quick), "about 30 s");
  assert.equal(timeHintNotes(quick, true), "about 40 s");
  assert.equal(timeHintNotes(addNote(quick, note("ai", null), tl).notes), "about 40 s");
  assert.equal(timeHintNotes(addNote(quick, { ...note("cut", null), ops: [{ op: "cut", words: "6-8" }] }, tl).notes), "about a minute");
  assert.equal(timeHintNotes([]), "");
});

test("noteThumb picks the scene tile for a card and the strip tile otherwise", () => {
  assert.deepEqual(noteThumb(tl, card), { tile: 1, from: "frames", x: 0.5, y: 1100 / 1920 });
  const strip = noteThumb(tl, pin(3, 540, 500, "speaker"));
  assert.equal(strip.from, "strip");
  assert.equal(strip.tile, 3);
  assert.equal(noteThumb(tl, { t0: 7, t1: 9, lane: null }).tile, 7);
});

test("retry re-mapping: a note on a scene moved by a cut lands on the same scene in v2", () => {
  const moved = retargetNote({ ...cardNote("make it smaller"), id: "n1", ops: [] }, tl, tlNext);
  assert.equal(moved.ops.length, 0);
  assert.equal(moved.quickOff, true);
  const scene = tlNext.scenes.find((item) => item.id === "w14-22");
  assert.ok(moved.at.t >= scene.t0 && moved.at.t < scene.t1);
  assert.equal(moved.at.x, 540);
  assert.equal(moved.target.scene, "w14-22");
  // A range maps its words; one that cannot be mapped comes back with no place.
  const range = retargetNote({ ...note("cut this", { t0: 6, t1: 7, lane: null }, { target: { kind: "moment", words: "15-17", t0: 6, t1: 7 } }), id: "n2" }, tl, tlNext);
  assert.equal(range.at.lane, null);
  const gone = retargetNote({ ...note("cut this", { t0: 6, t1: 7, lane: null }, { target: { kind: "moment", words: "900-901", t0: 6, t1: 7 } }), id: "n2" }, tl, tlNext);
  assert.equal(gone.at, null);
  assert.equal(gone.again, true);
});

test("notes survive a reload per version; an older tray of quick edits becomes guided notes", () => {
  const storage = memory();
  const notes = addNote([], { ...cardNote("“2026” → “2027”"), ops: [{ op: "text", at: "14-22", field: "value", value: "2027" }], kind: "text" }, tl).notes;
  saveNotes("v1", tl.plan, notes, storage);
  const back = loadNotes("v1", tl, storage);
  assert.equal(back.length, 1);
  assert.deepEqual(back[0].ops, notes[0].ops);
  assert.equal(back[0].at.element, "card");
  assert.deepEqual(loadNotes("v1", { ...tl, plan: "0000000000000000" }, storage), []);
  saveNotes("v1", tl.plan, [], storage);
  assert.equal(storage.map.size, 0);
  storage.setItem("airveek-tray:old", JSON.stringify({ plan: tl.plan, ops: [{ op: "zoom", word: 27, type: "push" }, { op: "nope" }] }));
  const old = loadNotes("old", tl, storage);
  assert.equal(old.length, 1);
  assert.equal(old[0].kind, "zoom");
  assert.equal(old[0].ops.length, 1);
  storage.setItem("airveek-tray:junk", "{");
  assert.deepEqual(loadNotes("junk", tl, storage), []);
  assert.deepEqual(pinAt(tl, 8, 540, 1100).at.element, "card");
});

test("foldTyped: typed text with a note selected joins that note and goes to the AI; with none, it stays n0", () => {
  const first = addNote([], cardNote("“2026” → “2027”"), tl);
  const quick = addNote([], { ...cardNote("“2026” → “2027”"), ops: [{ op: "text", at: "14-22", field: "value", value: "2027" }] }, tl).notes;
  assert.equal(quick[0].ops.length, 1);
  const ask = { text: "and make it smaller", target: null };
  const folded = foldTyped(quick, quick[0].id, ask);
  assert.equal(folded.ask, null);
  assert.equal(folded.notes[0].text, "“2026” → “2027” and make it smaller");
  assert.deepEqual(folded.notes[0].ops, []);
  assert.deepEqual([folded.notes[0].at, folded.notes[0].target, folded.notes[0].kindBy], [quick[0].at, quick[0].target, quick[0].kindBy]);
  const spec = specOf(tl.plan, folded.notes, folded.ask);
  assert.equal(spec.error, null);
  assert.deepEqual(spec.spec.notes.map((item) => [item.id, item.ai]), [["n1", true]]);
  assert.deepEqual(spec.spec.ops, []);
  // Capped at 280 characters.
  assert.equal(Array.from(foldTyped(first.notes, first.notes[0].id, { text: "x".repeat(900), target: null }).notes[0].text).length, 280);
  // No selected note, no typed text, or a selection that is gone: unchanged, the ask stays whole-video.
  assert.equal(foldTyped(quick, null, ask).ask, ask);
  assert.equal(foldTyped(quick, quick[0].id, null).notes[0].ops.length, 1);
  assert.equal(foldTyped(quick, "n9", ask).ask, ask);
});

test("failureText: no double prefix, no double full stop", () => {
  assert.equal(failureText("We couldn’t do any of your notes: no such text.", "v3"), "We couldn’t do any of your notes: no such text.");
  assert.equal(failureText("The video is busy.", "v3"), "We couldn’t make v3: The video is busy.");
  assert.equal(failureText("The video is busy", "v3"), "We couldn’t make v3: The video is busy.");
});

test("failureView: an engine error never reaches the creator, only Details; the engine's own plain sentence is shown", () => {
  const raw = "Quality check failed: length 52.41 s differs from the edit (45.433 s).";
  const view = failureView(raw, "v2");
  assert.equal(view.text, "Something went wrong on our side while making v2.");
  assert.doesNotMatch(view.text, /52|45|check/);
  assert.equal(view.details, raw);
  assert.deepEqual(failureView("We couldn’t do any of your notes: Scene 1 title: keep it to 40 characters.", "v3"),
    { text: "We couldn’t do any of your notes: Scene 1 title: keep it to 40 characters.", details: null });
  // A sentence that starts like the engine's but carries code words still goes to Details.
  assert.equal(failureView("We couldn’t render: ffmpeg exited with code 1", "v2").details, "We couldn’t render: ffmpeg exited with code 1");
  assert.deepEqual(failureView("", "v2"), { text: "Something went wrong on our side while making v2.", details: null });
  assert.equal(failureView("x".repeat(900), "v2").details.length, 600);
  const colour = "I can't change the colour yet because this video has no brand colours set. The text, zooms and highlights can still be changed.";
  assert.deepEqual(failureView(colour, "v2"), { text: colour, details: null });
  assert.deepEqual(failureView("I couldn’t make that change. Try saying it in another way.", "v2"), { text: "I couldn’t make that change. Try saying it in another way.", details: null });
  const notReady = "Changing this kind of video from the chat is not ready yet. Upload the clip again and put the change in your request.";
  assert.deepEqual(failureView(notReady, "v2"), { text: notReady, details: null });
  assert.deepEqual(failureView("editing failed", "v2"), { text: "Something went wrong on our side while making v2.", details: "editing failed" });
  const long = `Please ${"wait ".repeat(60)}now.`;
  assert.ok(long.length > 300);
  assert.equal(failureView(long, "v2").text, "Something went wrong on our side while making v2.");
});

test("saveSent/loadSent: the notes and ask of the last Apply come back after a reload, once, and never under another plan", () => {
  const storage = memory();
  const made = addNote([], cardNote("Make the title smaller"), tl);
  const target = { kind: "scene", words: "14-22", scene: "w14-22", t0: 5.4, t1: 9.7 };
  saveSent("v1", tl.plan, made.notes, { text: "  Make it punchier  ", target }, storage);
  const back = loadSent("v1", tl, storage);
  assert.equal(back.notes.length, 1);
  assert.equal(back.notes[0].text, "Make the title smaller");
  assert.deepEqual(back.ask, { text: "Make it punchier", target });
  // The waiting notes of the same version are a different key.
  assert.deepEqual(loadNotes("v1", tl, storage), []);
  assert.deepEqual(loadSent("v1", { ...tl, plan: "0000000000000000" }, storage), { notes: [], ask: null });
  // A target that is not one any more is dropped, the ask stays (whole video).
  storage.setItem("airveek-tray:v1:sent", JSON.stringify({ plan: tl.plan, v: 2, notes: [], ask: { text: "Shorter", target: { kind: "nope" } } }));
  assert.deepEqual(loadSent("v1", tl, storage).ask, { text: "Shorter", target: null });
  clearSent("v1", storage);
  assert.deepEqual(loadSent("v1", tl, storage), { notes: [], ask: null });
  saveSent("v1", tl.plan, [], null, storage);
  assert.equal(storage.map.size, 0);
  // Blocked storage never throws.
  const blocked = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
  saveSent("v1", tl.plan, made.notes, null, blocked);
  assert.deepEqual(loadSent("v1", tl, blocked), { notes: [], ask: null });
  clearSent("v1", blocked);
});

test("Open vN: the saved notes of the parent come back as the same sent change the automatic landing has", () => {
  const storage = memory();
  const made = addNote([], cardNote("Bigger title"), tl);
  const ask = { text: "Make it punchier", target: null };
  saveSent("v1", tl.plan, made.notes, ask, storage);
  // Viewing another version in between does not touch the saved copy.
  assert.equal(loadSent("v1", tl, storage).notes.length, 1);
  const back = loadSent("v1", tl, storage);
  const restored = sentOf("v1", back.notes, back.ask, tl);
  const live = sentOf("v1", made.notes, ask, tl);
  assert.deepEqual(restored, live);
  assert.equal(restored.from, "v1");
  assert.equal(restored.notes.length, 1);
  assert.equal(restored.lines.length, 2);
  assert.ok(restored.before === tl);
  clearSent("v1", storage);
  assert.deepEqual(loadSent("v1", tl, storage), { notes: [], ask: null });
});

test("Open vN with nothing saved: the card is built from the server's report, with no play ranges", () => {
  const report = { v: 1, name: "Punchier", notes: [{ id: "n1", status: "applied", why: "", kind: "text" }, { id: "n2", status: "partly", why: "Only the first line", kind: "other" }], extra: "Also trimmed a pause." };
  const sent = sentFromReport("v1", report);
  assert.equal(sent.from, "v1");
  assert.deepEqual(sent.notes.map((n) => n.id), ["n1", "n2"]);
  assert.equal(sent.before, null);
  assert.deepEqual(sent.ranges, [null, null]);
  assert.equal(sent.ask, null);
});
