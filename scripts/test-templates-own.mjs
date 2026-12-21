import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { classifyLink, templatesHandler } from "../supabase/functions/templates/handler.ts";

const MiB = 1024 * 1024;
const origin = "https://airveek.example";
const creator = "7368b4bc-4c12-4222-882a-6b51622c0b64";
const template = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";
const token = "header.payload.signature";
const referencePath = `templates/${template}/reference.mp4`;
const prefix = `templates/${template}/v1/`;
const sizes = [10 * MiB, 10 * MiB, 5 * MiB];
const listed = sizes.map((size, index) => ({ partNumber: index + 1, size, etag: `"e${index + 1}"` }));

const ownRow = {
  id: template, slug: "t-u-0123456789", name: "My style 1", status: "published", liveVersion: 1, referenceKind: "video",
  createdAt: "2026-12-22T10:00:00+00:00", tries: 1, poster: `${prefix}poster.jpg`, loop: `${prefix}loop.mp4`,
  run: { id: "run-1", status: "done", step: null, failCode: null, site: "TikTok", claim: "secret-claim" },
};

// Every dependency records its call. A user who is not on the team: role() answers null, and the team actions stay shut.
function fake(overrides = {}) {
  const log = [];
  const record = (name, fn) => async (...args) => {
    log.push([name, ...args.map((arg) => (typeof arg === "object" && arg !== null ? JSON.stringify(arg) : arg))].join("|"));
    return fn(...args);
  };
  const db = {
    role: async () => null,
    list: async () => { throw new Error("the team list must not run"); },
    categories: async () => [],
    niches: async () => [],
    nicheLinks: async () => [],
    setNiches: async () => {},
    get: async () => { throw new Error("the team get must not run"); },
    create: async () => { throw new Error("the team create must not run"); },
    edit: async () => {},
    reference: async () => { throw new Error("the team reference must not run"); },
    saveReferenceUpload: async () => true,
    run: async () => "r",
    publish: async () => ({ slug: "t-x", version: 1, copy: [] }),
    setStatus: async () => {},
    members: async () => [],
    ownList: async () => [ownRow],
    ownCreate: async (_user, _name, link) => (link
      ? { template, slug: ownRow.slug, run: "run-1", path: null }
      : { template, slug: ownRow.slug, run: null, path: referencePath }),
    ownReference: async () => ({ path: referencePath, mime: "video/mp4", size: 25 * MiB, uploadId: null }),
    saveOwnReferenceUpload: async () => true,
    ownStart: async () => "run-2",
    ownRetry: async () => "run-3",
    ownRemove: async () => {},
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
    userId: record("userId", overrides.userId ?? (async () => creator)),
    db: Object.fromEntries(Object.entries(db).map(([name, fn]) => [name, record(name, fn)])),
    storage: Object.fromEntries(Object.entries(storage).map(([name, fn]) => [name, record(name, fn)])),
    wake: () => log.push("wake"),
  };
  return { handler: templatesHandler(deps), log };
}

