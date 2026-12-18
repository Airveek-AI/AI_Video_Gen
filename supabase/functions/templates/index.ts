import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { AwsClient } from "npm:aws4fetch@1.0.20";
import { r2FromEnv } from "../_shared/r2.ts";
import { parseXml } from "../_shared/r2-xml.ts";
import { wakeEngine } from "../_shared/wake.ts";
import {
  templatesHandler, type Kind, type Role, type RunDetail, type RunSummary, type TeamTemplate, type TemplateDetail, type Version,
} from "./handler.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");
const origins = new Set((Deno.env.get("AIRVEEK_CODE_ORIGINS") ?? "").split(",").map((value) => value.trim()).filter(Boolean));
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const storage = r2FromEnv();
const wakeUrl = Deno.env.get("ENGINE_WAKE_URL");
const wakeSecret = Deno.env.get("ENGINE_WAKE_SECRET");

// Published loops and posters are copied into the public media bucket (served at the gallery's public media address)
// under the same public/templates/<slug>/v<n>/ key. Everything in the private bucket stays private.
const r2Endpoint = required("R2_ENDPOINT");
const privateBucket = required("R2_BUCKET");
const publicBucket = required("R2_PUBLIC_BUCKET");
const copier = new AwsClient({
  accessKeyId: required("R2_ACCESS_KEY_ID"),
  secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
  service: "s3",
  region: "auto",
  retries: 3,
});

