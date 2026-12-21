import type { ChangeSpec, ChangeSpecV2 } from "./edit-tray";
import { getEmailAuth } from "./email-auth";
import { uploadParts } from "./part-upload";
import { parseFeelQuestion, type FeelQuestion } from "./video-feel";
import type { ServerQuestion } from "./video-questions";
import { parseReport, splitStep, type ChangeReport, type NoteProgress } from "./notes";
import { parseLiveLinks, type LiveLinks } from "./live-pack";
import { parseTimeline, timelineVersionOf, TIMELINE_VERSION, type Timeline } from "./timeline";
import { isStaleUpload, STALE_UPLOAD_TEXT } from "./upload-health";
import { EDIT_INVALID_TEXT, mediaType, parseSeconds, qualities, TIMELINE_LOAD_TEXT, TIMELINE_RELOAD_TEXT, videoErrorText, type VideoQuality, type VideoStatus } from "./video-rules";

export type Video = {
  id: string;
  title: string;
  prompt: string;
  style: string | null;
  status: VideoStatus;
  step: string | null;
  error: string | null;
  createdAt: string;
  notes: string | null;
  resultSeconds: number | null;
  originalsRemoved: boolean;
  files: { name: string; size: number }[];
  answers: Record<string, string>;
  questions: ServerQuestion[] | null;
  // The feel question of a vague request (feel-first brief); null when none was asked or the database has no column yet.
  feelQuestion: FeelQuestion | null;
  // Changes whenever the draft picture changes; the picture itself is read separately.
  previewAt: string | null;
  // The version this one was made from, the first version of its chat, and whether it can be changed in the chat.
  parent: string | null;
  root: string | null;
  changeable: boolean;
  // How strong the planning is; normal when the database does not say.
  quality: VideoQuality;
  // What the engine says about each note of a change (and the version's name); null on a first video, an older version or when it was not written.
  report: ChangeReport | null;
  // Which notes of a change in the making are over and which one is being worked on (the worker puts it after the step text); null when it says nothing.
  noteProgress?: NoteProgress | null;
};

// `proxy` (the light preview) and `frames` (one picture per graphic) are only there for versions made with them.
export type VideoResult = { watch: string; download: string; proxy: string | null; frames: string | null };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

type Row = Record<string, unknown>;
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const isStatus = (value: unknown): value is VideoStatus =>
  value === "uploading" || value === "queued" || value === "processing" || value === "done" || value === "failed";
const listError = () => new Error("Couldn’t load your videos.");
const isNullableString = (value: unknown): value is string | null => value === null || typeof value === "string";

function client() {
  const auth = getEmailAuth();
  if (!auth) throw new Error("Videos are not available on this deployment yet.");
  return auth;
}

function parseFile(value: unknown) {
  if (!isRecord(value) || typeof value.file_name !== "string" || typeof value.size !== "number" || !Number.isSafeInteger(value.size)
    || typeof value.position !== "number" || !isNullableString(value.removed_at)) throw listError();
  return { name: value.file_name, size: value.size, position: value.position, removed: value.removed_at !== null };
}