async function call(handler, body) {
  const response = await handler(new Request("https://supabase.example/functions/v1/templates", {
    method: "POST",
    headers: { origin, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function once(body, overrides) {
  const { handler, log } = fake(overrides);
  const response = await call(handler, body);
  return { ...response, log: log.filter((line) => !line.startsWith("userId|")) };
}

const quiet = () => {
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
};

test("own actions work for a user who is not on the team, without a team lookup, and the team actions stay shut", async () => {
  quiet();
  const { handler, log } = fake();
  const list = await call(handler, { action: "own_list" });
  assert.equal(list.status, 200);
  assert.ok(!log.some((line) => line.startsWith("role|")), "the team role is never looked up for own actions");
  for (const action of ["list", "get", "create", "edit", "sign", "finish", "run", "publish", "status", "members"]) {
    const refused = await call(handler, { action, template, slug: "t-x", name: "x", mime: "video/mp4", size: 1, kind: "extract", version: 1, status: "draft" });
    assert.deepEqual([action, refused.status, refused.body], [action, 403, { error: "not_team" }]);
  }
  mock.restoreAll();
});

test("own_list answers signed links and what the picker needs, never the claim or the owner", async () => {
  quiet();
  const { status, body, log } = await once({ action: "own_list" });
  mock.restoreAll();
  assert.equal(status, 200);
  assert.deepEqual(body, {
    styles: [{
      id: template, slug: "t-u-0123456789", name: "My style 1", ready: true, referenceKind: "video", createdAt: ownRow.createdAt, tries: 1, canRetry: false,
      poster: `https://r2.example/${prefix}poster.jpg?type=image/jpeg`, loop: `https://r2.example/${prefix}loop.mp4?type=video/mp4`,
      run: { status: "done", step: null, failCode: null, site: "TikTok" },
    }],
  });
  assert.deepEqual(log.filter((line) => line.startsWith("ownList|")), [`ownList|${creator}`]);
});

test("a failed style may be retried any number of times: canRetry ignores the tries", async () => {
  const failed = { ...ownRow, liveVersion: null, poster: null, loop: null, run: { id: "r", status: "failed", step: null, failCode: "link_private", site: "Instagram" } };
  const one = await once({ action: "own_list" }, { db: { ownList: async () => [{ ...failed, tries: 1 }] } });
  assert.deepEqual([one.body.styles[0].canRetry, one.body.styles[0].ready, one.body.styles[0].poster, one.body.styles[0].run.failCode], [true, false, null, "link_private"]);
  const two = await once({ action: "own_list" }, { db: { ownList: async () => [{ ...failed, tries: 2 }] } });
  assert.equal(two.body.styles[0].canRetry, true);
  const nine = await once({ action: "own_list" }, { db: { ownList: async () => [{ ...failed, tries: 9 }] } });
  assert.equal(nine.body.styles[0].canRetry, true);
});

test("own_create from a link: the host picks the label, the database gets the clean link, the server is woken", async () => {
  quiet();
  const { status, body, log } = await once({ action: "own_create", name: " My style 1 ", url: "https://www.tiktok.com/@a/video/1?x=1#frag" });
  mock.restoreAll();
  assert.equal(status, 200);
  assert.deepEqual(body, { id: template, slug: "t-u-0123456789", run: "run-1" });
  assert.deepEqual(log, [
    `ownCreate|${creator}|My style 1|{"url":"https://www.tiktok.com/@a/video/1?x=1","site":"TikTok"}|`,
    "wake",
  ]);
});

test("own_create from a file plans the upload and does not wake the server yet", async () => {
  quiet();
  const video = await once({ action: "own_create", name: "From a file", mime: "video/quicktime", size: 300 * MiB });
  const image = await once({ action: "own_create", name: "From a picture", mime: "image/webp", size: 15 * MiB });
  mock.restoreAll();
  assert.deepEqual([video.status, video.body.run], [200, null]);
  assert.deepEqual(video.log, [`ownCreate|${creator}|From a file||{"mime":"video/quicktime","size":${300 * MiB}}`]);
  assert.deepEqual(image.log, [`ownCreate|${creator}|From a picture||{"mime":"image/webp","size":${15 * MiB}}`]);
});

test("own_create checks the form: one source, a good name, the type and the size", async () => {
  const bad = [
    { name: "x" },
    { name: "x", url: "https://youtu.be/abc", mime: "video/mp4", size: 5 },
    { name: "x", url: "https://youtu.be/abc", size: 5 },
    { name: " ", url: "https://youtu.be/abc" },
    { name: "x".repeat(41), url: "https://youtu.be/abc" },
    { name: "a\u0007b", url: "https://youtu.be/abc" },
    { name: 5, url: "https://youtu.be/abc" },
    { name: "x", mime: "video/mp4", size: 300 * MiB + 1 },
    { name: "x", mime: "image/png", size: 15 * MiB + 1 },
    { name: "x", mime: "image/gif", size: 5 },
    { name: "x", mime: "application/pdf", size: 5 },
    { name: "x", mime: "video/mp4", size: 0 },
    { name: "x", mime: "video/mp4", size: 1.5 },
    { name: "x", mime: "video/mp4" },
    { name: "x", url: "https://youtu.be/" + "a".repeat(600) },
    { name: "x", url: 7 },
  ];
  for (const body of bad) {
    const response = await once({ action: "own_create", ...body });
    assert.deepEqual([JSON.stringify(body).slice(0, 60), response.status, response.body, response.log], [JSON.stringify(body).slice(0, 60), 400, { error: "invalid_request" }, []]);
  }
});

test("link rules: https only, no credentials, no IP, no localhost, only known sites or a direct video file", async () => {
  const refused = [
    "http://www.tiktok.com/@a/video/1",
    "https://user:pass@www.tiktok.com/@a/video/1",
    "https://user@youtu.be/abc",
    "https://127.0.0.1/clip.mp4",
    "https://10.0.0.5/clip.mp4",
    "https://169.254.169.254/latest/meta-data/clip.mp4",
    "https://2130706433/clip.mp4",
    "https://0x7f.1/clip.mp4",
    "https://[::1]/clip.mp4",
    "https://[2001:db8::1]/clip.mp4",
    "https://localhost/clip.mp4",
    "https://app.localhost/clip.mp4",
    "https://printer.local/clip.mp4",
    "https://metadata.internal/clip.mp4",
    "https://nas.lan/clip.mp4",
    "https://intranet/clip.mp4",
    "https://www.tiktok.com:8443/@a/video/1",
    "ftp://example.com/clip.mp4",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://example.com/page.html",
    "https://example.com/clip.mp4.exe",
    "https://eviltiktok.com/@a/video/1",
    "https://tiktok.com.evil.example/@a/video/1",
    "https://youtube.com.example/watch?v=1",
    "not a link",
    "//youtu.be/abc",
  ];
  for (const url of refused) {
    assert.throws(() => classifyLink(url), { message: "link_not_video" }, url);
    const response = await once({ action: "own_create", name: "x", url });
    assert.deepEqual([url, response.status, response.body, response.log], [url, 400, { error: "link_not_video" }, []]);
  }
});

test("each site maps to its label; a direct .mp4, .mov or .webm link is 'the link'", () => {
  const cases = [
    ["https://www.instagram.com/reel/abc/", "Instagram"],
    ["https://instagram.com/reel/abc/", "Instagram"],
    ["https://www.tiktok.com/@a/video/1", "TikTok"],
    ["https://vm.tiktok.com/ZM123/", "TikTok"],
    ["https://www.youtube.com/shorts/abc", "YouTube"],
    ["https://m.youtube.com/watch?v=abc", "YouTube"],
    ["https://youtu.be/abc", "YouTube"],
    ["https://x.com/a/status/1", "X"],
    ["https://twitter.com/a/status/1", "X"],
    ["https://www.facebook.com/reel/1", "Facebook"],
    ["https://fb.watch/abc/", "Facebook"],
    ["https://vimeo.com/123", "Vimeo"],
    ["https://www.linkedin.com/posts/a", "LinkedIn"],
    ["https://cdn.example.com/a/b/clip.mp4?sig=1", "the link"],
    ["https://cdn.example.com/a/CLIP.MOV", "the link"],
    ["https://example.com/clip.webm", "the link"],
    ["https://YOUTU.BE/abc", "YouTube"],
  ];
  for (const [url, site] of cases) assert.equal(classifyLink(url).site, site, url);
  assert.equal(classifyLink("  https://youtu.be/abc#t=5  ").url, "https://youtu.be/abc");
  assert.equal(classifyLink("https://youtu.be:443/abc").url, "https://youtu.be/abc");
});

test("the creator comes from the token: a user in the body is ignored, and own_sign reads only the creator's own reference", async () => {
  quiet();
  const other = "11111111-2222-4333-8444-555555555555";
  const { handler, log } = fake({ db: { ownReference: async (user) => (user === creator ? { path: referencePath, mime: "video/mp4", size: 25 * MiB, uploadId: null } : null) } });
  const mine = await call(handler, { action: "own_sign", template, user: other });
  assert.equal(mine.status, 200);
  assert.equal(mine.body.urls.length, 3);
  assert.ok(log.some((line) => line === `ownReference|${creator}|${template}`));
  assert.ok(log.some((line) => line.startsWith(`saveOwnReferenceUpload|${creator}|${template}|`)));
  assert.ok(!log.some((line) => line.startsWith("reference|") || line.startsWith("saveReferenceUpload|")), "the team reference is never read");
  // Someone else's style (or a removed one) is the same answer as a missing one.
  const stranger = fake({ userId: async () => other, db: { ownReference: async (user) => (user === creator ? { path: referencePath, mime: "video/mp4", size: 1, uploadId: null } : null) } });
  assert.deepEqual((await call(stranger.handler, { action: "own_sign", template })).body, { error: "not_found" });
  assert.deepEqual((await call(stranger.handler, { action: "own_finish", template })).body, { error: "not_found" });
  mock.restoreAll();
});

test("own_finish completes the upload, queues the run and wakes the server; an incomplete upload queues nothing", async () => {
  quiet();
  const done = await once({ action: "own_finish", template }, { storage: { objectSize: async () => 25 * MiB } });
  assert.deepEqual([done.status, done.body], [200, { run: "run-2" }]);
  assert.deepEqual(done.log.filter((line) => line.startsWith("ownStart|") || line === "wake"), [`ownStart|${creator}|${template}`, "wake"]);
  const partial = await once({ action: "own_finish", template }, { db: { ownReference: async () => ({ path: referencePath, mime: "video/mp4", size: 25 * MiB, uploadId: "up-1" }) },
    storage: { listParts: async () => listed.slice(0, 2) } });
  mock.restoreAll();
  assert.deepEqual([partial.status, partial.body], [409, { error: "upload_incomplete" }]);
  assert.ok(!partial.log.some((line) => line.startsWith("ownStart|") || line === "wake"));
});

test("own_retry and own_remove go to the database as the creator; retry wakes the server", async () => {
  quiet();
  const retry = await once({ action: "own_retry", template });
  const remove = await once({ action: "own_remove", template });
  mock.restoreAll();
  assert.deepEqual([retry.status, retry.body, retry.log], [200, { run: "run-3" }, [`ownRetry|${creator}|${template}`, "wake"]]);
  assert.deepEqual([remove.status, remove.body, remove.log], [204, null, [`ownRemove|${creator}|${template}`]]);
  for (const action of ["own_retry", "own_remove", "own_sign", "own_finish"]) {
    assert.deepEqual((await once({ action, template: "not-a-uuid" })).body, { error: "invalid_request" }, action);
  }
});

test("the failures the database reports reach the creator with their own codes", async () => {
  quiet();
  const cases = [
    ["not_found", 404], ["no_reference", 409],
  ];
  for (const [code, status] of cases) {
    const create = await once({ action: "own_create", name: "x", url: "https://youtu.be/abc" }, { db: { ownCreate: async () => { throw new Error(code); } } });
    assert.deepEqual([code, create.status, create.body], [code, status, { error: code }]);
    assert.ok(!create.log.includes("wake"), "no wake after a refusal");
  }
  const outage = await once({ action: "own_list" }, { db: { ownList: async () => { throw new Error("connection reset"); } } });
  mock.restoreAll();
  assert.deepEqual([outage.status, outage.body], [503, { error: "unavailable" }]);
});
