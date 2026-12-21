// The editable picture of one finished version (airveek_videos.timeline, schema v1). Pure: no browser or network.
// The engine builds it; this file only checks it and answers "what is at time t" questions.
import { parseTimelineLive, type TimelineLive } from "./live-ref.ts";

export type Box = { x: number; y: number; w: number; h: number };
export type SceneAbility = "text" | "layout" | "remove" | "ask";
export type SceneText = { field: string; text: string; min: number; max: number };
export type Scene = {
  id: string; words: string; n: number; type: string; shown: string; part: string | null;
  t0: number; t1: number; layout: string; label: string; texts: SceneText[]; can: SceneAbility[];
  box: Box | null; speaker: Box | null; cap: { y: number } | null;
};
export type Word = { i: number; to?: number; text: string; t0: number; t1: number; hl?: boolean; fixed?: boolean };
export type Cut = { id: string; words: string; text: string; at: number; reason: string };
export type Zoom = { word: number; type: "punch" | "push"; t: number };
export type Mood = "calm" | "upbeat" | "focus" | "warm";
export type SfxKind = "pop" | "whoosh" | "click" | "ding" | "rise" | "hit" | "other";
// One placed sound effect. `id` is "x" + centiseconds of `t`, so a note can name it ("x523").
export type SfxCue = { id: string; name: string; t: number; dur: number; kind: SfxKind };
export type Timeline = {
  v: 1;
  plan: string;
  duration: number;
  mode: "designed" | "captions" | "free";
  editable: boolean;
  style: { family: string; template: { slug: string; version: number } | null } | null;
  settings: Record<string, boolean> | null;
  scenes: Scene[];
  words: Word[];
  phrases: [number, number][];
  cuts: Cut[];
  zooms: Zoom[];
  captions: { on: boolean; skin: string; position: string; boxes: { t0: number; t1: number; y: number; h: number }[] } | null;
  sound: { music: string; level: number; auto: boolean; sfx: boolean; moods: string[] } | null;
  brand: { name: string; primary: string; accent: string; logo: boolean } | null;
  topic: { text: string; tag: string; box: Box } | null;
  logo: { box: Box } | null;
  strip: { tiles: number; every: number; w: number; h: number } | null;
  // The light preview copy and the one-tile-per-scene picture, when the engine made them. Missing on older versions.
  proxy: { w: number; h: number; bytes: number } | null;
  frames: { w: number; h: number; at: number[] } | null;
  // The placed sound effects. Null on versions made before the engine listed them (the lane is then hidden).
  sfx: SfxCue[] | null;
  // The thin picture of the sound: 0..100 peaks, worked out once on the server. Null on versions made before it.
  wave: number[] | null;
  // The version's live pack (the film drawn in the browser), when the engine published one; it can be there while the version is still being made.
  live: TimelineLive | null;
};

export const TIMELINE_VERSION = 1;
export const MAX_LABEL = 60;
const MAX_SECONDS = 36000;
const PLAN = /^[0-9a-f]{16}$/;
const RANGE = /^(\d{1,5})(?:-(\d{1,5}))?$/;

type Row = Record<string, unknown>;
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_SECONDS * 100;
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_SECONDS;
const isIndex = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 99999;
const isStr = (value: unknown): value is string => typeof value === "string";

// "5" or "5-9" -> {a, b}; anything else null.
export function parseRange(text: unknown): { a: number; b: number } | null {
  if (typeof text !== "string") return null;
  const match = RANGE.exec(text);
  if (!match) return null;
  const a = Number(match[1]);
  const b = match[2] === undefined ? a : Number(match[2]);
  return a <= b ? { a, b } : null;
}

function parseBox(value: unknown): Box | null {
  if (!isRecord(value) || !isNum(value.x) || !isNum(value.y) || !isNum(value.w) || !isNum(value.h)) return null;
  return { x: value.x, y: value.y, w: value.w, h: value.h };
}

