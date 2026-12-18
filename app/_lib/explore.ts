// Explore: finished videos that creators chose to share, so others can copy their look.
// Step 1 runs on sample data only. Step 2 replaces the inside of the exported functions with calls to the
// `explore` function; the screens do not change. Public ids are share ids, never video or user ids.

export const EXPLORE_PATH = "/explore";
export const EXPLORE_VIDEO_PATH = "/explore/video";

// The one switch: "sample" keeps everything in this file and in this browser. Step 2 adds "live".
export const EXPLORE_SOURCE: "sample" | "live" = "sample";

export type ExploreItem = {
  id: string;
  title: string;
  styleId: string | null;
  creator: string;
  // No picture or clip of the video itself exists yet, so cards fall back to the style's poster.
  posterUrl: string | null;
  previewUrl: string | null;
  uses: number;
  likes: number;
  // Whether the signed-in viewer likes it. Always false signed out.
  liked: boolean;
  sharedAt: string;
};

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

export const exploreVideoHref = (id: string) => `${EXPLORE_VIDEO_PATH}?id=${encodeURIComponent(id)}`;
// "Use this style" starts a new video in the editor with the look of this one.
export const styleHref = (item: Pick<ExploreItem, "id" | "styleId">) =>
  `/?${new URLSearchParams({ style_source: item.id, ...(item.styleId ? { style: item.styleId } : {}) })}`;

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const usesText = (uses: number) => `${uses < 1000 ? uses : compact.format(uses)} ${uses === 1 ? "use" : "uses"}`;

// Share is enabled only once the creator ticked the box for the current consent text.
export const canShare = (consentVersion: string | null) => consentVersion === CONSENT_VERSION;

// ---------------------------------------------------------------------------------------------------------
// Sample data (Step 1 only). Pictures are the app's own style posters; titles and creators are invented.

const day = 24 * 60 * 60 * 1000;
const sampleRows: [title: string, styleId: string, creator: string, uses: number, likes: number][] = [
  ["Morning routine tips", "daily-diary", "Maya", 1284, 342],
  ["Three-minute pasta sauce", "secret-recipe", "Airveek creator", 412, 128],
  ["How tides really work", "paper-explainer", "Sam", 97, 41],
  ["Desk setup for small rooms", "desk-how-to", "Leo", 2210, 287],
  ["Ask me anything: first job", "paper-qa", "Nina", 38, 9],
  ["Why we sleep less in summer", "quick-class", "Airveek creator", 563, 176],
  ["A poem about rainy buses", "spoken-word", "Ari", 15, 1],
  ["Talking budgets with a friend", "studio-chat", "Jo", 1, 0],
  ["Old games, new tricks", "retro-screen", "Kai", 820, 233],
  ["Best moments from episode 12", "podcast-cut", "Airveek creator", 146, 57],
  ["Learn five words a day", "quick-class", "Rae", 0, 3],
  ["Weekend market haul", "daily-diary", "Maya", 73, 22],
];
const sampleStart = Date.UTC(2026, 11, 16, 12);
export const sampleItems: readonly ExploreItem[] = sampleRows.map(([title, styleId, creator, uses, likes], index) => ({
  id: `sample-${String(index + 1).padStart(2, "0")}`,
  title, styleId, creator, uses, likes, liked: false,
  posterUrl: `/styles/${styleId}.webp`,
  previewUrl: null,
  sharedAt: new Date(sampleStart - index * day * 0.75).toISOString(),
}));

// The creator's own shares in sample mode live in this browser only.
type SampleShare = ExploreShare & { userId: string; item: ExploreItem };
const storeKey = "airveek.explore.sample";
const likesKey = "airveek.explore.sampleLikes";
let memory: SampleShare[] = [];
// Share ids each user likes.
let likeMemory: Record<string, string[]> = {};
let delayMs = 450;

// Tests run without waiting.
export function setSampleDelay(ms: number) {
  delayMs = ms;
}

function readShares(): SampleShare[] {
  if (typeof localStorage === "undefined") return memory;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storeKey) ?? "[]");
    return Array.isArray(parsed) ? parsed as SampleShare[] : [];
  } catch {
    return [];
  }
}

function writeShares(shares: SampleShare[]) {
  memory = shares;
  if (typeof localStorage !== "undefined") localStorage.setItem(storeKey, JSON.stringify(shares));
}

function readLikes(): Record<string, string[]> {
  if (typeof localStorage === "undefined") return likeMemory;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(likesKey) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, string[]> : {};
  } catch {
    return {};
  }
}

function writeLikes(likes: Record<string, string[]>) {
  likeMemory = likes;
  if (typeof localStorage !== "undefined") localStorage.setItem(likesKey, JSON.stringify(likes));
}

// The stored count plus every like made in this browser; liked is for the given viewer only.
function withLikes(item: ExploreItem, viewer: string | null, likes = readLikes()): ExploreItem {
  const extra = Object.values(likes).filter((ids) => ids.includes(item.id)).length;
  return { ...item, likes: item.likes + extra, liked: viewer !== null && (likes[viewer] ?? []).includes(item.id) };
}

