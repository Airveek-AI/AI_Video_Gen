import { partSizes, PART_BYTES } from "../_shared/r2-xml.ts";

export type NewFile = { name: string; size: number; mime: string };
export type Quality = "normal" | "medium" | "high";
export type PlannedFile = { id: string; position: number; path: string; mime: string; size: number };
export type StoredFile = { path: string; uploadId: string | null };
export type Settings = Record<string, boolean>;
// What a settings read gives: the switches, plus the label of the chat's remembered feel (feel-first brief) or null.
export type ChatSettings = Settings | (Settings & { feel_label: string | null });
export type DirectOp = Record<string, unknown> & { op: string };
export type Target = Record<string, unknown>;
export type ChangeSpecV1 = { v: 1; base: string; ops: DirectOp[]; ask: null | { text: string; target: Target | null } };
export type SpecNote = { id: string; text: string; kind: string; kindBy: string; target: Target | null; spot: { x: number; y: number } | null; asset: string | null; ai: boolean };
// Editor v3: every edit is a note; a quick edit's ops each name their note.
export type ChangeSpecV2 = { v: 2; base: string; ops: Array<DirectOp & { note: string }>; notes: SpecNote[]; ask: null };
export type ChangeSpec = ChangeSpecV1 | ChangeSpecV2;
export type ListedPart = { partNumber: number; size: number; etag: string };

export type Storage = {
  createUpload(path: string, mime: string): Promise<string>;
  signParts(path: string, uploadId: string, sizes: number[]): Promise<string[]>;
  listParts(path: string, uploadId: string): Promise<ListedPart[] | null>;
  completeUpload(path: string, uploadId: string, parts: Array<{ partNumber: number; etag: string }>): Promise<boolean>;
  abortUpload(path: string, uploadId: string): Promise<void>;
  objectSize(path: string): Promise<number | null>;
  deleteObject(path: string): Promise<void>;
  // Every object key under a prefix. Optional: without it, only the keys the version's timeline lists are removed.
  listObjects?(prefix: string): Promise<string[]>;
  signPut(path: string, mime: string, size: number): Promise<string>;
  signGet(path: string, options?: { filename?: string; contentType?: string }): Promise<string>;
};

// Database calls reject with an Error whose message is the error code (for example "not_found").
export type Database = {
  // chat: the first video of the chat the upload is sent in (it joins that chat), or null for a new chat.
  createVideo(userId: string, prompt: string, style: string | null, quality: Quality, files: NewFile[], chat: string | null, templateVersion: number | null): Promise<{ id: string; files: PlannedFile[] }>;
  saveUpload(fileId: string, uploadId: string): Promise<void>;
  uploadFile(userId: string, videoId: string, position: number): Promise<{ path: string; size: number; uploadId: string | null; status: string } | null>;
  videoFiles(userId: string, videoId: string): Promise<Array<StoredFile & { size: number }>>;
  submit(userId: string, videoId: string): Promise<string>;
  beginDelete(userId: string, videoId: string): Promise<StoredFile[]>;
  finishDelete(userId: string, videoId: string): Promise<void>;
  // Null unless the video belongs to the user and is done.
  // `proxy` and `frames` say whether the version's timeline lists a light preview and its scene pictures.
  resultFile(userId: string, videoId: string): Promise<{ path: string; title: string; proxy?: boolean; frames?: boolean } | null>;
  // The version's live pack (the film drawn in the browser): `timeline.live` as saved, while the version is being made (its early
  // timeline) or done. Null when it is not the user's, has no pack, or the timeline was dropped (failed, deleting).
  liveRef(userId: string, videoId: string): Promise<LiveRef | null>;
  // The chat of a video of the user (its root, or its own id) and whether no other video of that chat remains. Null when it is not the user's.
  archiveRef(userId: string, videoId: string): Promise<{ chat: string } | null>;
  /** Ids of the videos of a chat that still exist (the chat's root and every version under it). */
  chatVideos(userId: string, chat: string): Promise<string[]>;
  // Merged answers of the user's open video.
  answer(userId: string, videoId: string, answers: Record<string, string>): Promise<Record<string, string>>;
  // Starts a change from a finished video the user can still change. Returns the new video's id.
  // `spec` is the quick edits and the selected target (section 3.3), or null for a plain change.
  changeVideo(userId: string, videoId: string, text: string, spec: ChangeSpec | null): Promise<string>;
  // Extends the creator's stay-awake lease. `wake` is true only when the database says the server must start.
  warmEditor(userId: string): Promise<{ until: string | null; wake: boolean }>;
  // The switches of a chat (any video of it), or of the next new chat when chat is null. Complete settings.
  getSettings(userId: string, chat: string | null): Promise<ChatSettings>;
  // Forgets the chat's remembered feel (any video of the chat). Returns the settings as getSettings does.
  clearFeel(userId: string, chat: string): Promise<ChatSettings>;
  setSettings(userId: string, chat: string | null, settings: Settings): Promise<Settings>;
  // Saves the logo key (or null to remove it) and returns the key it replaces, or null.
  setLogo(userId: string, path: string | null): Promise<string | null>;
  // "Use this style" from Explore: counts one use of the share (nothing when it is gone or the user's own).
  useStyle(userId: string, shareId: string): Promise<void>;
};

