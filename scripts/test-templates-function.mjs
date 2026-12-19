import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { MAX_REFERENCE_BYTES, templatesHandler } from "../supabase/functions/templates/handler.ts";

const MiB = 1024 * 1024;
const origin = "https://airveek.example";
const user = "7368b4bc-4c12-4222-882a-6b51622c0b64";
const template = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";
const run = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const token = "header.payload.signature";
const referencePath = `templates/${template}/reference.mp4`;
const referenceSize = 25 * MiB;
const sizes = [10 * MiB, 10 * MiB, 5 * MiB];
const listed = sizes.map((size, index) => ({ partNumber: index + 1, size, etag: `&quot;e${index + 1}&quot;` }));
const prefix = `templates/${template}/v2/`;

const teamRow = {
  id: template, slug: "t-bold-pop", name: "Bold Pop", category: "promo", status: "draft", liveVersion: null, latestVersion: 2,
  poster: `${prefix}poster.jpg`, uses: 0, updatedAt: "2026-12-18T10:00:00+00:00",
  run: { id: run, kind: "extract", status: "done", step: null, error: null, claim: "secret-claim" },
};
const detail = {
  id: template, slug: "t-bold-pop", name: "Bold Pop", category: "promo", status: "draft", liveVersion: null, uses: 0,
  createdAt: "2026-12-18T09:00:00+00:00", updatedAt: "2026-12-18T10:00:00+00:00", publishedAt: null, reference: referencePath,
  versions: [
    { n: 2, kind: "tweak", request: "bigger captions", usd: 0.01, style: { id: "t-bold-pop" }, styleMd: "# Bold", preview: `${prefix}preview.mp4`, loop: `${prefix}loop.mp4`, poster: `${prefix}poster.jpg`, createdAt: "2026-12-18T10:00:00+00:00", publishedAt: null },
    { n: 1, kind: "extract", request: "", usd: 0.3, style: { id: "t-bold-pop" }, styleMd: "", preview: null, loop: null, poster: null, createdAt: "2026-12-18T09:30:00+00:00", publishedAt: null },
  ],
  runs: [{ id: run, kind: "tweak", status: "done", step: null, error: null, request: "bigger captions", baseVersion: 1, version: 2, usd: 0.01, createdAt: "2026-12-18T09:50:00+00:00", finishedAt: "2026-12-18T10:00:00+00:00" }],
};

// Every dependency records its call so the tests can check order and arguments.
function fake(overrides = {}) {
  const log = [];
  const record = (name, fn) => async (...args) => {
    log.push([name, ...args.map((arg) => (typeof arg === "object" && arg !== null ? JSON.stringify(arg) : arg))].join("|"));
    return fn(...args);
  };
  const db = {
    role: async () => "member",
    list: async () => [teamRow],
    categories: async () => [{ id: "promo", name: "Promo", position: 50 }],
    niches: async () => [{ id: "coaches", name: "Coaches & experts", moves: "Kinetic type · Key points", position: 10 }, { id: "tech", name: "Tech & SaaS", moves: "Screen callouts", position: 40 }],
    nicheLinks: async (id) => [{ template, niche: "tech" }, { template, niche: "coaches" }].filter((link) => id === null || link.template === id),
    setNiches: async () => {},
    get: async (_user, id) => {
      if (id !== template) throw new Error("not_found");
      return detail;
    },
    create: async (_user, slug) => ({ id: template, slug }),
    edit: async () => {},
    reference: async (id) => (id === template ? { path: referencePath, mime: "video/mp4", size: referenceSize, uploadId: null } : null),
    saveReferenceUpload: async () => true,
    run: async () => run,
    publish: async (_user, _id, version) => ({
      slug: "t-bold-pop", version,
      copy: [
        { from: `templates/${template}/v${version}/loop.mp4`, to: `public/templates/t-bold-pop/v${version}/loop.mp4` },
        { from: `templates/${template}/v${version}/poster.jpg`, to: `public/templates/t-bold-pop/v${version}/poster.jpg` },
      ],
    }),
    setStatus: async () => {},
    members: async () => [
      { email: "owner@example.invalid", role: "owner", addedAt: "2026-12-01T00:00:00+00:00", userId: user },
      { email: "maker@example.invalid", role: "member", addedAt: "2026-12-02T00:00:00+00:00" },
    ],
    ...overrides.db,
  };
  const storage = {
    createUpload: async () => "up-new",
    signParts: async (path, uploadId, partSizes) => partSizes.map((_, index) => `https://r2.example/${path}?uploadId=${uploadId}&part=${index + 1}`),
    listParts: async () => listed,
    completeUpload: async () => true,
    abortUpload: async () => {},
    objectSize: async () => null,
    signGet: async (path, options = {}) => `https://r2.example/${path}?type=${options.contentType}`,
    publishCopy: async () => {},
    ...overrides.storage,
  };
  const deps = {
    origins: new Set([origin]),
    userId: record("userId", overrides.userId ?? (async () => user)),
    db: Object.fromEntries(Object.entries(db).map(([name, fn]) => [name, record(name, fn)])),
    storage: Object.fromEntries(Object.entries(storage).map(([name, fn]) => [name, record(name, fn)])),
    wake: () => log.push("wake"),
  };
  return { handler: templatesHandler(deps), log };
}

