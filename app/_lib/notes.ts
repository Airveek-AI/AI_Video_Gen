// Editor v3: notes. A note is one thing the creator pointed at and wrote about. Pure: no browser or network apart from `storage`.
// Free local rules give a note its tag and its quick edit; the engine's change call confirms both when the notes are sent.
import { addOp, targetLabel, MAX_AI_NOTES, MAX_HISTORY, MAX_ITEMS, MAX_NOTE_ASK, MAX_NOTE_TEXT, MAX_NOTES, NOTE_KINDS, opProblem, specProblem, targetProblem, trayKey,
  type Ask, type ChangeSpecV2, type DirectOp, type NoteKind, type SpecNote, type Target, type TrayItem, type TrayStorage } from "./edit-tray.ts";
import { editTime, trayLine, type Applied } from "./edit-guide.ts";
import { clock, labelOf, parseRange, sceneAt, wordAt, wordsIn, type Scene, type Timeline, type Word } from "./timeline.ts";

export type { NoteKind };
export type Element = "card" | "captions" | "logo" | "topic" | "speaker" | "video";
export type NoteLane = "text" | "captions" | "sfx" | "music";
// A pin has a time and a point on the 1080 by 1920 frame; a range has a start, an end and the lane the drag began on.
export type NoteAt =
  | { t: number; x: number; y: number; element: Element }
  | { t0: number; t1: number; lane: NoteLane | null };
export type Note = {
  id: string;            // "n1".."n99", stable in the list; the number shown is its position
  text: string;          // 1..280
  kind: NoteKind;        // the current tag
  kindBy: "rules" | "user";
  at: NoteAt | null;     // null: the whole video, or a guided edit with no place
  target: Target | null; // built from `at`
  asset: string | null;  // the creator's own picture or clip (phase C)
  ops: DirectOp[];       // the quick edit; [] means the AI does it
  quickOff: boolean;     // the creator chose "Let the AI do it instead"
  again?: boolean;       // a note brought to the next version that could not be placed: "Point at it again."
};

export const isPin = (at: NoteAt | null): at is Extract<NoteAt, { t: number }> => at !== null && "t" in at;
export const isRange = (at: NoteAt | null): at is Extract<NoteAt, { t0: number }> => at !== null && "t0" in at;
export const timeOf = (at: NoteAt | null): number | null => (at === null ? null : isPin(at) ? at.t : at.t0);

export const KIND_NAMES: Record<NoteKind, string> = {
  captions: "Captions", text: "Text on screen", zoom: "Zoom", cut: "Cut", music: "Music", sfx: "Sound effect", picture: "Picture", other: "Other",
};
export const KIND_DOTS: Record<NoteKind, string> = {
  captions: "#0ea5e9", text: "#8b5cf6", zoom: "#f97316", cut: "#ef4444", music: "#14b8a6", sfx: "#ec4899", picture: "#6366f1", other: "#a8a29e",
};
export const ELEMENT_NAMES: Record<Element, string> = {
  card: "Text on screen", captions: "Captions", logo: "Your logo", topic: "Topic", speaker: "Your face", video: "Video",
};

const W = 1080;
const H = 1920;
const SLOP = 24;
const CAPTION_X = 40;
const CAPTION_W = 1000;

const count = (text: string) => Array.from(text).length;
const clip = (text: string, max: number) => {
  const chars = Array.from(text.trim().replace(/\s+/g, " "));
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
};
const rangeText = (a: number, b: number) => (a === b ? String(a) : `${a}-${b}`);
const lastIndex = (word: Word) => word.to ?? word.i;

// ----- what is under a point -----

export type Box = { x: number; y: number; w: number; h: number };
export type Hit = { element: Element; scene: Scene | null; words: string; text: string; t0: number; t1: number; box: Box | null };

const inside = (box: Box, x: number, y: number) => x >= box.x - SLOP && x <= box.x + box.w + SLOP && y >= box.y - SLOP && y <= box.y + box.h + SLOP;

// The phrase being spoken at time t (or the nearest word): its word range, its text and its time.
export function phraseAt(timeline: Pick<Timeline, "words" | "phrases">, t: number): { words: string; text: string; t0: number; t1: number } | null {
  for (const [a, b] of timeline.phrases) {
    const found = wordsIn(timeline, a, b);
    const first = found[0];
    const last = found[found.length - 1];
    if (first && last && t >= first.t0 - 0.05 && t <= last.t1 + 0.3) return { words: rangeText(a, b), text: found.map((word) => word.text).join(" "), t0: first.t0, t1: last.t1 };
  }
  const word = wordAt(timeline, t) ?? nearestWord(timeline, t);
  return word ? { words: rangeText(word.i, lastIndex(word)), text: word.text, t0: word.t0, t1: word.t1 } : null;
}

function nearestWord(timeline: Pick<Timeline, "words">, t: number): Word | null {
  let best: Word | null = null;
  let gap = Infinity;
  for (const word of timeline.words) {
    const d = t < word.t0 ? word.t0 - t : t > word.t1 ? t - word.t1 : 0;
    if (d < gap) { gap = d; best = word; }
  }
  return best;
}