export type Dependencies = {
  origins: ReadonlySet<string>;
  userId: (token: string) => Promise<string | null>;
  db: Database;
  storage: Storage;
  // Starts the editing server in the background. Must not throw or delay the answer.
  wake?: () => void;
};

const statuses = new Map<string, number>([
  ["invalid_request", 400],
  ["session", 401],
  ["origin", 403],
  ["not_found", 404],
  ["video_limit", 409],
  ["daily_limit", 429],
  ["storage_limit", 409],
  ["storage_full", 409],
  ["upload_incomplete", 409],
  ["video_busy", 409],
  ["not_changeable", 409],
  ["stale_selection", 409],
  ["style_unavailable", 409],
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxBodyBytes = 64 * 1024;

// The download name: ASCII letters, digits, spaces, dashes and underscores; any other run becomes one space.
// With the version number the creator sees ("<title> v2"), so every version saves under its own name; the title is trimmed, never the suffix.
export function downloadName(title: string, version?: number | null): string {
  const suffix = version ? ` v${version}` : "";
  const cleaned = title.replace(/[^A-Za-z0-9 _-]+/g, " ").replace(/ +/g, " ").trim().slice(0, 60 - suffix.length).trim();
  return `${cleaned || "airveek-video"}${suffix}`;
}

// The version number the page sends for the download name: a whole number from 1 to 999; anything else is simply not used.
function versionOf(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 999 ? value : null;
}

function invalid(): never {
  throw new Error("invalid_request");
}

function uuidOf(value: unknown): string {
  if (typeof value !== "string" || !uuid.test(value)) invalid();
  return value;
}

// A missing quality (older pages do not send one) is normal; any other value that is not one of the three is refused.
function qualityOf(value: unknown): Quality {
  if (value === undefined) return "normal";
  if (value === "normal" || value === "medium" || value === "high") return value;
  invalid();
}

// The chat an upload is sent in: missing or null (older pages, or a new chat) is none; anything else must be an id.
function chatOf(value: unknown): string | null {
  return value === undefined || value === null ? null : uuidOf(value);
}

// The Explore share whose style the video uses: missing or null is none; anything else must be a share id.
function styleSourceOf(value: unknown): string | null {
  return value === undefined || value === null ? null : uuidOf(value);
}

// The pinned template version of a new video: missing or null is the live one; anything else is a positive whole number.
function templateVersionOf(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) invalid();
  return value;
}

const settingKeys = new Set(["captions", "graphics", "sfx", "music", "pictures", "logo", "library"]);

// One to seven known switches, all booleans.
function settingsOf(value: unknown): Settings {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length < 1 || entries.length > settingKeys.size) invalid();
  const settings: Settings = {};
  for (const [key, on] of entries) {
    if (!settingKeys.has(key) || typeof on !== "boolean") invalid();
    settings[key] = on;
  }
  return settings;
}

const logoTypes = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);
const logoExtensions = new Set(logoTypes.values());
export const LOGO_MAX_BYTES = 5 * 1024 * 1024;

function positionOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 9) invalid();
  return value;
}

// feel: the answer to the feel question (a meaning's label, "" for You decide, or the creator's own words).
const answerKeys = new Set(["goal", "look", "length", "q1", "q2", "q3", "feel"]);

// The change text: 1 to 1000 characters once trimmed (characters, not bytes), stored trimmed.
function changeTextOf(value: unknown): string {
  if (typeof value !== "string") invalid();
  const text = value.trim();
  if ([...text].length < 1 || [...text].length > 1000) invalid();
  return text;
}