async function call(handler, body, { method = "POST", requestOrigin = origin, auth = `Bearer ${token}`, type = "application/json" } = {}) {
  const headers = { origin: requestOrigin };
  if (auth !== null) headers.authorization = auth;
  if (type !== null) headers["content-type"] = type;
  const init = { method, headers };
  if (method === "POST" && body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const response = await handler(new Request("https://supabase.example/functions/v1/templates", init));
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

// Calls a fresh fake and returns the answer with the log, minus the sign-in and team lookups every call makes.
async function once(body, overrides) {
  const { handler, log } = fake(overrides);
  const response = await call(handler, body);
  return { ...response, log: log.filter((line) => !line.startsWith("userId|") && !line.startsWith("role|")) };
}

const quiet = () => {
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
};

test("HTTP hygiene: origin, method, token, content type, body size and action are checked before any dependency", async () => {
  const { handler, log } = fake();
  const preflight = await call(handler, undefined, { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("cache-control"), "no-store");
  assert.deepEqual((await call(handler, { action: "list" }, { requestOrigin: "https://example.invalid" })).body, { error: "origin" });
  assert.equal((await call(handler, undefined, { method: "GET" })).status, 405);
  assert.deepEqual((await call(handler, { action: "list" }, { auth: null })).body, { error: "session" });
  assert.deepEqual((await call(handler, { action: "list" }, { auth: "Bearer short" })).body, { error: "session" });
  assert.deepEqual((await call(handler, { action: "list" }, { type: "text/plain" })).body, { error: "invalid_request" });
  assert.deepEqual((await call(handler, "[]")).body, { error: "invalid_request" });
  assert.equal((await call(handler, "x".repeat(20000))).status, 413);
  assert.deepEqual((await call(handler, { action: "delete" })).body, { error: "invalid_request" });
  assert.deepEqual(log, []);
});

test("an unknown session is 401 and an auth outage is 503", async () => {
  const missing = fake({ userId: async () => null });
  assert.deepEqual((await call(missing.handler, { action: "list" })).body, { error: "session" });
  assert.deepEqual(missing.log, [`userId|${token}`]);
  const outage = fake({ userId: async () => { throw new Error("auth down"); } });
  quiet();
  const response = await call(outage.handler, { action: "list" });
  mock.restoreAll();
  assert.deepEqual([response.status, response.body], [503, { error: "unavailable" }]);
});

test("role answers any signed-in user; everything else refuses people off the team before touching data", async () => {
  const outsider = fake({ db: { role: async () => null } });
  assert.deepEqual((await call(outsider.handler, { action: "role" })).body, { role: null });
  const bodies = [
    { action: "list" }, { action: "get", template }, { action: "create", slug: "t-x", name: "X", mime: "video/mp4", size: 1 },
    { action: "edit", template, name: "X" }, { action: "sign", template }, { action: "finish", template },
    { action: "run", template, kind: "extract" }, { action: "publish", template, version: 1 },
    { action: "status", template, status: "draft" }, { action: "members" }, { action: "niches", template, niches: [] },
  ];
  for (const body of bodies) {
    const response = await call(outsider.handler, body);
    assert.deepEqual([response.status, response.body], [403, { error: "not_team" }], body.action);
  }
  assert.deepEqual(outsider.log.filter((line) => !line.startsWith("userId|") && !line.startsWith("role|")), []);
  assert.deepEqual((await once({ action: "role" })).body, { role: "member" });
  assert.deepEqual((await once({ action: "role" }, { db: { role: async () => "owner" } })).body, { role: "owner" });
});

test("the database's own team check maps to 403 as well", async () => {
  const response = await once({ action: "list" }, { db: { list: async () => { throw new Error("not_team"); } } });
  assert.deepEqual([response.status, response.body], [403, { error: "not_team" }]);
});

test("list answers the caller's role, every category and the team templates with signed posters", async () => {
  const response = await once({ action: "list" });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    role: "member",
    categories: [{ id: "promo", name: "Promo" }],
    niches: [{ id: "coaches", name: "Coaches & experts", moves: "Kinetic type · Key points" }, { id: "tech", name: "Tech & SaaS", moves: "Screen callouts" }],
    templates: [{
      id: template, slug: "t-bold-pop", name: "Bold Pop", category: "promo", status: "draft", niches: ["coaches", "tech"], liveVersion: null, latestVersion: 2,
      uses: 0, updatedAt: "2026-12-18T10:00:00+00:00", poster: `https://r2.example/${prefix}poster.jpg?type=image/jpeg`,
      run: { id: run, kind: "extract", status: "done", step: null, error: null },
    }],
  });
  assert.ok(response.log.includes(`list|${user}`));
  const empty = await once({ action: "list" }, { db: { list: async () => [{ ...teamRow, poster: null, run: null }] } });
  assert.equal(empty.body.templates[0].poster, null);
  assert.equal(empty.body.templates[0].run, null);
});

test("get signs every private file for an hour and never answers a storage key", async () => {
  const response = await once({ action: "get", template: template.toUpperCase() });
  assert.equal(response.status, 200);
  const { template: item } = response.body;
  assert.equal(item.reference, `https://r2.example/${referencePath}?type=video/mp4`);
  assert.deepEqual(item.versions[0], {
    n: 2, kind: "tweak", request: "bigger captions", usd: 0.01, style: { id: "t-bold-pop" }, styleMd: "# Bold",
    createdAt: "2026-12-18T10:00:00+00:00", publishedAt: null,
    preview: `https://r2.example/${prefix}preview.mp4?type=video/mp4`, loop: `https://r2.example/${prefix}loop.mp4?type=video/mp4`,
    poster: `https://r2.example/${prefix}poster.jpg?type=image/jpeg`,
  });
  assert.deepEqual([item.versions[1].preview, item.versions[1].loop, item.versions[1].poster], [null, null, null]);
  assert.deepEqual(item.runs, detail.runs);
  assert.ok(response.log.includes(`get|${user}|${template}`), "ids are passed in lower case");
  const removed = await once({ action: "get", template }, { db: { get: async () => ({ ...detail, reference: null }) } });
  assert.equal(removed.body.template.reference, null);
  const mov = await once({ action: "get", template }, { db: { get: async () => ({ ...detail, reference: `templates/${template}/reference.mov` }) } });
  assert.match(mov.body.template.reference, /type=video\/quicktime$/);
  assert.deepEqual((await once({ action: "get", template: "6f9619ff-0000-4000-8000-000000000000" })).body, { error: "not_found" });
  assert.deepEqual((await once({ action: "get", template: "bold" })).body, { error: "invalid_request" });
});

test("create checks slug, name, category, type and size (up to 300 MB) before the database", async () => {
  quiet();
  const response = await once({ action: "create", slug: "t-bold-pop", name: "  Bold Pop ", category: "promo", mime: "video/quicktime", size: MAX_REFERENCE_BYTES });
  mock.restoreAll();
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { id: template, slug: "t-bold-pop" });
  assert.deepEqual(response.log, [`create|${user}|t-bold-pop|Bold Pop|promo|video/quicktime|${300 * MiB}`], "no upload starts yet");
  quiet();
  const fallback = await once({ action: "create", slug: "t-a", name: "A", mime: "video/mp4", size: 1 });
  mock.restoreAll();
  assert.deepEqual(fallback.log, [`create|${user}|t-a|A||video/mp4|1`], "no category: the database default");
  const bad = [
    { slug: "bold", name: "Bold", mime: "video/mp4", size: 1 },
    { slug: "t-Bold", name: "Bold", mime: "video/mp4", size: 1 },
    { slug: `t-${"a".repeat(39)}`, name: "Bold", mime: "video/mp4", size: 1 },
    { slug: "t-bold", name: "   ", mime: "video/mp4", size: 1 },
    { slug: "t-bold", name: "x".repeat(41), mime: "video/mp4", size: 1 },
    { slug: "t-bold", name: "Bo\u0007ld", mime: "video/mp4", size: 1 },
    { slug: "t-bold", name: "Bold", category: "Promo!", mime: "video/mp4", size: 1 },
    { slug: "t-bold", name: "Bold", mime: "image/png", size: 1 },
    { slug: "t-bold", name: "Bold", mime: "video/mp4", size: MAX_REFERENCE_BYTES + 1 },
    { slug: "t-bold", name: "Bold", mime: "video/mp4", size: 0 },
    { slug: "t-bold", name: "Bold", mime: "video/mp4", size: 1.5 },
    { slug: "t-bold", name: "Bold", mime: "video/mp4", size: "1" },
  ];
  for (const fields of bad) {
    const refused = await once({ action: "create", ...fields });
    assert.deepEqual(refused.body, { error: "invalid_request" }, JSON.stringify(fields));
    assert.deepEqual(refused.log, []);
  }
  quiet();
  const emoji = await once({ action: "create", slug: "t-ok", name: "😀".repeat(40), mime: "video/mp4", size: 1 });
  mock.restoreAll();
  assert.equal(emoji.status, 200, "40 characters, not 40 bytes");
  for (const [code, status] of [["slug_taken", 409], ["invalid_request", 400], ["permission denied for function airveek_template_create", 503]]) {
    quiet();
    const failed = await once({ action: "create", slug: "t-a", name: "A", mime: "video/mp4", size: 1 }, { db: { create: async () => { throw new Error(code); } } });
    mock.restoreAll();
    assert.deepEqual([failed.status, failed.body], [status, { error: status === 503 ? "unavailable" : code }], code);
  }
});