// A public copy never changes (its key carries the version), so browsers and the CDN may keep it for a year.
async function publishCopy(from: string, to: string) {
  const response = await copier.fetch(`${r2Endpoint}/${publicBucket}/${to}`, {
    method: "PUT",
    headers: {
      "x-amz-copy-source": `/${privateBucket}/${from}`,
      "x-amz-metadata-directive": "REPLACE",
      "content-type": to.endsWith(".jpg") ? "image/jpeg" : "video/mp4",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
  const text = await response.text();
  // CopyObject can answer 200 with an <Error> body, so the root decides. Messages never carry keys or bodies.
  let root = "";
  try {
    root = parseXml(text).name;
  } catch {
    root = "";
  }
  if (response.status !== 200 || root !== "CopyObjectResult") throw new Error("r2 copy failed");
}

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

function maybeText(value: unknown): string | null {
  return value === null || value === undefined ? null : textOf(value);
}

function maybeNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : numberOf(value);
}

function roleOf(value: unknown): Role {
  if (value !== "owner" && value !== "admin" && value !== "member") throw new Error("unavailable");
  return value;
}

function kindOf(value: unknown): Kind {
  if (value !== "extract" && value !== "tweak") throw new Error("unavailable");
  return value;
}

// Database errors are passed on by message only; the handler maps known codes and turns anything else into 503.
function rpcError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function runSummaryOf(value: unknown): RunSummary {
  const row = rowOf(value);
  return { id: textOf(row.id), kind: kindOf(row.kind), status: textOf(row.status), step: maybeText(row.step), error: maybeText(row.error) };
}

function runDetailOf(value: unknown): RunDetail {
  const row = rowOf(value);
  return {
    ...runSummaryOf(row),
    request: textOf(row.request),
    baseVersion: maybeNumber(row.base_version),
    version: maybeNumber(row.version),
    usd: maybeNumber(row.usd),
    createdAt: textOf(row.created_at),
    finishedAt: maybeText(row.finished_at),
  };
}

function teamTemplateOf(value: unknown): TeamTemplate {
  const row = rowOf(value);
  return {
    id: textOf(row.id),
    slug: textOf(row.slug),
    name: textOf(row.name),
    category: textOf(row.category),
    status: textOf(row.status),
    liveVersion: maybeNumber(row.live_version),
    latestVersion: maybeNumber(row.latest_version),
    poster: maybeText(row.poster),
    uses: numberOf(row.uses),
    updatedAt: textOf(row.updated_at),
    run: row.run === null || row.run === undefined ? null : runSummaryOf(row.run),
  };
}

function versionOf(value: unknown): Version {
  const row = rowOf(value);
  return {
    n: numberOf(row.n),
    kind: textOf(row.kind),
    request: textOf(row.request),
    usd: maybeNumber(row.usd),
    style: rowOf(row.style),
    styleMd: textOf(row.style_md),
    preview: maybeText(row.preview),
    loop: maybeText(row.loop),
    poster: maybeText(row.poster),
    createdAt: textOf(row.created_at),
    publishedAt: maybeText(row.published_at),
  };
}

function detailOf(value: unknown): TemplateDetail {
  const row = rowOf(value);
  return {
    id: textOf(row.id),
    slug: textOf(row.slug),
    name: textOf(row.name),
    category: textOf(row.category),
    status: textOf(row.status),
    liveVersion: maybeNumber(row.live_version),
    uses: numberOf(row.uses),
    createdAt: textOf(row.created_at),
    updatedAt: textOf(row.updated_at),
    publishedAt: maybeText(row.published_at),
    reference: maybeText(row.reference),
    versions: rowsOf(row.versions).map(versionOf),
    runs: rowsOf(row.runs).map(runDetailOf),
  };
}

Deno.serve(templatesHandler({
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
    async role(user) {
      const { data, error } = await admin.rpc("airveek_team_role", { p_user: user });
      rpcError(error);
      return data === null ? null : roleOf(data);
    },
    async list(user) {
      const { data, error } = await admin.rpc("airveek_template_team_list", { p_user: user });
      rpcError(error);
      return rowsOf(data).map(teamTemplateOf);
    },
    async categories() {
      const { data, error } = await admin.from("airveek_template_categories").select("id, name").order("position").order("id");
      rpcError(error);
      return rowsOf(data).map((row) => ({ id: textOf(row.id), name: textOf(row.name) }));
    },
    async get(user, template) {
      const { data, error } = await admin.rpc("airveek_template_team_get", { p_user: user, p_template: template });
      rpcError(error);
      return detailOf(data);
    },
    async create(user, slug, name, category, mime, size) {
      const { data, error } = await admin.rpc("airveek_template_create", {
        p_user: user, p_slug: slug, p_name: name, p_category: category, p_mime: mime, p_size: size,
      });
      rpcError(error);
      const created = rowOf(data);
      return { id: textOf(created.id), slug: textOf(created.slug) };
    },
    async edit(user, template, name, category) {
      const { error } = await admin.rpc("airveek_template_edit", { p_user: user, p_template: template, p_name: name, p_category: category });
      rpcError(error);
    },
    async reference(template) {
      const { data, error } = await admin.from("airveek_templates")
        .select("reference_path, reference_mime, reference_size, reference_upload_id, reference_removed_at")
        .eq("id", template).is("owner", null).maybeSingle();
      rpcError(error);
      if (!data) return null;
      const row = rowOf(data);
      if (row.reference_path === null || row.reference_removed_at !== null) return { path: null, mime: "", size: 0, uploadId: null };
      return {
        path: textOf(row.reference_path),
        mime: textOf(row.reference_mime),
        size: numberOf(row.reference_size),
        uploadId: maybeText(row.reference_upload_id),
      };
    },
    async saveReferenceUpload(template, previous, uploadId) {
      let query = admin.from("airveek_templates").update({ reference_upload_id: uploadId })
        .eq("id", template).is("owner", null).is("reference_removed_at", null);
      query = previous === null ? query.is("reference_upload_id", null) : query.eq("reference_upload_id", previous);
      const { data, error } = await query.select("id");
      rpcError(error);
      return rowsOf(data).length === 1;
    },
    async run(user, template, kind, request, base) {
      const { data, error } = await admin.rpc("airveek_template_run", {
        p_user: user, p_template: template, p_kind: kind, p_request: request, p_base_version: base,
      });
      rpcError(error);
      return textOf(data);
    },
    async publish(user, template, version) {
      const { data, error } = await admin.rpc("airveek_template_publish", { p_user: user, p_template: template, p_version: version });
      rpcError(error);
      const published = rowOf(data);
      return {
        slug: textOf(published.slug),
        version: numberOf(published.version),
        copy: rowsOf(published.copy).map((copy) => ({ from: textOf(copy.from), to: textOf(copy.to) })),
      };
    },
    async setStatus(user, template, status) {
      const { error } = await admin.rpc("airveek_template_set_status", { p_user: user, p_template: template, p_status: status });
      rpcError(error);
    },
    async members() {
      const { data, error } = await admin.from("airveek_team").select("user_id, role, added_at").order("added_at").order("user_id");
      rpcError(error);
      return Promise.all(rowsOf(data).map(async (row) => {
        const { data: found, error: lookupError } = await admin.auth.admin.getUserById(textOf(row.user_id));
        if (lookupError) throw new Error("unavailable");
        return { email: found.user?.email ?? "", role: roleOf(row.role), addedAt: textOf(row.added_at) };
      }));
    },
  },
  storage: { ...storage, publishCopy },
  wake: wakeUrl && wakeSecret ? () => EdgeRuntime.waitUntil(wakeEngine(wakeUrl, wakeSecret)) : undefined,
}));
