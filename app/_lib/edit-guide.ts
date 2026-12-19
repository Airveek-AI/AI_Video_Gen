// The words, cards and time maths of the editing guide. Pure: no browser, no network.
// Every name here is what the viewer sees ("Text on screen", "Captions"), never an engine word ("scene", "op", "layout").
import type { Ask, DirectOp, Target, TrayItem } from "./edit-tray.ts";
import type { Note } from "./notes.ts";
import { clock, labelOf, parseRange, partName, wordsIn, type Scene, type Timeline } from "./timeline.ts";

// "notes" is the Notes list (the default); "home" and every step after it is the helper ("Pick from a list").
export type GuidePath =
  | "notes" | "home" | "captions" | "captions.fix" | "captions.highlight" | "captions.position"
  | "text" | `text.${string}`
  | "cut" | "cut.words" | "cut.graphic" | "cut.restore"
  | "music" | "zoom" | "ask" | "making" | "ready";

export type Lane = "captions" | "text" | "music";
export type CardId = "captions" | "text" | "cut" | "music" | "zoom" | "ask";
export type GuideCard = { id: CardId; title: string; line: string; lanes: Lane[]; off?: boolean };
export type Range = { t0: number; t1: number };
// What was sent at Apply: the changes, the typed ask, where each change sat in the old version, and which version it was.
// `notes` are the notes that were sent (each with the time it sat at); `ask` is the chat box's whole-video ask, if any.
export type Applied = { ops: DirectOp[]; ask: Ask | null; ranges: (Range | null)[]; from: string; lines: TrayLine[]; notes: Note[] };

export const LEAD_SECONDS = 1.5;

// ----- the cards of the first question -----

export function cardsFor(timeline: Pick<Timeline, "scenes" | "words" | "settings">): GuideCard[] {
  const words = timeline.words.length > 0;
  const text = timeline.scenes.length > 0;
  const cards: GuideCard[] = [];
  if (words) cards.push({ id: "captions", title: "Words I say", line: "Captions: fix a wrong word or highlight one", lanes: ["captions"] });
  if (text) cards.push({ id: "text", title: "Text on screen", line: "Titles, numbers and lists that pop up", lanes: ["text"] });
  if (words || text) {
    cards.push({ id: "cut", title: "Cut something out", line: "Remove a part where I talk, or a graphic", lanes: [...(words ? ["captions" as const] : []), ...(text ? ["text" as const] : [])] });
  }
  cards.push({ id: "music", title: "Music", line: "Calmer, more upbeat, louder or quieter", lanes: ["music"], off: timeline.settings?.music === false });
  if (words) cards.push({ id: "zoom", title: "Zoom in on a moment", line: "Make a word or moment stand out", lanes: ["captions"] });
  cards.push({ id: "ask", title: "Something else", line: "The whole look, or anything else: tell the AI", lanes: [] });
  return cards;
}

// ----- friendly names -----

const FIELD_NAMES: Record<string, string> = {
  title: "Title", kicker: "Top line", sub: "Small line", value: "Big number", label: "Line under it", text: "Text",
  by: "Who said it", line: "Line", button: "Button", cta: "Button text",
  "left.text": "Left side", "right.text": "Right side", "left.label": "Left label", "right.label": "Right label",
};

export function fieldName(field: string): string {
  const item = /^items\.(\d)\.(text|sub)$/.exec(field);
  if (item) {
    const n = Number(item[1]) + 1;
    return item[2] === "text" ? `Point ${n}` : `Point ${n}, small line`;
  }
  return FIELD_NAMES[field] ?? "Text";
}

export function layoutName(layout: string): "Half screen" | "Big card" | "Over my video" {
  return layout === "split" ? "Half screen" : layout === "takeover" ? "Big card" : "Over my video";
}

export const MOOD_CHOICES = [
  { id: "auto", title: "Chosen for you", line: "" },
  { id: "calm", title: "Calm", line: "soft and slow" },
  { id: "upbeat", title: "Upbeat", line: "bright and lively" },
  { id: "focus", title: "Focus", line: "steady, no distractions" },
  { id: "warm", title: "Warm", line: "friendly and gentle" },
] as const;
export const LEVEL_CHOICES = [{ id: "low", title: "Quieter" }, { id: "medium", title: "Normal" }, { id: "high", title: "Louder" }] as const;

// ----- a graphic, as the viewer reads it -----

const MAIN = ["value", "title", "text", "line"];
const SECOND = ["label", "sub", "kicker", "button", "cta", "by"];
const filled = (scene: Pick<Scene, "texts">, fields: string[]) => {
  for (const field of fields) {
    const found = scene.texts.find((item) => item.field === field && item.text.trim());
    if (found) return found.text.trim();
  }
  return "";
};

