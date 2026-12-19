import { partSizes, PART_BYTES } from "../_shared/r2-xml.ts";

export type Role = "owner" | "admin" | "member";
export type Kind = "extract" | "tweak";
export type ListedPart = { partNumber: number; size: number; etag: string };

// The newest run of a template, as the team list shows it.
export type RunSummary = { id: string; kind: Kind; status: string; step: string | null; error: string | null };
export type RunDetail = RunSummary & {
  request: string;
  baseVersion: number | null;
  version: number | null;
  usd: number | null;
  createdAt: string;
  finishedAt: string | null;
};
// Media fields are private storage keys here; the handler answers short signed links instead.
export type TeamTemplate = {
  id: string;
  slug: string;
  name: string;
  category: string;
  status: string;
  liveVersion: number | null;
  latestVersion: number | null;
  poster: string | null;
  uses: number;
  updatedAt: string;
  run: RunSummary | null;
};
export type Version = {
  n: number;
  kind: string;
  request: string;
  usd: number | null;
  style: Record<string, unknown>;
  styleMd: string;
  preview: string | null;
  loop: string | null;
  poster: string | null;
  createdAt: string;
  publishedAt: string | null;
};
export type TemplateDetail = {
  id: string;
  slug: string;
  name: string;
  category: string;
  status: string;
  liveVersion: number | null;
  uses: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  reference: string | null;
  versions: Version[];
  runs: RunDetail[];
};
// A creator's own style (private to them). Media fields are private storage keys here; the handler answers signed links.
export type OwnRun = { id: string; status: string; step: string | null; failCode: string | null; site: string | null };
export type OwnStyle = {
  id: string;
  slug: string;
  name: string;
  status: string;
  liveVersion: number | null;
  referenceKind: "video" | "image";
  createdAt: string;
  tries: number;
  poster: string | null;
  loop: string | null;
  run: OwnRun | null;
};
export type OwnCreated = { template: string; slug: string; run: string | null; path: string | null };
export type Category = { id: string; name: string };
// An industry a template can be set up for (up to 3 per template). Links are (template, niche) pairs.
export type Niche = { id: string; name: string; moves: string };
export type NicheLink = { template: string; niche: string };
export type Member = { email: string; role: Role; addedAt: string };
// path is null when the template has no reference video or it was removed (30 days after the first publish).
export type Reference = { path: string | null; mime: string; size: number; uploadId: string | null };
// Where the sign and finish steps find the reference they work on: the team's, or the signed-in creator's own.
type ReferenceSource = {
  load(): Promise<Reference | null>;
  saveUpload(previous: string | null, uploadId: string): Promise<boolean>;
};
export type Copy = { from: string; to: string };

// Database calls reject with an Error whose message is the error code (for example "not_found"). The database checks
// team membership again on every template call.
export type Database = {
  // The user's team role, or null when the user is not on the team.
  role(user: string): Promise<Role | null>;
  list(user: string): Promise<TeamTemplate[]>;
  categories(): Promise<Category[]>;
  niches(): Promise<Niche[]>;
  // The industries of every team template, or of one.
  nicheLinks(template: string | null): Promise<NicheLink[]>;
  // Replaces the industries of a team template (0 to 3). Rejects with invalid_request or not_found.
  setNiches(user: string, template: string, niches: string[]): Promise<void>;
  // Rejects with not_found when it is not a team template.
  get(user: string, template: string): Promise<TemplateDetail>;
  create(user: string, slug: string, name: string, category: string | null, mime: string, size: number): Promise<{ id: string; slug: string }>;
  edit(user: string, template: string, name: string | null, category: string | null): Promise<void>;
  // Null when it is not a team template.
  reference(template: string): Promise<Reference | null>;
  // Saves the reference's multipart upload id only while the stored one is still `previous`; false when it changed.
  saveReferenceUpload(template: string, previous: string | null, uploadId: string): Promise<boolean>;
  run(user: string, template: string, kind: Kind, request: string, base: number | null): Promise<string>;
  publish(user: string, template: string, version: number): Promise<{ slug: string; version: number; copy: Copy[] }>;
  setStatus(user: string, template: string, status: "draft" | "archived"): Promise<void>;
  members(): Promise<Member[]>;
  // Own styles (any signed-in user; the database only ever answers for the user's own rows).
  ownList(user: string): Promise<OwnStyle[]>;
  ownCreate(user: string, name: string, link: { url: string; site: string } | null, file: { mime: string; size: number } | null): Promise<OwnCreated>;
  // Null when it is not the user's own style (or it was removed).
  ownReference(user: string, template: string): Promise<Reference | null>;
  saveOwnReferenceUpload(user: string, template: string, previous: string | null, uploadId: string): Promise<boolean>;
  ownStart(user: string, template: string): Promise<string>;
  ownRetry(user: string, template: string): Promise<string>;
  ownRemove(user: string, template: string): Promise<void>;
};

