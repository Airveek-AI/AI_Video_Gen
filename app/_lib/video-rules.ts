export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 524288000;
export const MAX_PROMPT = 4000;
export const MAX_CHANGE = 1000;

export type VideoQuality = "normal" | "medium" | "high";
export const qualities: { id: VideoQuality; label: string; hint: string }[] = [
  { id: "normal", label: "Normal", hint: "Good for most videos" },
  { id: "medium", label: "Medium", hint: "Smarter planning" },
  { id: "high", label: "High quality", hint: "Best planning, slower" },
];

export type VideoStatus = "uploading" | "queued" | "processing" | "done" | "failed";

export const MEDIA_TYPES = [
  "video/mp4", "video/quicktime", "video/webm", "video/x-m4v",
  "audio/mpeg", "audio/wav", "audio/mp4",
  "image/png", "image/jpeg", "image/webp", "image/gif", "image/heic", "image/avif",
] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

const byType = new Map<string, MediaType>([
  ...MEDIA_TYPES.map((type): [string, MediaType] => [type, type]),
  ["audio/x-wav", "audio/wav"],
  ["audio/wave", "audio/wav"],
  ["audio/x-m4a", "audio/mp4"],
  ["audio/mp3", "audio/mpeg"],
  ["image/jpg", "image/jpeg"],
]);

const byExtension = new Map<string, MediaType>([
  ["mov", "video/quicktime"],
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["m4v", "video/x-m4v"],
  ["mp3", "audio/mpeg"],
  ["wav", "audio/wav"],
  ["m4a", "audio/mp4"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
  ["gif", "image/gif"],
  ["heic", "image/heic"],
  ["avif", "image/avif"],
]);

export type DraftFile = { name: string; size: number; type: string };

export function mediaType(file: Pick<DraftFile, "name" | "type">): MediaType | null {
  const fromType = byType.get(file.type.trim().toLowerCase());
  if (fromType) return fromType;
  const dot = file.name.lastIndexOf(".");
  if (dot < 0) return null;
  return byExtension.get(file.name.slice(dot + 1).toLowerCase()) ?? null;
}

// Enter (or Send) with no files while a change of this chat is being made: what to say instead of asking for a video.
export const CHANGE_RUNNING_TEXT = "A change is being made. Send your next one when it’s ready.";
export function sendWhileBusyText({ fileCount, changeRunning }: { fileCount: number; changeRunning: boolean }): string | null {
  return fileCount === 0 && changeRunning ? CHANGE_RUNNING_TEXT : null;
}

export function checkDraft({ prompt, files }: { prompt: string; files: DraftFile[] }): string | null {
  if (!files.some((file) => mediaType(file)?.startsWith("video/"))) return "Add a video to start.";
  if (files.length > MAX_FILES) return "Add up to 10 files.";
  if (files.some((file) => file.size === 0)) return "One of these files is empty.";
  if (files.some((file) => file.size > MAX_FILE_BYTES)) return "Files can be up to 500 MB each.";
  if (files.some((file) => mediaType(file) === null)) return "Choose a video, image, or audio file.";
  if (Array.from(prompt.trim()).length > MAX_PROMPT) return "Keep your prompt under 4,000 characters.";
  return null;
}

export function statusText(status: VideoStatus): string {
  switch (status) {
    case "uploading": return "Upload not finished";
    case "queued": return "In line";
    case "processing": return "Editing";
    case "done": return "Ready";
    case "failed": return "Couldn’t finish";
  }
}

export function isActive(status: VideoStatus) {
  return status === "queued" || status === "processing";
}

// Shown when a change that carried quick edits is refused as malformed (the upload text for invalid_request does not fit).
export const EDIT_INVALID_TEXT = "That edit can’t be applied. Reload the page and try again.";
export const TIMELINE_RELOAD_TEXT = "This editor is out of date. Reload the page.";
export const TIMELINE_LOAD_TEXT = "Couldn’t load the timeline.";

// How many videos and changes one person may make in 24 hours. The database enforces it (airveek_daily_video_limit); this only words the message.
export const DAILY_VIDEO_LIMIT = 50;

export function videoErrorText(message: string): string {
  switch (message) {
    case "video_limit": return "You already have 3 videos in progress. Wait for one to finish, or delete one.";
    case "daily_limit": return `You’ve reached today’s limit of ${DAILY_VIDEO_LIMIT} videos and changes. You can make more tomorrow.`;
    case "storage_limit": return "Your storage is full. Delete a video and try again.";
    case "invalid_request": return "We couldn’t accept these files. Check them and try again.";
    case "upload_incomplete": return "The upload didn’t finish. Try again.";
    case "file_too_large": return "This file is too large to upload. Try a smaller one.";
    case "not_changeable": return "This video can’t be changed any more. Upload the clip again to make a new one.";
    case "style_unavailable": return "This style isn’t available any more. Pick another one.";
    case "stale_selection": return "This version changed. Select again.";
    case "video_busy": return "This video is being edited right now. Try again when it’s done.";
    case "storage_full": return "Airveek is full right now. Please try again later.";
    case "style_unavailable": return "That style isn’t available any more. Pick another style and try again.";
    case "session": return "Your session has ended. Sign in and try again.";
    default: return "Something went wrong. Try again.";
  }
}

export const MAX_TOTAL_SECONDS = 600;
const SECONDS_TEXT = /^\d+(\.\d+)?$/;

// Numeric columns can arrive as numbers or as strings. Returns undefined for anything else.
export function parseSeconds(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  if (typeof value === "string" && SECONDS_TEXT.test(value)) return Number(value);
  return undefined;
}

export function totalLengthError(durations: readonly (number | null)[]): string | null {
  const total = durations.reduce<number>((sum, seconds) => sum + (seconds ?? 0), 0);
  // The tolerance keeps float addition noise (599.9 + 0.1) from failing an exact 10 minutes.
  return total - MAX_TOTAL_SECONDS > 0.001 ? "Your videos can be up to 10 minutes long in total." : null;
}

export function timeText(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
