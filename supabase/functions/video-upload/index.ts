import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { r2FromEnv } from "../_shared/r2.ts";
import { wakeEngine } from "../_shared/wake.ts";
import { videoUploadHandler, type LiveRef } from "./handler.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const origins = new Set((Deno.env.get("AIRVEEK_CODE_ORIGINS") ?? "").split(",").map((value) => value.trim()).filter(Boolean));
const capBytes = Number(Deno.env.get("R2_CAP_BYTES"));
if (!Number.isSafeInteger(capBytes) || capBytes < 1) throw new Error("R2_CAP_BYTES must be a positive integer");
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const storage = r2FromEnv();
const wakeUrl = Deno.env.get("ENGINE_WAKE_URL");
const wakeSecret = Deno.env.get("ENGINE_WAKE_SECRET");

type Row = Record<string, unknown>;

function rowOf(value: unknown): Row {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("unavailable");
  return value as Row;
}

// timeline.live: { id, keys: { name: object key }, ... }, or null when the version has no live pack.
function liveOf(value: unknown): LiveRef | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const live = value as Row;
  if (typeof live.id !== "string" || typeof live.keys !== "object" || live.keys === null || Array.isArray(live.keys)) return null;
  const keys = Object.fromEntries(Object.entries(live.keys as Row).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  return { id: live.id, keys };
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

// Only the boolean switches are passed on.
function settingsOf(value: unknown): Record<string, boolean> {
  return Object.fromEntries(Object.entries(rowOf(value)).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
}

// The label of the chat's remembered feel, or null (an older database has none).
function feelLabelOf(value: unknown): string | null {
  const label = rowOf(value).feel_label;
  return typeof label === "string" && label !== "" ? label.slice(0, 40) : null;
}

// Database errors are passed on by message only; the handler maps known codes and turns anything else into 503.
function rpcError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

Deno.serve(videoUploadHandler({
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
    async createVideo(userId, prompt, style, quality, files, chat, templateVersion) {
      // p_chat only when there is one, so a database without the chat migration still takes new chats.
      const { data, error } = await admin.rpc("airveek_create_video", {
        p_user: userId, p_prompt: prompt, p_style: style, p_files: files, p_total_cap: capBytes, p_quality: quality,
        ...(chat === null ? {} : { p_chat: chat }),
        ...(templateVersion === null ? {} : { p_template_version: templateVersion }),
      });
      rpcError(error);
      const video = rowOf(data);
      return {
        id: textOf(video.id),
        files: rowsOf(video.files).map((file) => ({
          id: textOf(file.id),
          position: numberOf(file.position),
          path: textOf(file.path),
          mime: textOf(file.mime),
          size: numberOf(file.size),
        })),
      };
    },
    async saveUpload(fileId, uploadId) {
      const { error } = await admin.from("airveek_video_files").update({ upload_id: uploadId }).eq("id", fileId);
      rpcError(error);
    },
    async uploadFile(userId, videoId, position) {
      const { data: file, error } = await admin.from("airveek_video_files").select("path, size, upload_id")
        .eq("video_id", videoId).eq("user_id", userId).eq("position", position).maybeSingle();
      rpcError(error);
      if (!file) return null;
      const { data: video, error: videoError } = await admin.from("airveek_videos").select("status")
        .eq("id", videoId).eq("user_id", userId).maybeSingle();
      rpcError(videoError);
      if (!video) return null;
      const stored = rowOf(file);
      return {
        path: textOf(stored.path),
        size: numberOf(stored.size),
        uploadId: stored.upload_id === null ? null : textOf(stored.upload_id),
        status: textOf(rowOf(video).status),
      };
    },
    async videoFiles(userId, videoId) {
      const { data, error } = await admin.from("airveek_video_files").select("path, size, upload_id")
        .eq("video_id", videoId).eq("user_id", userId).order("position");
      rpcError(error);
      return rowsOf(data).map((file) => ({
        path: textOf(file.path),
        size: numberOf(file.size),
        uploadId: file.upload_id === null ? null : textOf(file.upload_id),
      }));
    },
    async submit(userId, videoId) {
      const { data, error } = await admin.rpc("airveek_submit_video", { p_user: userId, p_video: videoId });
      rpcError(error);
      return textOf(data);
    },
    async beginDelete(userId, videoId) {
      const { data, error } = await admin.rpc("airveek_begin_delete_video", { p_user: userId, p_video: videoId });
      rpcError(error);
      return rowsOf(data).map((file) => ({
        path: textOf(file.path),
        uploadId: file.upload_id === null ? null : textOf(file.upload_id),
      }));
    },
    async finishDelete(userId, videoId) {
      const { error } = await admin.rpc("airveek_finish_delete_video", { p_user: userId, p_video: videoId });
      rpcError(error);
    },
    async answer(userId, videoId, answers) {
      const { data, error } = await admin.rpc("airveek_answer_video", { p_user: userId, p_video: videoId, p_answers: answers });
      rpcError(error);
      const merged = rowOf(data);
      return Object.fromEntries(Object.entries(merged).map(([key, text]) => [key, textOf(text)]));
    },
    async changeVideo(userId, videoId, text, spec) {
      // p_spec only when there is one, so an old database still takes plain changes.
      const { data, error } = await admin.rpc("airveek_change_video", {
        p_user: userId, p_parent: videoId, p_text: text, p_total_cap: capBytes,
        ...(spec === null ? {} : { p_spec: spec }),
      });
      rpcError(error);
      return textOf(data);
    },
    async warmEditor(userId) {
      const { data, error } = await admin.rpc("airveek_warm_editor", { p_user: userId });
      rpcError(error);
      const lease = rowOf(data);
      return { until: typeof lease.until === "string" ? lease.until : null, wake: lease.wake === true };
    },
    async getSettings(userId, chat) {
      const { data, error } = await admin.rpc("airveek_get_settings", { p_user: userId, p_chat: chat });
      rpcError(error);
      return { ...settingsOf(data), feel_label: feelLabelOf(data) };
    },
    async clearFeel(userId, chat) {
      const { data, error } = await admin.rpc("airveek_clear_chat_feel", { p_user: userId, p_chat: chat });
      rpcError(error);
      return { ...settingsOf(data), feel_label: feelLabelOf(data) };
    },
    async setSettings(userId, chat, settings) {
      const { data, error } = await admin.rpc("airveek_set_chat_settings", { p_user: userId, p_chat: chat, p_settings: settings });
      rpcError(error);
      return settingsOf(data);
    },
    async setLogo(userId, path) {
      const { data, error } = await admin.rpc("airveek_set_logo", { p_user: userId, p_path: path });
      rpcError(error);
      return data === null ? null : textOf(data);
    },
    async useStyle(userId, shareId) {
      const { error } = await admin.rpc("airveek_explore_use", { p_user: userId, p_share: shareId });
      rpcError(error);
    },
    async liveRef(userId, videoId) {
      const { data, error } = await admin.from("airveek_videos").select("status, live:timeline->live")
        .eq("id", videoId).eq("user_id", userId).maybeSingle();
      rpcError(error);
      if (!data) return null;
      const video = rowOf(data);
      // A pack is there while the version is being made (the early timeline) and when it is done.
      return video.status === "processing" || video.status === "done" ? liveOf(video.live) : null;
    },
    async archiveRef(userId, videoId) {
      const { data, error } = await admin.from("airveek_videos").select("id, root").eq("id", videoId).eq("user_id", userId).maybeSingle();
      rpcError(error);
      if (!data) return null;
      const video = rowOf(data);
      return { chat: textOf(video.root ?? video.id) };
    },
    async chatVideos(userId, chat) {
      const { data, error } = await admin.from("airveek_videos").select("id").eq("user_id", userId).or(`id.eq.${chat},root.eq.${chat}`);
      rpcError(error);
      return (data ?? []).map((row) => textOf(rowOf(row).id));
    },
    async resultFile(userId, videoId) {
      const { data, error } = await admin.from("airveek_videos").select("title, status, result_path, proxy:timeline->proxy, frames:timeline->frames")
        .eq("id", videoId).eq("user_id", userId).maybeSingle();
      rpcError(error);
      if (!data) return null;
      const video = rowOf(data);
      if (video.status !== "done" || video.result_path === null) return null;
      const listed = (value: unknown) => value !== null && value !== undefined && typeof value === "object";
      return { path: textOf(video.result_path), title: textOf(video.title), proxy: listed(video.proxy), frames: listed(video.frames) };
    },
  },
  storage,
  wake: wakeUrl && wakeSecret ? () => EdgeRuntime.waitUntil(wakeEngine(wakeUrl, wakeSecret)) : undefined,
}));