// The big text and the line under it. An animated graphic with no text is named by what it is ("Counter").
export function graphicText(scene: Pick<Scene, "texts" | "part" | "label" | "type">): { main: string; second: string } {
  const main = filled(scene, MAIN);
  const second = filled(scene, SECOND);
  if (main || second) return { main: main || second, second: main ? second : "" };
  if (scene.part) return { main: partName(scene.part), second: "" };
  return { main: labelOf({ label: scene.label, texts: scene.texts, part: scene.part }) || "Graphic", second: "" };
}

export const isAnimated = (scene: Pick<Scene, "part" | "texts" | "can">) => (scene.part !== null && !scene.can.includes("text")) || scene.texts.length === 0;
export const spanText = (t0: number, t1: number) => `${clock(t0)}–${clock(t1)}`;

// ----- where a change sits in time -----

const rangeOfWords = (timeline: Pick<Timeline, "words">, a: number, b: number): Range | null => {
  const found = wordsIn(timeline, a, b);
  const first = found[0];
  const last = found[found.length - 1];
  return first && last ? { t0: first.t0, t1: last.t1 } : null;
};

// The time a change is about in `timeline`; null for a change to the whole film (music, caption position).
export function editTime(op: DirectOp, timeline: Timeline): Range | null {
  switch (op.op) {
    case "text":
    case "layout":
    case "remove_scene": {
      const scene = timeline.scenes.find((item) => item.words === op.at);
      return scene ? { t0: scene.t0, t1: scene.t1 } : null;
    }
    case "fix":
    case "highlight":
    case "cut": {
      const range = parseRange(op.words);
      return range ? rangeOfWords(timeline, range.a, range.b) : null;
    }
    case "restore": {
      const range = parseRange(op.words);
      const found = range ? rangeOfWords(timeline, range.a, range.b) : null;
      if (found) return found;
      const cut = timeline.cuts.find((item) => item.words === op.words);
      return cut ? { t0: Math.max(0, cut.at - 0.5), t1: cut.at + 0.5 } : null;
    }
    case "zoom": return rangeOfWords(timeline, op.word, op.word);
    case "sfx": {
      const cue = timeline.sfx?.find((item) => item.id === op.at);
      return cue ? { t0: cue.t, t1: cue.t + cue.dur } : null;
    }
    case "sfx_add": return rangeOfWords(timeline, op.word, op.word);
    case "media": {
      const range = parseRange(op.words);
      return range ? rangeOfWords(timeline, range.a, range.b) : null;
    }
    case "music":
    case "captions":
    case "brand": return null;
  }
}

function merge(ranges: Range[], gap = 0.05): Range[] {
  const sorted = ranges.filter((range) => Number.isFinite(range.t0) && Number.isFinite(range.t1)).sort((x, y) => x.t0 - y.t0);
  const out: Range[] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.t0 <= last.t1 + gap) last.t1 = Math.max(last.t1, range.t1);
    else out.push({ t0: range.t0, t1: range.t1 });
  }
  return out;
}

export const mergeRanges = (ranges: readonly (Range | null)[], gap = 0.05): Range[] => merge(ranges.filter((range): range is Range => range !== null).map((range) => ({ ...range })), gap);

const sameTexts = (x: Scene, y: Scene) => x.texts.length === y.texts.length && x.texts.every((item, at) => item.field === y.texts[at]!.field && item.text === y.texts[at]!.text);

// What a typed ask changed, found by comparing the two versions.
function diffOf(before: Timeline, after: Timeline): { ranges: Range[]; whole: boolean } {
  const ranges: Range[] = [];
  for (const scene of after.scenes) {
    const old = before.scenes.find((item) => item.id === scene.id);
    if (!old || old.layout !== scene.layout || old.type !== scene.type || old.part !== scene.part || !sameTexts(old, scene)) ranges.push({ t0: scene.t0, t1: scene.t1 });
  }
  const oldWords = new Map(before.words.map((word) => [word.i, word]));
  for (const word of after.words) {
    const old = oldWords.get(word.i);
    if (!old || old.text !== word.text || Boolean(old.hl) !== Boolean(word.hl)) ranges.push({ t0: word.t0, t1: word.t1 });
  }
  for (const cut of after.cuts) if (!before.cuts.some((item) => item.words === cut.words)) ranges.push({ t0: Math.max(0, cut.at - 1), t1: cut.at + 1 });
  const zoomKey = (zoom: { word: number; type: string }) => `${zoom.word}:${zoom.type}`;
  const oldZooms = new Set(before.zooms.map(zoomKey));
  for (const zoom of after.zooms) {
    if (oldZooms.has(zoomKey(zoom))) continue;
    const found = rangeOfWords(after, zoom.word, zoom.word);
    if (found) ranges.push(found);
  }
  const whole = JSON.stringify(before.captions) !== JSON.stringify(after.captions) || JSON.stringify(before.sound) !== JSON.stringify(after.sound);
  return { ranges, whole };
}

