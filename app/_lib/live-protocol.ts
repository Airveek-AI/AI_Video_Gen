// The messages between the editor page and the live player's sandbox page (the folder `sandbox/`, on its own origin).
// Every message is { airveek: 1, type, ... }. Each side checks the sender's origin and window, then the shape. Pure.
import type { LiveCue, LiveMusic, Short } from "./live-edit.ts";
import type { PackPage } from "./live-pack.ts";

export const PROTOCOL = 1;
export const MAX_HTML = 2_000_000;
export const MAX_URLS = 80;
export const MAX_DOCS = 12;
export const MAX_DOC = 520_000;

export type LoadMessage = {
  type: "load";
  // The composition page and where each of its paths comes from (the library's resolveLive turns them into links in the sandbox).
  page: PackPage;
  // The signed links of the pack, by the names of timeline.live.keys.
  urls: Record<string, string>;
  // The shared library folders of the pack's `lib` (each ends in "/"): the code and the sounds.
  code: string;
  sounds: string;
  // The (edited) data and sound; `short` is null for a custom or free version.
  short: Short | null;
  cues: LiveCue[];
  music: LiveMusic | null;
  duration: number;
  at: number;
  playing: boolean;
};
export type ToSandbox =
  | LoadMessage
  | { type: "edit"; short: Short | null; cues: LiveCue[]; music: LiveMusic | null }
  | { type: "play" }
  | { type: "pause" }
  | { type: "seek"; t: number }
  | { type: "mute"; muted: boolean }
  | { type: "dispose" };

export type FromSandbox =
  | { type: "hello" }
  // The first frame is ready; `sounds` is true once every sound effect is loaded.
  | { type: "ready"; duration: number; sounds: boolean }
  | { type: "sounds" }
  | { type: "time"; t: number; playing: boolean }
  | { type: "ended" }
  | { type: "edited"; ms: number }
  // The browser refused to play with sound until the creator taps.
  | { type: "blocked" }
  | { type: "error"; code: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export const wrap = (message: ToSandbox) => ({ airveek: PROTOCOL, ...message });

// A message is trusted only from the sandbox's own window and exact origin.
export function trusted(event: { origin: string; source: unknown }, origin: string, frame: unknown): boolean {
  return event.origin === origin && frame !== null && event.source === frame;
}

export function parseFromSandbox(data: unknown): FromSandbox | null {
  if (!isRecord(data) || data.airveek !== PROTOCOL || typeof data.type !== "string") return null;
  switch (data.type) {
    case "hello": return { type: "hello" };
    case "ready": return finite(data.duration) && data.duration >= 0 && typeof data.sounds === "boolean" ? { type: "ready", duration: data.duration, sounds: data.sounds } : null;
    case "sounds": return { type: "sounds" };
    case "time": return finite(data.t) && typeof data.playing === "boolean" ? { type: "time", t: Math.max(0, data.t), playing: data.playing } : null;
    case "ended": return { type: "ended" };
    case "edited": return finite(data.ms) ? { type: "edited", ms: data.ms } : null;
    case "blocked": return { type: "blocked" };
    case "error": return typeof data.code === "string" ? { type: "error", code: data.code.slice(0, 40) } : null;
    default: return null;
  }
}

// What may be sent as a link to the sandbox: https only, or http on this machine (development).
export const safeLink = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length > 4000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"));
  } catch { return false; }
};

// A library folder: a safe link that ends in "/".
const folder = (value: string) => safeLink(value) && value.endsWith("/") && !value.includes("?") && !value.includes("#");

export function loadMessage(input: Omit<LoadMessage, "type">): LoadMessage | null {
  const keys = Object.keys(input.urls);
  const docs = Object.entries(input.page.docs);
  if (input.page.html.length > MAX_HTML || keys.length > MAX_URLS || !keys.every((key) => key.length > 0 && key.length <= 200 && safeLink(input.urls[key]))) return null;
  if (docs.length > MAX_DOCS || !docs.every(([path, body]) => path.length > 0 && path.length <= 200 && body.length <= MAX_DOC)) return null;
  if (!folder(input.code) || !folder(input.sounds)) return null;
  return { type: "load", ...input };
}