// The first match wins: the card, the captions, the logo, the topic line, your face, else the video. Boxes are approximate, so a 24 px slop applies.
export function hitTest(timeline: Timeline, t: number, x: number, y: number): Hit {
  const scene = sceneAt(timeline, t);
  const phrase = phraseAt(timeline, t);
  const base = { words: phrase?.words ?? "0", text: phrase?.text ?? "", t0: phrase?.t0 ?? t, t1: phrase?.t1 ?? t };
  if (scene?.box && inside(scene.box, x, y)) return { element: "card", scene, words: scene.words, text: labelOf(scene), t0: scene.t0, t1: scene.t1, box: scene.box };
  const caption = timeline.captions?.on === false ? undefined : timeline.captions?.boxes.find((box) => t >= box.t0 && t < box.t1);
  if (caption) {
    const box = { x: CAPTION_X, y: caption.y, w: CAPTION_W, h: caption.h };
    if (inside(box, x, y)) return { element: "captions", scene: null, ...base, box };
  }
  if (timeline.logo && inside(timeline.logo.box, x, y)) return { element: "logo", scene: null, ...base, box: timeline.logo.box };
  if (timeline.topic && inside(timeline.topic.box, x, y)) return { element: "topic", scene: null, ...base, text: timeline.topic.text, box: timeline.topic.box };
  if (scene?.speaker && inside(scene.speaker, x, y)) return { element: "speaker", scene: null, ...base, box: scene.speaker };
  return { element: "video", scene: null, ...base, box: null };
}

export function targetOfHit(hit: Hit): Target {
  if (hit.element === "card" && hit.scene) return { kind: "element", element: "card", scene: hit.scene.id, words: hit.scene.words, t0: hit.t0, t1: hit.t1 };
  if (hit.element === "video") return { kind: "moment", words: hit.words, t0: hit.t0, t1: hit.t1 };
  return { kind: "element", element: hit.element as "captions" | "logo" | "topic" | "speaker", words: hit.words, t0: hit.t0, t1: hit.t1 };
}

// The word range fully inside t0..t1, or the nearest word when there is none; "0" when the video has no words.
function wordsOfRange(timeline: Pick<Timeline, "words">, t0: number, t1: number): string {
  const inner = timeline.words.filter((word) => word.t0 >= t0 - 0.02 && word.t1 <= t1 + 0.02);
  const first = inner[0];
  const last = inner[inner.length - 1];
  if (first && last) return rangeText(first.i, lastIndex(last));
  const near = nearestWord(timeline, t0);
  return near ? rangeText(near.i, lastIndex(near)) : "0";
}

export const targetOfRange = (timeline: Pick<Timeline, "words">, t0: number, t1: number): Target => ({ kind: "moment", words: wordsOfRange(timeline, t0, t1), t0, t1 });

// A pin at a point of the frame at time t, with what it hit.
export function pinAt(timeline: Timeline, t: number, x: number, y: number): { at: NoteAt; hit: Hit; target: Target } {
  const hit = hitTest(timeline, t, Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y)));
  return { at: { t, x: Math.round(Math.max(0, Math.min(W, x))), y: Math.round(Math.max(0, Math.min(H, y))), element: hit.element }, hit, target: targetOfHit(hit) };
}

export const targetOf = (timeline: Timeline, at: NoteAt | null): Target | null =>
  at === null ? null : isPin(at) ? targetOfHit(hitTest(timeline, at.t, at.x, at.y)) : targetOfRange(timeline, at.t0, at.t1);

// "Text on screen “2026 · Indo-Africa B2B Expo”", "Your face", "0:15–0:24": what the "On:" line says.
export function describeAt(timeline: Timeline, at: NoteAt): string {
  if (isRange(at)) return `${clock(at.t0)}–${clock(at.t1)}`;
  const hit = hitTest(timeline, at.t, at.x, at.y);
  const name = ELEMENT_NAMES[hit.element];
  if (hit.element === "card" || hit.element === "captions" || hit.element === "topic") return hit.text ? `${name} “${clip(hit.text, 40)}”` : name;
  return name;
}

// ----- the tag -----

const CUT_WORDS = /\b(?:cut|remove|delete|trim|pause)\b/i;
const RULES: [RegExp, NoteKind][] = [
  [/\b(?:zoom|closer|punch|push in)\b/i, "zoom"],
  [/\b(?:music|songs?|beats?|tracks?)\b/i, "music"],
  [/\b(?:sounds?|sfx|pops?|whooshe?s?|dings?|clicks?|swooshe?s?)\b/i, "sfx"],
  [/\b(?:pictures?|photos?|images?|b-roll|logo here|show my)\b/i, "picture"],
  [/\b(?:captions?|subtitles?|spelling|words?)\b/i, "captions"],
  [/\b(?:titles?|headlines?|text|fonts?|bigger|smaller)\b/i, "text"],
];

// The tag while typing. First match wins: the creator's own pick, the words, then the element or lane. No model.
export function tagOf(text: string, at: NoteAt | null, picked?: NoteKind | null): NoteKind {
  if (picked) return picked;
  const lane = isRange(at) ? at.lane : null;
  const element = isPin(at) ? at.element : null;
  if (CUT_WORDS.test(text)) {
    if (element === "card") return "text";
    if (lane === "sfx") return "sfx";
    if (lane === "music") return "music";
    return "cut";
  }
  for (const [pattern, kind] of RULES) if (pattern.test(text)) return kind;
  if (element === "card" || lane === "text") return "text";
  if (element === "captions" || lane === "captions") return "captions";
  if (element === "speaker") return "zoom";
  if (lane === "sfx") return "sfx";
  if (lane === "music") return "music";
  if (element === "logo") return "picture";
  return "other";
}

// ----- the quick edit -----

export type Quick = { ops: DirectOp[] | null; line: string; reason: string | null };
const NONE: Quick = { ops: null, line: "", reason: null };

