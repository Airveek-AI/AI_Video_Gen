import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { CONSENT_VERSION, exploreHandler, limits, PAGE_SIZE, WATCH_SECONDS } from "../supabase/functions/explore/handler.ts";

const origin = "https://airveek.example";
const user = "7368b4bc-4c12-4222-882a-6b51622c0b64";
const video = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";
const share = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const other = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const token = "header.payload.signature";
const ipHash = "0123456789abcdef0123456789abcdef";
const path = `${user}/${video}/result.mp4`;

const itemOf = (id, sharedAt = "2026-12-18T09:00:00.123456+00:00") => ({
  id, title: "Morning routine", styleId: "daily-diary", creator: "Maya", uses: 3, likes: 2, liked: false, sharedAt,
  // Fields a careless database row might carry; none of them may reach the caller.
  videoId: video, userId: user, prompt: "secret prompt", path,
});

// Every dependency records its call so the tests can check order and arguments.
function fake(overrides = {}) {
  const log = [];
  const record = (name, fn) => async (...args) => {
    log.push([name, ...args.map((arg) => (typeof arg === "object" && arg !== null ? JSON.stringify(arg) : arg))].join("|"));
    return fn(...args);
  };
  const db = {
    list: async () => [itemOf(share)],
    get: async (_viewer, id) => (id === share ? itemOf(share) : null),
    watchPaths: async (ids) => Object.fromEntries(ids.filter((id) => id === share).map((id) => [id, path])),
    report: async (id) => id === share,
    share: async (_user, videoId) => ({ id: share, videoId, family: videoId, userId: user }),
    unshare: async (_user, id) => id === share,
    like: async (_user, id, liked) => (id === share ? { likes: liked ? 3 : 2, liked } : null),
    mine: async () => [{ id: share, videoId: video, family: video, status: "live" }],
    hit: async () => true,
    ...overrides.db,
  };
  const deps = {
    origins: new Set([origin]),
    userId: record("userId", overrides.userId ?? (async () => user)),
    db: Object.fromEntries(Object.entries(db).map(([name, fn]) => [name, record(name, fn)])),
    storage: { signGet: record("signGet", async (target, options) => `https://r2.example/${target}?expires=${options.expiresIn}`) },
    ipHash: record("ipHash", overrides.ipHash ?? (async () => ipHash)),
  };
  return { handler: exploreHandler(deps), log };
}