// The parts of the NEW timeline that the applied changes touched. Ids and word numbers do not move between versions.
// "whole" when the change is to the whole film (music, caption position) or could not be placed; [] when nothing changed.
export function changedRanges(before: Timeline, after: Timeline, applied: Pick<Applied, "ops" | "ask">): Range[] | "whole" {
  const found: Range[] = [];
  let whole = false;
  const put = (range: Range | null) => { if (range) found.push(range); else whole = true; };

  for (const op of applied.ops) {
    switch (op.op) {
      case "text":
      case "layout": {
        const scene = after.scenes.find((item) => item.words === op.at);
        put(scene ? { t0: scene.t0, t1: scene.t1 } : null);
        break;
      }
      case "remove_scene": {
        const index = before.scenes.findIndex((item) => item.words === op.at);
        const old = before.scenes[index];
        const previous = index > 0 ? after.scenes.find((item) => item.id === before.scenes[index - 1]!.id) : undefined;
        const next = old ? after.scenes.find((item) => item.id === before.scenes[index + 1]?.id) : undefined;
        const at = previous ? previous.t1 : next ? next.t0 : old ? old.t0 : null;
        put(at === null ? null : { t0: at, t1: at + 0.5 });
        break;
      }
      case "fix":
      case "highlight": {
        const range = parseRange(op.words);
        put(range ? rangeOfWords(after, range.a, range.b) : null);
        break;
      }
      case "zoom":
        put(rangeOfWords(after, op.word, op.word));
        break;
      case "cut": {
        const fresh = after.cuts.filter((cut) => !before.cuts.some((item) => item.words === cut.words));
        if (fresh.length === 0) whole = true;
        for (const cut of fresh) found.push({ t0: Math.max(0, cut.at - 1), t1: cut.at + 1 });
        break;
      }
      case "restore": {
        const range = parseRange(op.words);
        const back = range ? wordsIn(after, range.a, range.b).filter((word) => !before.words.some((item) => item.i === word.i)) : [];
        const first = back[0];
        const last = back[back.length - 1];
        put(first && last ? { t0: first.t0, t1: last.t1 } : null);
        break;
      }
      case "sfx": {
        // A removed cue is gone from the new version: its old spot (from its id) is what to play.
        const t = Number(op.at.slice(1)) / 100;
        put(Number.isFinite(t) ? { t0: Math.max(0, t - 0.5), t1: t + 1 } : null);
        break;
      }
      case "sfx_add":
        put(rangeOfWords(after, op.word, op.word));
        break;
      case "media": {
        const range = parseRange(op.words);
        put(range ? rangeOfWords(after, range.a, range.b) : null);
        break;
      }
      case "music":
      case "captions":
      case "brand":
        whole = true;
        break;
    }
  }

  const ask = applied.ask;
  if (ask?.target) {
    const range = parseRange(ask.target.words);
    const scene = ask.target.scene ? after.scenes.find((item) => item.id === ask.target?.scene) : undefined;
    put(scene ? { t0: scene.t0, t1: scene.t1 } : range ? rangeOfWords(after, range.a, range.b) : null);
  } else if (ask) {
    const diff = diffOf(before, after);
    found.push(...diff.ranges);
    if (diff.whole) whole = true;
  }

  if (found.length > 0) return merge(found, 0.5);
  return whole ? "whole" : [];
}

// Where v2 starts playing: 1.5 s before the first change; 0 for a whole-film or unplaced change.
export function playFrom(ranges: readonly Range[] | "whole"): number {
  if (ranges === "whole" || ranges.length === 0) return 0;
  return Math.max(0, Math.min(...ranges.map((range) => range.t0)) - LEAD_SECONDS);
}

// ----- the list of changes -----