function parseScene(value: unknown): Scene | null {
  if (!isRecord(value) || !isStr(value.id) || !parseRange(value.words) || !isIndex(value.n) || !isStr(value.type) || !isStr(value.shown)
    || !(value.part === null || isStr(value.part)) || !isTime(value.t0) || !isTime(value.t1) || value.t0 > value.t1
    || !isStr(value.layout) || !isStr(value.label) || !Array.isArray(value.texts) || !Array.isArray(value.can)) return null;
  const texts: SceneText[] = [];
  for (const item of value.texts) {
    if (!isRecord(item) || !isStr(item.field) || !isStr(item.text) || !isIndex(item.min) || !isIndex(item.max) || item.min > item.max) return null;
    texts.push({ field: item.field, text: item.text, min: item.min, max: item.max });
  }
  const can = value.can.filter((item): item is SceneAbility => item === "text" || item === "layout" || item === "remove" || item === "ask");
  if (can.length !== value.can.length) return null;
  return {
    id: value.id, words: value.words as string, n: value.n, type: value.type, shown: value.shown, part: value.part as string | null,
    t0: value.t0, t1: value.t1, layout: value.layout, label: value.label, texts, can,
    box: parseBox(value.box), speaker: parseBox(value.speaker),
    cap: isRecord(value.cap) && isNum(value.cap.y) ? { y: value.cap.y } : null,
  };
}

function parseWord(value: unknown): Word | null {
  if (!isRecord(value) || !isIndex(value.i) || !isStr(value.text) || !isTime(value.t0) || !isTime(value.t1) || value.t0 > value.t1) return null;
  if (value.to !== undefined && (!isIndex(value.to) || value.to < value.i)) return null;
  return {
    i: value.i, text: value.text, t0: value.t0, t1: value.t1,
    ...(value.to !== undefined ? { to: value.to as number } : {}),
    ...(value.hl === true ? { hl: true } : {}),
    ...(value.fixed === true ? { fixed: true } : {}),
  };
}

function parseCut(value: unknown): Cut | null {
  if (!isRecord(value) || !isStr(value.id) || !parseRange(value.words) || !isStr(value.text) || !isTime(value.at) || !isStr(value.reason)) return null;
  return { id: value.id, words: value.words as string, text: value.text, at: value.at, reason: value.reason };
}