async function call(handler, body, { method = "POST", requestOrigin = origin, auth = `Bearer ${token}`, type = "application/json", ip = "203.0.113.7" } = {}) {
  const headers = { origin: requestOrigin, "cf-connecting-ip": ip };
  if (auth !== null) headers.authorization = auth;
  if (type !== null) headers["content-type"] = type;
  const init = { method, headers };
  if (method === "POST" && body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const response = await handler(new Request("https://supabase.example/functions/v1/explore", init));
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

test("HTTP hygiene: origin, method, content type, body size and action are checked before any dependency", async () => {
  const { handler, log } = fake();
  const preflight = await call(handler, undefined, { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("cache-control"), "no-store");
  assert.deepEqual((await call(handler, { action: "list" }, { requestOrigin: "https://example.invalid" })).body, { error: "origin" });
  assert.equal((await call(handler, undefined, { method: "GET" })).status, 405);
  assert.deepEqual((await call(handler, { action: "list" }, { type: "text/plain" })).body, { error: "invalid_request" });
  assert.deepEqual((await call(handler, "[]")).body, { error: "invalid_request" });
  assert.equal((await call(handler, "x".repeat(20000))).status, 413);
  assert.deepEqual((await call(handler, { action: "delete" })).body, { error: "invalid_request" });
  assert.deepEqual(log, []);
});

test("list works signed out, returns only public fields, and gives a cursor when the page is full", async () => {
  const { handler, log } = fake();
  const response = await call(handler, { action: "list" }, { auth: null });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    items: [{ id: share, title: "Morning routine", styleId: "daily-diary", creator: "Maya", uses: 3, likes: 2, liked: false, sharedAt: "2026-12-18T09:00:00.123456+00:00" }],
    next: null,
  });
  assert.deepEqual(log, [`list|||${PAGE_SIZE}`], "no viewer, no cursor");
  const text = JSON.stringify(response.body);
  for (const secret of [video, user, "secret prompt", path]) assert.ok(!text.includes(secret), secret);

  const full = fake({ db: { list: async () => Array.from({ length: PAGE_SIZE }, (_, index) => itemOf(share, `2026-12-${String(20 - (index % 9)).padStart(2, "0")}T00:00:00+00:00`)) } });
  const page = await call(full.handler, { action: "list", before: "2026-12-21T00:00:00Z" });
  assert.equal(page.body.items.length, PAGE_SIZE);
  assert.equal(page.body.next, page.body.items.at(-1).sharedAt);
  assert.ok(full.log.includes(`list|${user}|2026-12-21T00:00:00Z|${PAGE_SIZE}`), "the signed-in viewer and the cursor reach the database");
  assert.deepEqual((await call(full.handler, { action: "list", before: "yesterday" })).body, { error: "invalid_request" });
});

test("an expired token reads like a signed-out visitor, but the creator's own actions need a session", async () => {
  const { handler, log } = fake({ userId: async () => null });
  assert.equal((await call(handler, { action: "get", id: share })).status, 200);
  assert.ok(log.includes(`get||${share}`));
  for (const body of [{ action: "mine" }, { action: "share", video, consent: CONSENT_VERSION }, { action: "unshare", id: share }, { action: "like", id: share }, { action: "unlike", id: share }]) {
    const response = await call(handler, body);
    assert.equal(response.status, 401, body.action);
    assert.deepEqual(response.body, { error: "session" });
    const signedOut = await call(handler, body, { auth: null });
    assert.equal(signedOut.status, 401, body.action);
  }
  assert.ok(!log.some((line) => /^(mine|share|unshare|like|hit)\|/.test(line)));
  const outage = fake({ userId: async () => { throw new Error("auth down"); } });
  mock.method(console, "error", () => {});
  assert.equal((await call(outage.handler, { action: "list" })).status, 503);
  mock.restoreAll();
});

test("get answers 404 for a share that is not live and checks the id first", async () => {
  const { handler, log } = fake();
  assert.deepEqual((await call(handler, { action: "get", id: other }, { auth: null })).body, { error: "not_found" });
  assert.deepEqual((await call(handler, { action: "get", id: "sample-01" }, { auth: null })).body, { error: "invalid_request" });
  assert.deepEqual(log, [`get||${other}`]);
});

test("watch counts one call per network, signs 15-minute links for live shares only, and never returns paths", async () => {
  const { handler, log } = fake();
  const response = await call(handler, { action: "watch", ids: [share, other, share.toUpperCase()] }, { auth: null });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { urls: { [share]: `https://r2.example/${path}?expires=${WATCH_SECONDS}` }, expiresIn: 900 });
  assert.deepEqual(log, [
    "ipHash|203.0.113.7",
    `hit|watch:${ipHash}|${limits.watch}`,
    `watchPaths|${JSON.stringify([share, other])}`,
    `signGet|${path}|${JSON.stringify({ contentType: "video/mp4", expiresIn: 900 })}`,
  ]);
  assert.equal(limits.watch, 120);
  for (const ids of [[], "x", Array.from({ length: PAGE_SIZE + 1 }, () => share), ["nope"]]) {
    assert.deepEqual((await call(handler, { action: "watch", ids }, { auth: null })).body, { error: "invalid_request" });
  }
  const limited = fake({ db: { hit: async () => false } });
  const refused = await call(limited.handler, { action: "watch", ids: [share] }, { auth: null });
  assert.equal(refused.status, 429);
  assert.deepEqual(refused.body, { error: "rate_limited" });
  assert.ok(!limited.log.some((line) => line.startsWith("watchPaths|") || line.startsWith("signGet|")));
});

test("the network is hashed from the Cloudflare address only; IPv6 shares one bucket per /64", async () => {
  const { handler, log } = fake();
  await call(handler, { action: "watch", ids: [share] }, { auth: null, ip: "2001:db8:1:2:aaaa:bbbb:cccc:dddd" });
  await call(handler, { action: "watch", ids: [share] }, { auth: null, ip: "198.51.100.1, 203.0.113.7" });
  assert.deepEqual(log.filter((line) => line.startsWith("ipHash|")), ["ipHash|2001:db8:1:2/64", "ipHash|unknown"]);
});