const quote = (text: string, max = 28) => {
  const chars = Array.from(text.trim().replace(/\s+/g, " "));
  return `“${chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("").trimEnd()}…`}”`;
};
const wordsText = (timeline: Timeline, range: string) => {
  const parsed = parseRange(range);
  return parsed ? wordsIn(timeline, parsed.a, parsed.b).map((word) => word.text).join(" ") : "";
};

export type TrayLine = { n: number; at: string; text: string };

// One row of "Your changes": its number, its time ("0:05" or "All") and what it does, in the viewer's words.
export function trayLine(item: Pick<TrayItem, "op">, timeline: Timeline, n: number): TrayLine {
  const op = item.op;
  const time = editTime(op, timeline);
  const at = time ? clock(time.t0) : "All";
  const scene = "at" in op ? timeline.scenes.find((one) => one.words === op.at) : undefined;
  switch (op.op) {
    case "text": {
      const old = scene?.texts.find((entry) => entry.field === op.field)?.text ?? "";
      const text = old.trim() && op.value ? `${quote(old)} → ${quote(op.value)}` : op.value ? `Add ${quote(op.value)}` : `Clear ${quote(old)}`;
      return { n, at, text: `Text on screen · ${text}` };
    }
    case "layout": return { n, at, text: `Text on screen · ${layoutName(op.value)}` };
    case "remove_scene": return { n, at, text: `Remove graphic · ${quote(scene ? graphicText(scene).main : "")}` };
    case "fix": return { n, at, text: `Caption · ${quote(wordsText(timeline, op.words))} → ${quote(op.text)}` };
    case "highlight": return { n, at, text: `${op.on ? "Highlight" : "Remove highlight"} · ${quote(wordsText(timeline, op.words))}` };
    case "zoom": {
      const word = quote(wordsText(timeline, String(op.word)));
      return { n, at, text: op.type ? `${op.type === "punch" ? "Quick" : "Slow"} zoom · ${word}` : `No zoom · ${word}` };
    }
    case "cut": return { n, at, text: `Cut · ${quote(wordsText(timeline, op.words), 40)}` };
    case "restore": return { n, at, text: `Bring back · ${quote(wordsText(timeline, op.words) || timeline.cuts.find((cut) => cut.words === op.words)?.text || "", 40)}` };
    case "music": {
      const parts = [op.mood === "auto" ? "chosen for you" : op.mood, op.level === "low" ? "quieter" : op.level === "high" ? "louder" : op.level === "medium" ? "normal volume" : null].filter(Boolean);
      return { n, at, text: `Music · ${parts.length ? parts.join(" and ") : "chosen for you"}` };
    }
    case "captions": return { n, at, text: `Captions · ${op.position === "low" ? "lower" : op.position === "middle" ? "middle" : "as the style sets it"}` };
    case "sfx": {
      const name = timeline.sfx?.find((cue) => cue.id === op.at)?.name ?? "sound";
      return { n, at, text: `Sound effect · ${op.do === "remove" ? "Remove" : op.do === "swap" ? "Swap" : "Quieter"} ${quote(name)}` };
    }
    case "sfx_add": return { n, at, text: `Sound effect · Add a ${op.kind} on ${quote(wordsText(timeline, String(op.word)))}` };
    case "media": return { n, at, text: `Picture · your own on ${quote(wordsText(timeline, op.words), 40)}` };
    case "brand": return { n, at, text: "Brand kit · your colours and fonts" };
  }
}

// ----- where the guide goes -----

// The step one tap back from `path`. Home stays home.
export function parentOf(path: GuidePath): GuidePath {
  if (path === "home" || path === "notes") return path;
  if (path.startsWith("text.")) return "text";
  if (path.startsWith("captions.")) return "captions";
  if (path.startsWith("cut.")) return "cut";
  return "home";
}

// The step that holds a change, so a tap on its pin or row opens it pre-filled.
export function pathOfOp(op: DirectOp, timeline: Timeline): GuidePath {
  switch (op.op) {
    case "text":
    case "layout": {
      const scene = timeline.scenes.find((item) => item.words === op.at);
      return scene ? `text.${scene.id}` : "text";
    }
    case "remove_scene": return "cut.graphic";
    case "fix": return "captions.fix";
    case "highlight": return "captions.highlight";
    case "captions": return "captions.position";
    case "zoom": return "zoom";
    case "cut": return "cut.words";
    case "restore": return "cut.restore";
    case "music": return "music";
    case "sfx":
    case "sfx_add":
    case "media":
    case "brand": return "notes";
  }
}

// The step a tap on a timeline block opens, as a target; kept here so the timeline and the guide agree.
export const pathOfScene = (scene: Pick<Scene, "id">): GuidePath => `text.${scene.id}`;

export function targetSpan(target: Pick<Target, "t0" | "t1">): string {
  return spanText(target.t0, target.t1);
}