// Answers are text by key; anything else is ignored.
function parseAnswers(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

// Questions from the video are used only when every one is well formed; otherwise none are shown.
function parseQuestions(value: unknown): ServerQuestion[] | null {
  if (!Array.isArray(value)) return null;
  const parsed: ServerQuestion[] = [];
  for (const item of value) {
    if (!isRecord(item) || (item.id !== "q1" && item.id !== "q2" && item.id !== "q3") || (item.kind !== "name" && item.kind !== "choice")
      || typeof item.text !== "string" || !Array.isArray(item.options) || !item.options.every((option) => typeof option === "string")) return null;
    parsed.push({
      id: item.id, kind: item.kind, text: item.text, options: item.options as string[],
      ...(typeof item.heard === "string" ? { heard: item.heard } : {}),
    });
  }
  return parsed.length > 0 ? parsed : null;
}

function parseVideo(value: unknown): Video {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.title !== "string" || typeof value.prompt !== "string"
    || !(value.style === null || typeof value.style === "string") || !isStatus(value.status)
    || !(value.step === null || typeof value.step === "string") || !(value.error === null || typeof value.error === "string")
    || typeof value.created_at !== "string" || !isNullableString(value.notes) || !Array.isArray(value.airveek_video_files)) throw listError();
  const resultSeconds = parseSeconds(value.result_seconds);
  if (resultSeconds === undefined) throw listError();
  const split = splitStep(value.step as string | null);
  const parsed = value.airveek_video_files.map(parseFile).sort((a, b) => a.position - b.position);
  // An upload with no progress for 60 minutes is shown as failed (the database stops counting it at the same time).
  const stale = isStaleUpload(value.status, typeof value.updated_at === "string" ? value.updated_at : value.created_at);
  return {
    id: value.id, title: value.title, prompt: value.prompt, style: value.style, status: stale ? "failed" : value.status,
    step: split.text, noteProgress: split.progress, error: stale ? STALE_UPLOAD_TEXT : value.error, createdAt: value.created_at, notes: value.notes, resultSeconds,
    originalsRemoved: parsed.length > 0 && parsed.every((file) => file.removed),
    files: parsed.map(({ name, size }) => ({ name, size })),
    // Missing when the database has not got the question columns yet (the list falls back to the old columns).
    answers: parseAnswers(value.answers),
    questions: parseQuestions(value.questions),
    feelQuestion: parseFeelQuestion(value.feel_question),
    previewAt: typeof value.preview_at === "string" ? value.preview_at : null,
    parent: typeof value.parent === "string" ? value.parent : null,
    root: typeof value.root === "string" ? value.root : null,
    changeable: value.changeable === true,
    quality: qualities.find((item) => item.id === value.quality)?.id ?? "normal",
    report: parseReport(value.change_report),
  };
}

const videoColumns = "id,title,prompt,style,status,step,error,created_at,updated_at,notes,result_seconds";
const questionColumns = `${videoColumns},answers,questions,preview_at`;
const changeColumns = `${questionColumns},parent,root,changeable`;
const qualityColumns = `${changeColumns},quality`;
const feelColumns = `${qualityColumns},feel_question`;
const reportColumns = `${feelColumns},change_report`;

function videoQuery(userId: string, signal: AbortSignal, columns: string) {
  return client()
    .from("airveek_videos")
    .select(`${columns},airveek_video_files(file_name,size,position,removed_at)`)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("position", { referencedTable: "airveek_video_files" })
    .limit(50)
    .abortSignal(signal);
}

// Falls back one set of columns at a time when the database does not have them yet. Without the change columns no change is offered.
export async function listVideos(userId: string, signal: AbortSignal): Promise<{ videos: Video[]; questions: boolean }> {
  const columnSets = [reportColumns, feelColumns, qualityColumns, changeColumns, questionColumns, videoColumns];
  let level = 0;
  let result = await videoQuery(userId, signal, columnSets[level]!);
  while (result.error?.code === "42703" && level < columnSets.length - 1) {
    level += 1;
    result = await videoQuery(userId, signal, columnSets[level]!);
  }
  const { data, error } = result;
  if (error || !Array.isArray(data)) throw listError();
  // Rows with a status this UI does not know (such as 'deleting') are skipped, not fatal.
  return { videos: data.filter((row) => isRecord(row) && isStatus(row.status)).map(parseVideo), questions: level < columnSets.length - 1 };
}

// The draft picture of one video. Read on its own, only when it changed; null when there is none.
export async function loadPreview(userId: string, id: string, signal: AbortSignal): Promise<string | null> {
  const { data, error } = await client()
    .from("airveek_videos")
    .select("preview")
    .eq("id", id)
    .eq("user_id", userId)
    .abortSignal(signal)
    .maybeSingle();
  if (error || !isRecord(data) || typeof data.preview !== "string") return null;
  return data.preview.startsWith("data:image/jpeg;base64,") ? data.preview : null;
}

