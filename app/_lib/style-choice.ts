// The style of the message being written: what is known about it now, when it may be sent, and a video link in the message that
// could become a style. Pure, so the composer and the tests share one set of rules and copy.
import type { VideoStyle } from "./editor-data.ts";
import { linkLooksValid, normalizeLink, ownStateOf, ownToVideoStyle, videoSiteOf, type OwnState, type OwnStyle } from "./own-styles.ts";

// "loading": only its id is known until the lists are here. "uploading": its file is on its way from this page.
// "gone": it was removed since. A built-in style, or a team template that is here, has no state.
export type StyleState = OwnState | "loading" | "uploading" | "gone";
export type StyleNow = { style: VideoStyle; state?: StyleState; own?: OwnStyle };

// The ids the database gives a creator's own styles.
const ownSlug = /^t-u-[0-9a-f]{10}$/;
export const isOwnSlug = (id: string) => ownSlug.test(id);

// The style of a chat, from the id its videos carry. The lists may not be loaded yet, so any id is kept: styleNow finds out what it is.
export function chatStyle(id: string | null, builtIn: readonly VideoStyle[]): VideoStyle | undefined {
  if (id === null) return undefined;
  const own = isOwnSlug(id);
  return builtIn.find((item) => item.id === id) ?? { id, label: own ? "Your style" : "Style", poster: "", clip: "", unresolved: true, ...(own ? { own } : {}) };
}

type Lists = {
  templates: readonly VideoStyle[];
  templatesReady: boolean;
  own: readonly OwnStyle[];
  // The list of own styles was read since it was last needed, so a style that is not in it is gone.
  ownFresh: boolean;
  // The style whose file this page is uploading.
  uploadingId: string | null;
};

export function styleNow(style: VideoStyle | undefined, { templates, templatesReady, own, ownFresh, uploadingId }: Lists): StyleNow | undefined {
  if (!style) return undefined;
  const gone = (): StyleNow => ({ style: { ...style, label: "Removed style", poster: "", clip: "" }, state: "gone" });
  if (style.own) {
    const mine = own.find((item) => item.slug === style.id);
    if (mine) return { style: ownToVideoStyle(mine), state: mine.id === uploadingId ? "uploading" : ownStateOf(mine), own: mine };
    return ownFresh ? gone() : { style, state: "loading" };
  }
  if (!style.unresolved) return { style };
  const template = templates.find((item) => item.id === style.id);
  if (template) return { style: template };
  return templatesReady ? gone() : { style, state: "loading" };
}

export const STYLE_STARTING_TEXT = "Your style is just starting. Send again in a moment.";
export const STYLE_GONE_TEXT = "This style was removed. Pick another style, or clear it and we’ll choose one.";

// Why a new video can't be sent with this style now; null when it can. A style that is being made is fine: the video waits for it.
export function styleSendProblem(state: StyleState | undefined): string | null {
  switch (state) {
    case "failed": return "Your style couldn’t be made. Pick another style, or clear it and send again.";
    case "gone": return "This style was removed. Pick another style, or clear it and send again.";
    case "uploading": return "Your style is still uploading. Send again when it’s done.";
    default: return null;
  }
}

export const NEW_STYLE_NOTE = "A new style works on new videos, not on changes.";

// Text alone changes a finished video, which keeps the style it was made with (`madeWith`). True when another style is picked.
export const styleNeedsNewVideo = (style: Pick<VideoStyle, "id"> | undefined, madeWith: string | null) => style !== undefined && style.id !== madeWith;

// ---- the style of the start screen's unsent message, kept for a refresh of the page ----

// Only the style's id and the account it was picked in, in this tab's session storage. Storage that is blocked, full or holds
// something else is the same as nothing remembered: these never throw. (Reading `sessionStorage` itself can throw, so it is passed as a function.)
type Store = () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const DRAFT_STYLE_KEY = "airveek-draft-style";
const templateId = /^t-[a-z0-9-]{1,38}$/;

// What to remember now: the style of the start screen's message. Null on every way out of it: the style was cleared (also by New
// video), the message was sent or a chat was opened, or nobody is signed in.
export const draftStyleToKeep = ({ account, onStart, style }: { account: string | undefined; onStart: boolean; style: Pick<VideoStyle, "id"> | undefined }) =>
  (account && onStart ? style?.id ?? null : null);

export function keepDraftStyle(store: Store, account: string | undefined, id: string | null): void {
  try {
    if (account && id) store().setItem(DRAFT_STYLE_KEY, JSON.stringify({ account, style: id }));
    else store().removeItem(DRAFT_STYLE_KEY);
  } catch {
    // The style just isn't remembered.
  }
}

export function keptDraftStyle(store: Store, account: string, builtIn: readonly VideoStyle[]): VideoStyle | undefined {
  try {
    const kept: unknown = JSON.parse(store().getItem(DRAFT_STYLE_KEY) ?? "null");
    if (typeof kept !== "object" || kept === null || !("account" in kept) || kept.account !== account || !("style" in kept) || typeof kept.style !== "string") return undefined;
    const id = kept.style;
    return templateId.test(id) || builtIn.some((item) => item.id === id) ? chatStyle(id, builtIn) : undefined;
  } catch {
    return undefined;
  }
}

// It comes back only when nothing else says the style: a pick made while the page loaded, a chat's address, or a style from Explore.
export const bringsDraftStyleBack = ({ picked, at }: { picked: boolean; at: "start" | "chat" | "edit" | "style" | "away" }) => !picked && (at === "start" || at === "away");

// ---- a video link in the message ----

export type StyleLink = { raw: string; url: string; site: string };

const addresses = /https?:\/\/[^\s<>"']+|(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"']+/gi;
const trailing = /[.,;:!?)\]}»”’]+$/;

// The one link to a video site in the text; null when there is none, or more than one to choose from.
export function styleLinkIn(text: string): StyleLink | null {
  const found = new Map<string, StyleLink>();
  for (const match of text.matchAll(addresses)) {
    // Part of an email address or of a longer word.
    if (/[\w@./-]/.test(text[match.index - 1] ?? "")) continue;
    const raw = match[0].replace(trailing, "");
    const url = normalizeLink(raw);
    const site = videoSiteOf(url);
    // A site's front page is not a video.
    if (site && linkLooksValid(url) && new URL(url).pathname.length > 1) found.set(url, { raw, url, site });
  }
  return found.size === 1 ? [...found.values()][0]! : null;
}

// The message without the link that became its style.
export function withoutLink(text: string, raw: string): string {
  const at = text.indexOf(raw);
  if (at < 0) return text;
  const before = text.slice(0, at), after = text.slice(at + raw.length);
  const gap = /\n\s*$/.test(before) || /^\s*\n/.test(after) ? "\n" : " ";
  return [before.trimEnd(), after.trimStart()].filter(Boolean).join(gap);
}