function parseZoom(value: unknown): Zoom | null {
  if (!isRecord(value) || !isIndex(value.word) || (value.type !== "punch" && value.type !== "push") || !isTime(value.t)) return null;
  return { word: value.word, type: value.type, t: value.t };
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const out: T[] = [];
  for (const item of value) {
    const parsed = parse(item);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

// Looser sections: a malformed one is dropped to null; it never blocks editing.
function parseSettings(value: unknown): Record<string, boolean> | null {
  if (!isRecord(value)) return null;
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
}

function parseCaptions(value: unknown): Timeline["captions"] {
  if (!isRecord(value) || typeof value.on !== "boolean" || !isStr(value.skin) || !isStr(value.position) || !Array.isArray(value.boxes)) return null;
  const boxes = value.boxes.filter((box): box is { t0: number; t1: number; y: number; h: number } =>
    isRecord(box) && isTime(box.t0) && isTime(box.t1) && isNum(box.y) && isNum(box.h));
  return { on: value.on, skin: value.skin, position: value.position, boxes };
}

function parseSound(value: unknown): Timeline["sound"] {
  if (!isRecord(value) || !isStr(value.music) || typeof value.level !== "number" || !Number.isFinite(value.level)
    || typeof value.auto !== "boolean" || typeof value.sfx !== "boolean" || !Array.isArray(value.moods)) return null;
  return { music: value.music, level: value.level, auto: value.auto, sfx: value.sfx, moods: value.moods.filter(isStr) };
}

function parseBrand(value: unknown): Timeline["brand"] {
  if (!isRecord(value) || !isStr(value.name) || !isStr(value.primary) || !isStr(value.accent) || typeof value.logo !== "boolean") return null;
  return { name: value.name, primary: value.primary, accent: value.accent, logo: value.logo };
}

function parseTopic(value: unknown): Timeline["topic"] {
  const box = isRecord(value) ? parseBox(value.box) : null;
  if (!isRecord(value) || !isStr(value.text) || !box) return null;
  return { text: value.text, tag: isStr(value.tag) ? value.tag : "", box };
}

function parseStrip(value: unknown): Timeline["strip"] {
  if (!isRecord(value) || !isIndex(value.tiles) || value.tiles < 1 || !isNum(value.every) || value.every <= 0 || !isIndex(value.w) || !isIndex(value.h)) return null;
  return { tiles: value.tiles, every: value.every, w: value.w, h: value.h };
}

function parseProxy(value: unknown): Timeline["proxy"] {
  if (!isRecord(value) || !isIndex(value.w) || !isIndex(value.h) || value.w < 1 || value.h < 1 || !isNum(value.bytes)) return null;
  return { w: value.w, h: value.h, bytes: value.bytes };
}

// `at` holds one time per scene; any other length would point tiles at the wrong graphics, so it is dropped.
function parseFrames(value: unknown, scenes: number): Timeline["frames"] {
  if (!isRecord(value) || !isIndex(value.w) || !isIndex(value.h) || value.w < 1 || value.h < 1 || !Array.isArray(value.at)) return null;
  if (value.at.length !== scenes || scenes === 0 || !value.at.every(isTime)) return null;
  return { w: value.w, h: value.h, at: value.at as number[] };
}

const SFX_KINDS = ["pop", "whoosh", "click", "ding", "rise", "hit", "other"];
export const MAX_SFX = 80;

// A missing key, a bad item or too many items give null: the lane is hidden, editing goes on.
function parseSfx(value: unknown, duration: number): Timeline["sfx"] {
  if (!Array.isArray(value) || value.length > MAX_SFX) return null;
  const out: SfxCue[] = [];
  for (const item of value) {
    if (!isRecord(item) || !isStr(item.id) || !/^x\d{1,7}$/.test(item.id) || !isStr(item.name) || item.name.length > 20 || !isTime(item.t) || item.t > duration
      || typeof item.dur !== "number" || !(item.dur >= 0.05 && item.dur <= 5) || !isStr(item.kind) || !SFX_KINDS.includes(item.kind)) return null;
    out.push({ id: item.id, name: item.name, t: item.t, dur: item.dur, kind: item.kind as SfxKind });
  }
  return out;
}

export const MAX_WAVE = 600;

// Peaks are only a drawing: anything but a short list of 0..100 numbers is dropped to null.
function parseWave(value: unknown): Timeline["wave"] {
  if (!Array.isArray(value) || value.length < 8 || value.length > MAX_WAVE) return null;
  return value.every((peak) => typeof peak === "number" && peak >= 0 && peak <= 100) ? (value as number[]) : null;
}

// The schema version of a raw value, or null when it is not a timeline object. Lets the caller tell "newer schema" from "broken".
export function timelineVersionOf(value: unknown): number | null {
  return isRecord(value) && typeof value.v === "number" ? value.v : null;
}

// Returns the timeline, or null when it is not a valid v1 timeline. Refuses any other schema version.
export function parseTimeline(value: unknown): Timeline | null {
  if (!isRecord(value) || value.v !== TIMELINE_VERSION || !isStr(value.plan) || !isTime(value.duration)) return null;
  const mode = value.mode;
  if (mode !== "designed" && mode !== "captions" && mode !== "free") return null;
  if (mode !== "free" && !PLAN.test(value.plan)) return null;
  if (value.plan !== "" && !PLAN.test(value.plan)) return null;
  if (typeof value.editable !== "boolean") return null;
  const scenes = parseList(value.scenes, parseScene);
  const words = parseList(value.words, parseWord);
  const cuts = parseList(value.cuts, parseCut);
  const zooms = parseList(value.zooms, parseZoom);
  const phrases = parseList(value.phrases, (item): [number, number] | null =>
    Array.isArray(item) && item.length === 2 && isIndex(item[0]) && isIndex(item[1]) && item[0] <= item[1] ? [item[0], item[1]] : null);
  if (!scenes || !words || !cuts || !zooms || !phrases) return null;
  const style = isRecord(value.style) && isStr(value.style.family)
    ? {
      family: value.style.family,
      template: isRecord(value.style.template) && isStr(value.style.template.slug) && isIndex(value.style.template.version)
        ? { slug: value.style.template.slug, version: value.style.template.version } : null,
    }
    : null;
  return {
    v: 1, plan: value.plan, duration: value.duration, mode, editable: value.editable,
    style, settings: parseSettings(value.settings), scenes, words, phrases, cuts, zooms,
    captions: parseCaptions(value.captions), sound: parseSound(value.sound), brand: parseBrand(value.brand),
    topic: parseTopic(value.topic),
    logo: isRecord(value.logo) && parseBox(value.logo.box) ? { box: parseBox(value.logo.box) as Box } : null,
    strip: parseStrip(value.strip),
    proxy: parseProxy(value.proxy),
    frames: parseFrames(value.frames, scenes.length),
    sfx: parseSfx(value.sfx, value.duration),
    wave: parseWave(value.wave),
    live: parseTimelineLive(value.live),
  };
}

function at<T extends { t0: number; t1: number }>(items: readonly T[], t: number): T | null {
  if (!Number.isFinite(t)) return null;
  for (const item of items) if (t >= item.t0 && t < item.t1) return item;
  const last = items[items.length - 1];
  return last && t === last.t1 ? last : null;
}

// The scene playing at time t (start inclusive, end exclusive; the very end belongs to the last one). Null in a gap.
export function sceneAt(timeline: Pick<Timeline, "scenes">, t: number): Scene | null {
  return at(timeline.scenes, t);
}

// The caption word spoken at time t, same edge rule as sceneAt. Null between words.
export function wordAt(timeline: Pick<Timeline, "words">, t: number): Word | null {
  return at(timeline.words, t);
}

// The kept words that overlap the transcript range a..b (a merged word covers i..to).
export function wordsIn(timeline: Pick<Timeline, "words">, a: number, b: number): Word[] {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return timeline.words.filter((word) => word.i <= high && (word.to ?? word.i) >= low);
}

// A drag on the timeline in Select mode, from `from` to `to` seconds: the transcript range of the words it covers, to ask about,
// and where the playhead stays, which is where the pointer was let go (it followed the pointer all the way, so it never jumps back
// to the first word). Null for a drag under 0.3 s (a click: only a seek) or one over no words.
export const DRAG_SELECT_MIN_S = 0.3;
export function dragSelection(timeline: Pick<Timeline, "words">, from: number, to: number): { a: number; b: number; at: number } | null {
  const t0 = Math.min(from, to);
  const t1 = Math.max(from, to);
  if (t1 - t0 < DRAG_SELECT_MIN_S) return null;
  const words = timeline.words.filter((word) => word.t1 > t0 && word.t0 < t1);
  const first = words[0];
  const last = words[words.length - 1];
  if (!first || !last) return null;
  return { a: first.i, b: last.to ?? last.i, at: to };
}

const clip = (text: string, max: number) => {
  const chars = Array.from(text.trim().replace(/\s+/g, " "));
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
};

const PART_NAMES: Record<string, string> = {
  "k-button": "Button", "k-calendar": "Calendar", "k-card": "Card", "k-chart": "Chart", "k-chat": "Chat", "k-checklist": "Checklist",
  "k-counter": "Counter", "k-cursor": "Cursor", "k-document": "Document", "k-notification": "Notification", "k-phone": "Phone",
  "k-ring": "Progress ring", "k-route": "Map route", "k-search": "Search", "k-tag": "Tag", "k-window": "Window",
};

// A plain name for an internal part id: "k-counter" -> "Counter", "k-photo-grid" -> "Photo Grid". Other ids pass through.
export function partName(part: string): string {
  const id = part.trim();
  if (PART_NAMES[id]) return PART_NAMES[id];
  if (!/^k-[a-z0-9-]+$/i.test(id)) return id;
  return id.slice(2).split("-").filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
}

// A short name for a scene, at most 60 characters. Never shows an internal id such as k-counter.
export function labelOf(scene: Pick<Scene, "label" | "texts" | "part">): string {
  const filled = (field: string) => scene.texts.find((item) => item.field === field && item.text.trim())?.text ?? "";
  const main = filled("value") || filled("title") || filled("text");
  const shown = new Set(scene.texts.map((item) => item.text.trim()));
  const named = (raw: string) => raw.split("·").map((piece) => piece.trim()).filter(Boolean)
    .map((piece) => piece.replace(/\bk-[a-z0-9-]+\b/gi, (id) => partName(id)))
    // A bare 0 that is not a value the scene shows is the engine's placeholder.
    .filter((piece) => !(piece === "0" && !shown.has("0"))).join(" · ");
  const engine = scene.label.trim();
  if (scene.part && (!engine || /\bk-[a-z0-9-]+\b/i.test(engine) || engine === scene.part)) {
    const own = main || [filled("label"), filled("sub")].filter(Boolean).join(" · ");
    return clip([partName(scene.part), own].filter(Boolean).join(" · "), MAX_LABEL);
  }
  if (engine) return clip(named(engine) || engine, MAX_LABEL);
  const parts = main ? [main] : [filled("label"), filled("sub")].filter(Boolean);
  return clip(parts.join(" · "), MAX_LABEL);
}

// m:ss, rounded like the rest of the app.
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
