// Explore: finished videos that creators chose to share, so others can watch them and use their style.
// Every call goes to the `explore` Edge Function. Public ids are share ids, never video or user ids.
import { getEmailAuth } from "./email-auth.ts";

export const EXPLORE_PATH = "/explore";
export const EXPLORE_VIDEO_PATH = "/explore/video";

export type ExploreItem = {
  id: string;
  title: string;
  styleId: string | null;
  creator: string;
  // No picture or short clip of the video itself exists yet, so cards show the style's poster under the video.
  posterUrl: string | null;
  previewUrl: string | null;
  // A short-lived link to the video itself, or null when it could not be fetched.
  videoUrl: string | null;
  uses: number;
  likes: number;
  // Whether the signed-in viewer likes it. Always false signed out.
  liked: boolean;
  sharedAt: string;
};
export type ExplorePage = { items: ExploreItem[]; next: string | null };

// The creator's own share of one video. One per family (the first version and every version made from it).
export type ExploreShare = { id: string; videoId: string; family: string };

export const CONSENT_VERSION = "explore-v1";
export const CONSENT_TEXT = "I own this video and everyone in it agreed to be shown. Anyone can watch it on Explore, and others can copy its look (not my footage, voice or words). I can remove it at any time.";
export const MAX_REPORT_NOTE = 500;
export const DEFAULT_CREATOR = "Airveek creator";

export const reportReasons = [
  { id: "me_without_consent", label: "I’m in this video and didn’t agree to it" },
  { id: "nudity", label: "Nudity or sexual content" },
  { id: "violence", label: "Violence or dangerous acts" },
  { id: "hate", label: "Hate or harassment" },
  { id: "spam", label: "Spam or scam" },
  { id: "copyright", label: "It uses my work without permission" },
  { id: "other", label: "Something else" },
] as const;
export type ReportReason = (typeof reportReasons)[number]["id"];

const shareIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isShareId = (value: string) => shareIdPattern.test(value);

export const exploreVideoHref = (id: string) => `${EXPLORE_VIDEO_PATH}?id=${encodeURIComponent(id)}`;
// "Use this style" starts a new video in the editor with the look of this one.
export const styleHref = (item: Pick<ExploreItem, "id" | "styleId">) =>
  `/?${new URLSearchParams({ style_source: item.id, ...(item.styleId ? { style: item.styleId } : {}) })}`;

// "Use this style" needs a style the editor can apply: a library style. A custom look or a team template the viewer cannot use
// has nothing to apply, so the button is hidden for it.
export const canUseStyle = (styleId: string | null, libraryIds: ReadonlySet<string>) => styleId !== null && libraryIds.has(styleId);

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const usesText = (uses: number) => `${uses < 1000 ? uses : compact.format(uses)} ${uses === 1 ? "use" : "uses"}`;
// A like count of 0 shows the heart alone.
export const likesText = (likes: number) => (likes <= 0 ? "" : likes < 1000 ? String(likes) : compact.format(likes));

// Share is enabled only once the creator ticked the box for the current consent text.
export const canShare = (consentVersion: string | null) => consentVersion === CONSENT_VERSION;

// ---------------------------------------------------------------------------------------------------------
// Calls to the `explore` function.

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

type Row = Record<string, unknown>;
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

export function exploreErrorText(code: string): string {
  switch (code) {
    case "session": return "Log in again to continue.";
    case "not_found": return "This video isn’t on Explore anymore.";
    case "not_shareable": return "Only finished videos can be shared.";
    case "rate_limited": return "Too many tries. Wait a little and try again.";
    case "invalid_request": return "Something went wrong. Reload the page and try again.";
    default: return "Couldn’t reach Explore. Check your connection and try again.";
  }
}

// The signed-in viewer's access token, or null when this browser has no session for them.
async function tokenFor(viewer: string | null): Promise<string | null> {
  if (!viewer) return null;
  const auth = getEmailAuth()?.auth;
  if (!auth) return null;
  const { data } = await auth.getSession();
  return data.session && data.session.user.id === viewer ? data.session.access_token : null;
}

// `viewer` is sent as a sign-in when given; `needsUser` refuses the call without one.
async function callExplore(body: Row, viewer: string | null, needsUser = false): Promise<unknown> {
  if (!url || !publishableKey) throw new Error("Explore isn’t available on this deployment yet.");
  const token = await tokenFor(viewer);
  if (needsUser && !token) throw new Error(exploreErrorText("session"));
  let response: Response;
  try {
    response = await fetch(`${url}/functions/v1/explore`, {
      method: "POST",
      headers: { apikey: publishableKey, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error(exploreErrorText(""));
  }
  if (response.status === 204) return undefined;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(exploreErrorText(isRecord(data) && typeof data.error === "string" ? data.error : "")), {
    code: isRecord(data) && typeof data.error === "string" ? data.error : "",
  });
  return data;
}

const codeOf = (error: unknown) => (isRecord(error) && typeof error.code === "string" ? error.code : "");
const badAnswer = () => new Error(exploreErrorText(""));

// Style posters are the app's own files, named by style id.
const posterOf = (styleId: string | null) => (styleId && /^[a-z0-9-]{1,40}$/.test(styleId) ? `/styles/${styleId}.webp` : null);

export function parseItem(value: unknown): ExploreItem {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.title !== "string"
    || !(value.styleId === null || typeof value.styleId === "string") || typeof value.creator !== "string"
    || typeof value.uses !== "number" || typeof value.likes !== "number" || typeof value.liked !== "boolean"
    || typeof value.sharedAt !== "string") throw badAnswer();
  return {
    id: value.id, title: value.title, styleId: value.styleId, creator: value.creator.trim() || DEFAULT_CREATOR,
    posterUrl: posterOf(value.styleId), previewUrl: null, videoUrl: null,
    uses: value.uses, likes: value.likes, liked: value.liked, sharedAt: value.sharedAt,
  };
}

function parseShare(value: unknown): ExploreShare {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.videoId !== "string" || typeof value.family !== "string") throw badAnswer();
  return { id: value.id, videoId: value.videoId, family: value.family };
}

