// A creator's own styles: made from a video, a picture or a link, private to them. Calls go to the `templates` Edge Function
// (the own_* actions); the helpers around them are pure so the screens and the tests share one set of rules and copy.
import type { VideoStyle } from "./editor-data.ts";
import { uploadParts } from "./part-upload.ts";
import { callTemplates, safeLink, TemplateError } from "./team-templates.ts";

export const MAX_OWN_VIDEO_BYTES = 300 * 1024 * 1024;
export const MAX_OWN_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_OWN_NAME = 40;
export const MAX_LINK_CHARS = 600;
export const OWN_POLL_MS = 4000;
export const OWN_ACCEPT = "video/mp4,video/quicktime,video/webm,video/x-m4v,image/jpeg,image/png,image/webp,.mp4,.mov,.webm,.m4v,.jpg,.jpeg,.png,.webp";

export type OwnFailCode = "link_failed" | "link_private" | "link_too_long" | "link_not_video" | "make_failed";
export type OwnRun = { status: string; step: string | null; failCode: OwnFailCode | null; site: string | null };
export type OwnStyle = {
  id: string;
  // The style id sent with a video ("t-u-…").
  slug: string;
  name: string;
  ready: boolean;
  referenceKind: "video" | "image";
  tries: number;
  canRetry: boolean;
  poster: string | null;
  loop: string | null;
  run: OwnRun | null;
};
export type NewOwnStyle = Pick<OwnStyle, "id" | "slug">;
// What the picker and the Style tile show for one own style.
export type OwnState = "making" | "ready" | "failed";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const failCodes = new Set<string>(["link_failed", "link_private", "link_too_long", "link_not_video", "make_failed"]);

export function parseOwnStyles(value: unknown): OwnStyle[] {
  if (!isRecord(value) || !Array.isArray(value.styles)) throw new TemplateError("");
  return value.styles.flatMap((item): OwnStyle[] => {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.slug !== "string" || typeof item.name !== "string") return [];
    const run = isRecord(item.run) && typeof item.run.status === "string"
      ? {
        status: item.run.status,
        step: typeof item.run.step === "string" ? item.run.step : null,
        failCode: typeof item.run.failCode === "string" && failCodes.has(item.run.failCode) ? item.run.failCode as OwnFailCode : null,
        site: typeof item.run.site === "string" ? item.run.site : null,
      }
      : null;
    return [{
      id: item.id, slug: item.slug, name: item.name, ready: item.ready === true,
      referenceKind: item.referenceKind === "image" ? "image" : "video",
      tries: typeof item.tries === "number" ? item.tries : 1, canRetry: item.canRetry === true,
      poster: safeLink(item.poster), loop: safeLink(item.loop), run,
    }];
  });
}

// A style without a run is a file whose upload never finished: nothing is making it. (While this page uploads it, the page knows.)
export function ownStateOf(style: Pick<OwnStyle, "ready" | "run">): OwnState {
  if (style.ready) return "ready";
  return !style.run || style.run.status === "failed" ? "failed" : "making";
}

export const anyMaking = (styles: readonly OwnStyle[]) => styles.some((style) => ownStateOf(style) === "making");

// The make steps, in the order the editing server writes them. The line under a style that is being made.
export function makingLine(style: Pick<OwnStyle, "run">): string {
  const step = style.run?.step?.trim();
  return `Making your style · ${step || "Waiting to start"}`;
}

// The style a video is sent with. A style that is still being made has no version yet; the video waits for it.
export function ownToVideoStyle(style: OwnStyle): VideoStyle {
  return { id: style.slug, label: style.name, poster: style.poster ?? "", clip: style.loop ?? "", own: true };
}

// A style this page has just started, shown before the list has it. A file has no run until its upload is done.
export function startedOwnStyle({ id, slug }: NewOwnStyle, name: string, queued: boolean): OwnStyle {
  return {
    id, slug, name, ready: false, referenceKind: "video", tries: 1, canRetry: false, poster: null, loop: null,
    run: queued ? { status: "queued", step: null, failCode: null, site: null } : null,
  };
}