export type Storage = {
  createUpload(path: string, mime: string): Promise<string>;
  signParts(path: string, uploadId: string, sizes: number[]): Promise<string[]>;
  listParts(path: string, uploadId: string): Promise<ListedPart[] | null>;
  completeUpload(path: string, uploadId: string, parts: Array<{ partNumber: number; etag: string }>): Promise<boolean>;
  abortUpload(path: string, uploadId: string): Promise<void>;
  objectSize(path: string): Promise<number | null>;
  signGet(path: string, options?: { contentType?: string }): Promise<string>;
  // Copies a private object to its public key (the public media place). Safe to repeat.
  publishCopy(from: string, to: string): Promise<void>;
};

export type Dependencies = {
  origins: ReadonlySet<string>;
  // The signed-in user of a token, or null when it is not a valid session.
  userId: (token: string) => Promise<string | null>;
  db: Database;
  storage: Storage;
  // Starts the editing server in the background. Must not throw or delay the answer.
  wake?: () => void;
};

export const MAX_REFERENCE_BYTES = 300 * 1024 * 1024;
export const MAX_REFERENCE_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_LINK_CHARS = 600;

const statuses = new Map<string, number>([
  ["invalid_request", 400],
  ["session", 401],
  ["not_team", 403],
  ["not_allowed", 403],
  ["not_found", 404],
  ["slug_taken", 409],
  ["template_busy", 409],
  ["no_reference", 409],
  ["no_preview", 409],
  ["upload_incomplete", 409],
  ["reference_uploaded", 409],
  ["link_not_video", 400],
  ["style_limit", 409],
  ["style_busy", 409],
  ["retry_limit", 409],
  ["style_day_limit", 429],
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxBodyBytes = 16 * 1024;
const actions = new Set(["role", "list", "get", "create", "edit", "sign", "finish", "run", "publish", "status", "members", "niches"]);
// Any signed-in user may use these; they only ever reach the user's own styles. Every other action is for the team.
const ownActions = new Set(["own_list", "own_create", "own_sign", "own_finish", "own_retry", "own_remove"]);
// Unpublishing or archiving takes a template out of the gallery: the owner or an admin only. Every other action is for
// the whole team (members publish directly).
const statusRoles = new Set<Role>(["owner", "admin"]);
const referenceTypes = new Map([["video/mp4", "mp4"], ["video/quicktime", "mov"], ["video/webm", "webm"], ["video/x-m4v", "m4v"]]);
const ownImageTypes = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);
const ownTypes = new Map([...referenceTypes, ...ownImageTypes]);
const typeOfExtension = new Map([...ownTypes].map(([mime, ext]) => [ext, mime]));

// The sites a link may come from (the host or any subdomain of it); the label is what the creator reads while it is fetched.
const SITES: ReadonlyArray<readonly [readonly string[], string]> = [
  [["instagram.com"], "Instagram"],
  [["tiktok.com"], "TikTok"],
  [["youtube.com", "youtu.be"], "YouTube"],
  [["x.com", "twitter.com"], "X"],
  [["facebook.com", "fb.watch"], "Facebook"],
  [["vimeo.com"], "Vimeo"],
  [["linkedin.com"], "LinkedIn"],
];
const DIRECT_LABEL = "the link";

// The link rules for an own style. Anything that is not a plain https link to a known site, or straight to an .mp4, .mov
// or .webm file, is refused at once with link_not_video: no credentials in the link, no other port, no IP address (the
// address parser also turns 2130706433 and 0x7f.1 into one, so a host whose last part is a number is refused), no
// localhost, .local, .localhost, .internal or .lan, and no name without a dot. The worker checks the same rules again and
// resolves the host itself before it connects.
export function classifyLink(value: unknown): { url: string; site: string } {
  if (typeof value !== "string") invalid();
  const text = value.trim();
  if (text === "" || [...text].length > MAX_LINK_CHARS) invalid();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error("link_not_video");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const lastLabel = host.slice(host.lastIndexOf(".") + 1);
  if (
    url.protocol !== "https:" || url.username !== "" || url.password !== "" || (url.port !== "" && url.port !== "443")
    || host === "" || !host.includes(".") || host.includes(":") || host.startsWith("[") || /^[0-9]+$/.test(lastLabel) || /^0x[0-9a-f]*$/i.test(lastLabel)
    || host === "localhost" || /\.(localhost|local|internal|lan)$/.test(host) || !/^[a-z0-9.-]+$/.test(host)
  ) {
    throw new Error("link_not_video");
  }
  url.hash = "";
  const href = url.href;
  if ([...href].length > MAX_LINK_CHARS) throw new Error("link_not_video");
  for (const [domains, label] of SITES) {
    if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return { url: href, site: label };
  }
  if (/\.(mp4|mov|webm)$/.test(url.pathname.toLowerCase())) return { url: href, site: DIRECT_LABEL };
  throw new Error("link_not_video");
}

function invalid(): never {
  throw new Error("invalid_request");
}

function uuidOf(value: unknown): string {
  if (typeof value !== "string" || !uuid.test(value)) invalid();
  return value.toLowerCase();
}

function slugOf(value: unknown): string {
  if (typeof value !== "string" || !/^t-[a-z0-9-]{1,38}$/.test(value)) invalid();
  return value;
}

// 1 to 40 characters once trimmed (characters, not bytes, as the database counts), no control characters.
function nameOf(value: unknown): string {
  if (typeof value !== "string") invalid();
  const name = value.trim();
  if ([...name].length < 1 || [...name].length > 40 || /\p{Cc}/u.test(name)) invalid();
  return name;
}

// Missing or null keeps the default (create: other) or the current one (edit).
function categoryOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !/^[a-z0-9-]{1,30}$/.test(value)) invalid();
  return value;
}