const Q = "[\"“”'‘’]";
const QUOTED = new RegExp(`^${Q}(.+?)${Q}\\s*(?:→|->|=>|to|into|becomes)\\s*${Q}(.+?)${Q}$`, "i");
const CHANGE = new RegExp(`^change\\s+${Q}?(.+?)${Q}?\\s+to\\s+${Q}?(.+?)${Q}?$`, "i");
const SHOULD_BE = new RegExp(`^${Q}?(.+?)${Q}?\\s+should be\\s+${Q}?(.+?)${Q}?$`, "i");
const SAY = new RegExp(`^(?:it\\s+)?(?:should\\s+)?say\\s+${Q}(.+?)${Q}$`, "i");
const quoted = (text: string) => `“${clip(text, 28)}”`;
const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

function cardQuick(text: string, scene: Scene): Quick {
  if (!scene.can.includes("text") && !/^(?:remove|delete)\s+(?:it|this)(?:\s+graphic)?$/i.test(text)) return NONE;
  if (/^(?:remove|delete)\s+(?:it|this)(?:\s+graphic)?$/i.test(text)) {
    return scene.can.includes("remove") ? { ops: [{ op: "remove_scene", at: scene.words }], line: "removes this graphic", reason: null } : NONE;
  }
  const say = SAY.exec(text);
  if (say) {
    if (scene.texts.length !== 1) return NONE;
    const field = scene.texts[0]!;
    return replaceField(scene, field.field, field.max, field.min, say[1]!.trim(), field.text, say[1]!.trim());
  }
  const found = QUOTED.exec(text) ?? CHANGE.exec(text);
  if (!found) return NONE;
  const from = found[1]!.trim();
  const to = found[2]!.trim();
  if (!QUOTED.test(text) && count(from) < 3) return NONE;
  const hits = scene.texts.filter((field) => field.text.toLowerCase().includes(from.toLowerCase()));
  if (hits.length !== 1) return NONE;
  const field = hits[0]!;
  const at = field.text.toLowerCase().indexOf(from.toLowerCase());
  const value = `${field.text.slice(0, at)}${to}${field.text.slice(at + from.length)}`.trim();
  return replaceField(scene, field.field, field.max, field.min, value, from, to);
}

function replaceField(scene: Scene, field: string, max: number, min: number, value: string, from: string, to: string): Quick {
  const length = count(value);
  if (length > max) return { ops: null, line: "", reason: `Keep it to ${max} characters.` };
  if (length < min) return { ops: null, line: "", reason: "This can’t be empty." };
  return { ops: [{ op: "text", at: scene.words, field, value }], line: `${quoted(from)} becomes ${quoted(to)}`, reason: null };
}

function captionQuick(text: string, timeline: Timeline, t: number): Quick {
  const found = QUOTED.exec(text) ?? SHOULD_BE.exec(text);
  if (!found) return NONE;
  const from = found[1]!.trim().split(/\s+/).map(norm).filter(Boolean);
  const to = found[2]!.trim();
  const phrase = phraseAt(timeline, t);
  const range = phrase ? parseRange(phrase.words) : null;
  if (!range || from.length < 1 || from.length > 3 || count(to) < 1) return NONE;
  const words = wordsIn(timeline, range.a, range.b);
  for (let start = 0; start + from.length <= words.length; start += 1) {
    const slice = words.slice(start, start + from.length);
    if (!slice.every((word, at) => norm(word.text) === from[at])) continue;
    const a = slice[0]!.i;
    const b = lastIndex(slice[slice.length - 1]!);
    if (b - a + 1 > 3) return NONE;
    if (count(to) > 60) return { ops: null, line: "", reason: "Keep it to 60 characters." };
    return { ops: [{ op: "fix", words: rangeText(a, b), text: to }], line: `${quoted(slice.map((word) => word.text).join(" "))} becomes ${quoted(to)}`, reason: null };
  }
  return NONE;
}

const MOODS: Record<string, "calm" | "upbeat" | "warm"> = { calmer: "calm", "more upbeat": "upbeat", warmer: "warm" };