// The list is read every few seconds while a style is being made, and each answer signs the pictures and loops again. The address
// that is already on screen stays, so nothing is loaded twice.
export function keepLinks(previous: readonly OwnStyle[], next: readonly OwnStyle[]): OwnStyle[] {
  const file = (link: string) => link.split("?")[0];
  const same = (before: string | null | undefined, now: string | null) => (before && now && file(before) === file(now) ? before : now);
  const old = new Map(previous.map((item) => [item.id, item]));
  return next.map((item) => ({ ...item, poster: same(old.get(item.id)?.poster, item.poster), loop: same(old.get(item.id)?.loop, item.loop) }));
}

// "My style 1": the first number that is not in use.
export function defaultOwnName(styles: readonly Pick<OwnStyle, "name">[]): string {
  const taken = new Set(styles.map((style) => style.name));
  for (let n = 1; n <= styles.length + 1; n += 1) if (!taken.has(`My style ${n}`)) return `My style ${n}`;
  return "My style";
}

// There is no limit on how many styles a creator makes. The add controls are off only while this browser is sending an upload.
export const ownLimitsLine = (count: number) => (count > 0 ? `You have ${count} ${count === 1 ? "style" : "styles"}.` : "");

// ---- links ----

// Enabled once the text looks like an https address. The server does the real check and says which site it is.
export function linkLooksValid(text: string): boolean {
  const value = text.trim();
  if (value === "" || [...value].length > MAX_LINK_CHARS) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".");
  } catch {
    return false;
  }
}

// People often paste an address without "https://". It is added once, and only when that makes a valid link.
export function normalizeLink(text: string): string {
  const value = text.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  return linkLooksValid(`https://${value}`) ? `https://${value}` : value;
}

const sites: ReadonlyArray<readonly [readonly string[], string]> = [
  [["instagram.com"], "Instagram"], [["tiktok.com"], "TikTok"], [["youtube.com", "youtu.be"], "YouTube"], [["x.com", "twitter.com"], "X"],
  [["facebook.com", "fb.watch"], "Facebook"], [["vimeo.com"], "Vimeo"], [["linkedin.com"], "LinkedIn"],
];

// The same rule the server applies: a link from a site the engine can read, or straight to an .mp4, .mov or .webm file.
// Anything else is refused here, before a style is made.
export function linkSupported(text: string): boolean {
  if (!linkLooksValid(normalizeLink(text))) return false;
  try {
    const url = new URL(normalizeLink(text));
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    return sites.some(([domains]) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)))
      || /\.(mp4|mov|webm)$/.test(url.pathname.toLowerCase());
  } catch {
    return false;
  }
}

export const UNSUPPORTED_LINK = "That link isn’t a video we can read. Paste a Reels, TikTok, Shorts or YouTube link, or upload the video file.";

// The video site a link belongs to; null for any other address.
export function videoSiteOf(text: string): string | null {
  try {
    const host = new URL(normalizeLink(text)).hostname.toLowerCase();
    return sites.find(([domains]) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)))?.[1] ?? null;
  } catch {
    return null;
  }
}

// The site name for the line "Getting the video from Instagram…". The server decides; this only labels the wait.
export const siteOfLink = (text: string): string => videoSiteOf(text) ?? "the link";

// The picker's notice for each way a link can fail, with the site named when the server knows it.
export function failureText(code: OwnFailCode | null, site: string | null): string {
  const from = site && site !== "the link" ? site : "this link";
  switch (code) {
    case "link_private": return "This video is private or needs a login. Save it and upload the file instead.";
    case "link_too_long": return "This video is longer than 3 minutes. Pick a shorter one, or upload just the part you like.";
    case "link_not_video": return "That link isn’t a video we can read. Try a Reels, TikTok, Shorts or YouTube link, or upload the file.";
    case "link_failed": return `We couldn’t get this video from ${from}. Save it to your phone or computer and upload the file instead.`;
    default: return "We couldn’t make a style from this video. Try another one.";
  }
}

// A link problem lets the creator fall back to the file; "make_failed" is about the video itself, so it does not.
export const failureOffersUpload = (code: OwnFailCode | null) => code !== null && code !== "make_failed";

export const UNFINISHED_UPLOAD = "The upload didn’t finish. Upload the file again.";