// The answers of one request: an object with 1 to 7 known keys and text of at most 200 characters.
function answersOf(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length < 1 || entries.length > answerKeys.size) invalid();
  const answers: Record<string, string> = {};
  for (const [key, text] of entries) {
    if (!answerKeys.has(key) || typeof text !== "string" || [...text].length > 200) invalid();
    answers[key] = text;
  }
  return answers;
}

function fileOf(value: unknown): NewFile {
  if (!value || typeof value !== "object") invalid();
  const { name, size, mime } = value as Record<string, unknown>;
  if (typeof name !== "string" || typeof mime !== "string" || typeof size !== "number" || !Number.isSafeInteger(size)) invalid();
  return { name, size, mime };
}

// Cleanup is per object: abort the multipart upload if one exists, then delete the object. 404 counts as done.
async function removeStored(rows: StoredFile[], storage: Pick<Storage, "abortUpload" | "deleteObject">) {
  for (let index = 0; index < rows.length; index += 10) {
    await Promise.all(rows.slice(index, index + 10).map(async (row) => {
      if (row.uploadId !== null) await storage.abortUpload(row.path, row.uploadId);
      await storage.deleteObject(row.path);
    }));
  }
}

// What timeline.live says of a pack: its id and its private object keys by name (plans/live-pack-contract.md section 2).
export type LiveRef = { id: string; keys: Record<string, string> };
const MAX_LIVE_FILES = 40;
const LIVE_TYPES: Record<string, string> = { json: "application/json", mp4: "video/mp4", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif", svg: "image/svg+xml", woff2: "font/woff2", m4a: "audio/mp4", mp3: "audio/mpeg" };
function liveTypeOf(key: string): { contentType: string } | undefined {
  const type = LIVE_TYPES[key.slice(key.lastIndexOf(".") + 1).toLowerCase()];
  return type ? { contentType: type } : undefined;
}

// A live key may only be under this user's own live/<user>/ folder, in plain path segments (a stored value is never trusted to point anywhere else).
export function liveKeyOk(userId: string, key: unknown): key is string {
  if (typeof key !== "string" || key.length > 400 || !key.startsWith(`live/${userId}/`)) return false;
  const segments = key.slice(`live/${userId}/`.length).split("/");
  return segments.length >= 2 && segments.length <= 8 && segments.every((part) => /^[A-Za-z0-9._-]{1,120}$/.test(part) && part !== "." && part !== "..");
}

// Removes a deleted video's live objects, best effort (a pack that is not removed here expires with the live/ prefix, and never blocks the
// delete): the keys its timeline listed, and everything else under live/<user>/<video>/. The footage proxy under live/<user>/foot/ is
// shared by the creator's versions with the same cut, so it stays until the account is deleted or it expires.
async function removeLive(deps: Dependencies, userId: string, videoId: string, ref: LiveRef | null) {
  const own = `live/${userId}/${videoId}/`;
  const keys = new Set(ref ? Object.values(ref.keys).filter((key) => liveKeyOk(userId, key) && key.startsWith(own)) : []);
  try {
    for (const key of (await deps.storage.listObjects?.(own)) ?? []) if (liveKeyOk(userId, key) && key.startsWith(own)) keys.add(key);
  } catch { /* the listed keys still go */ }
  const list = [...keys];
  for (let at = 0; at < list.length; at += 10) await Promise.all(list.slice(at, at + 10).map((key) => deps.storage.deleteObject(key).catch(() => undefined)));
}

// Reconciles a chat's project archive (projects/<user>/<chat>/..., written by the worker) after a delete, best effort and never blocking it.
// Deleting a chat's first video removes the whole tree and deleting a middle version removes its descendants, so it asks the database which
// videos of the chat are left AFTER the delete: a manifest whose video is gone is removed, and with none left the whole folder goes.
// Only uuid segments are ever used.
async function removeArchive(deps: Dependencies, userId: string, ref: { chat: string } | null) {
  if (!ref || !uuid.test(userId) || !uuid.test(ref.chat)) return;
  const folder = `projects/${userId}/${ref.chat}/`;
  try {
    const left = new Set(await deps.db.chatVideos(userId, ref.chat));
    for (const key of (await deps.storage.listObjects?.(folder)) ?? []) {
      if (!key.startsWith(folder) || key.includes("..")) continue;
      const m = /^v\/([0-9a-f-]{36})\.json$/.exec(key.slice(folder.length));
      if (left.size === 0 || (m && !left.has(m[1]))) await deps.storage.deleteObject(key).catch(() => undefined);
    }
  } catch { console.error("A project archive object could not be removed"); }
}

// The light preview and the scene pictures of a result object sit under the proxy/ prefix of the same key
// ("<user>/<video>/result-<claim>.mp4" -> "proxy/<key>" and "proxy/<key without .mp4>-scenes.jpg"). Other keys have none.
export function previewPaths(resultPath: string): { proxy: string; frames: string } | null {
  if (!/^[^/]+\/[^/]+\/result-[^/]+\.mp4$/.test(resultPath)) return null;
  return { proxy: `proxy/${resultPath}`, frames: `proxy/${resultPath.replace(/\.mp4$/, "")}-scenes.jpg` };
}

// One entry per object; a multipart id known from either source is kept, so a failed save still gets aborted.
async function removeVideo(deps: Dependencies, userId: string, videoId: string, extra: StoredFile[] = []) {
  // Read before the delete starts: marking the row as deleting drops its timeline, and with it the list of live keys.
  const liveRef = await deps.db.liveRef(userId, videoId).catch(() => null);
  const archiveRef = await deps.db.archiveRef(userId, videoId).catch(() => null);
  const rows = await deps.db.beginDelete(userId, videoId);
  const byPath = new Map<string, StoredFile>();
  for (const row of [...rows, ...extra]) {
    byPath.set(row.path, { path: row.path, uploadId: byPath.get(row.path)?.uploadId ?? row.uploadId });
  }
  await removeStored([...byPath.values()], deps.storage);
  // Best effort: a preview that is not removed here expires with its prefix, and never blocks the delete.
  const previews = [...byPath.keys()].flatMap((path) => Object.values(previewPaths(path) ?? {}));
  await Promise.all(previews.map((path) => deps.storage.deleteObject(path).catch(() => undefined)));
  await removeLive(deps, userId, videoId, liveRef);
  await deps.db.finishDelete(userId, videoId);
  await removeArchive(deps, userId, archiveRef);
}

async function start(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const { prompt, style, quality, files, chat } = body;
  if (typeof prompt !== "string" || (style !== null && typeof style !== "string") || !Array.isArray(files)) invalid();
  const styleSource = styleSourceOf(body.styleSource);
  const templateVersion = templateVersionOf(body.templateVersion);
  const video = await deps.db.createVideo(userId, prompt, style as string | null, qualityOf(quality), files.map(fileOf), chatOf(chat), templateVersion);
  const created: StoredFile[] = [];
  try {
    for (const file of video.files) {
      const uploadId = await deps.storage.createUpload(file.path, file.mime);
      created.push({ path: file.path, uploadId });
      await deps.db.saveUpload(file.id, uploadId);
    }
  } catch {
    try {
      await removeVideo(deps, userId, video.id, created);
    } catch {
      console.error("Video upload cleanup failed");
    }
    throw new Error("unavailable");
  }
  // A missed count must not stop the upload.
  if (styleSource) {
    await deps.db.useStyle(userId, styleSource).catch(() => console.error("Style use count failed"));
  }
  // The server starts while the files are still uploading.
  deps.wake?.();
  return { id: video.id, files: video.files.map((file) => ({ position: file.position })) };
}

async function sign(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const videoId = uuidOf(body.video);
  const position = positionOf(body.position);
  const file = await deps.db.uploadFile(userId, videoId, position);
  if (!file || file.status !== "uploading" || file.uploadId === null) throw new Error("not_found");
  const urls = await deps.storage.signParts(file.path, file.uploadId, partSizes(file.size));
  return { partSize: PART_BYTES, urls };
}

async function finish(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const videoId = uuidOf(body.video);
  const files = await deps.db.videoFiles(userId, videoId);
  if (files.length === 0) throw new Error("not_found");
  const { storage } = deps;
  // The upload is gone when it completed earlier (safe repeat) or never started, so only the object counts.
  const requireObject = async (file: { path: string; size: number }) => {
    if ((await storage.objectSize(file.path)) !== file.size) throw new Error("upload_incomplete");
  };
  // Check every file before completing any: a partly finished video must not leave stored objects behind.
  const ready: Array<{ path: string; size: number; uploadId: string; parts: ListedPart[] }> = [];
  for (const file of files) {
    const parts = file.uploadId === null ? null : await storage.listParts(file.path, file.uploadId);
    if (file.uploadId === null || parts === null) {
      await requireObject(file);
      continue;
    }
    const sizes = partSizes(file.size);
    if (parts.length !== sizes.length || parts.some((part, index) => part.partNumber !== index + 1 || part.size !== sizes[index])) {
      throw new Error("upload_incomplete");
    }
    ready.push({ path: file.path, size: file.size, uploadId: file.uploadId, parts });
  }
  for (const file of ready) {
    if (!await storage.completeUpload(file.path, file.uploadId, file.parts)) await requireObject(file);
  }
  try {
    const status = await deps.db.submit(userId, videoId);
    // Again: after a long upload the server may have turned itself off.
    deps.wake?.();
    return { status };
  } catch (error) {
    // Deleted meanwhile, or older than 24 hours: the files no longer count against the cap, so they must go.
    if (error instanceof Error && (error.message === "not_found" || error.message === "upload_incomplete")) {
      await removeStored(files, storage);
    }
    throw error;
  }
}

// Presigned links for the caller's own finished video. All expire after an hour. The light preview and the scene
// pictures come only for versions made with them; older versions get the two links they always had.

async function result(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const file = await deps.db.resultFile(userId, uuidOf(body.video));
  if (!file) throw new Error("not_found");
  const previews = previewPaths(file.path);
  const [watch, download, proxy, frames] = await Promise.all([
    deps.storage.signGet(file.path, { contentType: "video/mp4" }),
    deps.storage.signGet(file.path, { filename: `${downloadName(file.title, versionOf(body.version))}.mp4` }),
    file.proxy && previews ? deps.storage.signGet(previews.proxy, { contentType: "video/mp4" }) : null,
    file.frames && previews ? deps.storage.signGet(previews.frames, { contentType: "image/jpeg" }) : null,
  ]);
  return { watch, download, ...(proxy ? { proxy } : {}), ...(frames ? { frames } : {}) };
}

// Presigned read links (1 hour) for the live pack of a version that is being made (preview ready) or done: one per name of
// timeline.live.keys, under the same names (the editor's `urls` for the library's resolveLive). Every key must be this user's own
// object under live/<user>/, and live.json this video's own.
async function live(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const videoId = uuidOf(body.video);
  const ref = await deps.db.liveRef(userId, videoId);
  if (!ref) throw new Error("not_found");
  const names = Object.keys(ref.keys);
  if (names.length > MAX_LIVE_FILES || !names.includes("live.json") || !liveKeyOk(userId, ref.keys["live.json"])
    || !ref.keys["live.json"]!.startsWith(`live/${userId}/${videoId}/`)
    || !names.every((name) => name.length > 0 && name.length <= 200 && liveKeyOk(userId, ref.keys[name]))) throw new Error("not_found");
  const links = await Promise.all(names.map((name) => deps.storage.signGet(ref.keys[name]!, liveTypeOf(ref.keys[name]!))));
  return { id: ref.id, urls: Object.fromEntries(names.map((name, at) => [name, links[at]])) };
}

async function remove(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  await removeVideo(deps, userId, uuidOf(body.video));
}

// A quick change to a finished video: the id of the new version. The editing server is woken for it.
async function change(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const videoId = uuidOf(body.video);
  const text = changeTextOf(body.text);
  const spec = body.spec === undefined || body.spec === null ? null : changeSpecOf(body.spec);
  const id = await deps.db.changeVideo(userId, videoId, text, spec);
  deps.wake?.();
  return { id };
}

// The editor is open: keeps the editing server warm for a while. A hint only, so it never fails the request.
async function warm(deps: Dependencies, userId: string) {
  try {
    const { until, wake } = await deps.db.warmEditor(userId);
    if (wake === true) deps.wake?.();
    return { until: typeof until === "string" ? until : null };
  } catch {
    return { until: null };
  }
}

const rangeText = /^(\d{1,5})(?:-(\d{1,5}))?$/;
const fieldName = /^(title|kicker|sub|value|label|text|by|line|button|cta|items\.[0-3]\.(text|sub)|(left|right)\.(text|label))$/;
const badText = /[\u0000-\u001f\u007f<>]/;
const planId = /^[0-9a-f]{16}$/;
// The engine's cap for a version 1 spec stays 8192; a version 2 spec (notes) may be 10240.
export const MAX_SPEC_BYTES = 8192;
export const MAX_SPEC_V2_BYTES = 10240;
const sfxAt = /^x\d{1,7}$/;
const noteId = /^n\d{1,2}$/;
const noteBad = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const noteKinds = ["captions", "text", "zoom", "cut", "music", "sfx", "picture", "other"];
const uuidText = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

// A word range "a-b" or "a" with a <= b that covers at most `max` words.
function rangeOk(value: unknown, max: number): boolean {
  if (typeof value !== "string") return false;
  const match = rangeText.exec(value);
  if (!match) return false;
  const a = Number(match[1]);
  const b = match[2] === undefined ? a : Number(match[2]);
  return a <= b && b - a + 1 <= max;
}

function textOk(value: unknown, min: number, max: number): boolean {
  if (typeof value !== "string") return false;
  const length = [...value].length;
  return length >= min && length <= max && !badText.test(value);
}

function opOk(op: unknown): boolean {
  if (!isRecord(op)) return false;
  switch (op.op) {
    case "text": return exactKeys(op, ["op", "at", "field", "value"]) && rangeOk(op.at, 99999) && typeof op.field === "string" && fieldName.test(op.field) && textOk(op.value, 0, 90);
    case "layout": return exactKeys(op, ["op", "at", "value"]) && rangeOk(op.at, 99999) && (op.value === "full" || op.value === "split" || op.value === "takeover");
    case "remove_scene": return exactKeys(op, ["op", "at"]) && rangeOk(op.at, 99999);
    case "fix": return exactKeys(op, ["op", "words", "text"]) && rangeOk(op.words, 3) && textOk(op.text, 1, 60);
    case "highlight": return exactKeys(op, ["op", "words", "on"]) && rangeOk(op.words, 3) && typeof op.on === "boolean";
    case "zoom": return exactKeys(op, ["op", "word", "type"]) && Number.isInteger(op.word) && (op.word as number) >= 0 && (op.word as number) <= 99999
      && (op.type === null || op.type === "punch" || op.type === "push");
    case "cut":
    case "restore": return exactKeys(op, ["op", "words"]) && rangeOk(op.words, 400);
    case "music": return exactKeys(op, ["op", "mood", "level"])
      && (op.mood === null || op.mood === "calm" || op.mood === "upbeat" || op.mood === "focus" || op.mood === "warm" || op.mood === "auto")
      && (op.level === null || op.level === "low" || op.level === "medium" || op.level === "high");
    case "captions": return exactKeys(op, ["op", "position"]) && (op.position === null || op.position === "low" || op.position === "middle");
    case "sfx": return exactKeys(op, ["op", "at", "do"]) && typeof op.at === "string" && sfxAt.test(op.at) && (op.do === "remove" || op.do === "swap" || op.do === "quieter");
    case "sfx_add": return exactKeys(op, ["op", "word", "kind"]) && Number.isInteger(op.word) && (op.word as number) >= 0 && (op.word as number) <= 99999
      && (op.kind === "pop" || op.kind === "whoosh" || op.kind === "click" || op.kind === "ding");
    case "media": return exactKeys(op, ["op", "words", "asset"]) && rangeOk(op.words, 400) && typeof op.asset === "string" && uuidText.test(op.asset);
    case "brand": return exactKeys(op, ["op"]);
    // "restyle" only goes through its own action, never through a change.
    default: return false;
  }
}

function targetOk(target: unknown): boolean {
  if (target === null) return true;
  if (!isRecord(target)) return false;
  const allowed = ["kind", "words", "scene", "t0", "t1", "element"];
  if (!Object.keys(target).every((key) => allowed.includes(key))) return false;
  if (target.kind !== "scene" && target.kind !== "words" && target.kind !== "moment" && target.kind !== "element") return false;
  if (!rangeOk(target.words, 99999)) return false;
  const { t0, t1 } = target;
  if (typeof t0 !== "number" || typeof t1 !== "number" || !(t0 >= 0 && t1 <= 3600 && t0 <= t1)) return false;
  if (target.scene !== undefined && target.scene !== null && (typeof target.scene !== "string" || !/^w\d{1,5}(-\d{1,5})?$/.test(target.scene))) return false;
  if (target.element !== undefined && target.element !== null && !["card", "captions", "speaker", "logo", "topic"].includes(target.element as string)) return false;
  return true;
}

function specV1(value: Record<string, unknown>): ChangeSpec {
  if (!exactKeys(value, ["v", "base", "ops", "ask"]) || typeof value.base !== "string" || !planId.test(value.base)) invalid();
  const { ops, ask } = value;
  if (!Array.isArray(ops) || ops.length > 20 || !ops.every(opOk)) invalid();
  if (ask !== null) {
    if (!isRecord(ask) || !exactKeys(ask, ["text", "target"]) || typeof ask.text !== "string") invalid();
    const length = [...ask.text.trim()].length;
    if (length < 1 || length > 1000 || !targetOk(ask.target)) invalid();
  }
  if (ops.length === 0 && ask === null) invalid();
  return value as ChangeSpec;
}

// Editor v3 notes: at most 20 notes, at most 10 for the AI, 1-280 characters each (the chat box's "n0" keeps 1000).
function specV2(value: Record<string, unknown>): ChangeSpec {
  if (!exactKeys(value, ["v", "base", "ops", "notes", "ask"]) || value.ask !== null || typeof value.base !== "string" || !planId.test(value.base)) invalid();
  const { ops, notes } = value;
  if (!Array.isArray(ops) || ops.length > 20 || !Array.isArray(notes) || notes.length < 1 || notes.length > 20) invalid();
  const ids = new Set<string>();
  let ai = 0;
  for (const note of notes as unknown[]) {
    if (!isRecord(note) || !exactKeys(note, ["id", "text", "kind", "kindBy", "target", "spot", "asset", "ai"])) invalid();
    if (typeof note.id !== "string" || !noteId.test(note.id) || ids.has(note.id)) invalid();
    ids.add(note.id);
    if (typeof note.text !== "string" || noteBad.test(note.text)) invalid();
    const length = [...note.text.trim()].length;
    if (length < 1 || length > (note.id === "n0" ? 1000 : 280)) invalid();
    if (typeof note.kind !== "string" || !noteKinds.includes(note.kind) || (note.kindBy !== "rules" && note.kindBy !== "user") || !targetOk(note.target)) invalid();
    const spot = note.spot;
    if (spot !== null && (!isRecord(spot) || !exactKeys(spot, ["x", "y"]) || typeof spot.x !== "number" || typeof spot.y !== "number"
      || !(spot.x >= 0 && spot.x <= 1080 && spot.y >= 0 && spot.y <= 1920))) invalid();
    if (note.asset !== null && (typeof note.asset !== "string" || !uuidText.test(note.asset))) invalid();
    if (typeof note.ai !== "boolean") invalid();
    if (note.ai) ai += 1;
  }
  if (ai > 10) invalid();
  const withOps = new Set<string>();
  for (const op of ops as unknown[]) {
    if (!isRecord(op) || typeof op.note !== "string" || !ids.has(op.note)) invalid();
    const { note, ...rest } = op;
    if (!opOk(rest)) invalid();
    withOps.add(note as string);
  }
  for (const note of notes as Array<Record<string, unknown>>) if (note.ai === false && !withOps.has(note.id as string)) invalid();
  return value as ChangeSpec;
}

// The change spec of section 4.2 (version 1 from older tabs, version 2 from the notes editor), shape only: refused whole when anything is off, never repaired.
export function changeSpecOf(value: unknown): ChangeSpec {
  if (!isRecord(value) || (value.v !== 1 && value.v !== 2)) invalid();
  const spec = value.v === 1 ? specV1(value) : specV2(value);
  if (new TextEncoder().encode(JSON.stringify(value)).length > (value.v === 1 ? MAX_SPEC_BYTES : MAX_SPEC_V2_BYTES)) invalid();
  return spec;
}

// The creator's answers to the first questions and to the questions from the video itself.
async function answer(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const videoId = uuidOf(body.video);
  return { answers: await deps.db.answer(userId, videoId, answersOf(body.answers)) };
}

// Gets (no settings in the request) or sets the switches of a chat; chat missing or null is the next new chat.
// { feel: null } (with a chat, and nothing else to set) forgets the chat's remembered feel: the creator never writes one.
async function settings(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const chat = chatOf(body.chat);
  if (body.feel !== undefined) {
    if (body.feel !== null || chat === null || body.settings !== undefined) invalid();
    return { settings: await deps.db.clearFeel(userId, chat) };
  }
  if (body.settings === undefined) return { settings: await deps.db.getSettings(userId, chat) };
  return { settings: await deps.db.setSettings(userId, chat, settingsOf(body.settings)) };
}

// The logo, in four steps (view: a link to show the saved logo, or null). Sign: mime and size in, one upload link out. Finish: checks the object and saves it, then
// removes the logo it replaces. Remove: no logo any more. The key is only ever users/<id>/logo.<ext>.
async function logo(deps: Dependencies, userId: string, body: Record<string, unknown>) {
  const step = body.step;
  const keep = async (path: string | null) => {
    const old = await deps.db.setLogo(userId, path);
    if (old !== null && old !== path) await deps.storage.deleteObject(old).catch(() => console.error("Old logo cleanup failed"));
  };
  if (step === "remove") {
    await keep(null);
    return { logo: false };
  }
  if (step === "view") {
    // A short-lived picture link for the saved logo (one key exists at a time: a replaced logo's old key is deleted).
    for (const extension of logoExtensions) {
      const key = `users/${userId}/logo.${extension}`;
      if ((await deps.storage.objectSize(key)) !== null) return { url: await deps.storage.signGet(key) };
    }
    return { url: null };
  }
  const extension = typeof body.mime === "string" ? logoTypes.get(body.mime) : undefined;
  if (!extension || !logoExtensions.has(extension)) invalid();
  const path = `users/${userId}/logo.${extension}`;
  if (step === "sign") {
    const size = body.size;
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > LOGO_MAX_BYTES) invalid();
    return { url: await deps.storage.signPut(path, body.mime as string, size) };
  }
  if (step === "finish") {
    const size = await deps.storage.objectSize(path);
    if (size === null || size < 1 || size > LOGO_MAX_BYTES) {
      if (size !== null) await deps.storage.deleteObject(path).catch(() => undefined);
      throw new Error(size === null ? "upload_incomplete" : "invalid_request");
    }
    await keep(path);
    return { logo: true };
  }
  invalid();
}

