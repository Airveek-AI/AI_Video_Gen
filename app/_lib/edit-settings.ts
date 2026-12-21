import { getEmailAuth } from "./email-auth";
import { callVideoFunction } from "./videos";
import { videoErrorText } from "./video-rules";

export const SETTING_KEYS = ["captions", "graphics", "sfx", "music", "pictures", "logo", "library"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export type EditSettings = Record<SettingKey, boolean>;

export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parseSettings(data: unknown): EditSettings {
  const raw = isRecord(data) ? data.settings : undefined;
  if (!isRecord(raw)) throw new Error(videoErrorText(""));
  return Object.fromEntries(SETTING_KEYS.map((key) => [key, raw[key] === true])) as EditSettings;
}

// The label of the chat's remembered feel (the meaning the creator chose for a vague request), or null.
export function parseFeelLabel(data: unknown): string | null {
  const raw = isRecord(data) && isRecord(data.settings) ? data.settings.feel_label : undefined;
  return typeof raw === "string" && raw.trim() !== "" ? raw.slice(0, 40) : null;
}

export type ChatSettings = { settings: EditSettings; feelLabel: string | null };

// The switches of a chat (any video of it); with no chat, those of the next new chat. Also the chat's remembered feel.
export async function getEditSettings(userId: string, chat?: string): Promise<ChatSettings> {
  const data = await callVideoFunction(userId, { action: "settings", ...(chat ? { chat } : {}) }, 30_000);
  return { settings: parseSettings(data), feelLabel: parseFeelLabel(data) };
}

// Forgets the chat's remembered feel, so the next vague request is asked about again.
export async function resetChatFeel(userId: string, chat: string): Promise<EditSettings> {
  return parseSettings(await callVideoFunction(userId, { action: "settings", chat, feel: null }, 30_000));
}

// Changes some switches. Returns the complete settings; they apply to edits not started yet.
export async function setEditSettings(userId: string, settings: Partial<EditSettings>, chat?: string): Promise<EditSettings> {
  return parseSettings(await callVideoFunction(userId, { action: "settings", ...(chat ? { chat } : {}), settings }, 30_000));
}

// Uploads or replaces the user's logo (png, jpg or webp, at most 5 MB).
export async function uploadLogo(userId: string, file: File): Promise<void> {
  const mime = file.type;
  if (!(LOGO_TYPES as readonly string[]).includes(mime) || file.size < 1 || file.size > LOGO_MAX_BYTES) throw new Error(videoErrorText("invalid_request"));
  const signed = await callVideoFunction(userId, { action: "logo", step: "sign", mime, size: file.size }, 30_000);
  const target = isRecord(signed) && typeof signed.url === "string" ? signed.url : "";
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    throw new Error(videoErrorText(""));
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))) {
    throw new Error(videoErrorText(""));
  }
  let response: Response;
  try {
    response = await fetch(target, { method: "PUT", headers: { "Content-Type": mime }, body: file, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new Error(videoErrorText("upload_incomplete"));
  }
  if (!response.ok) throw new Error(videoErrorText("upload_incomplete"));
  await callVideoFunction(userId, { action: "logo", step: "finish", mime }, 30_000);
}

// A short-lived link to the saved logo picture, or null when it cannot be found.
export async function logoViewUrl(userId: string): Promise<string | null> {
  const data = await callVideoFunction(userId, { action: "logo", step: "view" }, 30_000);
  const url = isRecord(data) && typeof data.url === "string" ? data.url : "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) ? url : null;
  } catch {
    return null;
  }
}

export async function removeLogo(userId: string): Promise<void> {
  await callVideoFunction(userId, { action: "logo", step: "remove" }, 30_000);
}

// What the creator's own profile row says: whether a logo is saved, and whether they have ever set a switch
// (last_settings is null until then, which is when the first-upload questions are asked).
export type SettingsProfile = { hasLogo: boolean; fresh: boolean };

export async function readSettingsProfile(userId: string, signal: AbortSignal): Promise<SettingsProfile> {
  const client = getEmailAuth();
  if (!client) throw new Error(videoErrorText(""));
  const { data, error } = await client.from("airveek_profiles").select("last_settings,logo_path").eq("user_id", userId).abortSignal(signal).maybeSingle();
  if (error) throw new Error(videoErrorText(""));
  const row: Record<string, unknown> = isRecord(data) ? data : {};
  return { hasLogo: typeof row.logo_path === "string" && row.logo_path !== "", fresh: !isRecord(row.last_settings) };
}
