type Dependencies = {
  origins: ReadonlySet<string>;
  getUserId: (token: string) => Promise<string | null>;
  sessionIsRecent: (userId: string, sessionId: string) => Promise<boolean>;
  deleteUser: (id: string) => Promise<void>;
};

const sessionIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
      await deps.deleteUser(userId);
      return reply(204);
    } catch {
      console.error("Account deletion could not be completed");
      return reply(503, "unavailable");
    }
  };
}