// What a note's whole text means as a plain edit, or none: the AI then does it. Whole-text matches only, case-insensitive.
export function quickPlan(note: Pick<Note, "text" | "at" | "kind" | "asset" | "quickOff" | "target">, timeline: Timeline): Quick {
  const at = note.at;
  if (note.quickOff || at === null) return NONE;
  const text = note.text.trim().replace(/[.!]+$/, "").trim();
  if (!text) return NONE;
  const t = isPin(at) ? at.t : at.t0;
  const lane = isRange(at) ? at.lane : null;
  const element = isPin(at) ? at.element : null;
  const spans = isRange(at) ? { t0: at.t0, t1: at.t1 } : null;

  if (note.kind === "picture" && note.asset) {
    const words = spans ? wordsOfRange(timeline, spans.t0, spans.t1) : phraseAt(timeline, t)?.words;
    return words ? { ops: [{ op: "media", words, asset: note.asset }], line: "puts your picture here", reason: null } : NONE;
  }
  // A sound effect chip is a range that starts at the cue's time.
  if (lane === "sfx" && spans) {
    if (timeline.mode === "captions") return NONE;
    const cue = timeline.sfx?.find((item) => Math.abs(item.t - spans.t0) < 0.011);
    if (!cue) return NONE;
    if (/^(?:remove|delete)\s+(?:it|this)$|^no sound here$/i.test(text)) return { ops: [{ op: "sfx", at: cue.id, do: "remove" }], line: `removes “${cue.name}”`, reason: null };
    if (/^(?:quieter|softer)$/i.test(text)) return { ops: [{ op: "sfx", at: cue.id, do: "quieter" }], line: `makes “${cue.name}” quieter`, reason: null };
    if (/^(?:a\s+)?different sound$|^swap(?:\s+it)?$/i.test(text)) return { ops: [{ op: "sfx", at: cue.id, do: "swap" }], line: `swaps “${cue.name}”`, reason: null };
    return NONE;
  }
  if (element === "card") {
    const scene = (note.target?.scene ? timeline.scenes.find((item) => item.id === note.target?.scene) : null) ?? sceneAt(timeline, t);
    return scene ? cardQuick(text, scene) : NONE;
  }
  if (element === "captions") {
    const fix = captionQuick(text, timeline, t);
    if (fix.ops || fix.reason) return fix;
  }
  if (element === "captions" || element === "video" || (spans && lane !== "music")) {
    if (/^(?:cut\s+(?:this|it)(?:\s+(?:part|pause))?|remove this part)$/i.test(text)) {
      const words = spans ? wordsOfRange(timeline, spans.t0, spans.t1) : phraseAt(timeline, t)?.words;
      const range = words ? parseRange(words) : null;
      if (range && range.b - range.a + 1 <= 400 && wordsIn(timeline, range.a, range.b).length > 0) return { ops: [{ op: "cut", words: words! }], line: "cuts this part", reason: null };
      return NONE;
    }
  }
  if (element === "speaker" || element === "video") {
    const zoom = /^zoom(?:\s+in)?(?:\s+here)?$|^punch in$|^closer(?:\s+here)?$/i.test(text) ? "punch" : /^slow zoom(?:\s+in)?(?:\s+here)?$/i.test(text) ? "push" : null;
    if (zoom) {
      const word = wordAt(timeline, t) ?? nearestWord(timeline, t);
      return word ? { ops: [{ op: "zoom", word: word.i, type: zoom }], line: zoom === "punch" ? "zooms in here" : "zooms in slowly here", reason: null } : NONE;
    }
  }
  if (timeline.settings?.music !== false && timeline.sound) {
    const mood = /^(?:make the music )?(calmer|more upbeat|warmer)$/i.exec(text);
    if (mood) return { ops: [{ op: "music", mood: MOODS[mood[1]!.toLowerCase()]!, level: null }], line: `makes the music ${mood[1]!.toLowerCase()}`, reason: null };
    const level = /^(?:music\s+)?(quieter|softer|louder)$/i.exec(text);
    if (level) {
      const louder = level[1]!.toLowerCase() === "louder";
      return { ops: [{ op: "music", mood: null, level: louder ? "high" : "low" }], line: `makes the music ${louder ? "louder" : "quieter"}`, reason: null };
    }
  }
  return NONE;
}

export const quickOf = (note: Pick<Note, "text" | "at" | "kind" | "asset" | "quickOff" | "target">, timeline: Timeline): DirectOp[] | null => quickPlan(note, timeline).ops;

// ----- the list -----

export type NewNote = Pick<Note, "text" | "kind" | "kindBy" | "at" | "target" | "asset" | "ops" | "quickOff"> & { again?: boolean };
export type NotesResult = { notes: Note[]; error: string | null };

// The ops of every note, as tray rows, so the merge rules of `addOp` see them all.
const itemsOf = (notes: readonly Note[]): TrayItem[] => notes.flatMap((note) => note.ops.map((op) => ({ op, line: "", note: "" })));
export const opsOfNotes = (notes: readonly Note[]): DirectOp[] => notes.flatMap((note) => note.ops);

function nextId(notes: readonly Note[]): string {
  const used = new Set(notes.map((note) => note.id));
  for (let n = 1; n <= 99; n += 1) if (!used.has(`n${n}`)) return `n${n}`;
  return "n99";
}

// Adds a note (or, with `replace`, rewrites that one in place), merging its quick ops by the same rules as before.
// A note whose every op was replaced by a newer one goes away. Never repairs: a bad note leaves the list as it was.
export function addNote(notes: readonly Note[], input: NewNote, timeline: Timeline, replace?: string): NotesResult {
  const refuse = (error: string): NotesResult => ({ notes: [...notes], error });
  const text = input.text.trim();
  if (count(text) < 1) return refuse("Write what should change.");
  if (count(text) > MAX_NOTE_TEXT) return refuse(`Keep it to ${MAX_NOTE_TEXT} characters.`);
  const old = replace ? notes.find((note) => note.id === replace) : undefined;
  const rest = notes.filter((note) => note.id !== replace);
  if (rest.length >= MAX_NOTES) return refuse("You can add up to 20 notes. Apply these first.");
  if (input.ops.length === 0 && rest.filter((note) => note.ops.length === 0).length >= MAX_AI_NOTES) return refuse("You can send up to 10 notes for the AI at once. Apply these first.");

  let items = itemsOf(rest);
  const before = new Set(items.map((item) => item.op));
  for (const op of input.ops) {
    const result = addOp(items, op, timeline);
    if (result.error !== null) return refuse(result.error);
    items = result.items;
  }
  const merged = new Set(items.map((item) => item.op));
  const fresh = items.map((item) => item.op).filter((op) => !before.has(op));
  if (input.ops.length > 0 && fresh.length === 0) return refuse("That’s already how it is.");
  const kept = rest.flatMap((note): Note[] => {
    const ops = note.ops.filter((op) => merged.has(op));
    if (note.ops.length > 0 && ops.length === 0) return [];
    return [ops.length === note.ops.length ? note : { ...note, ops }];
  });
  const made: Note = { id: old?.id ?? nextId(rest), text, kind: input.kind, kindBy: input.kindBy, at: input.at, target: input.target, asset: input.asset, ops: fresh, quickOff: input.quickOff, ...(input.again ? { again: true } : {}) };
  const place = old ? Math.min(notes.indexOf(old), kept.length) : kept.length;
  return { notes: [...kept.slice(0, place), made, ...kept.slice(place)], error: null };
}