// 0 to 3 distinct industry ids. The database checks they exist.
function nichesOf(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 3) invalid();
  const ids = value.map((item) => {
    if (typeof item !== "string" || !/^[a-z0-9-]{1,30}$/.test(item)) invalid();
    return item;
  });
  if (new Set(ids).size !== ids.length) invalid();
  return ids;
}

function mimeOf(value: unknown): string {
  if (typeof value !== "string" || !referenceTypes.has(value)) invalid();
  return value;
}

// An own style's file: a video up to 300 MB (mp4, mov, webm, m4v) or a picture up to 15 MB (jpg, png, webp).
function ownFileOf(body: Record<string, unknown>): { mime: string; size: number } {
  const mime = body.mime;
  if (typeof mime !== "string" || !ownTypes.has(mime)) invalid();
  const size = body.size;
  const limit = ownImageTypes.has(mime) ? MAX_REFERENCE_IMAGE_BYTES : MAX_REFERENCE_BYTES;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > limit) invalid();
  return { mime, size };
}

function sizeOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > MAX_REFERENCE_BYTES) invalid();
  return value;
}

function versionOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 9999) invalid();
  return value;
}

function kindOf(value: unknown): Kind {
  if (value !== "extract" && value !== "tweak") invalid();
  return value;
}

// At most 1000 characters once trimmed; a tweak needs one.
function requestOf(value: unknown, required: boolean): string {
  if (value === undefined || value === null) {
    if (required) invalid();
    return "";
  }
  if (typeof value !== "string") invalid();
  const text = value.trim();
  if ([...text].length > 1000 || (required && text === "")) invalid();
  return text;
}

function statusOf(value: unknown): "draft" | "archived" {
  if (value !== "draft" && value !== "archived") invalid();
  return value;
}

// One hour links to private media; null stays null.
function link(storage: Storage, path: string | null, contentType: string) {
  return path === null ? Promise.resolve(null) : storage.signGet(path, { contentType });
}