test("edit renames or moves a template; it needs at least one change", async () => {
  assert.equal((await once({ action: "edit", template, name: " New name " })).status, 204);
  assert.deepEqual((await once({ action: "edit", template, category: "vlog" })).log, [`edit|${user}|${template}||vlog`]);
  assert.deepEqual((await once({ action: "edit", template, name: " New name " })).log, [`edit|${user}|${template}|New name|`]);
  for (const fields of [{}, { name: null, category: null }, { name: "" }, { category: 5 }]) {
    const refused = await once({ action: "edit", template, ...fields });
    assert.deepEqual([refused.body, refused.log], [{ error: "invalid_request" }, []], JSON.stringify(fields));
  }
  assert.deepEqual((await once({ action: "edit", template, name: "X" }, { db: { edit: async () => { throw new Error("not_found"); } } })).body, { error: "not_found" });
});

test("sign starts the reference upload on first use, saves its id and signs one PUT per 10 MB part", async () => {
  const response = await once({ action: "sign", template });
  assert.equal(response.status, 200);
  assert.equal(response.body.partSize, 10 * MiB);
  assert.equal(response.body.urls.length, 3);
  assert.deepEqual(response.log, [
    `reference|${template}`,
    `createUpload|${referencePath}|video/mp4`,
    `saveReferenceUpload|${template}||up-new`,
    `signParts|${referencePath}|up-new|${JSON.stringify(sizes)}`,
  ]);
  const largest = await once({ action: "sign", template }, { db: { reference: async () => ({ path: referencePath, mime: "video/mp4", size: MAX_REFERENCE_BYTES, uploadId: null }) } });
  assert.equal(largest.body.urls.length, 30);
});