const KIND_OF_OP = (op: DirectOp): NoteKind => {
  switch (op.op) {
    case "text": case "layout": case "remove_scene": return "text";
    case "fix": case "highlight": case "captions": return "captions";
    case "cut": case "restore": return "cut";
    case "zoom": return "zoom";
    case "music": return "music";
    case "sfx": case "sfx_add": return "sfx";
    case "media": return "picture";
    case "brand": return "other";
  }
};

// Where a guided edit sits: a pin in the middle of its graphic, or the span of its words or sound. Whole-video edits have none.
export function atOfOp(op: DirectOp, timeline: Timeline): NoteAt | null {
  const time = editTime(op, timeline);
  if (!time) return null;
  if (op.op === "text" || op.op === "layout" || op.op === "remove_scene") {
    const scene = timeline.scenes.find((item) => item.words === op.at);
    if (scene?.box) return { t: Math.min(scene.t1 - 0.01, scene.t0 + 0.2), x: Math.round(scene.box.x + scene.box.w / 2), y: Math.round(scene.box.y + scene.box.h / 2), element: "card" };
  }
  return { t0: time.t0, t1: Math.max(time.t0 + 0.1, time.t1), lane: op.op === "sfx" || op.op === "sfx_add" ? "sfx" : op.op === "text" || op.op === "layout" || op.op === "remove_scene" ? "text" : "captions" };
}

// A guided edit, as a note: its text is the row the guide used to show, and it is a quick edit.
export function noteFromOp(op: DirectOp, timeline: Timeline): NewNote {
  const at = atOfOp(op, timeline);
  return { text: clip(trayLine({ op }, timeline, 1).text, MAX_NOTE_TEXT), kind: KIND_OF_OP(op), kindBy: "rules", at, target: null, asset: null, ops: [op], quickOff: false };
}

// The ops as one flat tray, for the guide steps that look at what is waiting.
export const trayOf = (notes: readonly Note[]): TrayItem[] => itemsOf(notes);

// "about 30 s" for quick edits only, "about 40 s" when the AI has a note, "about a minute" when the whole film is made again.
export function timeHintNotes(notes: readonly Note[], ask = false): string {
  if (notes.length === 0 && !ask) return "";
  const whole = notes.some((note) => note.ops.some((op) => op.op === "cut" || op.op === "restore" || op.op === "zoom" || op.op === "captions" || op.op === "brand"));
  if (whole) return "about a minute";
  return ask || notes.some((note) => note.ops.length === 0) ? "about 40 s" : "about 30 s";
}

// Where a note sits in time, for the striped bands while it is made and the green ones after: its edit, its target, else its place.
export function rangeOfNote(note: Pick<Note, "ops" | "target" | "at">, timeline: Timeline): { t0: number; t1: number } | null {
  for (const op of note.ops) {
    const found = editTime(op, timeline);
    if (found) return found;
  }
  if (note.target) return { t0: note.target.t0, t1: note.target.t1 };
  if (isPin(note.at)) return { t0: note.at.t, t1: note.at.t + 0.5 };
  return note.at ? { t0: note.at.t0, t1: note.at.t1 } : null;
}

// ----- the picture on a card -----

// Which tile of the strip (or of the one-picture-per-graphic image) shows the note, and where its pin sits (0..1).
export function noteThumb(timeline: Pick<Timeline, "strip" | "frames" | "scenes">, at: NoteAt): { tile: number; from: "frames" | "strip"; x: number; y: number } {
  const t = isPin(at) ? at.t : at.t0;
  const scene = sceneAt(timeline, t);
  const x = isPin(at) ? at.x / W : 0.5;
  const y = isPin(at) ? at.y / H : 0.5;
  if (timeline.frames && scene && isPin(at) && at.element === "card") {
    const index = timeline.scenes.indexOf(scene);
    if (index >= 0 && index < timeline.frames.at.length) return { tile: index, from: "frames", x, y };
  }
  const strip = timeline.strip;
  return { tile: strip ? Math.max(0, Math.min(strip.tiles - 1, Math.floor(t / strip.every))) : 0, from: "strip", x, y };
}

// ----- the change request -----

export type SpecResultV2 = { spec: ChangeSpecV2; text: string; error: null } | { spec: null; text: ""; error: string };

// The history line of a change made from notes: what the chat shows for the new version. At most 1000 characters.
function summaryOfNotes(notes: readonly SpecNote[]): string {
  const line = `${notes.length === 1 ? "1 note" : `${notes.length} notes`}: ${notes.map((note) => note.text.trim().replace(/\s+/g, " ")).join(" · ")}`;
  return clip(line, MAX_HISTORY);
}

// The change request for the notes plus the chat box's whole-video ask (note "n0"). Every quick op says which note it came from.
// Text typed in the chat box while a note is selected belongs to that note: it joins the note's text (at most 280 characters)
// and the note goes to the AI, with its place, target and tag kept. Without a selected note the text stays the whole-video ask (n0).
export function foldTyped(notes: readonly Note[], selected: string | null, ask: Ask | null): { notes: Note[]; ask: Ask | null } {
  const typed = ask?.text.trim() ?? "";
  const note = selected && typed ? notes.find((item) => item.id === selected) : undefined;
  if (!note) return { notes: [...notes], ask };
  const text = Array.from(`${note.text.trim()} ${typed}`).slice(0, MAX_NOTE_TEXT).join("").trim();
  return { notes: notes.map((item) => (item === note ? { ...item, text, ops: [] } : item)), ask: null };
}