function referenceType(path: string): string {
  return typeOfExtension.get(path.slice(path.lastIndexOf(".") + 1)) ?? "application/octet-stream";
}

async function referenceOf(source: ReferenceSource): Promise<Reference & { path: string }> {
  const reference = await source.load();
  if (!reference) throw new Error("not_found");
  if (reference.path === null) throw new Error("no_reference");
  return { ...reference, path: reference.path };
}

const teamSource = (deps: Dependencies, template: string): ReferenceSource => ({
  load: () => deps.db.reference(template),
  saveUpload: (previous, uploadId) => deps.db.saveReferenceUpload(template, previous, uploadId),
});
const ownSource = (deps: Dependencies, user: string, template: string): ReferenceSource => ({
  load: () => deps.db.ownReference(user, template),
  saveUpload: (previous, uploadId) => deps.db.saveOwnReferenceUpload(user, template, previous, uploadId),
});

async function list(deps: Dependencies, user: string, role: Role) {
  const [templates, categories, niches, links] = await Promise.all([deps.db.list(user), deps.db.categories(), deps.db.niches(), deps.db.nicheLinks(null)]);
  const nichesOfTemplate = (id: string) => links.filter((item) => item.template === id).map((item) => item.niche).sort();
  return {
    role,
    categories: categories.map(({ id, name }) => ({ id, name })),
    niches: niches.map(({ id, name, moves }) => ({ id, name, moves })),
    templates: await Promise.all(templates.map(async (item) => ({
      id: item.id, slug: item.slug, name: item.name, category: item.category, status: item.status, niches: nichesOfTemplate(item.id),
      liveVersion: item.liveVersion, latestVersion: item.latestVersion, uses: item.uses, updatedAt: item.updatedAt,
      poster: await link(deps.storage, item.poster, "image/jpeg"),
      run: item.run && { id: item.run.id, kind: item.run.kind, status: item.run.status, step: item.run.step, error: item.run.error },
    }))),
  };
}

async function get(deps: Dependencies, user: string, body: Record<string, unknown>) {
  const id = uuidOf(body.template);
  const [item, links] = await Promise.all([deps.db.get(user, id), deps.db.nicheLinks(id)]);
  const { storage } = deps;
  return {
    template: {
      id: item.id, slug: item.slug, name: item.name, category: item.category, status: item.status,
      niches: links.filter((link) => link.template === item.id).map((link) => link.niche).sort(),
      liveVersion: item.liveVersion, uses: item.uses, createdAt: item.createdAt, updatedAt: item.updatedAt,
      publishedAt: item.publishedAt,
      reference: item.reference === null ? null : await link(storage, item.reference, referenceType(item.reference)),
      versions: await Promise.all(item.versions.map(async (version) => ({
        n: version.n, kind: version.kind, request: version.request, usd: version.usd, style: version.style,
        styleMd: version.styleMd, createdAt: version.createdAt, publishedAt: version.publishedAt,
        preview: await link(storage, version.preview, "video/mp4"),
        loop: await link(storage, version.loop, "video/mp4"),
        poster: await link(storage, version.poster, "image/jpeg"),
      }))),
      runs: item.runs.map((run) => ({
        id: run.id, kind: run.kind, status: run.status, step: run.step, error: run.error, request: run.request,
        baseVersion: run.baseVersion, version: run.version, usd: run.usd, createdAt: run.createdAt, finishedAt: run.finishedAt,
      })),
    },
  };
}

// A new draft with its reference video planned; the upload itself starts with `sign`.
async function create(deps: Dependencies, user: string, body: Record<string, unknown>) {
  const slug = slugOf(body.slug);
  const name = nameOf(body.name);
  const category = categoryOf(body.category);
  const mime = mimeOf(body.mime);
  const size = sizeOf(body.size);
  const created = await deps.db.create(user, slug, name, category, mime, size);
  return { id: created.id, slug: created.slug };
}

async function edit(deps: Dependencies, user: string, body: Record<string, unknown>) {
  const template = uuidOf(body.template);
  const name = body.name === undefined || body.name === null ? null : nameOf(body.name);
  const category = categoryOf(body.category);
  if (name === null && category === null) invalid();
  await deps.db.edit(user, template, name, category);
}