export function videoUploadHandler(deps: Dependencies) {
  return async (request: Request) => {
    const origin = request.headers.get("Origin") ?? "";
    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
    const send = (status: number, body?: Record<string, unknown>) => body
      ? Response.json(body, { status, headers })
      : new Response(null, { status, headers });
    const fail = (status: number, error: string) => send(status, { error });
    if (!deps.origins.has(origin)) return fail(403, "origin");
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    if (request.method === "OPTIONS") return send(204);
    if (request.method !== "POST") return fail(405, "method");

    const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_.-]{10,8192})$/)?.[1];
    if (!token) return fail(401, "session");
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return fail(400, "invalid_request");
    const reader = request.body?.getReader();
    if (!reader) return fail(400, "invalid_request");
    let body: Record<string, unknown>;
    try {
      const decoder = new TextDecoder();
      let size = 0;
      let text = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBodyBytes) {
          void reader.cancel().catch(() => undefined);
          return fail(413, "body");
        }
        text += decoder.decode(value, { stream: true });
      }
      const parsed: unknown = JSON.parse(text + decoder.decode());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(400, "invalid_request");
      body = parsed as Record<string, unknown>;
    } catch {
      return fail(400, "invalid_request");
    } finally {
      reader.releaseLock();
    }

    try {
      const userId = await deps.userId(token);
      if (!userId) return fail(401, "session");
      if (body.action === "start") return send(200, await start(deps, userId, body));
      if (body.action === "sign") return send(200, await sign(deps, userId, body));
      if (body.action === "finish") return send(200, await finish(deps, userId, body));
      if (body.action === "result") return send(200, await result(deps, userId, body));
      if (body.action === "live") return send(200, await live(deps, userId, body));
      if (body.action === "answer") return send(200, await answer(deps, userId, body));
      if (body.action === "settings") return send(200, await settings(deps, userId, body));
      if (body.action === "logo") return send(200, await logo(deps, userId, body));
      if (body.action === "change") return send(200, await change(deps, userId, body));
      if (body.action === "warm") return send(200, await warm(deps, userId));
      if (body.action === "delete") {
        await remove(deps, userId, body);
        return send(204);
      }
      return fail(400, "invalid_request");
    } catch (error) {
      const code = error instanceof Error && statuses.has(error.message) ? error.message : "unavailable";
      if (code === "unavailable") console.error("Video upload request failed");
      return fail(statuses.get(code) ?? 503, code);
    }
  };
}