// Links are https, or plain http only for a local development server.
function safeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(value);
    const local = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && local) ? value : null;
  } catch {
    return null;
  }
}

// Short-lived (15 minute) links to the videos, by share id. Shares that are not live are left out.
export async function watchLinks(ids: string[]): Promise<Record<string, string>> {
  const wanted = ids.filter(isShareId);
  if (wanted.length === 0) return {};
  const data = await callExplore({ action: "watch", ids: wanted }, null);
  if (!isRecord(data) || !isRecord(data.urls)) throw badAnswer();
  const links: Record<string, string> = {};
  for (const id of wanted) {
    const link = safeUrl(data.urls[id]);
    if (link) links[id] = link;
  }
  return links;
}

// Videos play when their links come; without links the cards still show.
async function withVideos(items: ExploreItem[]): Promise<ExploreItem[]> {
  const links = await watchLinks(items.map((item) => item.id)).catch(() => ({} as Record<string, string>));
  return items.map((item) => ({ ...item, videoUrl: links[item.id] ?? null }));
}

// Newest first, one page at a time: `before` is the `next` of the page before. The viewer is the signed-in user's id, or null.
export async function listExplore(viewer: string | null = null, before: string | null = null): Promise<ExplorePage> {
  const data = await callExplore({ action: "list", ...(before ? { before } : {}) }, viewer);
  if (!isRecord(data) || !Array.isArray(data.items)) throw badAnswer();
  return { items: await withVideos(data.items.map(parseItem)), next: typeof data.next === "string" ? data.next : null };
}

// Null when the video is not on Explore (never shared, removed, or hidden). The video link is fetched separately.
export async function getExplore(id: string, viewer: string | null = null): Promise<ExploreItem | null> {
  if (!isShareId(id)) return null;
  try {
    const data = await callExplore({ action: "get", id }, viewer);
    if (!isRecord(data)) throw badAnswer();
    return parseItem(data.item);
  } catch (error) {
    if (codeOf(error) === "not_found") return null;
    throw error;
  }
}

// One like per person per video; liking twice changes nothing. Needs a signed-in user.
export async function likeVideo(userId: string, shareId: string): Promise<void> {
  if (!userId) throw new Error("Log in to like videos.");
  await callExplore({ action: "like", id: shareId }, userId, true);
}

export async function unlikeVideo(userId: string, shareId: string): Promise<void> {
  if (!userId) throw new Error("Log in to like videos.");
  await callExplore({ action: "unlike", id: shareId }, userId, true);
}

export async function myShares(userId: string): Promise<ExploreShare[]> {
  const data = await callExplore({ action: "mine" }, userId, true);
  if (!isRecord(data) || !Array.isArray(data.shares)) throw badAnswer();
  return data.shares.map(parseShare);
}

// A newer version replaces the family's share. Refused without the current consent.
export async function shareVideo(userId: string, videoId: string, consentVersion: string | null): Promise<ExploreShare> {
  if (!canShare(consentVersion)) throw new Error("Tick the box to share your video.");
  const data = await callExplore({ action: "share", video: videoId, consent: consentVersion }, userId, true);
  if (!isRecord(data)) throw badAnswer();
  return parseShare(data.share);
}

// Gone from Explore at once.
export async function unshareVideo(userId: string, shareId: string): Promise<void> {
  await callExplore({ action: "unshare", id: shareId }, userId, true);
}

// Works signed out. A signed-in report names the reporter, so it counts once.
export async function reportVideo(shareId: string, reason: ReportReason, note: string, viewer: string | null = null): Promise<void> {
  if (!reportReasons.some((item) => item.id === reason)) throw new Error("Choose a reason.");
  if (Array.from(note).length > MAX_REPORT_NOTE) throw new Error(`Keep your note to ${MAX_REPORT_NOTE} characters or less.`);
  if (!isShareId(shareId)) throw new Error(exploreErrorText("not_found"));
  await callExplore({ action: "report", id: shareId, reason, ...(note ? { note } : {}) }, viewer);
}

// The one-line nudge to share shows once per family.
const nudgeKey = (family: string) => `airveek.shareNudge.${family}`;
export function nudgeDismissed(family: string): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(nudgeKey(family)) !== null;
  } catch {
    return false;
  }
}
export function dismissNudge(family: string) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(nudgeKey(family), "1");
  } catch {
    // Private browsing may refuse storage; the nudge just shows again next time.
  }
}