// Presigned PUTs for every part of the reference video. The multipart upload starts here, so a draft whose upload never
// started (or expired) can always be uploaded again; a reference that is already complete is never replaced.
async function sign(deps: Dependencies, source: ReferenceSource) {
  const reference = await referenceOf(source);
  const { storage } = deps;
  let uploadId = reference.uploadId;
  if (uploadId !== null && await storage.listParts(reference.path, uploadId) === null) {
    if (await storage.objectSize(reference.path) === reference.size) throw new Error("reference_uploaded");
    uploadId = null;
  }
  if (uploadId === null) {
    uploadId = await storage.createUpload(reference.path, reference.mime);
    let saved = false;
    try {
      saved = await source.saveUpload(reference.uploadId, uploadId);
    } finally {
      // Another request started an upload meanwhile; that one stays.
      if (!saved) await storage.abortUpload(reference.path, uploadId).catch(() => console.error("Reference upload abort failed"));
    }
    if (!saved) throw new Error("template_busy");
  }
  return { partSize: PART_BYTES, urls: await storage.signParts(reference.path, uploadId, partSizes(reference.size)) };
}

// Completes the reference upload once every part is there. Safe to repeat.
async function finish(deps: Dependencies, source: ReferenceSource) {
  const reference = await referenceOf(source);
  const { storage } = deps;
  const requireObject = async () => {
    if (await storage.objectSize(reference.path) !== reference.size) throw new Error("upload_incomplete");
  };
  const parts = reference.uploadId === null ? null : await storage.listParts(reference.path, reference.uploadId);
  if (reference.uploadId === null || parts === null) return requireObject();
  const sizes = partSizes(reference.size);
  if (parts.length !== sizes.length || parts.some((part, index) => part.partNumber !== index + 1 || part.size !== sizes[index])) {
    throw new Error("upload_incomplete");
  }
  if (!await storage.completeUpload(reference.path, reference.uploadId, parts)) await requireObject();
}

// Queues an extract (needs the whole reference video) or a tweak (needs a request), and wakes the editing server.
async function run(deps: Dependencies, user: string, body: Record<string, unknown>) {
  const template = uuidOf(body.template);
  const kind = kindOf(body.kind);
  const request = requestOf(body.request, kind === "tweak");
  let base: number | null = null;
  if (body.base !== undefined && body.base !== null) {
    if (kind === "extract") invalid();
    base = versionOf(body.base);
  }
  if (kind === "extract") {
    const reference = await referenceOf(teamSource(deps, template));
    if (await deps.storage.objectSize(reference.path) !== reference.size) throw new Error("upload_incomplete");
  }
  const id = await deps.db.run(user, template, kind, request, base);
  deps.wake?.();
  return { id };
}


// ---- own styles: any signed-in user, their own rows only ----

// One hour links to the poster and loop of a style that is ready. A creator may retry a failed style once (2 tries in all).
async function ownList(deps: Dependencies, user: string) {
  const styles = await deps.db.ownList(user);
  return {
    styles: await Promise.all(styles.map(async (item) => ({
      id: item.id, slug: item.slug, name: item.name, ready: item.liveVersion !== null, referenceKind: item.referenceKind,
      createdAt: item.createdAt, tries: item.tries,
      canRetry: item.run?.status === "failed" && item.liveVersion === null && item.tries < 2,
      poster: await link(deps.storage, item.poster, "image/jpeg"),
      loop: await link(deps.storage, item.loop, "video/mp4"),
      run: item.run && { status: item.run.status, step: item.run.step, failCode: item.run.failCode, site: item.run.site },
    }))),
  };
}

// A new own style from a link (the run is queued and the server woken) or from a file (upload it with own_sign and
// own_finish). Exactly one of url, or mime and size.
async function ownCreate(deps: Dependencies, user: string, body: Record<string, unknown>) {
  const name = nameOf(body.name);
  const hasUrl = body.url !== undefined && body.url !== null;
  const hasFile = body.mime !== undefined || body.size !== undefined;
  if (hasUrl === hasFile) invalid();
  const created = hasUrl
    ? await deps.db.ownCreate(user, name, classifyLink(body.url), null)
    : await deps.db.ownCreate(user, name, null, ownFileOf(body));
  if (created.run !== null) deps.wake?.();
  return { id: created.template, slug: created.slug, run: created.run };
}