// Why one style failed, and whether a file is the way on (also when it can't be tried again).
export const ownFailure = (style: Pick<OwnStyle, "run">) => (style.run ? failureText(style.run.failCode, style.run.site) : UNFINISHED_UPLOAD);
export const ownNeedsFile = (style: Pick<OwnStyle, "run" | "canRetry">) => !style.run || !style.canRetry || failureOffersUpload(style.run.failCode);

// ---- files ----

const fileTypes = new Map([
  ["video/mp4", "mp4"], ["video/quicktime", "mov"], ["video/webm", "webm"], ["video/x-m4v", "m4v"],
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
]);
const extensionTypes = new Map<string, string>([...[...fileTypes].map(([mime, extension]): [string, string] => [extension, mime]), ["jpeg", "image/jpeg"]]);

// The type the server accepts, from the browser's type or (when it is empty) the extension.
export function ownMime(file: { name: string; type: string }): string | null {
  if (fileTypes.has(file.type)) return file.type;
  if (file.type !== "") return null;
  return extensionTypes.get(file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()) ?? null;
}

export const isImageMime = (mime: string) => mime.startsWith("image/");

export function checkOwnFile(file: { name: string; type: string; size: number }): string {
  const mime = ownMime(file);
  if (!mime) return "Choose an mp4, mov, webm or m4v video, or a jpg, png or webp picture.";
  if (file.size < 1) return "That file is empty.";
  if (isImageMime(mime) ? file.size > MAX_OWN_IMAGE_BYTES : file.size > MAX_OWN_VIDEO_BYTES) {
    return isImageMime(mime) ? "Pictures can be up to 15 MB." : "Videos can be up to 300 MB.";
  }
  return "";
}

// ---- calls ----

export async function listOwnStyles(userId: string): Promise<OwnStyle[]> {
  return parseOwnStyles(await callTemplates(userId, { action: "own_list" }));
}

function parseCreated(data: unknown): NewOwnStyle {
  if (!isRecord(data) || typeof data.id !== "string" || typeof data.slug !== "string") throw new TemplateError("");
  return { id: data.id, slug: data.slug };
}

export async function createOwnFromLink(userId: string, name: string, url: string): Promise<NewOwnStyle> {
  return parseCreated(await callTemplates(userId, { action: "own_create", name, url: normalizeLink(url) }));
}

function parseSigned(value: unknown, size: number) {
  const partSize = isRecord(value) ? value.partSize : undefined;
  const raw = isRecord(value) ? value.urls : undefined;
  if (typeof partSize !== "number" || !Number.isSafeInteger(partSize) || partSize <= 0 || !Array.isArray(raw)) throw new TemplateError("");
  const urls = raw.filter((item): item is string => typeof item === "string");
  if (urls.length !== raw.length || urls.length !== Math.ceil(size / partSize)) throw new TemplateError("");
  return { partSize, urls };
}

// Plans the style, uploads the file part by part, finishes it (which queues the make).
// `onCreated` gets the style as soon as it exists, before its file is up.
export async function createOwnFromFile(
  userId: string,
  input: { name: string; file: File },
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  onCreated: (style: NewOwnStyle) => void,
): Promise<void> {
  const mime = ownMime(input.file);
  if (!mime) throw new TemplateError("invalid_request");
  const created = parseCreated(await callTemplates(userId, { action: "own_create", name: input.name, mime, size: input.file.size }));
  onCreated(created);
  const { id } = created;
  const signFile = async () => parseSigned(await callTemplates(userId, { action: "own_sign", template: id }), input.file.size);
  const plan = await signFile();
  await uploadParts({
    file: input.file, partSize: plan.partSize, urls: plan.urls, resign: async () => (await signFile()).urls, signal,
    onBytes: (sent) => onProgress(Math.min(1, sent / input.file.size)),
  }).catch((failure: unknown) => {
    if (signal.aborted) throw failure;
    throw new TemplateError("upload_incomplete");
  });
  await callTemplates(userId, { action: "own_finish", template: id }, 60_000);
}

export const retryOwnStyle = async (userId: string, template: string) => {
  await callTemplates(userId, { action: "own_retry", template });
};
export const removeOwnStyle = async (userId: string, template: string) => {
  await callTemplates(userId, { action: "own_remove", template });
};