test("sign reuses an upload in progress, and starts again when the old one is gone and the file is not there", async () => {
  const stored = { db: { reference: async () => ({ path: referencePath, mime: "video/mp4", size: referenceSize, uploadId: "up-old" }) } };
  const resumed = await once({ action: "sign", template }, stored);
  assert.deepEqual(resumed.log, [`reference|${template}`, `listParts|${referencePath}|up-old`, `signParts|${referencePath}|up-old|${JSON.stringify(sizes)}`]);
  const expired = await once({ action: "sign", template }, { ...stored, storage: { listParts: async () => null, objectSize: async () => null } });
  assert.equal(expired.status, 200);
  assert.ok(expired.log.includes(`saveReferenceUpload|${template}|up-old|up-new`), "only replaces the id it read");
  const done = await once({ action: "sign", template }, { ...stored, storage: { listParts: async () => null, objectSize: async () => referenceSize } });
  assert.deepEqual([done.status, done.body], [409, { error: "reference_uploaded" }]);
  assert.ok(!done.log.some((line) => line.startsWith("createUpload|") || line.startsWith("signParts|")));
});

test("sign aborts its own upload when another request saved one first, or the save failed", async () => {
  const lost = await once({ action: "sign", template }, { db: { saveReferenceUpload: async () => false } });
  assert.deepEqual([lost.status, lost.body], [409, { error: "template_busy" }]);
  assert.equal(lost.log.at(-1), `abortUpload|${referencePath}|up-new`);
  quiet();
  const broken = await once({ action: "sign", template }, { db: { saveReferenceUpload: async () => { throw new Error("db down"); } } });
  mock.restoreAll();
  assert.equal(broken.status, 503);
  assert.equal(broken.log.at(-1), `abortUpload|${referencePath}|up-new`);
});

