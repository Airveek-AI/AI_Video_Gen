import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { r2FromEnv } from "../_shared/r2.ts";
import { exploreHandler, type LikeState, type MyShare, type PublicItem } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
const origins = new Set((Deno.env.get("AIRVEEK_CODE_ORIGINS") ?? "").split(",").map((value) => value.trim()).filter(Boolean));
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const storage = r2FromEnv();
// Network hashes are keyed by a value derived from the service key, so no extra secret is needed and raw addresses never
// reach the database. A new service key starts new hashes (limits and report counts by network start over).
const ipKey = await crypto.subtle.importKey(
  "raw", new TextEncoder().encode(`airveek/explore-ip/v1:${serviceKey}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
);

type Row = Record<string, unknown>;

function rowOf(value: unknown): Row {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("unavailable");
  return value as Row;
}

function rowsOf(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new Error("unavailable");
  return value.map(rowOf);
}

function textOf(value: unknown): string {
  if (typeof value !== "string") throw new Error("unavailable");
  return value;
}

function numberOf(value: unknown): number {
  if (typeof value !== "number") throw new Error("unavailable");
  return value;
}

// Database errors are passed on by message only; the handler maps known codes and turns anything else into 503.
function rpcError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function itemOf(value: unknown): PublicItem {
  const row = rowOf(value);
  return {
    id: textOf(row.id),
    title: textOf(row.title),
    styleId: row.style === null ? null : textOf(row.style),
    creator: textOf(row.creator),
    uses: numberOf(row.uses),
    likes: numberOf(row.likes),
    liked: row.liked === true,
    // Kept as the database wrote it (microseconds), so it works exactly as the next page's cursor.
    sharedAt: textOf(row.shared_at),
  };
}

function shareOf(value: unknown): MyShare {
  const row = rowOf(value);
  return { id: textOf(row.id), videoId: textOf(row.video), family: textOf(row.family) };
}

function likeOf(value: unknown): LikeState | null {
  if (value === null) return null;
  const row = rowOf(value);
  return { likes: numberOf(row.likes), liked: row.liked === true };
}

Deno.serve(exploreHandler({
  origins,
  async userId(token) {
    const { data, error } = await admin.auth.getUser(token);
    if (error) {
      if (error.status && error.status >= 500) throw error;
      return null;
    }
    return data.user?.email_confirmed_at && !data.user.is_anonymous ? data.user.id : null;
  },
  db: {
    async list(viewer, before, limit) {
      const { data, error } = await admin.rpc("airveek_explore_list", { p_user: viewer, p_before: before, p_limit: limit });
      rpcError(error);
      return rowsOf(data).map(itemOf);
    },
    async get(viewer, share) {
      const { data, error } = await admin.rpc("airveek_explore_get", { p_user: viewer, p_share: share });
      rpcError(error);
      return data === null ? null : itemOf(data);
    },
    async watchPaths(shares) {
      const { data, error } = await admin.rpc("airveek_explore_watch", { p_shares: shares });
      rpcError(error);
      return Object.fromEntries(Object.entries(rowOf(data)).map(([id, path]) => [id, textOf(path)]));
    },
    async report(share, reporter, ipHash, reason, note) {
      const { data, error } = await admin.rpc("airveek_explore_report", {
        p_share: share, p_reporter: reporter, p_ip_hash: ipHash, p_reason: reason, p_note: note,
      });
      rpcError(error);
      return data === true;
    },
    async share(user, video, consentVersion) {
      const { data, error } = await admin.rpc("airveek_explore_share", { p_user: user, p_video: video, p_consent_version: consentVersion });
      rpcError(error);
      return shareOf(data);
    },
    async unshare(user, share) {
      const { data, error } = await admin.rpc("airveek_explore_unshare", { p_user: user, p_share: share });
      rpcError(error);
      return data === true;
    },
    async like(user, share, liked) {
      const { data, error } = await admin.rpc(liked ? "airveek_explore_like" : "airveek_explore_unlike", { p_user: user, p_share: share });
      rpcError(error);
      return likeOf(data);
    },
    async mine(user) {
      const { data, error } = await admin.rpc("airveek_explore_mine", { p_user: user });
      rpcError(error);
      return rowsOf(data).map(shareOf);
    },
    async hit(bucket, limit) {
      const { data, error } = await admin.rpc("airveek_explore_hit", { p_bucket: bucket, p_limit: limit });
      rpcError(error);
      return data === true;
    },
  },
  storage,
  async ipHash(network) {
    const bytes = await crypto.subtle.sign("HMAC", ipKey, new TextEncoder().encode(network));
    return Array.from(new Uint8Array(bytes).slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  },
}));