// The editable timeline and the strip picture of one version. Both are null for versions made before the editor existed.
export async function loadTimeline(userId: string, id: string, signal: AbortSignal): Promise<{ timeline: Timeline | null; strip: string | null }> {
  const { data, error } = await client()
    .from("airveek_videos")
    .select("timeline,strip")
    .eq("id", id)
    .eq("user_id", userId)
    .abortSignal(signal)
    .maybeSingle();
  if (error || (data !== null && !isRecord(data))) throw new Error(TIMELINE_LOAD_TEXT);
  if (!data || data.timeline === null || data.timeline === undefined) return { timeline: null, strip: null };
  if (timelineVersionOf(data.timeline) !== TIMELINE_VERSION) throw new Error(TIMELINE_RELOAD_TEXT);
  const timeline = parseTimeline(data.timeline);
  if (!timeline) throw new Error(TIMELINE_LOAD_TEXT);
  const strip = typeof data.strip === "string" && data.strip.startsWith("data:image/jpeg;base64,") ? data.strip : null;
  return { timeline, strip };
}

// Makes a new version of a finished video in its chat. Returns the id of the new version.
// `spec` carries the quick edits and the selected target; without it the change works as before.
export async function changeVideo(userId: string, parentId: string, text: string, spec?: ChangeSpec | ChangeSpecV2): Promise<string> {
  let data: unknown;
  try {
    data = await callVideoFunction(userId, { action: "change", video: parentId, text, ...(spec ? { spec } : {}) }, 30_000);
  } catch (failure) {
    if (spec && failure instanceof Error && failure.message === videoErrorText("invalid_request")) throw new Error(EDIT_INVALID_TEXT);
    throw failure;
  }
  if (!isRecord(data) || typeof data.id !== "string") throw new Error(videoErrorText(""));
  return data.id;
}

// Tells the server an editor is open so the engine stays awake. At most once per 2 minutes, only while the tab is visible, never throws.
const WARM_EVERY_MS = 120_000;
let lastWarm = 0;
export async function warmEngine(userId: string, now: number = Date.now()): Promise<void> {
  try {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    if (now - lastWarm < WARM_EVERY_MS) return;
    lastWarm = now;
    await callVideoFunction(userId, { action: "warm" }, 15_000);
  } catch {
    // Warming is only a hint; a failure must never reach the editor.
  }
}

// Saves answers to the first questions or to the video's own questions. The server merges them.
export async function answerVideo(userId: string, id: string, answers: Record<string, string>): Promise<void> {
  const data = await callVideoFunction(userId, { action: "answer", video: id, answers }, 30_000);
  if (!isRecord(data) || !isRecord(data.answers)) throw new Error(videoErrorText(""));
}

async function accessToken(userId: string): Promise<string> {
  const { data } = await client().auth.getSession();
  const session = data.session;
  if (!session || session.user.id !== userId) throw new Error(videoErrorText("session"));
  return session.access_token;
}