test("sign and finish answer 404 for no team template and 409 when the reference is gone", async () => {
  for (const action of ["sign", "finish"]) {
    const missing = await once({ action, template }, { db: { reference: async () => null } });
    assert.deepEqual([missing.status, missing.body], [404, { error: "not_found" }], action);
    const removed = await once({ action, template }, { db: { reference: async () => ({ path: null, mime: "", size: 0, uploadId: null }) } });
    assert.deepEqual([removed.status, removed.body], [409, { error: "no_reference" }], action);
    assert.deepEqual((await once({ action, template: "x" })).body, { error: "invalid_request" });
  }
});

test("finish completes the upload only when every part has the planned size, and is safe to repeat", async () => {
  const stored = { db: { reference: async () => ({ path: referencePath, mime: "video/mp4", size: referenceSize, uploadId: "up-1" }) } };
  const response = await once({ action: "finish", template }, stored);
  assert.equal(response.status, 204);
  assert.deepEqual(response.log, [`reference|${template}`, `listParts|${referencePath}|up-1`, `completeUpload|${referencePath}|up-1|${JSON.stringify(listed)}`]);
  const short = await once({ action: "finish", template }, { ...stored, storage: { listParts: async () => listed.slice(0, 2) } });
  assert.deepEqual([short.status, short.body], [409, { error: "upload_incomplete" }]);
  assert.ok(!short.log.some((line) => line.startsWith("completeUpload|")));
  const wrong = await once({ action: "finish", template }, { ...stored, storage: { listParts: async () => [listed[0], { ...listed[1], size: 1 }, listed[2]] } });
  assert.equal(wrong.status, 409);
  const repeat = await once({ action: "finish", template }, { ...stored, storage: { listParts: async () => null, objectSize: async () => referenceSize } });
  assert.equal(repeat.status, 204);
  const gone = await once({ action: "finish", template }, { ...stored, storage: { completeUpload: async () => false, objectSize: async () => referenceSize } });
  assert.equal(gone.status, 204, "completed meanwhile by another request");
  const never = await once({ action: "finish", template });
  assert.deepEqual([never.status, never.body], [409, { error: "upload_incomplete" }], "no upload started");
});

