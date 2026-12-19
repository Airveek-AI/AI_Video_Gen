// The team-only Templates screen: calls to the `templates` Edge Function and the pure helpers around them.
import { getEmailAuth } from "./email-auth.ts";
import { uploadParts } from "./part-upload.ts";

export const TEAM_TEMPLATES_PATH = "/team/templates";
export const TEAM_HEADING_ID = "team-templates-heading";
export const MAX_REFERENCE_BYTES = 300 * 1024 * 1024;
export const MAX_NAME = 40;
export const MAX_REQUEST = 1000;
export const POLL_MS = 4000;

export type TeamRole = "owner" | "admin" | "member";
export type Category = { id: string; name: string };
// An industry a template can be set up for, and the most one template may have.
export type Niche = { id: string; name: string; moves: string };
export const MAX_NICHES = 3;
export type Run = {
  id: string;
  kind: "extract" | "tweak";
  status: string;
  step: string | null;
  error: string | null;
  request: string;
  version: number | null;
};
export type TeamTemplate = {
  id: string;
  slug: string;
  name: string;
  category: string;
  status: string;
  niches: string[];
  liveVersion: number | null;
  latestVersion: number | null;
  poster: string | null;
  updatedAt: string;
  run: { status: string; kind: "extract" | "tweak" } | null;
};
export type TeamVersion = {
  n: number;
  kind: string;
  request: string;
  preview: string | null;
  poster: string | null;
  createdAt: string;
  publishedAt: string | null;
};
export type TeamDetail = {
  id: string;
  slug: string;
  name: string;
  category: string;
  status: string;
  niches: string[];
  liveVersion: number | null;
  reference: string | null;
  versions: TeamVersion[];
  runs: Run[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : null);
const int = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) ? value : null);
const kindOf = (value: unknown): "extract" | "tweak" | null => (value === "extract" || value === "tweak" ? value : null);

// Links are valid for one hour. Plain http is allowed only for a local development server.
export function safeLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(value);
    const local = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && local) ? value : null;
  } catch {
    return null;
  }
}

export function parseRole(value: unknown): TeamRole | null {
  const role = isRecord(value) ? value.role : null;
  return role === "owner" || role === "admin" || role === "member" ? role : null;
}

export function parseCategories(value: unknown): Category[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): Category[] => (isRecord(item) && typeof item.id === "string" && typeof item.name === "string" ? [{ id: item.id, name: item.name }] : []));
}

export function parseNiches(value: unknown): Niche[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): Niche[] => (isRecord(item) && typeof item.id === "string" && typeof item.name === "string" ? [{ id: item.id, name: item.name, moves: text(item.moves) ?? "" }] : []));
}

const nicheIds = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string").slice(0, MAX_NICHES) : []);

export function parseList(value: unknown): { role: TeamRole; categories: Category[]; niches: Niche[]; templates: TeamTemplate[] } {
  const role = parseRole(value);
  if (!isRecord(value) || !role || !Array.isArray(value.templates)) throw new Error(errorText(""));
  const templates = value.templates.flatMap((item): TeamTemplate[] => {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.slug !== "string" || typeof item.name !== "string") return [];
    const runKind = isRecord(item.run) ? kindOf(item.run.kind) : null;
    const run = isRecord(item.run) && typeof item.run.status === "string" && runKind ? { status: item.run.status, kind: runKind } : null;
    return [{
      id: item.id, slug: item.slug, name: item.name, category: text(item.category) ?? "other", status: text(item.status) ?? "draft", niches: nicheIds(item.niches),
      liveVersion: int(item.liveVersion), latestVersion: int(item.latestVersion), poster: safeLink(item.poster), updatedAt: text(item.updatedAt) ?? "", run,
    }];
  });
  return { role, categories: parseCategories(value.categories), niches: parseNiches(value.niches), templates };
}

