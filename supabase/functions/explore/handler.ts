import { networkPrefix } from "../email-code/network.ts";

// What anyone may see of a shared video. Public ids are share ids; nothing else identifies a video or a person.
export type PublicItem = {
  id: string;
  title: string;
  styleId: string | null;
  creator: string;
  uses: number;
  likes: number;
  liked: boolean;
  sharedAt: string;
};
// The creator's own share of one of their videos (family: the chat's first video).
export type MyShare = { id: string; videoId: string; family: string };
export type LikeState = { likes: number; liked: boolean };

export const reportReasons = ["me_without_consent", "nudity", "violence", "hate", "spam", "copyright", "other"] as const;
export type ReportReason = (typeof reportReasons)[number];

// Database calls reject with an Error whose message is the error code (for example "not_shareable").
export type Database = {
  // Live shares, newest first, older than `before` when given. The viewer is the signed-in user or null.
  list(viewer: string | null, before: string | null, limit: number): Promise<PublicItem[]>;
  // Null unless the share is live.
  get(viewer: string | null, share: string): Promise<PublicItem | null>;
  // Storage paths of the final files of the live shares among these, by share id.
  watchPaths(shares: string[]): Promise<Record<string, string>>;
  // False when the share is not live. A repeat by the same person is accepted and changes nothing.
  report(share: string, reporter: string | null, ipHash: string, reason: ReportReason, note: string): Promise<boolean>;
  share(user: string, video: string, consentVersion: string): Promise<MyShare>;
  // False when it is not the user's share.
  unshare(user: string, share: string): Promise<boolean>;
  // Null when the share is not live.
  like(user: string, share: string, liked: boolean): Promise<LikeState | null>;
  mine(user: string): Promise<MyShare[]>;
  // Counts one call in this hour for the bucket: false once more than `limit` calls were made.
  hit(bucket: string, limit: number): Promise<boolean>;
};

export type Dependencies = {
  origins: ReadonlySet<string>;
  // The signed-in user of a token, or null when it is not a valid session.
  userId: (token: string) => Promise<string | null>;
  db: Database;
  storage: { signGet(path: string, options: { contentType?: string; expiresIn?: number }): Promise<string> };
  // A keyed hash of the caller's network, so addresses are never stored.
  ipHash: (network: string) => Promise<string>;
};

export const CONSENT_VERSION = "explore-v1";
export const PAGE_SIZE = 24;
export const WATCH_SECONDS = 15 * 60;
export const limits = { watch: 120, report: 5, like: 60 } as const;

const statuses = new Map<string, number>([
  ["invalid_request", 400],
  ["session", 401],
  ["not_found", 404],
  ["not_shareable", 409],
  ["rate_limited", 429],
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxBodyBytes = 16 * 1024;
const actions = new Set(["list", "get", "watch", "report", "share", "unshare", "like", "unlike", "mine"]);

function invalid(): never {
  throw new Error("invalid_request");
}

function uuidOf(value: unknown): string {
  if (typeof value !== "string" || !uuid.test(value)) invalid();
  return value.toLowerCase();
}

// An ISO time from an earlier page, or nothing for the first page.
function beforeOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > 40 || Number.isNaN(Date.parse(value))) invalid();
  return value;
}

// 1 to one page of distinct share ids.
function idsOf(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > PAGE_SIZE) invalid();
  return [...new Set(value.map(uuidOf))];
}

function reasonOf(value: unknown): ReportReason {
  if (typeof value !== "string" || !(reportReasons as readonly string[]).includes(value)) invalid();
  return value as ReportReason;
}

// Optional; at most 500 characters once trimmed (characters, not bytes, as the database counts).
function noteOf(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") invalid();
  const note = value.trim();
  if ([...note].length > 500) invalid();
  return note;
}

// Only the public fields, whatever else the database row carries.
function publicItem(item: PublicItem): PublicItem {
  return {
    id: item.id, title: item.title, styleId: item.styleId, creator: item.creator,
    uses: item.uses, likes: item.likes, liked: item.liked, sharedAt: item.sharedAt,
  };
}

function myShare(share: MyShare): MyShare {
  return { id: share.id, videoId: share.videoId, family: share.family };
}

async function limit(deps: Dependencies, bucket: string, max: number) {
  if (!await deps.db.hit(bucket, max)) throw new Error("rate_limited");
}

export function exploreHandler(deps: Dependencies) {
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
    if (typeof body.action !== "string" || !actions.has(body.action)) return fail(400, "invalid_request");

    // Anyone may watch and report. A valid sign-in adds "liked" and allows the creator's own actions;
    // an expired or wrong token is treated as signed out.
    const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_.-]{10,8192})$/)?.[1];
    const network = () => deps.ipHash(networkPrefix(request.headers.get("cf-connecting-ip")) ?? "unknown");

    try {
      const viewer = token ? await deps.userId(token) : null;
      const user = () => {
        if (!viewer) throw new Error("session");
        return viewer;
      };
      switch (body.action) {
        case "list": {
          const items = await deps.db.list(viewer, beforeOf(body.before), PAGE_SIZE);
          return send(200, { items: items.map(publicItem), next: items.length === PAGE_SIZE ? items.at(-1)!.sharedAt : null });
        }
        case "get": {
          const item = await deps.db.get(viewer, uuidOf(body.id));
          if (!item) throw new Error("not_found");
          return send(200, { item: publicItem(item) });
        }
        case "watch": {
          // Short links to the final files of live shares; shares that are not live are left out.
          const ids = idsOf(body.ids);
          await limit(deps, `watch:${await network()}`, limits.watch);
          const paths = await deps.db.watchPaths(ids);
          const urls: Record<string, string> = {};
          await Promise.all(ids.filter((id) => typeof paths[id] === "string").map(async (id) => {
            urls[id] = await deps.storage.signGet(paths[id]!, { contentType: "video/mp4", expiresIn: WATCH_SECONDS });
          }));
          return send(200, { urls, expiresIn: WATCH_SECONDS });
        }
        case "report": {
          const id = uuidOf(body.id);
          const reason = reasonOf(body.reason);
          const note = noteOf(body.note);
          const ipHash = await network();
          await limit(deps, `report:${ipHash}`, limits.report);
          if (!await deps.db.report(id, viewer, ipHash, reason, note)) throw new Error("not_found");
          console.log(`Explore report ${id}`);
          return send(204);
        }
        case "share": {
          const owner = user();
          const video = uuidOf(body.video);
          if (body.consent !== CONSENT_VERSION) invalid();
          const share = myShare(await deps.db.share(owner, video, CONSENT_VERSION));
          console.log(`Explore share ${share.id}`);
          return send(200, { share });
        }
        case "unshare": {
          const owner = user();
          const id = uuidOf(body.id);
          if (!await deps.db.unshare(owner, id)) throw new Error("not_found");
          console.log(`Explore unshare ${id}`);
          return send(204);
        }
        case "like":
        case "unlike": {
          const liker = user();
          const id = uuidOf(body.id);
          await limit(deps, `like:${liker}`, limits.like);
          const state = await deps.db.like(liker, id, body.action === "like");
          if (!state) throw new Error("not_found");
          return send(200, { likes: state.likes, liked: state.liked });
        }
        default: {
          const shares = await deps.db.mine(user());
          return send(200, { shares: shares.map(myShare) });
        }
      }
    } catch (error) {
      const code = error instanceof Error && statuses.has(error.message) ? error.message : "unavailable";
      if (code === "unavailable") console.error("Explore request failed");
      return fail(statuses.get(code) ?? 503, code);
    }
  };
}
