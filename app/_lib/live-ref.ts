// `timeline.live`: the small entry the engine writes in a version's timeline when it has published the version's live pack
// (plans/live-pack-contract.md section 2). It says which pack there is and which private objects make it; the pack itself
// (live.json) is fetched with signed links. No imports, so the timeline parser can use it.
export const LIVE_VERSION = 1;
const MAX_KEYS = 40;

export type LiveMode = "designed" | "custom" | "free";
export type TimelineLive = {
  v: 1;
  // Changes whenever a newer pack of the same version is published (a settings fix round).
  id: string;
  mode: LiveMode;
  duration: number;
  // The shared library versions the pack must be played with.
  lib: { code: string; sounds: string; hyperframes: string };
  // Private object keys by name: "live.json", "poster.jpg", "foot", and one "f/..." per picture of the composition.
  keys: Record<string, string>;
};

type Row = Record<string, unknown>;
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const label = (value: unknown, max = 60): value is string => typeof value === "string" && /^[A-Za-z0-9._-]{1,60}$/.test(value) && value.length <= max;

// Null unless it is a pack this editor can read: an unknown `v` means the editor plays the preview video instead.
export function parseTimelineLive(value: unknown): TimelineLive | null {
  if (!isRecord(value) || value.v !== LIVE_VERSION || !label(value.id)) return null;
  const mode = value.mode;
  if (mode !== "designed" && mode !== "custom" && mode !== "free") return null;
  if (typeof value.duration !== "number" || !Number.isFinite(value.duration) || value.duration <= 0 || value.duration > 36000) return null;
  const lib = value.lib;
  if (!isRecord(lib) || !label(lib.code) || !label(lib.sounds) || !label(lib.hyperframes)) return null;
  if (!isRecord(value.keys)) return null;
  const names = Object.keys(value.keys);
  if (names.length > MAX_KEYS || !names.every((name) => name.length > 0 && name.length <= 200 && typeof (value.keys as Row)[name] === "string")) return null;
  const keys = value.keys as Record<string, string>;
  if (!keys["live.json"] || !keys["poster.jpg"] || !keys["foot"]) return null;
  return { v: 1, id: value.id, mode, duration: value.duration, lib: { code: lib.code, sounds: lib.sounds, hyperframes: lib.hyperframes }, keys: { ...keys } };
}

// Whether the editor may move to the version being made for its early live preview. A version whose early preview already failed
// (`skipped`) is never adopted again, or the editor would bounce between the parent and the child every few seconds.
export const mayAdoptEarly = (childId: string | null, skipped: string | null, liveOk: boolean): boolean => liveOk && childId !== null && childId !== skipped;