export function parseDetail(value: unknown): TeamDetail {
  const item = isRecord(value) ? value.template : null;
  if (!isRecord(item) || typeof item.id !== "string" || typeof item.slug !== "string" || typeof item.name !== "string") throw new Error(errorText(""));
  const versions = (Array.isArray(item.versions) ? item.versions : []).flatMap((entry): TeamVersion[] => {
    const n = isRecord(entry) ? int(entry.n) : null;
    if (!isRecord(entry) || n === null) return [];
    return [{
      n, kind: text(entry.kind) ?? "", request: text(entry.request) ?? "", preview: safeLink(entry.preview), poster: safeLink(entry.poster),
      createdAt: text(entry.createdAt) ?? "", publishedAt: text(entry.publishedAt),
    }];
  }).sort((a, b) => b.n - a.n);
  const runs = (Array.isArray(item.runs) ? item.runs : []).flatMap((entry): Run[] => {
    const kind = isRecord(entry) ? kindOf(entry.kind) : null;
    if (!isRecord(entry) || typeof entry.id !== "string" || typeof entry.status !== "string" || !kind) return [];
    return [{ id: entry.id, kind, status: entry.status, step: text(entry.step), error: text(entry.error), request: text(entry.request) ?? "", version: int(entry.version) }];
  });
  return {
    id: item.id, slug: item.slug, name: item.name, category: text(item.category) ?? "other", status: text(item.status) ?? "draft", niches: nicheIds(item.niches),
    liveVersion: int(item.liveVersion), reference: safeLink(item.reference), versions, runs,
  };
}

export const runActive = (run: { status: string } | null | undefined) => run?.status === "queued" || run?.status === "processing";
// The newest run is first in the list the server sends; keep that order if there is no date.
export const activeRun = (runs: readonly Run[]): Run | null => runs.find(runActive) ?? null;
export const latestRun = (runs: readonly Run[]): Run | null => runs[0] ?? null;
// Only the owner and admins may take a template out of the gallery.
export const canUnpublish = (role: TeamRole | null) => role === "owner" || role === "admin";

export function statusLabel(item: { status: string; liveVersion: number | null; run: { status: string; kind: string } | null }): string {
  if (runActive(item.run)) return item.run?.kind === "tweak" ? "Updating" : "Making preview";
  if (item.status === "published") return item.liveVersion ? `Live v${item.liveVersion}` : "Live";
  if (item.status === "archived") return "Archived";
  return "Draft";
}

export function runLabel(run: Run): string {
  if (run.status === "queued") return "Waiting for the editing server";
  if (run.status === "processing") return run.step?.trim() || (run.kind === "tweak" ? "Applying your change" : "Making the style and preview");
  if (run.status === "failed") return run.error?.trim() || "This run failed. Try again.";
  return run.kind === "tweak" ? "Change applied" : "Preview ready";
}

// "Bold Pop!" becomes "t-bold-pop". The server wants t- and 1 to 38 of a-z, 0-9 and hyphens. A suffix keeps a taken slug apart.
export function templateSlug(name: string, suffix = ""): string {
  const base = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const tail = suffix ? `-${suffix}` : "";
  const body = (base || "template").slice(0, 38 - tail.length).replace(/-+$/, "");
  return `t-${body || "template"}${tail}`;
}

const mimes = new Map([["mp4", "video/mp4"], ["mov", "video/quicktime"], ["webm", "video/webm"], ["m4v", "video/x-m4v"]]);
const allowedMimes = new Set(mimes.values());

// The server accepts mp4, mov, webm and m4v up to 300 MB. Some browsers leave the type empty, so the extension decides then.
export function referenceMime(file: { name: string; type: string }): string | null {
  if (allowedMimes.has(file.type)) return file.type;
  const extension = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
  return file.type === "" ? mimes.get(extension) ?? null : null;
}

export function checkReference(file: { name: string; type: string; size: number }): string {
  if (!referenceMime(file)) return "Choose an mp4, mov, webm or m4v video.";
  if (file.size < 1) return "That file is empty.";
  if (file.size > MAX_REFERENCE_BYTES) return "The reference video must be 300 MB or smaller.";
  return "";
}