test("run queues an extract once the whole reference is stored, or a tweak with a request, and wakes the server", async () => {
  const complete = { storage: { objectSize: async () => referenceSize } };
  const extract = await once({ action: "run", template, kind: "extract" }, complete);
  assert.deepEqual([extract.status, extract.body], [200, { id: run }]);
  assert.deepEqual(extract.log, [`reference|${template}`, `objectSize|${referencePath}`, `run|${user}|${template}|extract||`, "wake"]);
  const partial = await once({ action: "run", template, kind: "extract" }, { storage: { objectSize: async () => referenceSize - 1 } });
  assert.deepEqual([partial.status, partial.body], [409, { error: "upload_incomplete" }]);
  assert.ok(!partial.log.some((line) => line.startsWith("run|") || line === "wake"));
  const tweak = await once({ action: "run", template, kind: "tweak", request: "  bigger captions ", base: 2 });
  assert.deepEqual(tweak.log, [`run|${user}|${template}|tweak|bigger captions|2`, "wake"], "a tweak needs no reference");
  const newest = await once({ action: "run", template, kind: "tweak", request: "calmer" });
  assert.deepEqual(newest.log, [`run|${user}|${template}|tweak|calmer|`, "wake"]);
  for (const fields of [
    { kind: "remix" }, { kind: "tweak" }, { kind: "tweak", request: "   " }, { kind: "tweak", request: "x".repeat(1001) },
    { kind: "tweak", request: "x", base: 0 }, { kind: "tweak", request: "x", base: "2" }, { kind: "extract", base: 1 },
  ]) {
    const refused = await once({ action: "run", template, ...fields });
    assert.deepEqual([refused.body, refused.log], [{ error: "invalid_request" }, []], JSON.stringify(fields));
  }
  for (const [code, status] of [["template_busy", 409], ["no_reference", 409], ["not_found", 404], ["invalid_request", 400]]) {
    const failed = await once({ action: "run", template, kind: "tweak", request: "x" }, { db: { run: async () => { throw new Error(code); } } });
    assert.deepEqual([failed.status, failed.body], [status, { error: code }], code);
    assert.ok(!failed.log.includes("wake"));
  }
});

test("publish makes the version live, then copies its loop and poster to their public keys", async () => {
  quiet();
  const response = await once({ action: "publish", template, version: 2 });
  mock.restoreAll();
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    slug: "t-bold-pop", version: 2, loop: "public/templates/t-bold-pop/v2/loop.mp4", poster: "public/templates/t-bold-pop/v2/poster.jpg",
  });
  assert.deepEqual(response.log, [
    `publish|${user}|${template}|2`,
    `publishCopy|${prefix}loop.mp4|public/templates/t-bold-pop/v2/loop.mp4`,
    `publishCopy|${prefix}poster.jpg|public/templates/t-bold-pop/v2/poster.jpg`,
  ]);
  for (const version of [0, 10000, "2", 1.5, undefined]) {
    assert.deepEqual((await once({ action: "publish", template, version })).body, { error: "invalid_request" }, String(version));
  }
  for (const [code, status] of [["no_preview", 409], ["not_found", 404]]) {
    const failed = await once({ action: "publish", template, version: 2 }, { db: { publish: async () => { throw new Error(code); } } });
    assert.deepEqual([failed.status, failed.body], [status, { error: code }]);
    assert.ok(!failed.log.some((line) => line.startsWith("publishCopy|")));
  }
  quiet();
  const copyFails = await once({ action: "publish", template, version: 2 }, { storage: { publishCopy: async () => { throw new Error("r2 copy failed"); } } });
  const outside = await once({ action: "publish", template, version: 2 }, {
    db: { publish: async () => ({ slug: "t-x", version: 2, copy: [{ from: `users/${user}/logo.png`, to: "public/templates/t-x/v2/poster.jpg" }] }) },
  });
  mock.restoreAll();
  assert.deepEqual([copyFails.status, copyFails.body], [503, { error: "unavailable" }], "a retry publishes and copies again");
  assert.equal(outside.status, 503);
  assert.ok(!outside.log.some((line) => line.startsWith("publishCopy|")), "nothing outside a template's own files goes public");
});

