import { networkDigest, networkPrefix } from "./network.ts";

export type Mode = "login" | "signup";
type Reserve = { id: string; email: string; mode: Mode; digest: string; network: string };
type Limit = "cooldown" | "address_limit" | "network_limit" | "capacity" | "attempt_limit" | "invalid";
type Outcome = { result: Limit; retry_after?: number };
type Proof = { result: "verified"; email: string; mode: Mode };
type Session = { access_token: string; refresh_token: string };

export type Dependencies = {
  origins: ReadonlySet<string>;
  hmac: CryptoKey;
  reserve: (challenge: Reserve) => Promise<{ result: "reserved" } | Outcome>;
  consume: (id: string, digest: string) => Promise<Proof | Outcome>;
  discard: (id: string) => Promise<void>;
  deliver: (email: string, code: string) => Promise<void>;
  makeSession: (email: string, mode: Mode) => Promise<Session | null>;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const encoder = new TextEncoder();

export function makeCode(random = () => crypto.getRandomValues(new Uint32Array(1))[0]) {
  const size = 100_000;
  const bound = Math.floor(2 ** 32 / size) * size;
  // Reject the uneven tail so every five-digit string is equally likely.
  let value: number;
  do value = random(); while (value >= bound);
  return String(value % size).padStart(5, "0");
}

export async function challengeDigest(key: CryptoKey, id: string, code: string) {
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(`airveek/email-code/v1:${id}:${code}`));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) throw new Error();
  const reader = request.body?.getReader();
  if (!reader) throw new Error();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024) { await reader.cancel(); throw new Error(); }
      text += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } finally {
    reader.releaseLock();
  }
}

export function createEmailCodeHandler(deps: Dependencies) {
  return async (request: Request) => {
    const origin = request.headers.get("origin") ?? "";
    const allowed = deps.origins.has(origin);
    const headers = new Headers({ "cache-control": "no-store", "vary": "Origin" });
    if (allowed) {
      headers.set("access-control-allow-origin", origin);
      headers.set("access-control-expose-headers", "retry-after");
    }
    const json = (status: number, body: Record<string, unknown>, retry?: number) => {
      const responseHeaders = new Headers(headers);
      if (retry) responseHeaders.set("retry-after", String(retry));
      return Response.json(body, { status, headers: responseHeaders });
    };
    if (!allowed) return json(403, { error: "forbidden" });
    if (request.method === "OPTIONS") {
      headers.set("access-control-allow-methods", "POST, OPTIONS");
      headers.set("access-control-allow-headers", "apikey, content-type");
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "POST") return json(405, { error: "method" });

    let body: Record<string, unknown>;
    try { body = await readBody(request); } catch { return json(400, { error: "input" }); }
    const operation = new URL(request.url).pathname.split("/").at(-1);
    try {
      if (operation === "request") {
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const mode = body.mode;
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            (mode !== "login" && mode !== "signup")) return json(400, { error: "input" });

        const prefix = networkPrefix(request.headers.get("cf-connecting-ip"));
        if (!prefix) return json(503, { error: "unavailable" });
        const id = crypto.randomUUID();
        const code = makeCode();
        const [digest, network] = await Promise.all([
          challengeDigest(deps.hmac, id, code), networkDigest(deps.hmac, prefix),
        ]);
        const reservation = await deps.reserve({ id, email, mode, digest, network });
        if (reservation.result !== "reserved") {
          return json(429, { error: reservation.result, retryAfter: reservation.retry_after }, reservation.retry_after);
        }
        try { await deps.deliver(email, code); } catch {
          // No automatic retry: a transport timeout doesn't prove Brevo didn't accept it.
          try { await deps.discard(id); } catch { /* Still keep the send reservation and return failure. */ }
          return json(503, { error: "delivery" });
        }
        return json(200, { challengeId: id });
      }
      if (operation === "verify") {
        const { challengeId, code } = body;
        if (typeof challengeId !== "string" || !uuid.test(challengeId) ||
            typeof code !== "string" || !/^[0-9]{5}$/.test(code)) return json(400, { error: "input" });
        const proof = await deps.consume(challengeId, await challengeDigest(deps.hmac, challengeId, code));
        if (proof.result === "attempt_limit") {
          return json(429, { error: proof.result, retryAfter: proof.retry_after }, proof.retry_after);
        }
        if (proof.result !== "verified") return json(400, { error: "invalid" });
        // The email and mode are taken from the verified database record, never the browser.
        const session = await deps.makeSession(proof.email, proof.mode);
        if (!session) return json(403, { error: "account" });
        return json(200, session);
      }
      return json(404, { error: "route" });
    } catch {
      // Never log credentials, request bodies, code hashes or tokens.
      return json(503, { error: "unavailable" });
    }
  };
}