// Makes a version live and puts the template in the gallery (also to go back to an older version), then copies its loop
// and poster to their public keys. If a copy fails the answer is 503; publishing again is safe and copies again.
async function publish(deps: Dependencies, user: string, body: Record<string, unknown>) {
  const template = uuidOf(body.template);
  const version = versionOf(body.version);
  const published = await deps.db.publish(user, template, version);
  // Only versioned files go public, and only from the template's private place.
  if (published.copy.some((copy) => !copy.from.startsWith("templates/") || !copy.to.startsWith("public/templates/"))) {
    throw new Error("unavailable");
  }
  await Promise.all(published.copy.map((copy) => deps.storage.publishCopy(copy.from, copy.to)));
  return {
    slug: published.slug,
    version: published.version,
    loop: published.copy.find((copy) => copy.to.endsWith("/loop.mp4"))?.to ?? null,
    poster: published.copy.find((copy) => copy.to.endsWith("/poster.jpg"))?.to ?? null,
  };
}

export function templatesHandler(deps: Dependencies) {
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

    const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_.-]{10,8192})$/)?.[1];
    if (!token) return fail(401, "session");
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
    if (typeof body.action !== "string" || !(actions.has(body.action) || ownActions.has(body.action))) return fail(400, "invalid_request");

    try {
      const user = await deps.userId(token);
      if (!user) return fail(401, "session");
      if (ownActions.has(body.action)) {
        // Own styles: the signed-in user is the only owner they can ever reach (the database filters by owner).
        switch (body.action) {
          case "own_list":
            return send(200, await ownList(deps, user));
          case "own_create": {
            const created = await ownCreate(deps, user, body);
            console.log(`Own style created ${created.id}`);
            return send(200, created);
          }
          case "own_sign":
            return send(200, await sign(deps, ownSource(deps, user, uuidOf(body.template))));
          case "own_finish": {
            const template = uuidOf(body.template);
            await finish(deps, ownSource(deps, user, template));
            const run = await deps.db.ownStart(user, template);
            deps.wake?.();
            return send(200, { run });
          }
          case "own_retry": {
            const run = await deps.db.ownRetry(user, uuidOf(body.template));
            deps.wake?.();
            return send(200, { run });
          }
          default:
            await deps.db.ownRemove(user, uuidOf(body.template));
            return send(204);
        }
      }
      // Any signed-in user may ask for their role (null off the team); everything else is for the team only.
      const role = await deps.db.role(user);
      if (body.action === "role") return send(200, { role });
      if (!role) throw new Error("not_team");
      switch (body.action) {
        case "list":
          return send(200, await list(deps, user, role));
        case "get":
          return send(200, await get(deps, user, body));
        case "create": {
          const created = await create(deps, user, body);
          console.log(`Template created ${created.id}`);
          return send(200, created);
        }
        case "edit":
          await edit(deps, user, body);
          return send(204);
        case "sign":
          return send(200, await sign(deps, teamSource(deps, uuidOf(body.template))));
        case "finish":
          await finish(deps, teamSource(deps, uuidOf(body.template)));
          return send(204);
        case "niches": {
          await deps.db.setNiches(user, uuidOf(body.template), nichesOf(body.niches));
          return send(204);
        }
        case "run":
          return send(200, await run(deps, user, body));
        case "publish": {
          const published = await publish(deps, user, body);
          console.log(`Template published ${published.slug} v${published.version}`);
          return send(200, published);
        }
        case "status": {
          if (!statusRoles.has(role)) throw new Error("not_allowed");
          const template = uuidOf(body.template);
          const status = statusOf(body.status);
          await deps.db.setStatus(user, template, status);
          console.log(`Template ${template} set to ${status}`);
          return send(204);
        }
        default: {
          const members = await deps.db.members();
          return send(200, { members: members.map(({ email, role, addedAt }) => ({ email, role, addedAt })) });
        }
      }
    } catch (error) {
      const code = error instanceof Error && statuses.has(error.message) ? error.message : "unavailable";
      if (code === "unavailable") console.error("Templates request failed");
      return fail(statuses.get(code) ?? 503, code);
    }
  };
}