test("status (unpublish or archive) is for the owner or an admin only", async () => {
  const member = await once({ action: "status", template, status: "draft" });
  assert.deepEqual([member.status, member.body, member.log], [403, { error: "not_allowed" }, []]);
  for (const role of ["owner", "admin"]) {
    quiet();
    const allowed = await once({ action: "status", template, status: "archived" }, { db: { role: async () => role } });
    mock.restoreAll();
    assert.equal(allowed.status, 204, role);
    assert.deepEqual(allowed.log, [`setStatus|${user}|${template}|archived`]);
  }
  for (const status of ["published", "deleted", undefined]) {
    const refused = await once({ action: "status", template, status }, { db: { role: async () => "owner" } });
    assert.deepEqual([refused.body, refused.log], [{ error: "invalid_request" }, []], String(status));
  }
});

test("members lists e-mail, role and date only", async () => {
  const response = await once({ action: "members" });
  assert.deepEqual(response.body, { members: [
    { email: "owner@example.invalid", role: "owner", addedAt: "2026-12-01T00:00:00+00:00" },
    { email: "maker@example.invalid", role: "member", addedAt: "2026-12-02T00:00:00+00:00" },
  ] });
  assert.ok(!JSON.stringify(response.body).includes(user));
});

test("unexpected errors are 503 with generic text only", async () => {
  const errors = mock.method(console, "error", () => {});
  const response = await once({ action: "list" }, { db: { list: async () => { throw new Error(`connection to ${referencePath} failed`); } } });
  assert.deepEqual([response.status, response.body], [503, { error: "unavailable" }]);
  assert.equal(errors.mock.callCount(), 1);
  assert.ok(!JSON.stringify(errors.mock.calls[0].arguments).includes(referencePath));
  mock.restoreAll();
});

test("get answers the template's industries, and niches sets 0 to 3 of them for the team only", async () => {
  const got = await once({ action: "get", template });
  assert.deepEqual(got.body.template.niches, ["coaches", "tech"]);
  assert.ok(got.log.includes(`nicheLinks|${template}`));
  const set = await once({ action: "niches", template, niches: ["tech", "coaches"] });
  assert.equal(set.status, 204);
  assert.deepEqual(set.log, [`setNiches|${user}|${template}|${JSON.stringify(["tech", "coaches"])}`]);
  assert.equal((await once({ action: "niches", template, niches: [] })).status, 204);
  for (const niches of [["a", "b", "c", "d"], ["a", "a"], ["Not Valid"], [1], "tech", undefined]) {
    const bad = await once({ action: "niches", template, niches });
    assert.deepEqual([bad.status, bad.body, bad.log], [400, { error: "invalid_request" }, []], JSON.stringify(niches));
  }
  const unknown = await once({ action: "niches", template, niches: ["nope"] }, { db: { setNiches: async () => { throw new Error("invalid_request"); } } });
  assert.deepEqual([unknown.status, unknown.body], [400, { error: "invalid_request" }]);
});