export function specOf(base: string, notes: readonly Note[], ask: Ask | null): SpecResultV2 {
  const list: SpecNote[] = notes.map((note) => ({
    id: note.id, text: note.text.trim(), kind: note.kind, kindBy: note.kindBy, target: note.target,
    spot: isPin(note.at) ? { x: note.at.x, y: note.at.y } : null, asset: note.asset, ai: note.ops.length === 0,
  }));
  const text = ask?.text.trim() ?? "";
  if (text) list.unshift({ id: "n0", text, kind: "other", kindBy: "rules", target: ask?.target ?? null, spot: null, asset: null, ai: true });
  const ops = notes.flatMap((note) => note.ops.map((op) => ({ ...op, note: note.id }) as DirectOp & { note: string }));
  const spec: ChangeSpecV2 = { v: 2, base, ops, notes: list, ask: null };
  const error = specProblem(spec);
  return error ? { spec: null, text: "", error } : { spec, text: summaryOfNotes(list), error: null };
}

// "We couldn’t make v3: <reason>." The reason loses its closing full stop first, and is not given the prefix when it already starts with it.
export function failureText(failure: string, next: string): string {
  const reason = failure.trim().replace(/[.\s]+$/, "");
  return /^We couldn[’']t/i.test(reason) ? `${reason}.` : `We couldn’t make ${next}: ${reason}.`;
}

// Words and marks the creator never needs to see: measurements, checks and code. The engine's own plain sentences start with
// "We couldn’t" and have none of them.
const ENGINE_TEXT = /\d+\.\d+|\b\d+\s?(?:ms|s|px|kb|mb|fps)\b|quality check|ffmpeg|ffprobe|exception|traceback|timed? ?out|\b(?:error|code|exit|signal|null|undefined|NaN|ENOENT|EPIPE)\b|[{}[\]<>\\/=_]|node:/i;

// What the panel says when a change failed: the engine's own plain sentence as it is ("We couldn’t ..." gets the usual tidy-up; any other
// capitalised sentence of up to 300 characters with no code words is shown too). Anything else becomes one calm sentence plus "Details".
export function failureView(failure: string, next: string): { text: string; details: string | null } {
  const raw = failure.replace(/\s+/g, " ").trim();
  if (/^We couldn[’']t/i.test(raw) && !ENGINE_TEXT.test(raw)) return { text: failureText(raw, next), details: null };
  if (raw.length <= 300 && !ENGINE_TEXT.test(raw) && /^\p{Lu}/u.test(raw) && /[.!?]$/.test(raw)) return { text: raw, details: null };
  return { text: `Something went wrong on our side while making ${next}.`, details: raw && raw !== "Please try again." ? Array.from(raw).slice(0, 600).join("") : null };
}

// ----- what the engine says about each note -----

export type NoteStatus = "applied" | "partly" | "skipped";
export type ReportNote = { id: string; status: NoteStatus; why: string; kind: NoteKind };
export type ChangeReport = { v: 1; name: string; notes: ReportNote[]; extra: string };
const NOTE_ID = /^n\d{1,2}$/;

// The report, or null when it is not one. Other keys are ignored; ids that are not in `ids` (the notes that were sent) are dropped.
export function parseReport(value: unknown, ids?: readonly string[]): ChangeReport | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.v !== 1 || typeof row.name !== "string" || row.name.length > 32 || !Array.isArray(row.notes) || row.notes.length > 21) return null;
  const notes: ReportNote[] = [];
  for (const item of row.notes) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
    const note = item as Record<string, unknown>;
    if (typeof note.id !== "string" || !NOTE_ID.test(note.id) || (note.status !== "applied" && note.status !== "partly" && note.status !== "skipped")
      || typeof note.why !== "string" || note.why.length > 120 || !NOTE_KINDS.includes(note.kind as NoteKind)) return null;
    if (ids && !ids.includes(note.id)) continue;
    notes.push({ id: note.id, status: note.status, why: note.why, kind: note.kind as NoteKind });
  }
  return { v: 1, name: row.name.trim(), notes, extra: typeof row.extra === "string" ? row.extra.slice(0, 140) : "" };
}

// "Original" for a first video, the engine's name for a change, "Change" when there is no report.
export function versionName(video: { parent: string | null; report: ChangeReport | null }): string {
  if (video.parent === null) return "Original";
  return video.report?.name || "Change";
}

// "v2 · Title pops". A change with no report is just "v2": there is no name to show.
export function versionTitle(label: string, video: { parent: string | null; report: ChangeReport | null }): string {
  if (!label) return "";
  return video.parent !== null && !video.report?.name ? label : `${label} · ${versionName(video)}`;
}

