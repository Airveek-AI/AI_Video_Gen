// Live preview: the quick edits of the notes, applied to a copy of the version's "live state" so the player can show them
// at once. Pure: no browser, no network. The engine's own build step stays the truth; this file only mirrors, field by
// field, what that step writes for the same edit (golden tests compare the two on a fixture).
// An edit that cannot be shown exactly is left out (`live[i]` is false); the server makes it when the notes are applied.
import type { DirectOp } from "./edit-tray.ts";
import { parseRange } from "./timeline.ts";

type Row = Record<string, unknown>;
export type ShortWord = { i: number; to?: number; text: string; start: number; end: number; hl?: boolean };
export type ShortGroup = { words: ShortWord[]; start: number; end: number };
export type ShortZoom = { t: number; e: number; type: "punch" | "push"; base: number; peak: number; back: boolean };
export type ShortScene = { type: string; layout: string; t0: number; t1: number; content: Row; [key: string]: unknown };
// The composition's own data (window.SHORT). Only the fields an edit touches are named.
export type Short = {
  duration: number;
  scenes: ShortScene[];
  groups: ShortGroup[];
  // `punch`, `push`, `zoomGap` and `wanted` are written beside the zooms by the live pack: the style's strength of each kind of zoom,
  // its least seconds between zooms, and every zoom the plan asked for (the build drops the ones that sit too close).
  camera: { segs: { start: number; end: number; base: number }[]; zooms: ShortZoom[]; punch?: number; push?: number; zoomGap?: number; wanted?: { t: number; type: "punch" | "push" }[] };
  logo?: unknown;
  emphasis?: string[];
  [key: string]: unknown;
};
// One placed sound effect as the final mix plays it (plans/live-pack-contract.md section 5): `t` the moment, `start` where its file
// starts on the film, `mediaStart` the seconds skipped at the file's start, `rate` the playback rate (pitch follows it), `gain` the
// linear volume (it can be above 1), `dur` the seconds it plays on the film (null when the engine could not read the file's length).
export type LiveCue = { id: string; name?: string; t: number; start: number; mediaStart: number; rate: number; gain: number; lib: string; dur: number | null; fadeIn: number; kit?: boolean };
// The music bed as the mix plays it: its level under the voice, the fades, the ducked windows (where the voice speaks) and `duckDb`.
export type LiveMusic = { id?: string; lib: string; level: number; fadeIn: number; fadeOut: number; fadeOutAt: number; duckDb: number; duck: [number, number][]; loop: boolean };
// `short` is null for a custom or free version: it plays, it has no quick edits.
export type LiveState = { short: Short | null; cues: LiveCue[]; music: LiveMusic | null };
// What the live code needs from the version's timeline: the words of each graphic, in the order of `short.scenes`.
export type LiveScenes = readonly { words: string; n: number }[];
export type LiveResult = { state: LiveState; live: boolean[]; approx: boolean };

// What the music level words mean to the engine (engine/lib/change-spec.mjs LEVELS), not the tray's labels.
const MUSIC_LEVELS = { low: 0.07, medium: 0.12, high: 0.18 };
// The build keeps a zoom only for a style that zooms: a strength of 1 is none.
const ZOOMS_AT = 1.005;
const ZOOM_SPAN = { punch: 2.2, push: 3.5 };
const MIN_ZOOM = 0.6;
const CLOSING = /[.,!?;:]+$/;
const FIELD_PATH = /^(?:title|kicker|sub|value|label|text|by|line|button|(?:items\.[0-3]\.(?:text|sub))|(?:(?:left|right)\.(?:text|label)))$/;
const QUIETER = 0.5;
const HIGHLIGHT_SPAN = 3;

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const clone = <T,>(value: T): T => structuredClone(value);
const lastOf = (word: ShortWord) => word.to ?? word.i;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
export const cueId = (t: number) => `x${Math.round(t * 100)}`;

function wordAtIndex(short: Short, index: number): ShortWord | null {
  for (const group of short.groups) for (const word of group.words) if (index >= word.i && index <= lastOf(word)) return word;
  return null;
}

// The scene order the edits work on: the words of each scene of `short.scenes`, kept in step as scenes go.
function orderOf(short: Short, scenes: LiveScenes): string[] | null {
  const list = [...scenes].sort((a, b) => a.n - b.n);
  if (list.length !== short.scenes.length) return null;
  return list.map((scene) => scene.words);
}

// "items.1.text" -> ["items", "1", "text"]; the content of a graphic is nested the same way.
function setField(content: Row, field: string, value: string): boolean {
  if (!FIELD_PATH.test(field)) return false;
  const path = field.split(".");
  let at: unknown = content;
  for (let k = 0; k < path.length - 1; k += 1) {
    if (Array.isArray(at)) at = at[Number(path[k])];
    else if (isRow(at)) at = at[path[k]!];
    else return false;
    if (at === undefined || at === null) return false;
  }
  const last = path[path.length - 1]!;
  if (Array.isArray(at)) {
    const slot = Number(last);
    if (!Number.isInteger(slot) || slot >= at.length) return false;
    at[slot] = value;
    return true;
  }
  if (!isRow(at) || !(last in at)) return false;
  at[last] = value;
  return true;
}