export function errorText(code: string): string {
  switch (code) {
    case "not_team": return "This page is for the Airveek team.";
    case "not_allowed": return "Only the owner or an admin can do that.";
    case "not_found": return "That template was not found.";
    case "slug_taken": return "A template with that name already exists.";
    case "template_busy": return "A run is already going. Wait for it to finish.";
    case "no_reference": return "This template has no reference video.";
    case "no_preview": return "There is no preview to publish yet.";
    case "upload_incomplete": return "The upload did not finish. Try again.";
    case "reference_uploaded": return "The reference video is already uploaded.";
    case "link_not_video": return "That link isn’t a video we can read. Try a Reels, TikTok, Shorts or YouTube link, or upload the file.";
    case "style_limit": return "You have 5 styles. Remove one to add another.";
    case "style_day_limit": return "You can make 3 styles a day. Try again tomorrow.";
    case "style_busy": return "One of your styles is still being made. Add another when it’s ready.";
    case "retry_limit": return "This style was already tried again. Remove it and try another video.";
    case "session": return "Log in again to continue.";
    default: return "Something went wrong. Try again.";
  }
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export class TemplateError extends Error {
  code: string;
  constructor(code: string) {
    super(errorText(code));
    this.code = code;
  }
}

export async function callTemplates(userId: string, body: Record<string, unknown>, timeoutMs = 30_000): Promise<unknown> {
  const client = getEmailAuth();
  if (!url || !publishableKey || !client) throw new TemplateError("");
  const { data } = await client.auth.getSession();
  if (!data.session || data.session.user.id !== userId) throw new TemplateError("session");
  let response: Response;
  try {
    response = await fetch(`${url}/functions/v1/templates`, {
      method: "POST",
      headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new TemplateError("");
  }
  if (response.status === 204) return undefined;
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new TemplateError(isRecord(payload) && typeof payload.error === "string" ? payload.error : "");
  return payload;
}

export const getRole = async (userId: string) => parseRole(await callTemplates(userId, { action: "role" }));
export const listTemplates = async (userId: string) => parseList(await callTemplates(userId, { action: "list" }));
export const getTemplate = async (userId: string, template: string) => parseDetail(await callTemplates(userId, { action: "get", template }));
export const editTemplate = async (userId: string, template: string, change: { name?: string; category?: string }) => {
  await callTemplates(userId, { action: "edit", template, ...change });
};
export const runTweak = async (userId: string, template: string, request: string, base?: number) => {
  await callTemplates(userId, { action: "run", template, kind: "tweak", request, ...(base ? { base } : {}) });
};
export const runExtract = async (userId: string, template: string) => {
  await callTemplates(userId, { action: "run", template, kind: "extract" });
};
export const publishTemplate = async (userId: string, template: string, version: number) => {
  await callTemplates(userId, { action: "publish", template, version });
};
// Replaces the industries of a template (0 to 3).
export const setTemplateNiches = async (userId: string, template: string, niches: readonly string[]) => {
  await callTemplates(userId, { action: "niches", template, niches });
};
export const setTemplateStatus = async (userId: string, template: string, status: "draft" | "archived") => {
  await callTemplates(userId, { action: "status", template, status });
};

function parseSigned(value: unknown, size: number) {
  const partSize = isRecord(value) ? value.partSize : undefined;
  const raw = isRecord(value) ? value.urls : undefined;
  if (typeof partSize !== "number" || !Number.isSafeInteger(partSize) || partSize <= 0 || !Array.isArray(raw)) throw new TemplateError("");
  const urls = raw.filter((item): item is string => typeof item === "string");
  if (urls.length !== raw.length || urls.length !== Math.ceil(size / partSize)) throw new TemplateError("");
  return { partSize, urls };
}

// Creates the template, uploads the reference video part by part, finishes it and starts the extract run.
// A name that is taken gets a short random suffix, so the team never has to think about slugs.
export async function createTemplate(
  userId: string,
  input: { name: string; category: string; file: File },
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  onCreated?: (id: string) => void,
): Promise<string> {
  const mime = referenceMime(input.file);
  if (!mime) throw new TemplateError("invalid_request");
  let created: { id: string } | null = null;
  for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
    const suffix = attempt === 0 ? "" : Math.random().toString(36).slice(2, 6);
    try {
      const data = await callTemplates(userId, { action: "create", slug: templateSlug(input.name, suffix), name: input.name, category: input.category, mime, size: input.file.size });
      if (!isRecord(data) || typeof data.id !== "string") throw new TemplateError("");
      created = { id: data.id };
    } catch (error) {
      if (!(error instanceof TemplateError) || error.code !== "slug_taken" || attempt === 2) throw error;
    }
  }
  if (!created) throw new TemplateError("slug_taken");
  const id = created.id;
  onCreated?.(id);
  const signFile = async () => parseSigned(await callTemplates(userId, { action: "sign", template: id }), input.file.size);
  const plan = await signFile();
  await uploadParts({
    file: input.file, partSize: plan.partSize, urls: plan.urls, resign: async () => (await signFile()).urls, signal,
    onBytes: (sent) => onProgress(Math.min(1, sent / input.file.size)),
  }).catch((failure: unknown) => {
    if (signal.aborted) throw failure;
    throw new TemplateError("upload_incomplete");
  });
  await callTemplates(userId, { action: "finish", template: id }, 60_000);
  await runExtract(userId, id);
  return id;
}