test("report works signed out, is limited to 5 an hour per network, and checks its input first", async () => {
  const { handler, log } = fake();
  mock.method(console, "log", () => {});
  const sent = await call(handler, { action: "report", id: share, reason: "spam", note: "  looks fake  " }, { auth: null });
  assert.equal(sent.status, 204);
  assert.deepEqual(log, ["ipHash|203.0.113.7", `hit|report:${ipHash}|5`, `report|${share}||${ipHash}|spam|looks fake`]);
  const signedIn = fake();
  assert.equal((await call(signedIn.handler, { action: "report", id: share, reason: "other" })).status, 204);
  assert.ok(signedIn.log.includes(`report|${share}|${user}|${ipHash}|other|`), "a signed-in report names the reporter");
  assert.deepEqual((await call(handler, { action: "report", id: other, reason: "spam" }, { auth: null })).body, { error: "not_found" });
  mock.restoreAll();
  for (const body of [
    { action: "report", id: share, reason: "boring" },
    { action: "report", id: share },
    { action: "report", id: share, reason: "spam", note: 5 },
    { action: "report", id: share, reason: "spam", note: "x".repeat(501) },
    { action: "report", id: "sample-01", reason: "spam" },
  ]) {
    const checked = fake();
    assert.deepEqual((await call(checked.handler, body, { auth: null })).body, { error: "invalid_request" }, JSON.stringify(body));
    assert.deepEqual(checked.log, []);
  }
  const fine = fake();
  mock.method(console, "log", () => {});
  assert.equal((await call(fine.handler, { action: "report", id: share, reason: "spam", note: "😀".repeat(500) }, { auth: null })).status, 204);
  mock.restoreAll();
  const limited = fake({ db: { hit: async () => false } });
  assert.equal((await call(limited.handler, { action: "report", id: share, reason: "spam" }, { auth: null })).status, 429);
  assert.ok(!limited.log.some((line) => line.startsWith("report|")));
  assert.equal(limits.report, 5);
});

test("share needs the current consent and the creator's own finished video; it answers the share, not the row", async () => {
  const { handler, log } = fake();
  mock.method(console, "log", () => {});
  const response = await call(handler, { action: "share", video, consent: CONSENT_VERSION });
  mock.restoreAll();
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { share: { id: share, videoId: video, family: video } });
  assert.ok(log.includes(`share|${user}|${video}|explore-v1`));
  for (const consent of [undefined, null, true, "explore-v0"]) {
    const refused = fake();
    assert.deepEqual((await call(refused.handler, { action: "share", video, consent })).body, { error: "invalid_request" });
    assert.ok(!refused.log.some((line) => line.startsWith("share|")));
  }
  for (const code of ["not_found", "not_shareable"]) {
    const failing = fake({ db: { share: async () => { throw new Error(code); } } });
    const failed = await call(failing.handler, { action: "share", video, consent: CONSENT_VERSION });
    assert.deepEqual([failed.status, failed.body], [code === "not_found" ? 404 : 409, { error: code }]);
  }
});

test("unshare removes only the creator's own share", async () => {
  const { handler, log } = fake();
  mock.method(console, "log", () => {});
  assert.equal((await call(handler, { action: "unshare", id: share })).status, 204);
  assert.deepEqual((await call(handler, { action: "unshare", id: other })).body, { error: "not_found" });
  mock.restoreAll();
  assert.deepEqual(log.filter((line) => line.startsWith("unshare|")), [`unshare|${user}|${share}`, `unshare|${user}|${other}`]);
});

test("like and unlike need a session, count against 60 an hour per user, and answer the new count", async () => {
  const { handler, log } = fake();
  assert.deepEqual((await call(handler, { action: "like", id: share })).body, { likes: 3, liked: true });
  assert.deepEqual((await call(handler, { action: "unlike", id: share })).body, { likes: 2, liked: false });
  assert.deepEqual(log.filter((line) => !line.startsWith("userId|")), [
    `hit|like:${user}|60`, `like|${user}|${share}|true`, `hit|like:${user}|60`, `like|${user}|${share}|false`,
  ]);
  assert.deepEqual((await call(handler, { action: "like", id: other })).body, { error: "not_found" });
  const limited = fake({ db: { hit: async () => false } });
  assert.equal((await call(limited.handler, { action: "like", id: share })).status, 429);
  assert.ok(!limited.log.some((line) => line.startsWith("like|")));
  assert.equal(limits.like, 60);
});

test("mine lists the creator's own shares with only id, video and family", async () => {
  const { handler } = fake();
  assert.deepEqual((await call(handler, { action: "mine" })).body, { shares: [{ id: share, videoId: video, family: video }] });
});

test("unexpected errors are 503 with generic text only", async () => {
  const { handler } = fake({ db: { list: async () => { throw new Error(`connection to ${path} failed`); } } });
  const errors = mock.method(console, "error", () => {});
  const response = await call(handler, { action: "list" });
  assert.deepEqual([response.status, response.body], [503, { error: "unavailable" }]);
  assert.equal(errors.mock.callCount(), 1);
  assert.ok(!JSON.stringify(errors.mock.calls[0].arguments).includes(path));
  mock.restoreAll();
});