// In development, `?explore_state=loading|empty|error` shows that state of the Explore pages.
type SampleState = "loading" | "empty" | "error" | null;
function sampleState(): SampleState {
  if (process.env.NODE_ENV !== "development" || typeof location === "undefined") return null;
  const state = new URLSearchParams(location.search).get("explore_state");
  return state === "loading" || state === "empty" || state === "error" ? state : null;
}

async function wait(): Promise<void> {
  if (EXPLORE_SOURCE === "live") throw new Error("Explore isn’t connected yet.");
  const state = sampleState();
  if (state === "loading") await new Promise<never>(() => {});
  if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  if (state === "error") throw new Error("Couldn’t load Explore.");
}

const newId = () => globalThis.crypto?.randomUUID?.() ?? `share-${Date.now()}-${Math.random().toString(36).slice(2)}`;

// ---------------------------------------------------------------------------------------------------------
// The data layer. Step 2 replaces the inside of these functions.

// Newest first. The viewer is the signed-in user's id, or null.
export async function listExplore(viewer: string | null = null): Promise<ExploreItem[]> {
  await wait();
  if (sampleState() === "empty") return [];
  const likes = readLikes();
  return [...readShares().map((share) => share.item), ...sampleItems]
    .sort((a, b) => Date.parse(b.sharedAt) - Date.parse(a.sharedAt))
    .map((item) => withLikes(item, viewer, likes));
}

// Null when the video is not on Explore (never shared, removed, or hidden).
export async function getExplore(id: string, viewer: string | null = null): Promise<ExploreItem | null> {
  await wait();
  const item = readShares().find((share) => share.id === id)?.item ?? sampleItems.find((entry) => entry.id === id);
  return item ? withLikes(item, viewer) : null;
}

// One like per person per video; liking twice changes nothing. Needs a signed-in user.
export async function likeVideo(userId: string, shareId: string): Promise<void> {
  if (!userId) throw new Error("Log in to like videos.");
  await wait();
  const likes = readLikes();
  const mine = likes[userId] ?? [];
  if (!mine.includes(shareId)) writeLikes({ ...likes, [userId]: [...mine, shareId] });
}

export async function unlikeVideo(userId: string, shareId: string): Promise<void> {
  if (!userId) throw new Error("Log in to like videos.");
  await wait();
  const likes = readLikes();
  writeLikes({ ...likes, [userId]: (likes[userId] ?? []).filter((id) => id !== shareId) });
}

export async function myShares(userId: string): Promise<ExploreShare[]> {
  await wait();
  return readShares().filter((share) => share.userId === userId).map(({ id, videoId, family }) => ({ id, videoId, family }));
}

// The share id when this exact video is on Explore.
export async function isShared(userId: string, videoId: string): Promise<string | null> {
  return (await myShares(userId)).find((share) => share.videoId === videoId)?.id ?? null;
}

type ShareInput = { userId: string; videoId: string; family: string; title: string; styleId: string | null; creator: string };

// A newer version replaces the family's share. Refused without the current consent.
export async function shareVideo(input: ShareInput, consentVersion: string | null): Promise<ExploreShare> {
  if (!canShare(consentVersion)) throw new Error("Tick the box to share your video.");
  await wait();
  const shares = readShares();
  const others = shares.filter((share) => !(share.userId === input.userId && share.family === input.family));
  const id = newId();
  const title = input.title.trim().slice(0, 80) || "Untitled video";
  const item: ExploreItem = {
    id, title, styleId: input.styleId, creator: input.creator.trim() || DEFAULT_CREATOR,
    posterUrl: input.styleId ? `/styles/${input.styleId}.webp` : null, previewUrl: null, uses: 0, likes: 0, liked: false, sharedAt: new Date().toISOString(),
  };
  writeShares([{ id, videoId: input.videoId, family: input.family, userId: input.userId, item }, ...others]);
  return { id, videoId: input.videoId, family: input.family };
}

// Gone from Explore at once.
export async function unshareVideo(userId: string, shareId: string): Promise<void> {
  await wait();
  writeShares(readShares().filter((share) => !(share.userId === userId && share.id === shareId)));
}

// Works signed out. Sample mode keeps nothing.
export async function reportVideo(shareId: string, reason: ReportReason, note: string): Promise<void> {
  if (!reportReasons.some((item) => item.id === reason)) throw new Error("Choose a reason.");
  if (Array.from(note).length > MAX_REPORT_NOTE) throw new Error(`Keep your note to ${MAX_REPORT_NOTE} characters or less.`);
  if (!shareId) throw new Error("This video isn’t on Explore anymore.");
  await wait();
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

// A like count of 0 shows the heart alone.
export const likesText = (likes: number) => (likes <= 0 ? "" : likes < 1000 ? String(likes) : compact.format(likes));
