// The editor page and this page talk by postMessage: { airveek: 1, type, ... }. Pure, so tests can run it without a browser.
// The editor's side of the same rules is app/_lib/live-protocol.ts; scripts/test-live-bridge.mjs checks the two agree.
export const PROTOCOL = 1;
const MAX_HTML = 2_000_000;
const MAX_URLS = 80;
const MAX_DOCS = 12;
const MAX_DOC = 520_000;
const MAX_CUES = 120;
const MAX_DUCK = 600;

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value) => typeof value === "number" && Number.isFinite(value);

// https only, or http on this machine (development).
export function safeLink(value) {
  if (typeof value !== "string" || value.length > 4000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"));
  } catch { return false; }
}

// A library folder: a safe link that ends in "/".
const folder = (value) => safeLink(value) && value.endsWith("/") && !value.includes("?") && !value.includes("#");
// A path inside the sounds library ("sfx/shelf/pop.m4a"): relative, no "..".
const soundPath = (value) => typeof value === "string" && value.length > 0 && value.length <= 120 && /^[A-Za-z0-9._\-/]+$/.test(value) && !value.includes("..") && !value.startsWith("/");

function cueOf(value) {
  if (!isRecord(value) || typeof value.id !== "string" || !/^x\d{1,7}$/.test(value.id) || !soundPath(value.lib)) return null;
  if (!finite(value.t) || value.t < 0 || !finite(value.start) || value.start < -10 || value.start > 36000 || !finite(value.mediaStart) || value.mediaStart < 0 || value.mediaStart > 600
    || !finite(value.rate) || value.rate < 0.25 || value.rate > 4 || !finite(value.gain) || value.gain < 0 || value.gain > 8
    || !(value.dur === null || (finite(value.dur) && value.dur > 0 && value.dur <= 120)) || !finite(value.fadeIn) || value.fadeIn < 0 || value.fadeIn > 5) return null;
  return { id: value.id, t: value.t, start: value.start, mediaStart: value.mediaStart, rate: value.rate, gain: value.gain, lib: value.lib, dur: value.dur, fadeIn: value.fadeIn };
}

function cuesOf(value) {
  if (!Array.isArray(value) || value.length > MAX_CUES) return null;
  const out = [];
  for (const item of value) {
    const cue = cueOf(item);
    if (!cue) return null;
    out.push(cue);
  }
  return out;
}

// null (no music) or the bed as the pack gives it; undefined when it is malformed.
function musicOf(value) {
  if (value === null) return null;
  if (!isRecord(value) || !soundPath(value.lib) || !finite(value.level) || value.level < 0 || value.level > 1 || !finite(value.fadeIn) || value.fadeIn < 0 || value.fadeIn > 60
    || !finite(value.fadeOut) || value.fadeOut < 0 || value.fadeOut > 60 || !finite(value.fadeOutAt) || value.fadeOutAt < 0 || value.fadeOutAt > 36000
    || !finite(value.duckDb) || value.duckDb < -60 || value.duckDb > 0 || typeof value.loop !== "boolean" || !Array.isArray(value.duck) || value.duck.length > MAX_DUCK) return undefined;
  const duck = [];
  for (const pair of value.duck) {
    if (!Array.isArray(pair) || pair.length !== 2 || !finite(pair[0]) || !finite(pair[1])) return undefined;
    duck.push([pair[0], pair[1]]);
  }
  return { lib: value.lib, level: value.level, fadeIn: value.fadeIn, fadeOut: value.fadeOut, fadeOutAt: value.fadeOutAt, duckDb: value.duckDb, duck, loop: value.loop };
}

// The SHORT is the composition's own data: the page checks only that it is a plain object of a sane size; the runtime reads what it needs.
// null is fine (a custom or free version has none); undefined when it is malformed.
function shortOf(value) {
  if (value === null) return null;
  if (!isRecord(value) || !Array.isArray(value.scenes) || !Array.isArray(value.groups) || !finite(value.duration)) return undefined;
  return JSON.stringify(value).length <= 400_000 ? value : undefined;
}

// The page of the pack: its html, its inline files and where each path of the page comes from. resolveLive reads it.
function pageOf(value) {
  if (!isRecord(value) || value.v !== 1 || typeof value.html !== "string" || value.html.length > MAX_HTML || !isRecord(value.docs) || !isRecord(value.files)) return null;
  const docs = Object.entries(value.docs);
  if (docs.length > MAX_DOCS || !docs.every(([path, body]) => path.length > 0 && path.length <= 200 && typeof body === "string" && body.length <= MAX_DOC)) return null;
  const files = Object.entries(value.files);
  if (files.length > 200) return null;
  for (const [path, file] of files) {
    if (path.length === 0 || path.length > 200 || !isRecord(file)) return null;
    const one = typeof file.lib === "string" ? file.lib.length <= 200 : file.doc === true || file.foot === true || (typeof file.pack === "string" && file.pack.length <= 200);
    if (!one) return null;
  }
  return { v: 1, html: value.html, docs: value.docs, files: value.files };
}

// Null unless the message is one the editor may send. Never throws.
export function parseToSandbox(data) {
  if (!isRecord(data) || data.airveek !== PROTOCOL || typeof data.type !== "string") return null;
  switch (data.type) {
    case "load": {
      const page = pageOf(data.page);
      if (!page || !isRecord(data.urls) || !folder(data.code) || !folder(data.sounds)) return null;
      const keys = Object.keys(data.urls);
      if (keys.length > MAX_URLS || !keys.every((key) => key.length > 0 && key.length <= 200 && safeLink(data.urls[key]))) return null;
      const short = shortOf(data.short);
      const cues = cuesOf(data.cues);
      const music = musicOf(data.music);
      if (short === undefined || !cues || music === undefined || !finite(data.at) || data.at < 0 || !finite(data.duration) || data.duration <= 0 || typeof data.playing !== "boolean") return null;
      return { type: "load", page, urls: data.urls, code: data.code, sounds: data.sounds, short, cues, music, duration: data.duration, at: data.at, playing: data.playing };
    }
    case "edit": {
      const short = shortOf(data.short);
      const cues = cuesOf(data.cues);
      const music = musicOf(data.music);
      return short !== undefined && cues && music !== undefined ? { type: "edit", short, cues, music } : null;
    }
    case "seek": return finite(data.t) && data.t >= 0 ? { type: "seek", t: data.t } : null;
    case "mute": return typeof data.muted === "boolean" ? { type: "mute", muted: data.muted } : null;
    case "play": case "pause": case "dispose": return { type: data.type };
    default: return null;
  }
}

// The warm page (?warm&lib=<media base>): the media address whose current library it may prefetch. Null unless it is well formed.
export function parseWarm(search) {
  const params = new URLSearchParams(search);
  const base = params.get("lib");
  if (!params.has("warm") || !base || !safeLink(base) || base.includes("?") || base.includes("#")) return null;
  return base.replace(/\/+$/, "");
}

const TYPES = { js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", txt: "text/plain", html: "text/html" };
export const typeOfDoc = (path) => TYPES[String(path).split(".").pop().toLowerCase()] ?? "text/plain";
