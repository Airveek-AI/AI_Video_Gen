// The tray of quick edits waiting to be applied, and the change request built from it. Pure apart from `storage`.
import { clock, parseRange, wordsIn, type Scene, type Timeline } from "./timeline.ts";

// "auto" goes back to the automatic choice; null leaves the mood as it is.
export type Mood = "calm" | "upbeat" | "focus" | "warm" | "auto";
export type Level = "low" | "medium" | "high";
export type DirectOp =
  | { op: "text"; at: string; field: string; value: string }
  | { op: "layout"; at: string; value: "full" | "split" | "takeover" }
  | { op: "remove_scene"; at: string }
  | { op: "fix"; words: string; text: string }
  | { op: "highlight"; words: string; on: boolean }
  | { op: "zoom"; word: number; type: "punch" | "push" | null }
  | { op: "cut"; words: string }
  | { op: "restore"; words: string }
  | { op: "music"; mood: Mood | null; level: Level | null }
  | { op: "captions"; position: "low" | "middle" | null }
  // A placed sound effect, named by its cue id ("x523" = the cue at 5.23 s of the base version).
  | { op: "sfx"; at: string; do: "remove" | "swap" | "quieter" }
  // A new sound effect on a spoken word.
  | { op: "sfx_add"; word: number; kind: "pop" | "whoosh" | "click" | "ding" }
  // The creator's own picture or clip on those words (phase C), and the saved brand kit (phase C).
  | { op: "media"; words: string; asset: string }
  | { op: "brand" };