function emphasisOf(short: Short): string[] {
  if (Array.isArray(short.emphasis)) return [...short.emphasis];
  // Without the list, the runs of highlighted words stand for it.
  const out: string[] = [];
  let run: [number, number] | null = null;
  for (const word of short.groups.flatMap((group) => group.words)) {
    if (word.hl) {
      if (run && word.i <= run[1] + 1) run[1] = lastOf(word);
      else {
        if (run) out.push(run[0] === run[1] ? String(run[0]) : `${run[0]}-${run[1]}`);
        run = [word.i, lastOf(word)];
      }
    } else if (run) {
      out.push(run[0] === run[1] ? String(run[0]) : `${run[0]}-${run[1]}`);
      run = null;
    }
  }
  if (run) out.push(run[0] === run[1] ? String(run[0]) : `${run[0]}-${run[1]}`);
  return out;
}

function paintHighlights(short: Short, list: string[]): void {
  const lit = new Set<number>();
  for (const entry of list) {
    const range = parseRange(entry);
    if (range) for (let i = range.a; i <= Math.min(range.b, range.a + HIGHLIGHT_SPAN - 1); i += 1) lit.add(i);
  }
  for (const group of short.groups) {
    for (const word of group.words) {
      let hl = false;
      for (let k = word.i; k <= lastOf(word); k += 1) if (lit.has(k)) hl = true;
      word.hl = hl;
    }
  }
  if (Array.isArray(short.emphasis)) short.emphasis = list;
}

const overlaps = (a: { a: number; b: number }, b: { a: number; b: number }) => a.a <= b.b && b.a <= a.b;

// The zooms the build step would make from `wanted` (a time and a kind each): its spacing rule, its segments, its ends.
function rebuildZooms(short: Short, wanted: { t: number; type: "punch" | "push" }[]): ShortZoom[] | null {
  // Without the plan's numbers the build cannot be repeated exactly: the server makes the zoom.
  if (short.camera.zoomGap === undefined || short.camera.punch === undefined || short.camera.push === undefined) return null;
  const factors = { punch: short.camera.punch, push: short.camera.push };
  const gap = Math.max(1.5, short.camera.zoomGap);
  const limit = Math.floor(short.duration / gap) + 1;
  // The build keeps a zoom only when it is `gap` seconds after the last one it kept, and stops at `limit`.
  const sorted: { t: number; type: "punch" | "push" }[] = [];
  for (const zoom of [...wanted].sort((a, b) => a.t - b.t)) {
    if (sorted.length < limit && (sorted.length === 0 || zoom.t - sorted[sorted.length - 1]!.t >= gap)) sorted.push(zoom);
  }
  // Without the plan's list, a zoom that gets dropped here might be one the plan has hidden: leave that to the server.
  if (!short.camera.wanted && sorted.length !== wanted.length) return null;
  const out: ShortZoom[] = [];
  for (let k = 0; k < sorted.length; k += 1) {
    const zoom = sorted[k]!;
    const seg = short.camera.segs.find((item) => zoom.t >= item.start && zoom.t < item.end);
    if (!seg) return null;
    const next = sorted[k + 1]?.t ?? Infinity;
    const e = Math.min(seg.end, next, zoom.t + ZOOM_SPAN[zoom.type], short.duration);
    if (e - zoom.t < MIN_ZOOM) return null;
    out.push({ t: round3(zoom.t), e: round3(e), type: zoom.type, base: seg.base, peak: round3(seg.base * factors[zoom.type]), back: e < seg.end - 0.01 && e < next - 0.01 });
  }
  return out;
}

type Work = { short: Short; cues: LiveCue[]; music: LiveMusic | null; order: string[]; approx: boolean };

function editText(work: Work, op: Extract<DirectOp, { op: "text" }>): boolean {
  const at = work.order.indexOf(op.at);
  const scene = work.short.scenes[at];
  if (at < 0 || !scene || scene.type === "part" || op.value.trim() === "") return false;
  return setField(scene.content, op.field, op.value);
}

function editFix(work: Work, op: Extract<DirectOp, { op: "fix" }>): boolean {
  const range = parseRange(op.words);
  if (!range) return false;
  // Several words become one caption word, and the captions are grouped again: only the server does that.
  const word = wordAtIndex(work.short, range.a);
  if (!word || word.i !== range.a || lastOf(word) !== range.b) return false;
  let text = op.text.trim();
  const closing = word.text.match(CLOSING);
  if (closing && !CLOSING.test(text)) text += closing[0];
  if (text === "") return false;
  word.text = text;
  return true;
}