// The name code gives a version made of quick edits only (the engine's own list, mirrored for tests).
export function nameOf(ops: readonly DirectOp[]): string {
  const names: string[] = [];
  for (const op of ops) {
    const name = op.op === "text" || op.op === "layout" || op.op === "remove_scene" ? "Text changed"
      : op.op === "fix" || op.op === "highlight" ? "Caption fixed"
      : op.op === "cut" || op.op === "restore" ? "Part cut"
      : op.op === "zoom" ? "Zoom added"
      : op.op === "music" ? (op.level ? "Music quieter" : "Music calmer")
      : op.op === "sfx" ? "Sound removed"
      : op.op === "sfx_add" ? "Sound added"
      : op.op === "media" ? "Picture added"
      : op.op === "brand" ? "Brand kit applied" : "Captions moved";
    if (!names.includes(name)) names.push(name);
  }
  if (names.length === 0) return "Change";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]}, ${names[1]!.charAt(0).toLowerCase()}${names[1]!.slice(1)}`;
  return `${ops.length} quick fixes`;
}

export const statusOf = (status: NoteStatus) => (status === "applied" ? "Applied" : status === "partly" ? "Partly" : "Couldn’t do");

// ----- the next version -----

// Brings a note that was only partly done (or not at all) into the next version: a pin keeps its spot and its time is mapped
// through the same graphic, else the same word, else stays; a range maps its words. The AI does it, so no quick edit is kept.
export function retargetNote(note: Note, before: Timeline, after: Timeline): NewNote {
  const same = { text: note.text, kind: note.kind, kindBy: note.kindBy, asset: note.asset, ops: [] as DirectOp[], quickOff: true };
  const at = note.at;
  if (isPin(at)) {
    let t = at.t;
    const oldScene = (note.target?.scene ? before.scenes.find((item) => item.id === note.target?.scene) : null) ?? sceneAt(before, at.t);
    const newScene = oldScene ? after.scenes.find((item) => item.id === oldScene.id) : undefined;
    const word = wordAt(before, at.t);
    const newWord = word ? after.words.find((item) => item.i === word.i) : undefined;
    if (at.element === "card" && oldScene && newScene) t = Math.min(newScene.t1 - 0.01, newScene.t0 + Math.max(0, at.t - oldScene.t0));
    else if (word && newWord) t = Math.min(after.duration, newWord.t0 + Math.max(0, at.t - word.t0));
    const pin = pinAt(after, t, at.x, at.y);
    return { ...same, at: pin.at, target: pin.target };
  }
  if (isRange(at)) {
    const range = parseRange(note.target?.words);
    const first = range ? after.words.find((item) => item.i >= range.a && item.i <= range.b) : undefined;
    const last = range ? after.words.findLast((item) => item.i >= range.a && item.i <= range.b) : undefined;
    if (first && last) {
      const next: NoteAt = { t0: first.t0, t1: last.t1, lane: at.lane };
      return { ...same, at: next, target: targetOfRange(after, first.t0, last.t1) };
    }
    return { ...same, at: null, target: null, again: true };
  }
  return { ...same, at: null, target: null };
}

// ----- storage (localStorage, one key per version; the same key the tray always used) -----

export function saveNotes(versionId: string, plan: string, notes: readonly Note[], storage: TrayStorage | null): void {
  try {
    if (!storage) return;
    if (notes.length === 0) storage.removeItem(trayKey(versionId));
    else storage.setItem(trayKey(versionId), JSON.stringify({ plan, v: 2, notes }));
  } catch { /* storage full or blocked: the notes just won't survive a reload */ }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function atFrom(value: unknown): NoteAt | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const ok = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 3600;
  if ("t" in value) {
    const elements = ["card", "captions", "logo", "topic", "speaker", "video"];
    return ok(value.t) && typeof value.x === "number" && typeof value.y === "number" && elements.includes(value.element as string)
      ? { t: value.t as number, x: value.x, y: value.y, element: value.element as Element } : undefined;
  }
  const lanes = [null, "text", "captions", "sfx", "music"];
  return ok(value.t0) && ok(value.t1) && (value.t0 as number) <= (value.t1 as number) && lanes.includes(value.lane as string | null)
    ? { t0: value.t0 as number, t1: value.t1 as number, lane: value.lane as NoteLane | null } : undefined;
}

// Restores the notes of a version. A list saved by an older editor (only quick edits) becomes guided notes.
// Anything stale (another plan) or no longer valid is dropped, never repaired.
export function loadNotes(versionId: string, timeline: Timeline, storage: TrayStorage | null): Note[] {
  try {
    const raw = storage?.getItem(trayKey(versionId));
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || data.plan !== timeline.plan) return [];
    let notes: Note[] = [];
    if (Array.isArray(data.notes)) {
      for (const item of data.notes.slice(0, MAX_NOTES)) {
        if (!isRecord(item) || typeof item.text !== "string" || !NOTE_KINDS.includes(item.kind as NoteKind) || !Array.isArray(item.ops)) continue;
        const at = atFrom(item.at);
        if (at === undefined) continue;
        const ops = item.ops.filter((op) => opProblem(op) === null) as DirectOp[];
        if (ops.length !== item.ops.length) continue;
        const target = at === null ? null : targetOf(timeline, at);
        const made = addNote(notes, { text: item.text, kind: item.kind as NoteKind, kindBy: item.kindBy === "user" ? "user" : "rules", at, target, asset: typeof item.asset === "string" ? item.asset : null, ops, quickOff: item.quickOff === true, ...(item.again === true ? { again: true } : {}) }, timeline);
        if (!made.error) notes = made.notes;
      }
    } else if (Array.isArray(data.ops)) {
      for (const op of data.ops.slice(0, MAX_ITEMS)) {
        if (opProblem(op) !== null) continue;
        const made = addNote(notes, noteFromOp(op as DirectOp, timeline), timeline);
        if (!made.error) notes = made.notes;
      }
    }
    return notes;
  } catch {
    return [];
  }
}

// The notes (and the chat box's ask) of the last Apply from a version, kept until the change is made, so a failed change can bring
// them back even after a reload or after the editor was closed.
const sentId = (versionId: string) => `${versionId}:sent`;
export function saveSent(versionId: string, plan: string, notes: readonly Note[], ask: Ask | null, storage: TrayStorage | null): void {
  try {
    if (!storage) return;
    const text = ask?.text.trim() ?? "";
    if (notes.length === 0 && !text) storage.removeItem(trayKey(sentId(versionId)));
    else storage.setItem(trayKey(sentId(versionId)), JSON.stringify({ plan, v: 2, notes, ask: text ? { text, target: ask?.target ?? null } : null }));
  } catch { /* storage full or blocked: Try again still works until the page is closed */ }
}
export function loadSent(versionId: string, timeline: Timeline, storage: TrayStorage | null): { notes: Note[]; ask: Ask | null } {
  const notes = loadNotes(sentId(versionId), timeline, storage);
  let ask: Ask | null = null;
  try {
    const data: unknown = JSON.parse(storage?.getItem(trayKey(sentId(versionId))) ?? "null");
    const saved = isRecord(data) && data.plan === timeline.plan && isRecord(data.ask) ? data.ask : null;
    if (saved && typeof saved.text === "string" && saved.text.trim() && Array.from(saved.text).length <= MAX_NOTE_ASK) {
      ask = { text: saved.text.trim(), target: saved.target !== null && targetProblem(saved.target) === null ? saved.target as Target : null };
    }
  } catch { /* nothing to bring back */ }
  return { notes, ask };
}
// What was sent at Apply, as the results card shows it: the lines, where each note sat in the old version (`before`), the notes and the ask.
export type SentOf = Applied & { before: Timeline | null };
export function sentOf(from: string, list: readonly Note[], ask: Ask | null, before: Timeline): SentOf {
  const lines = list.map((note, index) => ({ n: index + 1, at: note.at ? clock(isPin(note.at) ? note.at.t : note.at.t0) : "All", text: note.text }));
  if (ask && ask.text.trim()) lines.push({ n: lines.length + 1, at: ask.target ? clock(ask.target.t0) : "All", text: `Ask AI \u00b7 ${ask.target ? `${targetLabel(ask.target, before)}: ` : ""}\u201c${Array.from(ask.text.trim()).slice(0, 60).join("")}\u201d` });
  const ranges = list.map((note) => rangeOfNote(note, before));
  if (ask && ask.text.trim()) ranges.push(ask.target ? { t0: ask.target.t0, t1: ask.target.t1 } : null);
  return { ops: list.flatMap((note) => note.ops), ask, ranges, from, lines, notes: [...list], before };
}
// A change asked from somewhere else (another tab or device) has no saved notes here: the card is built from the server's report alone.
// It has no old timeline to compare with, so it shows what was done per note and offers no play ranges.
export function sentFromReport(from: string, report: ChangeReport): SentOf {
  const notes: Note[] = report.notes.map((item) => ({ id: item.id, text: "Your note", kind: item.kind, kindBy: "rules", at: null, target: null, asset: null, ops: [], quickOff: false }));
  return { ops: [], ask: null, ranges: notes.map(() => null), from, lines: [], notes, before: null };
}
export function clearSent(versionId: string, storage: TrayStorage | null): void {
  try { storage?.removeItem(trayKey(sentId(versionId))); } catch { /* ignore */ }
}

export { MAX_NOTE_ASK, MAX_NOTE_TEXT };

// ----- live progress of a change -----

// Which notes of the change being made are over, which one is being worked on. The worker writes it after the step text
// ("Changing your video\n{json}") in the same column, so there is nothing new to store.
export type NoteProgress = { done: string[]; partly: string[]; skipped: string[]; current: string | null; total: number };

const idList = (value: unknown): string[] | null => (value === undefined ? [] : Array.isArray(value) && value.length <= 30 && value.every((id) => typeof id === "string" && /^n\d{1,3}$/.test(id)) ? (value as string[]) : null);

// A step column into its plain text and its progress. Anything that does not read as progress stays in the text, so a step
// written by an older worker (no line break) comes back unchanged.
export function splitStep(step: string | null): { text: string | null; progress: NoteProgress | null } {
  if (step === null) return { text: null, progress: null };
  const at = step.indexOf("\n");
  if (at < 0) return { text: step, progress: null };
  const text = step.slice(0, at);
  try {
    const raw: unknown = JSON.parse(step.slice(at + 1));
    if (typeof raw !== "object" || raw === null) return { text, progress: null };
    const row = raw as Record<string, unknown>;
    const done = idList(row.done);
    const partly = idList(row.partly);
    const skipped = idList(row.skipped);
    const total = row.total;
    const current = row.current === null || row.current === undefined ? null : typeof row.current === "string" && /^n\d{1,3}$/.test(row.current) ? row.current : undefined;
    if (!done || !partly || !skipped || current === undefined || typeof total !== "number" || !Number.isInteger(total) || total < 1 || total > 30) return { text, progress: null };
    return { text, progress: { done, partly, skipped, current, total } };
  } catch {
    return { text, progress: null };
  }
}

export type NoteState = "waiting" | "working" | NoteStatus;

// Where one note is: over (with its result so far), being worked on, or still waiting.
export function stateOfNote(progress: NoteProgress | null, id: string): NoteState {
  if (!progress) return "waiting";
  if (progress.done.includes(id)) return "applied";
  if (progress.partly.includes(id)) return "partly";
  if (progress.skipped.includes(id)) return "skipped";
  return progress.current === id ? "working" : "waiting";
}

// "Applying 2 of 4 · captions": the note being worked on counts as the next one after those that are over.
export function progressLine(progress: NoteProgress, kind: NoteKind | null): string {
  const over = progress.done.length + progress.partly.length + progress.skipped.length;
  if (over >= progress.total) return `Applied ${progress.total} of ${progress.total}`;
  const line = `Applying ${over + 1} of ${progress.total}`;
  return kind ? `${line} · ${KIND_NAMES[kind].toLowerCase()}` : line;
}

// ----- hover labels -----

// The name shown on the video before any click, for what is under the pointer. Null where there is nothing to name.
export function hoverName(hit: Hit): string | null {
  if (hit.element === "video") return null;
  if (hit.element === "captions") return "Caption";
  if (hit.element === "card" && hit.scene && /image|photo|picture|media|broll/i.test(`${hit.scene.type} ${hit.scene.part ?? ""}`)) return "Picture";
  return ELEMENT_NAMES[hit.element];
}