export type Target = {
  kind: "scene" | "words" | "moment" | "element";
  words: string;
  scene?: string | null;
  t0: number;
  t1: number;
  element?: "card" | "captions" | "speaker" | "logo" | "topic" | null;
};
export type Ask = { text: string; target: Target | null };
export type ChangeSpec = { v: 1; base: string; ops: DirectOp[]; ask: Ask | null };
// Editor v3: every edit is a note. A quick edit carries its ops (each says which note it came from); an AI note has none.
export const NOTE_KINDS = ["captions", "text", "zoom", "cut", "music", "sfx", "picture", "other"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export type SpecNote = {
  id: string; text: string; kind: NoteKind; kindBy: "rules" | "user";
  target: Target | null; spot: { x: number; y: number } | null; asset: string | null; ai: boolean;
};
export type ChangeSpecV2 = { v: 2; base: string; ops: (DirectOp & { note: string })[]; notes: SpecNote[]; ask: null };
// `line` is the tray row; `note` is the shorter piece used in the history line.
export type TrayItem = { op: DirectOp; line: string; note: string };

export const MAX_ITEMS = 20;
export const MAX_HISTORY = 1000;
export const MAX_ASK = 1000;
// A version 1 spec keeps the engine's 8192 bytes; a version 2 spec (notes) may be 10240.
export const MAX_SPEC_V1_BYTES = 8192;
export const MAX_SPEC_BYTES = 10240;
export const MAX_NOTES = 20;
export const MAX_AI_NOTES = 10;
export const MAX_NOTE_TEXT = 280;
// The chat box's whole-video ask is note "n0"; it keeps the 1000 characters it always had.
export const MAX_NOTE_ASK = 1000;
export const MAX_VALUE = 90;
export const MAX_FIX = 60;
export const MAX_SHORT_RANGE = 3;
export const MAX_CUT_WORDS = 400;
export const LEVELS: Record<Level, number> = { low: 0.07, medium: 0.12, high: 0.18 };
const LAYOUTS = ["full", "split", "takeover"];
const MOODS = ["calm", "upbeat", "focus", "warm", "auto"];
const FIELD = /^(title|kicker|sub|value|label|text|by|line|button|cta|items\.[0-3]\.(text|sub)|(left|right)\.(text|label))$/;
const BAD_TEXT = /[\u0000-\u001f\u007f<>]/;
const PLAN = /^[0-9a-f]{16}$/;
const RANGE = /^\d{1,5}(-\d{1,5})?$/;
const SFX_AT = /^x\d{1,7}$/;
const SFX_KINDS = ["pop", "whoosh", "click", "ding"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOTE_ID = /^n\d{1,2}$/;
const NOTE_BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

type Row = Record<string, unknown>;
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const count = (text: string) => Array.from(text).length;
const sameKeys = (value: Row, keys: string[]) => {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
};
const rangeOk = (value: unknown, max: number) => {
  if (typeof value !== "string" || !RANGE.test(value)) return false;
  const range = parseRange(value);
  return range !== null && range.b - range.a + 1 <= max;
};
const textOk = (value: unknown, min: number, max: number) =>
  typeof value === "string" && count(value) >= min && count(value) <= max && !BAD_TEXT.test(value);

// The shape rules of the Edge Function's validator (section 3.3, layer 1), mirrored. Null when the op is fine.
export function opProblem(op: unknown): string | null {
  const bad = "That edit can’t be applied.";
  if (!isRecord(op)) return bad;
  switch (op.op) {
    case "text": return sameKeys(op, ["op", "at", "field", "value"]) && rangeOk(op.at, 99999) && typeof op.field === "string" && FIELD.test(op.field) && textOk(op.value, 0, MAX_VALUE) ? null : bad;
    case "layout": return sameKeys(op, ["op", "at", "value"]) && rangeOk(op.at, 99999) && LAYOUTS.includes(op.value as string) ? null : bad;
    case "remove_scene": return sameKeys(op, ["op", "at"]) && rangeOk(op.at, 99999) ? null : bad;
    case "fix": return sameKeys(op, ["op", "words", "text"]) && rangeOk(op.words, MAX_SHORT_RANGE) && textOk(op.text, 1, MAX_FIX) ? null : bad;
    case "highlight": return sameKeys(op, ["op", "words", "on"]) && rangeOk(op.words, MAX_SHORT_RANGE) && typeof op.on === "boolean" ? null : bad;
    case "zoom": return sameKeys(op, ["op", "word", "type"]) && Number.isInteger(op.word) && (op.word as number) >= 0 && (op.word as number) <= 99999
      && (op.type === null || op.type === "punch" || op.type === "push") ? null : bad;
    case "cut":
    case "restore": return sameKeys(op, ["op", "words"]) && rangeOk(op.words, MAX_CUT_WORDS) ? null : bad;
    case "music": return sameKeys(op, ["op", "mood", "level"]) && (op.mood === null || MOODS.includes(op.mood as string))
      && (op.level === null || op.level === "low" || op.level === "medium" || op.level === "high") ? null : bad;
    case "captions": return sameKeys(op, ["op", "position"]) && (op.position === null || op.position === "low" || op.position === "middle") ? null : bad;
    case "sfx": return sameKeys(op, ["op", "at", "do"]) && typeof op.at === "string" && SFX_AT.test(op.at) && (op.do === "remove" || op.do === "swap" || op.do === "quieter") ? null : bad;
    case "sfx_add": return sameKeys(op, ["op", "word", "kind"]) && Number.isInteger(op.word) && (op.word as number) >= 0 && (op.word as number) <= 99999 && SFX_KINDS.includes(op.kind as string) ? null : bad;
    case "media": return sameKeys(op, ["op", "words", "asset"]) && rangeOk(op.words, MAX_CUT_WORDS) && typeof op.asset === "string" && UUID.test(op.asset) ? null : bad;
    case "brand": return sameKeys(op, ["op"]) ? null : bad;
    default: return bad;
  }
}

export function targetProblem(target: unknown): string | null {
  if (target === null) return null;
  const bad = "That selection can’t be sent.";
  if (!isRecord(target)) return bad;
  const allowed = ["kind", "words", "scene", "t0", "t1", "element"];
  if (!Object.keys(target).every((key) => allowed.includes(key))) return bad;
  if (!["scene", "words", "moment", "element"].includes(target.kind as string) || !rangeOk(target.words, 99999)) return bad;
  if (typeof target.t0 !== "number" || typeof target.t1 !== "number" || !(target.t0 >= 0 && target.t1 <= 3600 && target.t0 <= target.t1)) return bad;
  if (target.scene !== undefined && target.scene !== null && (typeof target.scene !== "string" || !/^w\d{1,5}(-\d{1,5})?$/.test(target.scene))) return bad;
  if (target.element !== undefined && target.element !== null && !["card", "captions", "speaker", "logo", "topic"].includes(target.element as string)) return bad;
  return null;
}

const SPEC_BAD = "That edit can’t be applied. Reload the page and try again.";

function specV2Problem(spec: Row): string | null {
  if (!sameKeys(spec, ["v", "base", "ops", "notes", "ask"]) || spec.ask !== null || typeof spec.base !== "string" || !PLAN.test(spec.base)) return SPEC_BAD;
  const { ops, notes } = spec;
  if (!Array.isArray(ops) || ops.length > MAX_ITEMS || !Array.isArray(notes) || notes.length < 1 || notes.length > MAX_NOTES) return SPEC_BAD;
  const ids = new Set<string>();
  let ai = 0;
  for (const note of notes) {
    if (!isRecord(note) || !sameKeys(note, ["id", "text", "kind", "kindBy", "target", "spot", "asset", "ai"])) return SPEC_BAD;
    if (typeof note.id !== "string" || !NOTE_ID.test(note.id) || ids.has(note.id)) return SPEC_BAD;
    ids.add(note.id);
    if (typeof note.text !== "string" || NOTE_BAD.test(note.text)) return SPEC_BAD;
    const length = count(note.text.trim());
    if (length < 1 || length > (note.id === "n0" ? MAX_NOTE_ASK : MAX_NOTE_TEXT)) return SPEC_BAD;
    if (!NOTE_KINDS.includes(note.kind as NoteKind) || (note.kindBy !== "rules" && note.kindBy !== "user") || targetProblem(note.target) !== null) return SPEC_BAD;
    const spot = note.spot;
    if (spot !== null && (!isRecord(spot) || !sameKeys(spot, ["x", "y"]) || typeof spot.x !== "number" || typeof spot.y !== "number"
      || !(spot.x >= 0 && spot.x <= 1080 && spot.y >= 0 && spot.y <= 1920))) return SPEC_BAD;
    if (note.asset !== null && (typeof note.asset !== "string" || !UUID.test(note.asset))) return SPEC_BAD;
    if (typeof note.ai !== "boolean") return SPEC_BAD;
    if (note.ai) ai += 1;
  }
  if (ai > MAX_AI_NOTES) return SPEC_BAD;
  const withOps = new Set<string>();
  for (const op of ops) {
    if (!isRecord(op) || typeof op.note !== "string" || !ids.has(op.note)) return SPEC_BAD;
    const { note, ...rest } = op;
    if (opProblem(rest) !== null || rest.op === "restyle") return SPEC_BAD;
    withOps.add(note);
  }
  for (const note of notes as Row[]) if (note.ai === false && !withOps.has(note.id as string)) return SPEC_BAD;
  return new TextEncoder().encode(JSON.stringify(spec)).length > MAX_SPEC_BYTES ? SPEC_BAD : null;
}

// The whole spec (v1 or v2), as the Edge Function checks it. Null when it would be accepted.
export function specProblem(spec: unknown): string | null {
  const bad = SPEC_BAD;
  if (isRecord(spec) && spec.v === 2) return specV2Problem(spec);
  if (!isRecord(spec) || !sameKeys(spec, ["v", "base", "ops", "ask"]) || spec.v !== 1 || typeof spec.base !== "string" || !PLAN.test(spec.base)) return bad;
  if (!Array.isArray(spec.ops) || spec.ops.length > MAX_ITEMS || spec.ops.some((op) => opProblem(op) !== null)) return bad;
  if (spec.ask !== null) {
    if (!isRecord(spec.ask) || !sameKeys(spec.ask, ["text", "target"]) || typeof spec.ask.text !== "string") return bad;
    const length = count(spec.ask.text.trim());
    if (length < 1 || length > MAX_ASK || targetProblem(spec.ask.target) !== null) return bad;
  }
  if (spec.ops.length === 0 && spec.ask === null) return bad;
  return new TextEncoder().encode(JSON.stringify(spec)).length > MAX_SPEC_V1_BYTES ? bad : null;
}

// Quotes a few words for a line; long text is cut.
const quote = (text: string, max = 28) => {
  const chars = Array.from(text.trim().replace(/\s+/g, " "));
  return `“${chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("").trimEnd()}…`}”`;
};

export function fieldLabel(field: string): string {
  const item = /^items\.(\d)\.(text|sub)$/.exec(field);
  if (item) return `item ${Number(item[1]) + 1} ${item[2]}`;
  return field.replace(".", " ");
}

const sceneAtWords = (timeline: Timeline, at: string): Scene | null => timeline.scenes.find((scene) => scene.words === at) ?? null;
const textOfWords = (timeline: Timeline, range: string): string => {
  const parsed = parseRange(range);
  return parsed ? wordsIn(timeline, parsed.a, parsed.b).map((word) => word.text).join(" ") : "";
};
const within = (inner: { a: number; b: number }, outer: { a: number; b: number }) => inner.a >= outer.a && inner.b <= outer.b;

function itemOf(op: DirectOp, timeline: Timeline): TrayItem {
  const scene = "at" in op ? sceneAtWords(timeline, op.at) : null;
  const n = scene?.n ?? 0;
  switch (op.op) {
    case "text": return { op, line: `Scene ${n} ${fieldLabel(op.field)}`, note: `scene ${n} ${fieldLabel(op.field)}` };
    case "layout": return { op, line: `Scene ${n}: ${op.value} layout`, note: `scene ${n} layout ${op.value}` };
    case "remove_scene": return { op, line: `Remove scene ${n}`, note: `remove scene ${n}` };
    case "fix": {
      const from = quote(textOfWords(timeline, op.words));
      return { op, line: `Caption: ${from} → ${quote(op.text)}`, note: `caption ${from} → ${quote(op.text)}` };
    }
    case "highlight": {
      const words = quote(textOfWords(timeline, op.words));
      return { op, line: op.on ? `Highlight ${words}` : `Remove highlight ${words}`, note: op.on ? `highlight ${words}` : `unhighlight ${words}` };
    }
    case "zoom": {
      const word = quote(textOfWords(timeline, String(op.word)));
      return { op, line: op.type ? `Zoom (${op.type}) on ${word}` : `Remove zoom on ${word}`, note: op.type ? `zoom on ${word}` : `no zoom on ${word}` };
    }
    case "cut": return { op, line: `Cut ${quote(textOfWords(timeline, op.words))}`, note: `cut ${quote(textOfWords(timeline, op.words))}` };
    case "restore": return { op, line: `Restore ${quote(textOfWords(timeline, op.words) || timeline.cuts.find((cut) => cut.words === op.words)?.text || "")}`, note: "restore a cut" };
    case "music": return {
      op, line: `Music: ${op.mood ?? "auto"}${op.level ? `, ${op.level}` : ""}`, note: `music ${op.mood ?? "auto"}${op.level ? ` ${op.level}` : ""}`,
    };
    case "captions": return { op, line: `Captions: ${op.position ?? "default"} position`, note: `captions ${op.position ?? "default"}` };
    case "sfx": return { op, line: `Sound ${op.do}`, note: `sound ${op.do}` };
    case "sfx_add": return { op, line: `Add a ${op.kind} sound`, note: `add ${op.kind} sound` };
    case "media": return { op, line: "Your picture here", note: "your picture" };
    case "brand": return { op, line: "Brand kit", note: "brand kit" };
  }
}

export type AddResult = { items: TrayItem[]; error: string | null };

// Adds one edit and applies the merge rules. Never repairs: a bad edit leaves the tray as it was, with a plain reason.
export function addOp(items: readonly TrayItem[], op: DirectOp, timeline: Timeline): AddResult {
  const refuse = (error: string): AddResult => ({ items: [...items], error });
  const shape = opProblem(op);
  if (shape) return refuse(shape);
  const ops = items.map((item) => item.op);
  let next: DirectOp[] = [...ops];
  let add: DirectOp | null = op;
  const drop = (test: (other: DirectOp) => boolean) => { next = next.filter((other) => !test(other)); };

  switch (op.op) {
    case "text": {
      const scene = sceneAtWords(timeline, op.at);
      if (!scene) return refuse("That scene isn’t in this version.");
      if (ops.some((other) => other.op === "remove_scene" && other.at === op.at)) return refuse("That scene is already being removed.");
      const field = scene.texts.find((item) => item.field === op.field);
      if (!scene.can.includes("text") || !field) return refuse("This text can’t be changed here.");
      const value = op.value.trim();
      const length = count(value);
      if (length > field.max) return refuse(`Keep it to ${field.max} characters.`);
      if (length < field.min) return refuse("This can’t be empty.");
      add = { ...op, value };
      drop((other) => other.op === "text" && other.at === op.at && other.field === op.field);
      if (value === field.text) add = null;
      break;
    }
    case "layout": {
      const scene = sceneAtWords(timeline, op.at);
      if (!scene) return refuse("That scene isn’t in this version.");
      if (ops.some((other) => other.op === "remove_scene" && other.at === op.at)) return refuse("That scene is already being removed.");
      if (!scene.can.includes("layout")) return refuse("This scene’s layout can’t be changed.");
      drop((other) => other.op === "layout" && other.at === op.at);
      if (scene.layout === op.value) add = null;
      break;
    }
    case "remove_scene": {
      const scene = sceneAtWords(timeline, op.at);
      if (!scene) return refuse("That scene isn’t in this version.");
      if (!scene.can.includes("remove")) return refuse("This scene can’t be removed.");
      drop((other) => "at" in other && other.at === op.at);
      break;
    }
    case "fix": {
      const range = parseRange(op.words) as { a: number; b: number };
      const found = wordsIn(timeline, range.a, range.b);
      if (found.length === 0) return refuse("Those words aren’t in this version.");
      if (ops.some((other) => other.op === "cut" && within(range, parseRange(other.words) as { a: number; b: number }))) return refuse("Those words are being cut.");
      drop((other) => other.op === "fix" && other.words === op.words);
      if (!op.text.trim()) return refuse("Type the right spelling.");
      add = op.text.trim() === found.map((word) => word.text).join(" ") ? null : { ...op, text: op.text.trim() };
      break;
    }
    case "highlight": {
      const range = parseRange(op.words) as { a: number; b: number };
      const found = wordsIn(timeline, range.a, range.b);
      if (found.length === 0) return refuse("Those words aren’t in this version.");
      if (ops.some((other) => other.op === "cut" && within(range, parseRange(other.words) as { a: number; b: number }))) return refuse("Those words are being cut.");
      const earlier = ops.find((other) => other.op === "highlight" && other.words === op.words);
      drop((other) => other.op === "highlight" && other.words === op.words);
      if (earlier && earlier.op === "highlight" && earlier.on !== op.on) add = null;
      else if (!earlier && found.every((word) => (word.hl === true) === op.on)) add = null;
      break;
    }
    case "zoom": {
      if (wordsIn(timeline, op.word, op.word).length === 0) return refuse("That word isn’t in this version.");
      if (ops.some((other) => other.op === "cut" && within({ a: op.word, b: op.word }, parseRange(other.words) as { a: number; b: number }))) return refuse("That word is being cut.");
      drop((other) => other.op === "zoom" && other.word === op.word);
      const current = timeline.zooms.find((zoom) => zoom.word === op.word)?.type ?? null;
      if (current === op.type) add = null;
      break;
    }
    case "cut": {
      const range = parseRange(op.words) as { a: number; b: number };
      if (wordsIn(timeline, range.a, range.b).length === 0) return refuse("Those words aren’t in this version.");
      drop((other) => {
        if (other.op === "cut" || other.op === "restore") return other.words === op.words;
        if (other.op === "fix" || other.op === "highlight") return within(parseRange(other.words) as { a: number; b: number }, range);
        if (other.op === "zoom") return within({ a: other.word, b: other.word }, range);
        return false;
      });
      break;
    }
    case "restore": {
      const earlier = ops.some((other) => other.op === "cut" && other.words === op.words);
      if (!earlier && !timeline.cuts.some((cut) => cut.words === op.words)) return refuse("That cut isn’t in this version.");
      drop((other) => (other.op === "cut" || other.op === "restore") && other.words === op.words);
      if (earlier) add = null;
      break;
    }
    case "music":
      if (timeline.settings?.music === false) return refuse("Music is off in Edit settings.");
      drop((other) => other.op === "music");
      break;
    case "captions":
      drop((other) => other.op === "captions");
      break;
    case "sfx": {
      if (timeline.settings?.sfx === false) return refuse("Sound effects are off in Edit settings.");
      if (!timeline.sfx?.some((cue) => cue.id === op.at)) return refuse("That sound effect is gone in this version.");
      drop((other) => other.op === "sfx" && other.at === op.at);
      break;
    }
    case "sfx_add":
      if (timeline.settings?.sfx === false) return refuse("Sound effects are off in Edit settings.");
      if (wordsIn(timeline, op.word, op.word).length === 0) return refuse("That word isn’t in this version.");
      drop((other) => other.op === "sfx_add" && other.word === op.word);
      break;
    case "media": {
      const range = parseRange(op.words) as { a: number; b: number };
      if (wordsIn(timeline, range.a, range.b).length === 0) return refuse("Those words aren’t in this version.");
      drop((other) => other.op === "media" && other.words === op.words);
      break;
    }
    case "brand":
      drop((other) => other.op === "brand");
      break;
  }

  const merged = add ? [...next, add] : next;
  if (merged.length > MAX_ITEMS) return refuse("You can add up to 20 changes. Apply these first.");
  // Rebuild lines from ops so a replaced item keeps its place and every line stays current.
  const kept = new Map(items.map((item) => [item.op, item]));
  return { items: merged.map((one) => kept.get(one) ?? itemOf(one, timeline)), error: null };
}

export const opsOf = (items: readonly TrayItem[]): DirectOp[] => items.map((item) => item.op);

// Cut, restore, zoom and captions re-render the whole film; the rest only a window.
export const isWholeFilm = (op: DirectOp) => op.op === "cut" || op.op === "restore" || op.op === "zoom" || op.op === "captions" || op.op === "brand";

export function timeHint(items: readonly TrayItem[]): string {
  if (items.length === 0) return "";
  return items.some((item) => isWholeFilm(item.op)) ? "about a minute" : "about 30 s";
}

// What the chip says: "Text at 0:08–0:12", "Words “Oswald Center” · 0:09", "0:08–0:12", "Logo".
export function targetLabel(target: Target, timeline: Pick<Timeline, "scenes" | "words">): string {
  const span = `${clock(target.t0)}–${clock(target.t1)}`;
  if (target.kind === "scene") {
    const scene = timeline.scenes.find((item) => item.id === target.scene || item.words === target.words);
    return scene ? `Text at ${span}` : span;
  }
  if (target.kind === "words") {
    const range = parseRange(target.words);
    const text = range ? wordsIn(timeline, range.a, range.b).map((word) => word.text).join(" ") : "";
    return text ? `Caption ${quote(text, 40)} · ${clock(target.t0)}` : span;
  }
  if (target.kind === "element") {
    const names = { card: "Card", captions: "Caption", speaker: "Speaker", logo: "Logo", topic: "Topic" } as const;
    const name = target.element ? names[target.element] : "Element";
    return target.element === "captions" ? `${name} at ${clock(target.t0)}` : name;
  }
  return span;
}

const cut = (text: string, max: number) => {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
};

// The history line: shown in the chat and the version list. At most 1000 characters.
export function summaryOf(items: readonly TrayItem[], ask: Ask | null, timeline: Pick<Timeline, "scenes" | "words"> | null): string {
  const text = ask?.text.trim() ?? "";
  const label = ask?.target && timeline ? targetLabel(ask.target, timeline) : "";
  const askLine = text ? (label ? `${label}: ${text}` : text) : "";
  const notes = items.map((item) => item.note);
  const quick = notes.length === 0 ? "" : `${notes.length} quick edit${notes.length === 1 ? "" : "s"}: ${notes.join("; ")}`;
  if (askLine && quick) return cut(`${askLine} + ${quick}`, MAX_HISTORY);
  if (askLine) return cut(askLine, MAX_HISTORY);
  return cut(quick ? `Quick edits: ${notes.join("; ")}` : "", MAX_HISTORY);
}

export type SpecResult = { spec: ChangeSpec; text: string; error: null } | { spec: null; text: ""; error: string };

// The change request for the tray plus an optional ask. `ask.text` is trimmed; an empty ask is dropped.
export function specOf(base: string, items: readonly TrayItem[], ask: Ask | null, timeline: Pick<Timeline, "scenes" | "words"> | null): SpecResult {
  const trimmed = ask && ask.text.trim() ? { text: ask.text.trim(), target: ask.target } : null;
  const spec: ChangeSpec = { v: 1, base, ops: opsOf(items), ask: trimmed };
  const error = specProblem(spec);
  return error ? { spec: null, text: "", error } : { spec, text: summaryOf(items, trimmed, timeline), error: null };
}

// ----- storage (localStorage, one key per version) -----

export type TrayStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const trayKey = (versionId: string) => `airveek-tray:${versionId}`;
const defaultStorage = (): TrayStorage | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

export function saveTray(versionId: string, plan: string, items: readonly TrayItem[], storage: TrayStorage | null = defaultStorage()): void {
  try {
    if (!storage) return;
    if (items.length === 0) storage.removeItem(trayKey(versionId));
    else storage.setItem(trayKey(versionId), JSON.stringify({ plan, ops: opsOf(items) }));
  } catch { /* storage full or blocked: the tray just won't survive a reload */ }
}

export function clearTray(versionId: string, storage: TrayStorage | null = defaultStorage()): void {
  try { storage?.removeItem(trayKey(versionId)); } catch { /* ignore */ }
}

// Restores the tray of a version. Anything stale (another plan) or no longer valid is dropped, never repaired.
export function loadTray(versionId: string, timeline: Timeline, storage: TrayStorage | null = defaultStorage()): TrayItem[] {
  try {
    const raw = storage?.getItem(trayKey(versionId));
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || data.plan !== timeline.plan || !Array.isArray(data.ops)) return [];
    let items: TrayItem[] = [];
    for (const op of data.ops.slice(0, MAX_ITEMS)) {
      if (opProblem(op) !== null) continue;
      const result = addOp(items, op as DirectOp, timeline);
      if (!result.error) items = result.items;
    }
    return items;
  } catch {
    return [];
  }
}
