import assert from "node:assert/strict";
import { test } from "node:test";
import { challengeDigest, createEmailCodeHandler, makeCode } from "../supabase/functions/email-code/handler.ts";

const origin = "https://app.example.test";
const key = () => crypto.subtle.importKey("raw", new Uint8Array(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const req = (op, value, source = origin) => new Request(`https://api.example.test/email-code/${op}`, {
  method: "POST", headers: { origin: source, "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify(value),
});
const prepare = async (extra = {}) => {
  const hmac = await key();
  const rows = new Map();
  const mail = [];
  const sessions = [];
  const handler = createEmailCodeHandler({
    origins: new Set([origin]), hmac,
    reserve: async (row) => { rows.set(row.id, row); return { result: "reserved" }; },
    consume: async (id, digest) => {
      const row = rows.get(id);
      if (!row || row.digest !== digest) return { result: "invalid" };
      rows.delete(id);
      return { result: "verified", email: row.email, mode: row.mode };
    },
    discard: async (id) => { rows.delete(id); },
    deliver: async (email, code) => { mail.push({ email, code }); },
    makeSession: async (email, mode) => {
      sessions.push({ email, mode }); return { access_token: "test-access", refresh_token: "test-refresh" };
    },
    ...extra,
  });
  return { handler, mail, sessions, hmac, rows };
};

test("five-digit generator preserves zeroes and rejects modulo-biased samples", () => {
  let n = 0;
  assert.equal(makeCode(() => ++n === 1 ? 4294967295 : 7), "00007");
  assert.equal(n, 2);
  assert.equal(makeCode(() => 99999), "99999");
});

test("request and verify deliver five digits without exposing the code; email and mode are bound to the challenge", async () => {
  const { handler, mail, sessions, rows, hmac } = await prepare();
  const response = await handler(req("request", { email: " Test@Example.test ", mode: "login" }));
  const { challengeId, ...rest } = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(rest, {});
  const { email, code } = mail[0];
  assert.equal(email, "test@example.test");
  assert.match(code, /^[0-9]{5}$/);
  assert.equal(rows.get(challengeId).digest, await challengeDigest(hmac, challengeId, code));
  const wrong = code === "99999" ? "11111" : "99999";
  assert.equal((await handler(req("verify", { challengeId, code: wrong }))).status, 400);
  assert.equal(sessions.length, 0);
  const verified = await handler(req("verify", { challengeId, code, email: "other@example.test", mode: "signup" }));
  assert.equal(verified.status, 200);
  assert.equal(verified.headers.get("cache-control"), "no-store");
  assert.deepEqual(await verified.json(), { access_token: "test-access", refresh_token: "test-refresh" });
  assert.deepEqual(sessions, [{ email: "test@example.test", mode: "login" }]);
  assert.equal((await handler(req("verify", { challengeId, code }))).status, 400);
});

test("automation guardrails reject bad origin/tokens, preserve cooldown, and don't retry failed deliveries", async () => {
  const { handler, mail } = await prepare({ reserve: async () => ({ result: "cooldown", retry_after: 32 }) });
  assert.equal((await handler(req("request", { email: "a@example.test", mode: "login" }, "https://other.example.test"))).status, 403);
  assert.equal((await handler(req("verify", { challengeId: crypto.randomUUID(), code: "abcde" }))).status, 400);
  const response = await handler(req("request", { email: "a@example.test", mode: "login" }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "32");
  assert.equal(mail.length, 0);
  let attempts = 0;
  const failed = await prepare({ deliver: async () => { attempts++; throw new Error("timeout"); } });
  assert.equal((await failed.handler(req("request", { email: "a@example.test", mode: "login" }))).status, 503);
  assert.equal(attempts, 1);
  assert.equal(failed.rows.size, 0);
});

test("the custom browser integration is opt-in and sends the five-digit challenge to Edge Functions", async () => {
  process.env.NEXT_PUBLIC_EMAIL_AUTH_FLOW = "custom";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://auth.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  const old = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push([new URL(String(url)).pathname, JSON.parse(options.body)]);
    if (seen.length === 1) return Response.json({ challengeId: "sample-challenge" });
    return Response.json({ error: "invalid" }, { status: 400 });
  };
  try {
    const app = await import("../app/_lib/email-challenge.ts");
    assert.equal(app.verificationDigits, 5);
    assert.deepEqual(await app.requestEmailChallenge("test@example.test", "login"), { challengeId: "sample-challenge" });
    assert.equal((await app.confirmEmailChallenge("test@example.test", "00001", "sample-challenge")).invalid, true);
    assert.deepEqual(seen, [
      ["/functions/v1/email-code/request", { email: "test@example.test", mode: "login" }],
      ["/functions/v1/email-code/verify", { challengeId: "sample-challenge", code: "00001" }],
    ]);
  } finally { globalThis.fetch = old; }
});

test("only verified Sign Up can create an account; blocked or mismatched accounts cannot obtain sessions", async () => {
  const { createSessionIssuer } = await import("../supabase/functions/email-code/session.ts");
  const existing = { id: "test-id", blocked: false };
  let user = null;
  const events = [];
  let exchangedUser = existing.id;
  const issue = createSessionIssuer({
    findAccount: async () => user,
    createVerifiedAccount: async (email) => { events.push(["created", email]); user = existing; },
    generateExistingAccountLink: async () => { events.push(["generated"]); return { userId: existing.id, tokenHash: "internal-only" }; },
    exchangeLink: async (token) => {
      assert.equal(token, "internal-only");
      return { userId: exchangedUser, access_token: "access", refresh_token: "refresh" };
    },
  });
  assert.equal(await issue("signup@example.test", "login"), null);
  assert.deepEqual(events, []);
  assert.deepEqual(await issue("signup@example.test", "signup"), { access_token: "access", refresh_token: "refresh" });
  assert.deepEqual(events, [["created", "signup@example.test"], ["generated"]]);
  assert.deepEqual(await issue("signup@example.test", "login"), { access_token: "access", refresh_token: "refresh" });
  assert.equal(events.filter(([operation]) => operation === "created").length, 1);
  exchangedUser = "another-user";
  await assert.rejects(issue("signup@example.test", "login"), /identity mismatch/);
  user = { ...existing, blocked: true };
  assert.equal(await issue("signup@example.test", "login"), null);
});


test("network bucketing rejects chains and groups equivalent gateway addresses", async () => {
  const { networkPrefix } = await import("../supabase/functions/email-code/network.ts");
  assert.equal(networkPrefix("203.0.113.7"), "203.0.113.7");
  assert.equal(networkPrefix("203.0.113.7, 203.0.113.8"), null);
  assert.equal(networkPrefix("256.0.0.1"), null);
  assert.equal(networkPrefix("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(networkPrefix("2001:db8:1::123"), "2001:db8:1:0/64");
  assert.equal(networkPrefix("2001:0db8:0001:0000:beef::1"), "2001:db8:1:0/64");
  const { handler, mail } = await prepare();
  const direct = new Request("https://api.example.test/email-code/request", {
    method: "POST", headers: { origin, "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
    body: JSON.stringify({email:"a@example.test",mode:"login"}),
  });
  assert.equal((await handler(direct)).status, 503);
  assert.equal(mail.length, 0);
});