function editHighlight(work: Work, op: Extract<DirectOp, { op: "highlight" }>): boolean {
  const range = parseRange(op.words);
  if (!range || !wordAtIndex(work.short, range.a) || !wordAtIndex(work.short, range.b)) return false;
  let list = emphasisOf(work.short).filter((entry) => {
    const found = parseRange(entry);
    return !found || !overlaps(found, range);
  });
  if (op.on) list = [...list, op.words];
  list.sort((a, b) => (parseRange(a)?.a ?? 0) - (parseRange(b)?.a ?? 0));
  paintHighlights(work.short, list);
  return true;
}

function editZoom(work: Work, op: Extract<DirectOp, { op: "zoom" }>): boolean {
  const word = wordAtIndex(work.short, op.word);
  if (!word) return false;
  // A style with no zoom of this kind makes none: the final file shows nothing there either, so the server decides.
  if (op.type !== null && (work.short.camera[op.type] ?? 0) <= ZOOMS_AT) return false;
  const t = round3(word.start);
  const was = work.short.camera.wanted ?? work.short.camera.zooms.map((zoom) => ({ t: zoom.t, type: zoom.type }));
  const kept = was.filter((zoom) => Math.abs(zoom.t - t) >= 0.002);
  const wanted = op.type === null ? kept : [...kept, { t, type: op.type }];
  const zooms = rebuildZooms(work.short, wanted);
  if (!zooms) return false;
  work.short.camera.zooms = zooms;
  if (work.short.camera.wanted) work.short.camera.wanted = wanted.sort((a, b) => a.t - b.t);
  // A zoom also moves the face inside each graphic's window a little; the final file has that, the preview does not.
  work.approx = true;
  return true;
}

// The build step drops a removed graphic's sounds: the ones from just before it appears until it goes.
const LEAD = 0.1;
function editRemove(work: Work, op: Extract<DirectOp, { op: "remove_scene" }>): boolean {
  const at = work.order.indexOf(op.at);
  const scene = work.short.scenes[at];
  if (at < 0 || !scene || scene.type === "end") return false;
  // The logo's place depends on the first full-screen graphic: leave that to the server.
  if (work.short.logo && scene.layout === "full" && !work.short.scenes.slice(0, at).some((item) => item.layout === "full")) return false;
  work.short.scenes.splice(at, 1);
  work.order.splice(at, 1);
  work.cues = work.cues.filter((cue) => !(cue.t >= scene.t0 - LEAD && cue.t < scene.t1));
  return true;
}

function editSfx(work: Work, op: Extract<DirectOp, { op: "sfx" }>): boolean {
  const index = work.cues.findIndex((cue) => cue.id === op.at);
  if (index < 0) return false;
  if (op.do === "remove") work.cues.splice(index, 1);
  else if (op.do === "quieter") work.cues[index] = { ...work.cues[index]!, gain: Math.round(work.cues[index]!.gain * QUIETER * 1000) / 1000 };
  else return false; // a swap needs the sound library
  return true;
}

function editMusic(work: Work, op: Extract<DirectOp, { op: "music" }>): boolean {
  if (!work.music || op.mood !== null || op.level === null) return false;
  work.music = { ...work.music, level: MUSIC_LEVELS[op.level] };
  return true;
}

// Applies the quick edits one by one to a copy. An edit that cannot be shown live changes nothing and reads false.
export function applyLiveOps(base: LiveState, ops: readonly DirectOp[], scenes: LiveScenes): LiveResult {
  if (!base.short) return { state: base, live: ops.map(() => false), approx: false };
  const order = orderOf(base.short, scenes);
  const work: Work = { short: clone(base.short), cues: clone(base.cues), music: base.music ? clone(base.music) : null, order: order ?? [], approx: false };
  const live = ops.map((op) => {
    if (!order && (op.op === "text" || op.op === "remove_scene")) return false;
    const trial: Work = { short: clone(work.short), cues: clone(work.cues), music: work.music ? clone(work.music) : null, order: [...work.order], approx: work.approx };
    let done = false;
    switch (op.op) {
      case "text": done = editText(trial, op); break;
      case "remove_scene": done = editRemove(trial, op); break;
      case "fix": done = editFix(trial, op); break;
      case "highlight": done = editHighlight(trial, op); break;
      case "zoom": done = editZoom(trial, op); break;
      case "sfx": done = editSfx(trial, op); break;
      case "music": done = editMusic(trial, op); break;
      default: done = false;
    }
    if (done) { work.short = trial.short; work.cues = trial.cues; work.music = trial.music; work.order = trial.order; work.approx = trial.approx; }
    return done;
  });
  return { state: { short: work.short, cues: work.cues, music: work.music }, live, approx: work.approx };
}