export async function callVideoFunction(userId: string, body: Row, timeoutMs: number): Promise<unknown> {
  if (!url || !publishableKey) throw new Error("Uploads are not available on this deployment yet.");
  const token = await accessToken(userId);
  let response: Response;
  try {
    response = await fetch(`${url}/functions/v1/video-upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new Error(videoErrorText(""));
  }
  if (response.status === 204) return undefined;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(videoErrorText(isRecord(data) && typeof data.error === "string" ? data.error : ""));
  return data;
}

function parseCreated(value: unknown) {
  if (!isRecord(value) || typeof value.id !== "string" || !Array.isArray(value.files)) throw new Error(videoErrorText("invalid_request"));
  const files = value.files.map((item) => {
    if (!isRecord(item) || typeof item.position !== "number") throw new Error(videoErrorText("invalid_request"));
    return { position: item.position };
  }).sort((a, b) => a.position - b.position);
  return { id: value.id, files };
}

function parseSigned(value: unknown, size: number) {
  const partSize = isRecord(value) ? value.partSize : undefined;
  const raw = isRecord(value) ? value.urls : undefined;
  if (typeof partSize !== "number" || !Number.isSafeInteger(partSize) || partSize <= 0 || !Array.isArray(raw)) {
    throw new Error(videoErrorText("invalid_request"));
  }
  const urls = raw.filter((item): item is string => typeof item === "string");
  if (urls.length !== raw.length || urls.length !== Math.ceil(size / partSize)) throw new Error(videoErrorText("invalid_request"));
  return { partSize, urls };
}

const abortError = () => new DOMException("Upload cancelled.", "AbortError");

type SendInput = {
  userId: string;
  prompt: string;
  style: string | undefined;
  // The version of the team template the style names (style id "t-…"); the server pins it. None for built-in styles.
  templateVersion?: number;
  quality: VideoQuality;
  // The chat the upload is sent in (its first video's id); the new video joins it. None starts a new chat.
  chat?: string;
  // The Explore share whose style this video uses ("Use this style"); the server counts it as one use.
  styleSource?: string;
  files: File[];
  signal: AbortSignal;
  onCreated: (id: string) => void;
  onProgress: (progress: number) => void;
};

export async function sendVideo({ userId, prompt, style, templateVersion, quality, chat, styleSource, files, signal, onCreated, onProgress }: SendInput): Promise<string> {
  const mimes = files.map((file) => {
    const mime = mediaType(file);
    if (!mime) throw new Error(videoErrorText("invalid_request"));
    return mime;
  });

  // No abort signal on this call: a row it creates must be cleaned up below, and an aborted call would hide its id.
  const created = parseCreated(await callVideoFunction(userId, {
    action: "start",
    prompt,
    style: style ?? null,
    ...(style && templateVersion !== undefined ? { templateVersion } : {}),
    quality,
    ...(chat ? { chat } : {}),
    ...(styleSource ? { styleSource } : {}),
    files: files.map((file, index) => ({ name: file.name, size: file.size, mime: mimes[index] })),
  }, 30_000));
  onCreated(created.id);

  const total = files.reduce((sum, file) => sum + file.size, 0);
  let completed = 0;
  let reported = 0;
  const report = (bytes: number) => {
    const next = Math.max(reported, Math.min(1, bytes / total));
    if (next === reported) return;
    reported = next;
    onProgress(next);
  };

  try {
    if (created.files.length !== files.length || created.files.some((target, index) => target.position !== index)) {
      throw new Error(videoErrorText("invalid_request"));
    }
    report(0);
    for (const [index, file] of files.entries()) {
      if (signal.aborted) throw abortError();
      const base = completed;
      const signFile = async () => parseSigned(await callVideoFunction(userId, { action: "sign", video: created.id, position: index }, 30_000), file.size);
      const plan = await signFile();
      await uploadParts({
        file,
        partSize: plan.partSize,
        urls: plan.urls,
        resign: async () => (await signFile()).urls,
        signal,
        onBytes: (sent) => report(base + sent),
      }).catch((failure: unknown) => {
        if (signal.aborted) throw failure;
        throw new Error(videoErrorText("upload_incomplete"));
      });
      completed += file.size;
      report(completed);
    }
    await callVideoFunction(userId, { action: "finish", video: created.id }, 60_000);
    return created.id;
  } catch (failure) {
    await deleteVideo(userId, created.id).catch(() => undefined);
    throw failure;
  }
}

// Links are valid for one hour. Plain http is allowed only for a local development server.
function safeUrl(value: unknown): string {
  if (typeof value !== "string") throw new Error(videoErrorText(""));
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(videoErrorText(""));
  }
  const local = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (parsed.protocol === "https:" || (parsed.protocol === "http:" && local)) return value;
  throw new Error(videoErrorText(""));
}

// An optional link: anything missing or unsafe is simply not there, so the editor falls back to the full file.
function optionalUrl(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    return safeUrl(value);
  } catch {
    return null;
  }
}

// `version` (1, 2, ...) puts the version in the download name, so each version saves as its own file.
export async function getResult(userId: string, id: string, version?: number): Promise<VideoResult> {
  const data = await callVideoFunction(userId, { action: "result", video: id, ...(version ? { version } : {}) }, 30_000);
  if (!isRecord(data)) throw new Error(videoErrorText(""));
  return { watch: safeUrl(data.watch), download: safeUrl(data.download), proxy: optionalUrl(data.proxy), frames: optionalUrl(data.frames) };
}

// The signed links of a version's live pack (the film drawn in the browser), 1 hour. Works while the version is still being made, once
// its timeline says the preview is ready (timeline.live), and when it is done.
export async function getLive(userId: string, id: string): Promise<LiveLinks> {
  const links = parseLiveLinks(await callVideoFunction(userId, { action: "live", video: id }, 30_000));
  if (!links) throw new Error(videoErrorText(""));
  return links;
}

export async function deleteVideo(userId: string, id: string): Promise<void> {
  await callVideoFunction(userId, { action: "delete", video: id }, 60_000);
}
