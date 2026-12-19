type Dependencies = {
  origins: ReadonlySet<string>;
  getUserId: (token: string) => Promise<string | null>;
  sessionIsRecent: (userId: string, sessionId: string) => Promise<boolean>;
  deleteFiles: (userId: string) => Promise<void>;
  deleteUser: (id: string) => Promise<void>;
};

export type StoredFile = { id: string; path: string; uploadId: string | null };
export type RemoveStorage = {
  abortUpload(path: string, uploadId: string): Promise<void>;
  deleteObject(path: string): Promise<void>;
};

// Each result object's light preview and scene pictures (proxy/ prefix) are removed with it. They carry the result's row
// id, so paging still moves by video. Keys that are not result objects have none.
export function withPreviewObjects(rows: StoredFile[]): StoredFile[] {
  return rows.flatMap((row) => {
    if (!/^[^/]+\/[^/]+\/result-[^/]+\.mp4$/.test(row.path)) return [row];
    return [
      row,
      { id: row.id, path: `proxy/${row.path}`, uploadId: null },
      { id: row.id, path: `proxy/${row.path.replace(/\.mp4$/, "")}-scenes.jpg`, uploadId: null },
    ];
  });
}

// A user's own styles (templates/<id>/...): the reference (its unfinished upload is aborted first) and every version's
// preview, loop and poster. Rows are paged by template id, so every object carries it. A path outside templates/<id>/ is
// never touched (a template row is the user's, but its keys are checked here as well).
export type TemplateRow = {
  id: string;
  reference_path: string | null;
  reference_upload_id: string | null;
  airveek_template_versions?: Array<{ preview_path: string | null; loop_path: string | null; poster_path: string | null }> | null;
};

export function templateObjects(rows: TemplateRow[]): StoredFile[] {
  const prefix = (id: string) => `templates/${id}/`;
  return rows.flatMap((row) => {
    const objects: StoredFile[] = [];
    if (row.reference_path?.startsWith(prefix(row.id))) objects.push({ id: row.id, path: row.reference_path, uploadId: row.reference_upload_id });
    for (const version of row.airveek_template_versions ?? []) {
      for (const path of [version.preview_path, version.loop_path, version.poster_path]) {
        if (path?.startsWith(prefix(row.id))) objects.push({ id: row.id, path, uploadId: null });
      }
    }
    // A page must still move on when a template has no object: keep one marker the cursor can use.
    return objects.length ? objects : [{ id: row.id, path: `${prefix(row.id)}none`, uploadId: null }];
  });
}

const sessionIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Reads the user's file rows page by page (by id) and removes each object, 10 at a time.
export async function removeUserFiles(
  page: (after: string | undefined) => Promise<StoredFile[]>,
  storage: RemoveStorage,
) {
  let after: string | undefined;
  for (;;) {
    const rows = await page(after);
    if (rows.length === 0) return;
    for (let index = 0; index < rows.length; index += 10) {
      await Promise.all(rows.slice(index, index + 10).map(async (row) => {
        if (row.uploadId !== null) await storage.abortUpload(row.path, row.uploadId);
        await storage.deleteObject(row.path);
      }));
    }
    after = rows[rows.length - 1].id;
  }
}

// Runs each source in turn; every source is paged and removed the same way as removeUserFiles.
export async function removeUserObjects(
  sources: Array<(after: string | undefined) => Promise<StoredFile[]>>,
  storage: RemoveStorage,
) {
  for (const page of sources) {
    await removeUserFiles(page, storage);
  }
}

// The user's live preview objects (live/<user>/...): every version's pack and the shared footage proxies (live/<user>/foot/), found by
// listing the prefix. A key outside the prefix is never touched. Best effort: a listing or a delete that fails is logged and never
// fails the account deletion (the 15-day lifecycle rule on live/ removes what is left).
export async function removeUserLive(userId: string, storage: Pick<RemoveStorage, "deleteObject"> & { listObjects(prefix: string): Promise<string[]> }) {
  const prefix = `live/${userId}/`;
  try {
    const keys = (await storage.listObjects(prefix)).filter((key) => key.startsWith(prefix) && !key.includes(".."));
    for (let index = 0; index < keys.length; index += 10) {
      await Promise.all(keys.slice(index, index + 10).map((key) => storage.deleteObject(key).catch(() => console.error("A live preview object could not be removed"))));
    }
  } catch {
    console.error("The live preview objects could not be listed");
  }
}

// The user's project archives (projects/<user>/...: every chat's files and version manifests), found by listing the prefix. Best effort,
// like removeUserLive: a failure is logged and never fails the account deletion.
export async function removeUserProjects(userId: string, storage: Pick<RemoveStorage, "deleteObject"> & { listObjects(prefix: string): Promise<string[]> }) {
  const prefix = `projects/${userId}/`;
  try {
    const keys = (await storage.listObjects(prefix)).filter((key) => key.startsWith(prefix) && !key.includes(".."));
    for (let index = 0; index < keys.length; index += 10) {
      await Promise.all(keys.slice(index, index + 10).map((key) => storage.deleteObject(key).catch(() => console.error("A project archive object could not be removed"))));
    }
  } catch {
    console.error("The project archive objects could not be listed");
  }
}

// The user's logo is one of three keys, depending on its type; a missing object counts as removed.
export async function removeUserLogos(userId: string, storage: Pick<RemoveStorage, "deleteObject">) {
  for (const extension of ["png", "jpg", "webp"]) await storage.deleteObject(`users/${userId}/logo.${extension}`);
}

export function verifiedSessionId(token: string, userId: string) {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const claims: unknown = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    if (!claims || typeof claims !== "object" || !("sub" in claims) || claims.sub !== userId) return null;
    return "session_id" in claims && typeof claims.session_id === "string" && sessionIdPattern.test(claims.session_id)
      ? claims.session_id : null;
  } catch {
    return null;
  }
}

export function accountDeletionHandler(deps: Dependencies) {
  return async (request: Request) => {
    const origin = request.headers.get("Origin") ?? "";
    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
    const reply = (status: number, error?: string) => error
      ? Response.json({ error }, { status, headers })
      : new Response(null, { status, headers });
    if (!deps.origins.has(origin)) return reply(403, "origin");
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    if (request.method === "OPTIONS") return reply(204);
    if (request.method !== "POST") return reply(405, "method");

    const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_.-]{10,8192})$/)?.[1];
    if (!token) return reply(401, "session");
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply(400, "confirmation");
    const reader = request.body?.getReader();
    if (!reader) return reply(400, "confirmation");
    try {
      const decoder = new TextDecoder();
      let size = 0;
      let text = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 128) {
          void reader.cancel().catch(() => undefined);
          return reply(413, "body");
        }
        text += decoder.decode(value, { stream: true });
      }
      const body: unknown = JSON.parse(text + decoder.decode());
      if (!body || typeof body !== "object" || !("confirmation" in body) || body.confirmation !== "DELETE") return reply(400, "confirmation");
    } catch {
      return reply(400, "confirmation");
    } finally {
      reader.releaseLock();
    }
    try {
      const userId = await deps.getUserId(token);
      if (!userId) return reply(401, "session");
      // Claims are used only after Supabase Auth verifies this exact token.
      const sessionId = verifiedSessionId(token, userId);
      if (!sessionId) return reply(401, "session");
      if (!(await deps.sessionIsRecent(userId, sessionId))) return reply(409, "verify_email");
      await deps.deleteFiles(userId);
      await deps.deleteUser(userId);
      return reply(204);
    } catch {
      console.error("Account deletion could not be completed");
      return reply(503, "unavailable");
    }
  };
}
