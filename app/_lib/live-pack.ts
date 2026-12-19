// The live pack of one version (plans/live-pack-contract.md): `live.json` holds the composed page, its data (`short`), the sound
// cues and the music bed; the footage proxy, the poster and any pictures are separate private files with signed links; the player,
// fonts and sounds are the shared public library. The page's paths are turned into links by `resolveLive` of the library's
// airveek-live.mjs, which runs in the sandbox page. Pure: no browser or network.
import type { LiveCue, LiveMusic, LiveState, Short } from "./live-edit.ts";
import { LIVE_VERSION, type LiveMode } from "./live-ref.ts";
import { safeLink } from "./live-protocol.ts";

export const PACK_VERSION = LIVE_VERSION;
const MAX_JSON_BYTES = 1_100_000;
const MAX_DOC_BYTES = 520_000;
const MAX_DOCS = 12;
const MAX_CUES = 120;
const MAX_DUCK = 600;

// How a path of the composition (as the page names it) is found.
export type PackFile = { lib: string } | { doc: true } | { foot: true } | { pack: string };
export type LivePack = {
  v: number;
  id: string;
  mode: LiveMode;
  duration: number;
  // The library versions the pack must be played with: the code (player, runtime, fonts), the sounds, and the HyperFrames version.
  lib: { code: string; sounds: string; hyperframes: string };
  // The hash of the runtime the version was made with.
  runtime: string;
  // The composed page, its files named by path (see `files`).
  html: string;
  // The composition's own data. Null for a custom or free version: they play, they have no quick edits.
  short: Short | null;
  // Inline text files of the page (sub-compositions), by path.
  docs: Record<string, string>;
  files: Record<string, PackFile>;
  cues: LiveCue[];
  music: LiveMusic | null;
};
// The signed links of a pack (1 hour): each name of `timeline.live.keys` -> its link. This is the `urls` argument of resolveLive.
export type LiveLinks = { id: string; urls: Record<string, string> };

type Row = Record<string, unknown>;
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const text = (value: unknown, max = 200): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

// The answer of the `live` action: { id, urls }. Every link must be one the sandbox may load, and "live.json" and "foot" must be there.
export function parseLiveLinks(value: unknown): LiveLinks | null {
  if (!isRecord(value) || !text(value.id, 60) || !isRecord(value.urls)) return null;
  const urls: Record<string, string> = {};
  for (const [name, link] of Object.entries(value.urls)) {
    if (name.length === 0 || name.length > 200 || !safeLink(link)) return null;
    urls[name] = link;
  }
  return urls["live.json"] && urls["foot"] ? { id: value.id, urls } : null;
}

function parseCue(value: unknown): LiveCue | null {
  if (!isRecord(value) || !text(value.id, 12) || !text(value.lib) || !finite(value.t) || !finite(value.mediaStart) || !finite(value.rate) || !finite(value.gain)) return null;
  const start = finite(value.start) ? value.start : value.t;
  // A sound whose length the engine could not read plays to the end of its file.
  const dur = finite(value.dur) && value.dur > 0 ? value.dur : null;
  return {
    id: value.id, name: typeof value.name === "string" ? value.name.slice(0, 80) : undefined, t: value.t, start, lib: value.lib, mediaStart: value.mediaStart, rate: value.rate,
    gain: value.gain, dur, fadeIn: finite(value.fadeIn) && value.fadeIn > 0 ? value.fadeIn : 0, kit: value.kit === true,
  };
}

function parseMusic(value: unknown): LiveMusic | null {
  if (!isRecord(value) || !text(value.lib) || !finite(value.level) || !finite(value.fadeIn) || !finite(value.fadeOut) || !finite(value.fadeOutAt) || !finite(value.duckDb) || !Array.isArray(value.duck)) return null;
  if (value.duck.length > MAX_DUCK) return null;
  const duck: [number, number][] = [];
  for (const pair of value.duck) {
    if (!Array.isArray(pair) || pair.length !== 2 || !finite(pair[0]) || !finite(pair[1])) return null;
    duck.push([pair[0], pair[1]]);
  }
  return {
    id: typeof value.id === "string" ? value.id.slice(0, 40) : undefined, lib: value.lib, level: value.level, fadeIn: value.fadeIn, fadeOut: value.fadeOut, fadeOutAt: value.fadeOutAt,
    duckDb: value.duckDb, duck, loop: value.loop !== false,
  };
}

function parseFile(value: unknown): PackFile | null {
  if (!isRecord(value)) return null;
  if (text(value.lib)) return { lib: value.lib };
  if (value.doc === true) return { doc: true };
  if (value.foot === true) return { foot: true };
  if (text(value.pack)) return { pack: value.pack };
  return null;
}

// Null unless the pack is one this editor can play: an unknown `v` or a malformed one is not played (the preview video is).
export function parseLivePack(value: unknown): LivePack | null {
  if (!isRecord(value) || value.v !== PACK_VERSION || typeof value.html !== "string" || !text(value.id, 60) || !Array.isArray(value.cues) || value.cues.length > MAX_CUES) return null;
  if (!finite(value.duration) || value.duration <= 0 || !isRecord(value.lib) || !text(value.lib.code) || !text(value.lib.sounds) || !text(value.lib.hyperframes) || !isRecord(value.files) || !isRecord(value.docs)) return null;
  const mode = value.mode === "designed" || value.mode === "custom" || value.mode === "free" ? value.mode : null;
  if (!mode) return null;
  let short: Short | null = null;
  if (value.short !== null && value.short !== undefined) {
    const candidate = value.short as Short;
    if (!isRecord(candidate) || !Array.isArray(candidate.scenes) || !Array.isArray(candidate.groups) || !isRecord(candidate.camera) || !Array.isArray(candidate.camera.zooms) || !Array.isArray(candidate.camera.segs)) return null;
    if (JSON.stringify(candidate).length > MAX_JSON_BYTES) return null;
    short = candidate;
  } else if (mode === "designed") return null;
  const files: Record<string, PackFile> = {};
  for (const [path, item] of Object.entries(value.files)) {
    const file = parseFile(item);
    if (!file) return null;
    files[path] = file;
  }
  const docs: Record<string, string> = {};
  const names = Object.entries(value.docs);
  if (names.length > MAX_DOCS) return null;
  for (const [path, body] of names) {
    if (typeof body !== "string" || body.length > MAX_DOC_BYTES) return null;
    docs[path] = body;
  }
  const cues: LiveCue[] = [];
  for (const item of value.cues) {
    const cue = parseCue(item);
    if (!cue) return null;
    cues.push(cue);
  }
  const music = value.music === null || value.music === undefined ? null : parseMusic(value.music);
  return {
    v: PACK_VERSION, id: value.id, mode, duration: value.duration, lib: { code: value.lib.code, sounds: value.lib.sounds, hyperframes: value.lib.hyperframes },
    runtime: typeof value.runtime === "string" ? value.runtime : "", html: value.html, short, docs, files, cues, music,
  };
}

// What the sandbox needs of the pack to make the page: not the data (`short`, `cues`, `music`), which travel as the (edited) state.
export type PackPage = { v: number; html: string; docs: Record<string, string>; files: Record<string, PackFile> };
export const pageOf = (pack: LivePack): PackPage => ({ v: pack.v, html: pack.html, docs: pack.docs, files: pack.files });

// The pack's own picture: the state edits are replayed from.
export const stateOf = (pack: LivePack): LiveState => ({ short: pack.short, cues: pack.cues, music: pack.music });
