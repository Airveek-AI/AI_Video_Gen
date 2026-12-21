import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { specProblem } from "../app/_lib/edit-tray.ts";
import { changeSpecOf, downloadName, videoUploadHandler } from "../supabase/functions/video-upload/handler.ts";

const MiB = 1024 * 1024;
const origin = "https://airveek.example";
const user = "7368b4bc-4c12-4222-882a-6b51622c0b64";
const video = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";
const token = "header.payload.signature";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const files = [
  { id: "1b4e28ba-2fa1-41d2-883f-0016d3cca427", position: 0, path: `${user}/${video}/1b4e28ba-2fa1-41d2-883f-0016d3cca427.mp4`, mime: "video/mp4", size: 25 * MiB, uploadId: "up-0" },
  { id: "2c5f39cb-3a02-42e3-994g-1127e4ddb538", position: 1, path: `${user}/${video}/2c5f39cb-3a02-42e3-994a-1127e4ddb538.png`, mime: "image/png", size: 1000, uploadId: "up-1" },
];
const partsOf = {
  [files[0].path]: [10 * MiB, 10 * MiB, 5 * MiB],
  [files[1].path]: [1000],
};
const listedFor = (path) => partsOf[path].map((size, index) => ({ partNumber: index + 1, size, etag: `&quot;e${index + 1}&quot;` }));
const indexOfPath = (path) => files.findIndex((file) => file.path === path);
const resultPath = `${user}/${video}/result-9d4b6e2a-1f3c-4b7e-8a52-3c1d0e9f7a11.mp4`;
const changedId = "0b8d1c2e-5a4f-4e7b-9c1d-2f3e4a5b6c7d";

// Every dependency records its call so the tests can check order and arguments.
function fake(overrides = {}) {
  const log = [];
  const record = (name, fn) => async (...args) => {
    log.push([name, ...args.map((arg) => (typeof arg === "object" && arg !== null ? JSON.stringify(arg) : arg))].join("|"));
    return fn(...args);
  };
  const db = {
    createVideo: async () => ({ id: video, files: files.map(({ id, position, path, mime, size }) => ({ id, position, path, mime, size })) }),
    saveUpload: async () => {},
    uploadFile: async (_userId, _videoId, position) => {
      const file = files[position];
      return file ? { path: file.path, size: file.size, uploadId: file.uploadId, status: "uploading" } : null;
    },
    videoFiles: async () => files.map(({ path, size, uploadId }) => ({ path, size, uploadId })),
    submit: async () => "queued",
    beginDelete: async () => files.map(({ path, uploadId }) => ({ path, uploadId })),
    finishDelete: async () => {},
    resultFile: async () => ({ path: resultPath, title: "My clip" }),
    liveRef: async () => null,
    archiveRef: async () => null,
    chatVideos: async () => [],
    answer: async (_userId, _videoId, answers) => answers,
    changeVideo: async () => changedId,
    useStyle: async () => {},
    getSettings: async () => ({ captions: true, logo: false }),
    setSettings: async (_userId, _chat, settings) => ({ captions: true, ...settings }),
    clearFeel: async () => ({ captions: true, feel_label: null }),
    setLogo: async () => `users/${user}/logo.png`,
    ...overrides.db,
  };
  const storage = {
    createUpload: async (path) => `up-${indexOfPath(path)}`,
    signParts: async (path, _uploadId, sizes) => sizes.map((_, index) => `https://r2.example/${path}?part=${index + 1}`),
    listParts: async (path) => listedFor(path),
    completeUpload: async () => true,
    abortUpload: async () => {},
    objectSize: async () => null,
    deleteObject: async () => {},
    signPut: async (path, mime, size) => `https://r2.example/${path}?put=${mime}&size=${size}`,
    signGet: async (path, options = {}) => `https://r2.example/${path}?${new URLSearchParams(options).toString()}`,
    ...overrides.storage,
  };
  const recordedDb = Object.fromEntries(Object.entries(db).map(([name, fn]) => [name, record(name, fn)]));
  const recordedStorage = Object.fromEntries(Object.entries(storage).map(([name, fn]) => [name, record(name, fn)]));
  const deps = {
    origins: new Set([origin]),
    userId: record("userId", overrides.userId ?? (async () => user)),
    db: recordedDb,
    storage: recordedStorage,
  };
  return { handler: videoUploadHandler(deps), log };
}

async function call(handler, body, { method = "POST", requestOrigin = origin, auth = `Bearer ${token}`, type = "application/json" } = {}) {
  const headers = { origin: requestOrigin };
  if (auth !== null) headers.authorization = auth;
  if (type !== null) headers["content-type"] = type;
  const init = { method, headers };
  if (method === "POST" && body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const response = await handler(new Request("https://supabase.example/functions/v1/video-upload", init));
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

test("HTTP hygiene: origin, method, token, content type and body size are checked before any dependency", async () => {
  const { handler, log } = fake();
  const preflight = await call(handler, undefined, { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("cache-control"), "no-store");
  assert.equal(preflight.headers.get("vary"), "Origin");
  assert.deepEqual(await call(handler, { action: "start" }, { requestOrigin: "https://example.invalid" }).then((r) => r.body), { error: "origin" });
  assert.equal((await call(handler, undefined, { method: "GET" })).status, 405);
  assert.deepEqual((await call(handler, { action: "start" }, { auth: null })).body, { error: "session" });
  assert.deepEqual((await call(handler, { action: "start" }, { auth: "Bearer short" })).body, { error: "session" });
  assert.deepEqual((await call(handler, { action: "start" }, { type: "text/plain" })).body, { error: "invalid_request" });
  assert.deepEqual((await call(handler, "[]")).body, { error: "invalid_request" });
  assert.deepEqual((await call(handler, "not json")).body, { error: "invalid_request" });
  assert.equal((await call(handler, "x".repeat(70000))).status, 413);
  assert.deepEqual((await call(handler, { action: "rename" })).body, { error: "invalid_request" });
  assert.deepEqual(log, [`userId|${token}`]);
});

test("an unknown user is 401 and an auth outage is 503", async () => {
  const missing = fake({ userId: async () => null });
  assert.deepEqual((await call(missing.handler, { action: "start" })).body, { error: "session" });
  const outage = fake({ userId: async () => { throw new Error("auth down"); } });
  const response = await call(outage.handler, { action: "start" });
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { error: "unavailable" });
  assert.deepEqual(missing.log, ["userId|" + token]);
});

test("start plans the files, creates one multipart upload per file and saves each id", async () => {
  const { handler, log } = fake();
  const response = await call(handler, {
    action: "start",
    prompt: "Make it",
    style: "cinematic",
    quality: "high",
    files: [{ name: "clip.mp4", size: 25 * MiB, mime: "video/mp4" }, { name: "logo.png", size: 1000, mime: "image/png" }],
  });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { id: video, files: [{ position: 0 }, { position: 1 }] });
  assert.deepEqual(log, [
    `userId|${token}`,
    `createVideo|${user}|Make it|cinematic|high|${JSON.stringify([{ name: "clip.mp4", size: 25 * MiB, mime: "video/mp4" }, { name: "logo.png", size: 1000, mime: "image/png" }])}||`,
    `createUpload|${files[0].path}|video/mp4`,
    `saveUpload|${files[0].id}|up-0`,
    `createUpload|${files[1].path}|image/png`,
    `saveUpload|${files[1].id}|up-1`,
  ]);
  assert.ok(!JSON.stringify(response.body).includes(files[0].path));
});

test("start with no quality is normal, and the database gets the quality it was given", async () => {
  const listed = [{ name: "clip.mp4", size: 25 * MiB, mime: "video/mp4" }];
  const older = fake();
  assert.equal((await call(older.handler, { action: "start", prompt: "Make it", style: "cinematic", files: listed })).status, 200);
  assert.ok(older.log.includes(`createVideo|${user}|Make it|cinematic|normal|${JSON.stringify(listed)}||`));
  const medium = fake();
  assert.equal((await call(medium.handler, { action: "start", prompt: "Make it", style: "cinematic", quality: "medium", files: listed })).status, 200);
  assert.ok(medium.log.includes(`createVideo|${user}|Make it|cinematic|medium|${JSON.stringify(listed)}||`));
});

test("start sent inside a chat passes the chat to the database, so the new video joins it instead of starting a new chat", async () => {
  const listed = [{ name: "clip.mp4", size: 25 * MiB, mime: "video/mp4" }];
  const chat = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  const inChat = fake();
  assert.equal((await call(inChat.handler, { action: "start", prompt: "Next one", style: "cinematic", quality: "high", chat, files: listed })).status, 200);
  assert.ok(inChat.log.includes(`createVideo|${user}|Next one|cinematic|high|${JSON.stringify(listed)}|${chat}|`));
  const fresh = fake();
  assert.equal((await call(fresh.handler, { action: "start", prompt: "New", style: null, chat: null, files: listed })).status, 200);
  assert.ok(fresh.log.includes(`createVideo|${user}|New||normal|${JSON.stringify(listed)}||`), "null is a new chat");
  for (const bad of ["not-a-uuid", 5, {}]) {
    const refused = fake();
    const response = await call(refused.handler, { action: "start", prompt: "x", style: null, chat: bad, files: listed });
    assert.deepEqual(response.body, { error: "invalid_request" });
    assert.ok(!refused.log.some((line) => line.startsWith("createVideo|")));
  }
});

test("start with a style from Explore counts one use of that share after the uploads exist; a failed count does not stop it", async () => {
  const listed = [{ name: "clip.mp4", size: 25 * MiB, mime: "video/mp4" }];
  const share = "9b2f4c1e-7d3a-4e5b-8c6d-1a2b3c4d5e6f";
  const used = fake();
  assert.equal((await call(used.handler, { action: "start", prompt: "x", style: "daily-diary", styleSource: share, files: listed })).status, 200);
  const at = used.log.indexOf(`useStyle|${user}|${share}`);
  assert.ok(at > used.log.findLastIndex((line) => line.startsWith("saveUpload|")), "counted after the uploads were created");
  const none = fake();
  assert.equal((await call(none.handler, { action: "start", prompt: "x", style: null, styleSource: null, files: listed })).status, 200);
  assert.ok(!none.log.some((line) => line.startsWith("useStyle|")));
  const failing = fake({ db: { useStyle: async () => { throw new Error("db down"); } } });
  mock.method(console, "error", () => {});
  assert.equal((await call(failing.handler, { action: "start", prompt: "x", style: null, styleSource: share, files: listed })).status, 200);
  mock.restoreAll();
  const bad = fake();
  assert.deepEqual((await call(bad.handler, { action: "start", prompt: "x", style: null, styleSource: "sample-01", files: listed })).body, { error: "invalid_request" });
  assert.ok(!bad.log.some((line) => line.startsWith("createVideo|")));
});

test("start rejects malformed input before any database call", async () => {
  const bad = [
    { action: "start", prompt: 5, style: null, files: [] },
    { action: "start", prompt: "x", style: 7, files: [] },
    { action: "start", prompt: "x", style: null, quality: "ultra", files: [] },
    { action: "start", prompt: "x", style: null, quality: null, files: [] },
    { action: "start", prompt: "x", style: null, files: "clip.mp4" },
    { action: "start", prompt: "x", style: null, files: [{ size: 1, mime: "video/mp4" }] },
    { action: "start", prompt: "x", style: null, files: [{ name: "a.mp4", size: "1", mime: "video/mp4" }] },
    { action: "start", prompt: "x", style: null, files: [null] },
    { action: "start", prompt: "x", style: null, files: [{ name: "a.mp4", size: 1.5, mime: "video/mp4" }] },
  ];
  for (const body of bad) {
    const { handler, log } = fake();
    assert.deepEqual((await call(handler, body)).body, { error: "invalid_request" }, JSON.stringify(body));
    assert.deepEqual(log, [`userId|${token}`]);
  }
});

test("start cleans up like delete when R2 fails, and answers 503", async () => {
  const body = { action: "start", prompt: "x", style: null, files: [{ name: "a.mp4", size: 25 * MiB, mime: "video/mp4" }, { name: "b.png", size: 1000, mime: "image/png" }] };
  const second = fake({
    storage: {
      createUpload: async (path) => {
        if (path === files[1].path) throw new Error("r2 request failed");
        return "up-0";
      },
    },
    db: { beginDelete: async () => [{ path: files[0].path, uploadId: "up-0" }, { path: files[1].path, uploadId: null }] },
  });
  const response = await call(second.handler, body);
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { error: "unavailable" });
  const cleanup = second.log.slice(second.log.findIndex((line) => line.startsWith("beginDelete")));
  assert.equal(cleanup[0], `beginDelete|${user}|${video}`);
  assert.equal(cleanup.at(-1), `finishDelete|${user}|${video}`);
  assert.equal(cleanup.filter((line) => line.startsWith("abortUpload|")).length, 1, "one abort, for the upload that exists");
  assert.ok(cleanup.indexOf(`abortUpload|${files[0].path}|up-0`) < cleanup.indexOf(`deleteObject|${files[0].path}`));
  assert.equal(cleanup.filter((line) => line.startsWith("deleteObject|")).length, 2);
  const saving = fake({ db: { saveUpload: async () => { throw new Error("db down"); }, beginDelete: async () => [] } });
  assert.equal((await call(saving.handler, body)).status, 503);
  assert.ok(saving.log.includes(`abortUpload|${files[0].path}|up-0`), "a created upload is aborted even when its id was not saved");
  assert.equal(saving.log.at(-1), `finishDelete|${user}|${video}`);

  const cleanupFails = fake({
    storage: { createUpload: async () => { throw new Error("r2 request failed"); } },
    db: { beginDelete: async () => { throw new Error("db down"); } },
  });
  assert.equal((await call(cleanupFails.handler, body)).status, 503);
});

test("start maps database codes to their statuses and anything else to 503", async () => {
  const cases = [
    ["video_limit", 409], ["daily_limit", 429], ["storage_limit", 409], ["storage_full", 409], ["invalid_request", 400],
    ["permission denied for function airveek_create_video", 503],
  ];
  for (const [code, status] of cases) {
    const { handler } = fake({ db: { createVideo: async () => { throw new Error(code); } } });
    const response = await call(handler, { action: "start", prompt: "x", style: null, files: [{ name: "a.mp4", size: 1, mime: "video/mp4" }] });
    assert.equal(response.status, status, code);
    assert.deepEqual(response.body, { error: status === 503 ? "unavailable" : code }, code);
  }
});

test("sign issues one presigned PUT per part, using the planned part sizes", async () => {
  const { handler, log } = fake();
  const response = await call(handler, { action: "sign", video, position: 0 });
  assert.equal(response.status, 200);
  assert.equal(response.body.partSize, 10 * MiB);
  assert.equal(response.body.urls.length, 3);
  assert.ok(log.includes(`signParts|${files[0].path}|up-0|${JSON.stringify([10 * MiB, 10 * MiB, 5 * MiB])}`));
  const small = await call(handler, { action: "sign", video, position: 1 });
  assert.equal(small.body.urls.length, 1);
});

test("sign answers 404 for another owner, a finished video, or a missing upload id", async () => {
  const notFound = [
    fake({ db: { uploadFile: async () => null } }),
    fake({ db: { uploadFile: async () => ({ path: files[0].path, size: files[0].size, uploadId: "up-0", status: "queued" }) } }),
    fake({ db: { uploadFile: async () => ({ path: files[0].path, size: files[0].size, uploadId: null, status: "uploading" }) } }),
  ];
  for (const { handler, log } of notFound) {
    assert.deepEqual((await call(handler, { action: "sign", video, position: 0 })).body, { error: "not_found" });
    assert.ok(!log.some((line) => line.startsWith("signParts|")));
  }
});

test("sign checks its inputs before the database", async () => {
  const bad = [
    { action: "sign", video, position: 10 },
    { action: "sign", video, position: -1 },
    { action: "sign", video, position: "1" },
    { action: "sign", video, position: 1.5 },
    { action: "sign", video: "nope", position: 0 },
    { action: "sign", position: 0 },
    { action: "finish", video: "nope" },
    { action: "delete", video: 7 },
  ];
  for (const body of bad) {
    const { handler, log } = fake();
    assert.deepEqual((await call(handler, body)).body, { error: "invalid_request" }, JSON.stringify(body));
    assert.deepEqual(log, [`userId|${token}`]);
  }
});

test("finish completes every upload and submits the video", async () => {
  const { handler, log } = fake();
  const response = await call(handler, { action: "finish", video });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { status: "queued" });
  assert.equal(log.filter((line) => line.startsWith("completeUpload|")).length, 2);
  assert.ok(!log.some((line) => line.startsWith("objectSize|")));
  assert.equal(log.at(-1), `submit|${user}|${video}`);
});

test("finish refuses incomplete part lists before completing anything", async () => {
  const cases = {
    missingPart: (path) => listedFor(path).slice(0, -1),
    wrongSize: (path) => listedFor(path).map((part, index) => index === 1 ? { ...part, size: part.size - 1 } : part),
    wrongOrder: (path) => listedFor(path).map((part, index) => index === 1 ? { ...part, partNumber: 3 } : part),
    extraPart: (path) => [...listedFor(path), { partNumber: 4, size: 1, etag: "&quot;e4&quot;" }],
    noParts: () => [],
  };
  for (const [name, listParts] of Object.entries(cases)) {
    const { handler, log } = fake({ storage: { listParts: async (path) => listParts(path) } });
    assert.deepEqual((await call(handler, { action: "finish", video })).body, { error: "upload_incomplete" }, name);
    assert.ok(!log.some((line) => line.startsWith("completeUpload|")), name);
    assert.ok(!log.some((line) => line.startsWith("submit|")), name);
  }
});

test("finish completes nothing when only one file of a video is missing parts", async () => {
  const { handler, log } = fake({ storage: { listParts: async (path) => path === files.at(-1).path ? [] : listedFor(path) } });
  assert.deepEqual((await call(handler, { action: "finish", video })).body, { error: "upload_incomplete" });
  assert.ok(!log.some((line) => line.startsWith("completeUpload|")));
});

test("finish is a safe repeat once the uploads completed, and checks the stored object size", async () => {
  const gone = fake({ storage: { listParts: async () => null, objectSize: async (path) => files[indexOfPath(path)].size } });
  assert.deepEqual((await call(gone.handler, { action: "finish", video })).body, { status: "queued" });
  assert.ok(!gone.log.some((line) => line.startsWith("completeUpload|")));

  const wrongObject = fake({ storage: { listParts: async () => null, objectSize: async () => 7 } });
  assert.deepEqual((await call(wrongObject.handler, { action: "finish", video })).body, { error: "upload_incomplete" });
  const missingObject = fake({ storage: { listParts: async () => null, objectSize: async () => null } });
  assert.deepEqual((await call(missingObject.handler, { action: "finish", video })).body, { error: "upload_incomplete" });

  const raced = fake({ storage: { completeUpload: async () => false, objectSize: async (path) => files[indexOfPath(path)].size } });
  assert.deepEqual((await call(raced.handler, { action: "finish", video })).body, { status: "queued" });
});

test("finish answers 404 for a video the user does not own or that has no files", async () => {
  const { handler, log } = fake({ db: { videoFiles: async () => [] } });
  assert.deepEqual((await call(handler, { action: "finish", video })).body, { error: "not_found" });
  assert.equal(log.length, 2);
});

test("finish after a delete meanwhile removes the objects again and answers 404", async () => {
  const { handler, log } = fake({ db: { submit: async () => { throw new Error("not_found"); } } });
  const response = await call(handler, { action: "finish", video });
  assert.equal(response.status, 404);
  assert.deepEqual(response.body, { error: "not_found" });
  for (const file of files) {
    assert.ok(log.includes(`deleteObject|${file.path}`), file.path);
  }
});

test("finish passes on submit and storage errors with the right status", async () => {
  const stale = fake({ db: { submit: async () => { throw new Error("upload_incomplete"); } } });
  assert.deepEqual((await call(stale.handler, { action: "finish", video })).body, { error: "upload_incomplete" });
  for (const file of files) assert.ok(stale.log.includes(`deleteObject|${file.path}`), file.path);
  const broken = fake({ storage: { listParts: async () => { throw new Error("r2 request failed"); } } });
  const response = await call(broken.handler, { action: "finish", video });
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { error: "unavailable" });
});

test("delete aborts each multipart upload before deleting its object, then removes the row last", async () => {
  const { handler, log } = fake();
  const response = await call(handler, { action: "delete", video });
  assert.equal(response.status, 204);
  assert.equal(response.body, null);
  assert.equal(log[1], `liveRef|${user}|${video}`, "the live keys are read before the row is marked deleting");
  assert.equal(log[2], `archiveRef|${user}|${video}`);
  assert.equal(log[3], `beginDelete|${user}|${video}`);
  assert.ok(log.indexOf(`finishDelete|${user}|${video}`) > log.indexOf(`beginDelete|${user}|${video}`));
  for (const file of files) {
    const abort = log.indexOf(`abortUpload|${file.path}|${file.uploadId}`);
    const removed = log.indexOf(`deleteObject|${file.path}`);
    assert.ok(abort >= 0 && removed > abort, file.path);
  }
});

test("delete of a missing video, or of objects with no upload id, still succeeds", async () => {
  const missing = fake({ db: { beginDelete: async () => [] } });
  assert.equal((await call(missing.handler, { action: "delete", video })).status, 204);
  assert.deepEqual(missing.log.slice(1), [`liveRef|${user}|${video}`, `archiveRef|${user}|${video}`, `beginDelete|${user}|${video}`, `finishDelete|${user}|${video}`]);

  const noUploads = fake({ db: { beginDelete: async () => [{ path: files[0].path, uploadId: null }] } });
  assert.equal((await call(noUploads.handler, { action: "delete", video })).status, 204);
  assert.ok(!noUploads.log.some((line) => line.startsWith("abortUpload|")));
  assert.ok(noUploads.log.includes(`deleteObject|${files[0].path}`));
});

test("delete refuses a processing video without touching storage", async () => {
  const { handler, log } = fake({ db: { beginDelete: async () => { throw new Error("video_busy"); } } });
  assert.deepEqual((await call(handler, { action: "delete", video })).body, { error: "video_busy" });
  assert.deepEqual(log, [`userId|${token}`, `liveRef|${user}|${video}`, `archiveRef|${user}|${video}`, `beginDelete|${user}|${video}`]);
});

test("delete never runs more than ten removals at once", async () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({ path: `${user}/${video}/${index}.mp4`, uploadId: null }));
  let running = 0;
  let peak = 0;
  let removed = 0;
  const { handler } = fake({
    db: { beginDelete: async () => rows },
    storage: {
      deleteObject: async () => {
        running += 1;
        peak = Math.max(peak, running);
        await sleep(5);
        running -= 1;
        removed += 1;
      },
    },
  });
  assert.equal((await call(handler, { action: "delete", video })).status, 204);
  assert.equal(removed, 25);
  assert.equal(peak, 10);
});

test("unexpected errors are 503 with generic text only", async () => {
  const errors = mock.method(console, "error", () => {});
  try {
    const { handler } = fake({ storage: { signParts: async () => { throw new Error("secret detail"); } } });
    const response = await call(handler, { action: "sign", video, position: 0 });
    assert.equal(response.status, 503);
    assert.deepEqual(response.body, { error: "unavailable" });
    assert.ok(!JSON.stringify(response.body).includes("secret"));
    assert.equal(errors.mock.callCount(), 1);
    assert.equal(errors.mock.calls[0].arguments[0], "Video upload request failed");
  } finally {
    errors.mock.restore();
  }
});

test("result returns a watch link and a download link for the caller's own finished video", async () => {
  const { handler, log } = fake();
  const response = await call(handler, { action: "result", video });
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(response.body).sort(), ["download", "watch"]);
  assert.ok(response.body.watch.includes(resultPath));
  assert.ok(response.body.download.includes(resultPath));
  assert.deepEqual(log, [
    `userId|${token}`,
    `resultFile|${user}|${video}`,
    `signGet|${resultPath}|${JSON.stringify({ contentType: "video/mp4" })}`,
    `signGet|${resultPath}|${JSON.stringify({ filename: "My clip.mp4" })}`,
  ]);
});

test("result also returns the light preview and scene pictures, signed like the main file, when the timeline lists them", async () => {
  const { handler, log } = fake({ db: { resultFile: async () => ({ path: resultPath, title: "My clip", proxy: true, frames: true }) } });
  const response = await call(handler, { action: "result", video });
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(response.body).sort(), ["download", "frames", "proxy", "watch"]);
  assert.ok(response.body.proxy.includes(`proxy/${resultPath}`));
  assert.ok(response.body.frames.includes(`proxy/${resultPath.replace(/\.mp4$/, "")}-scenes.jpg`));
  assert.ok(log.includes(`signGet|proxy/${resultPath}|${JSON.stringify({ contentType: "video/mp4" })}`));
  assert.ok(log.includes(`signGet|proxy/${resultPath.replace(/\.mp4$/, "")}-scenes.jpg|${JSON.stringify({ contentType: "image/jpeg" })}`));
});

test("result signs only what the timeline lists: a proxy without frames, and nothing for old versions", async () => {
  const only = fake({ db: { resultFile: async () => ({ path: resultPath, title: "My clip", proxy: true, frames: false }) } });
  assert.deepEqual(Object.keys((await call(only.handler, { action: "result", video })).body).sort(), ["download", "proxy", "watch"]);
  const old = fake({ db: { resultFile: async () => ({ path: resultPath, title: "My clip", proxy: false, frames: false }) } });
  assert.deepEqual(Object.keys((await call(old.handler, { action: "result", video })).body).sort(), ["download", "watch"]);
  assert.ok(!old.log.some((line) => line.includes("proxy/")));
});

const liveKeys = (id = video, claim = "mxu8bwdb-39ee2beb") => ({
  "live.json": `live/${user}/${id}/${claim}/live.json`,
  "poster.jpg": `live/${user}/${id}/${claim}/poster.jpg`,
  foot: `live/${user}/foot/${"a".repeat(32)}.mp4`,
  "f/assets/logo.png": `live/${user}/${id}/${claim}/f/assets/logo.png`,
});
const liveRef = (keys = liveKeys()) => ({ id: "mxu8bwdb-39ee2beb", keys });

test("result no longer carries the live pack: the live action does, for a version still being made too", async () => {
  const { handler } = fake();
  const response = await call(handler, { action: "result", video });
  assert.deepEqual(Object.keys(response.body).sort(), ["download", "watch"]);
});

test("live signs every key of timeline.live read-only under the names it gives them", async () => {
  const { handler, log } = fake({ db: { liveRef: async () => liveRef() } });
  const response = await call(handler, { action: "live", video });
  assert.equal(response.status, 200);
  assert.equal(response.body.id, "mxu8bwdb-39ee2beb");
  assert.deepEqual(Object.keys(response.body.urls).sort(), ["f/assets/logo.png", "foot", "live.json", "poster.jpg"]);
  assert.ok(response.body.urls["live.json"].includes(`live/${user}/${video}/mxu8bwdb-39ee2beb/live.json`));
  assert.ok(response.body.urls.foot.includes(`live/${user}/foot/${"a".repeat(32)}.mp4`));
  assert.ok(log.includes(`signGet|live/${user}/${video}/mxu8bwdb-39ee2beb/live.json|${JSON.stringify({ contentType: "application/json" })}`));
  assert.ok(log.includes(`signGet|live/${user}/foot/${"a".repeat(32)}.mp4|${JSON.stringify({ contentType: "video/mp4" })}`));
  assert.ok(log.includes(`signGet|live/${user}/${video}/mxu8bwdb-39ee2beb/f/assets/logo.png|${JSON.stringify({ contentType: "image/png" })}`));
});

test("live answers 404 and signs nothing for a pack that is not the user's, has no pack, or has a key outside live/<user>/", async () => {
  const other = "11111111-1111-4111-8111-111111111111";
  const bad = [
    null,
    liveRef({ ...liveKeys(), foot: `live/${other}/foot/${"a".repeat(32)}.mp4` }),
    liveRef({ ...liveKeys(), "poster.jpg": `proxy/${resultPath}` }),
    liveRef({ ...liveKeys(), "f/x": `live/${user}/${video}/c/../../x.png` }),
    liveRef({ ...liveKeys(), "f/x": `live/${user}/x` }),
    liveRef({ ...liveKeys(), "live.json": `live/${user}/${other}/c/live.json` }),
    liveRef({ foot: liveKeys().foot }),
    liveRef(Object.fromEntries([["live.json", liveKeys()["live.json"]], ...Array.from({ length: 41 }, (_, n) => [`f/k${n}`, `live/${user}/${video}/c/f/k${n}.png`])])),
  ];
  for (const ref of bad) {
    const { handler, log } = fake({ db: { liveRef: async () => ref } });
    const response = await call(handler, { action: "live", video });
    assert.equal(response.status, 404, JSON.stringify(ref)?.slice(0, 80));
    assert.ok(!log.some((line) => line.startsWith("signGet|")));
  }
  const { handler, log } = fake();
  assert.deepEqual((await call(handler, { action: "live", video: "nope" })).body, { error: "invalid_request" });
  assert.deepEqual(log, [`userId|${token}`]);
});

test("delete also removes the video's live objects: the keys of its timeline and everything listed under its folder, never the shared footage", async () => {
  const listed = [`live/${user}/${video}/old-claim/live.json`, `live/${user}/${video}/old-claim/foot.mp4`, `live/${user}/foot/${"b".repeat(32)}.mp4`, `live/${user}/${video}/../x`];
  const { handler, log } = fake({ db: { liveRef: async () => liveRef() }, storage: { listObjects: async () => listed } });
  const response = await call(handler, { action: "delete", video });
  assert.equal(response.status, 204);
  assert.ok(log.some((line) => line.startsWith(`listObjects|live/${user}/${video}/`)));
  for (const key of [...Object.values(liveKeys()).filter((key) => !key.includes("/foot/")), listed[0], listed[1]]) assert.ok(log.includes(`deleteObject|${key}`), key);
  assert.ok(!log.some((line) => line.startsWith("deleteObject|") && line.includes("/foot/")), "the shared footage stays");
  assert.ok(!log.some((line) => line.includes("..")));
  assert.equal(log.at(-1), `finishDelete|${user}|${video}`);
  // A listing, a removal or a read that fails never blocks the delete.
  const broken = fake({
    db: { liveRef: async () => { throw new Error("db down"); } },
    storage: { listObjects: async () => { throw new Error("no list permission"); }, deleteObject: async (path) => { if (path.startsWith("live/")) throw new Error("r2 down"); } },
  });
  assert.equal((await call(broken.handler, { action: "delete", video })).status, 204);
  assert.equal(broken.log.at(-1), `finishDelete|${user}|${video}`);
  const keysOnly = fake({ db: { liveRef: async () => liveRef() } });
  assert.equal((await call(keysOnly.handler, { action: "delete", video })).status, 204);
  assert.ok(keysOnly.log.includes(`deleteObject|live/${user}/${video}/mxu8bwdb-39ee2beb/live.json`), "without listing support the timeline's keys go");
});

test("delete reconciles the chat's project archive after the delete: manifests of videos that are gone, and the whole folder when none is left", async () => {
  const chat = "5f0c5e0e-1111-4222-8333-444455556666";
  const other = "11111111-1111-4111-8111-111111111111";
  const kept = "22222222-2222-4222-8222-222222222222";
  const child = "33333333-3333-4333-8333-333333333333";
  const folder = `projects/${user}/${chat}/`;
  const blob = `${folder}b/${"a".repeat(64)}`;
  const listed = [blob, `${folder}v/${chat}.json`, `${folder}v/${video}.json`, `${folder}v/${child}.json`, `${folder}v/${kept}.json`, `projects/${user}/${other}/b/x`, `${folder}../x`];
  const deleted = (log) => log.filter((line) => line.startsWith("deleteObject|projects/")).map((line) => line.slice("deleteObject|".length));
  // a middle version with a descendant: both go, the root's and the sibling's manifests stay
  const middle = fake({ db: { archiveRef: async () => ({ chat }), chatVideos: async () => [chat, kept] }, storage: { listObjects: async (prefix) => (prefix === folder ? listed : []) } });
  assert.equal((await call(middle.handler, { action: "delete", video })).status, 204);
  assert.deepEqual(deleted(middle.log).sort(), [`${folder}v/${video}.json`, `${folder}v/${child}.json`].sort());
  assert.ok(middle.log.indexOf(`finishDelete|${user}|${video}`) < middle.log.indexOf(`chatVideos|${user}|${chat}`), "it reads what is left after the delete");
  // the chat's first video: the whole tree is gone, so the whole folder goes (never other chats, never "..")
  const root = fake({ db: { archiveRef: async () => ({ chat }), chatVideos: async () => [] }, storage: { listObjects: async (prefix) => (prefix === folder ? listed : []) } });
  assert.equal((await call(root.handler, { action: "delete", video: chat })).status, 204);
  assert.deepEqual(deleted(root.log).sort(), listed.slice(0, 5).sort());
  assert.ok(!root.log.some((line) => line.startsWith("deleteObject|") && (line.includes("..") || line.includes(`projects/${user}/${other}/`))));
  // nothing of the chat was deleted: nothing to remove
  const same = fake({ db: { archiveRef: async () => ({ chat }), chatVideos: async () => [chat, video, child, kept] }, storage: { listObjects: async () => listed } });
  assert.equal((await call(same.handler, { action: "delete", video })).status, 204);
  assert.deepEqual(deleted(same.log), []);
  const unsafe = fake({ db: { archiveRef: async () => ({ chat: "../x" }) } });
  assert.equal((await call(unsafe.handler, { action: "delete", video })).status, 204);
  assert.ok(!unsafe.log.some((line) => line.includes("projects/")));
  const broken = fake({
    db: { archiveRef: async () => ({ chat }) },
    storage: { listObjects: async () => { throw new Error("no list"); }, deleteObject: async (path) => { if (path.startsWith("projects/")) throw new Error("r2 down"); } },
  });
  assert.equal((await call(broken.handler, { action: "delete", video })).status, 204);
  const failedRead = fake({ db: { archiveRef: async () => { throw new Error("db down"); } } });
  assert.equal((await call(failedRead.handler, { action: "delete", video })).status, 204);
  const failedLeft = fake({ db: { archiveRef: async () => ({ chat }), chatVideos: async () => { throw new Error("db down"); } }, storage: { listObjects: async () => listed } });
  assert.equal((await call(failedLeft.handler, { action: "delete", video })).status, 204);
  assert.deepEqual(deleted(failedLeft.log), []);
});

test("delete also removes the light preview and scene pictures of each result object, and their failures never block it", async () => {
  const rows = [{ path: files[0].path, uploadId: null }, { path: resultPath, uploadId: null }];
  const { handler, log } = fake({ db: { beginDelete: async () => rows } });
  const response = await call(handler, { action: "delete", video });
  assert.equal(response.status, 204);
  assert.ok(log.includes(`deleteObject|proxy/${resultPath}`));
  assert.ok(log.includes(`deleteObject|proxy/${resultPath.replace(/\.mp4$/, "")}-scenes.jpg`));
  assert.ok(!log.some((line) => line.startsWith("deleteObject|proxy/") && line.includes("upload-")), "uploads have no preview");
  assert.equal(log.at(-1), `finishDelete|${user}|${video}`);
  const broken = fake({ db: { beginDelete: async () => rows }, storage: { deleteObject: async (path) => { if (path.startsWith("proxy/")) throw new Error("r2 down"); } } });
  assert.equal((await call(broken.handler, { action: "delete", video })).status, 204);
  assert.equal(broken.log.at(-1), `finishDelete|${user}|${video}`);
});

test("result answers 404 for a video that is not done or belongs to someone else, and signs nothing", async () => {
  const { handler, log } = fake({ db: { resultFile: async () => null } });
  assert.deepEqual((await call(handler, { action: "result", video })).body, { error: "not_found" });
  assert.equal((await call(handler, { action: "result", video })).status, 404);
  assert.ok(!log.some((line) => line.startsWith("signGet|")));
});

test("result checks the video id before the database", async () => {
  for (const body of [{ action: "result" }, { action: "result", video: "nope" }, { action: "result", video: 7 }]) {
    const { handler, log } = fake();
    assert.deepEqual((await call(handler, body)).body, { error: "invalid_request" }, JSON.stringify(body));
    assert.deepEqual(log, [`userId|${token}`]);
  }
});

test("download names are ASCII letters, digits, spaces, dashes and underscores, at most 60 characters", () => {
  assert.equal(downloadName("My clip"), "My clip");
  assert.equal(downloadName("Hi_there-2"), "Hi_there-2");
  assert.equal(downloadName('Say "hi"; then <run>'), "Say hi then run");
  assert.equal(downloadName("Line one\nLine two\r\tEnd"), "Line one Line two End");
  assert.equal(downloadName("Caf\u00e9 trip"), "Caf trip");
  assert.equal(downloadName("a/b\\c"), "a b c");
  assert.equal(downloadName("\u6771\u4eac"), "airveek-video", "non-ASCII only falls back");
  assert.equal(downloadName("   "), "airveek-video");
  assert.equal(downloadName(""), "airveek-video");
  assert.equal(downloadName("x".repeat(80)), "x".repeat(60));
  const long = downloadName("word ".repeat(15));
  assert.ok(long.length <= 60 && !long.endsWith(" "), long);
});

test("download names carry the version and trim the title, never the suffix", () => {
  assert.equal(downloadName("My clip", 2), "My clip v2");
  assert.equal(downloadName("My clip", 1), "My clip v1");
  assert.equal(downloadName("My clip"), "My clip");
  const long = downloadName("word ".repeat(30), 12);
  assert.ok(long.length <= 60 && long.endsWith(" v12") && !long.includes("  "), long);
  assert.equal(downloadName("\u6771\u4eac", 3), "airveek-video v3");
});

test("the download link carries the cleaned title, never the raw one", async () => {
  const { handler, log } = fake({ db: { resultFile: async () => ({ path: resultPath, title: 'Evil "name"\nnext\u00e9' }) } });
  const response = await call(handler, { action: "result", video });
  assert.equal(response.status, 200);
  assert.ok(log.includes(`signGet|${resultPath}|${JSON.stringify({ filename: "Evil name next.mp4" })}`));
});

test("the editing server is woken when an upload starts and again when it is submitted, not on a failed start", async () => {
  let woken = 0;
  const deps = (db = {}) => {
    const base = { createVideo: async () => ({ id: video, files: [] }), videoFiles: async () => [{ path: files[0].path, size: 5, uploadId: null }], submit: async () => "queued", ...db };
    return videoUploadHandler({ origins: new Set([origin]), userId: async () => user, db: base, storage: { objectSize: async () => 5 }, wake: () => { woken += 1; } });
  };
  assert.equal((await call(deps(), { action: "start", prompt: "", style: null, files: [] })).status, 200);
  assert.equal(woken, 1);
  assert.equal((await call(deps(), { action: "finish", video })).status, 200);
  assert.equal(woken, 2);
  assert.equal((await call(deps({ createVideo: async () => { throw new Error("video_limit"); } }), { action: "start", prompt: "", style: null, files: [] })).status, 409);
  assert.equal(woken, 2);
});

test("answer saves the creator's answers through the database and returns the merged answers", async () => {
  const { handler, log } = fake();
  const answers = { goal: "Get customers", look: "", length: "About 15 seconds" };
  const response = await call(handler, { action: "answer", video, answers });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { answers });
  assert.deepEqual(log, [`userId|${token}`, `answer|${user}|${video}|${JSON.stringify(answers)}`]);
});

test("answer accepts all seven known keys and refuses anything else before any database call", async () => {
  const everyKey = { goal: "a", look: "b", length: "c", q1: "d", q2: "e", q3: "f", feel: "" };
  const ok = fake();
  assert.equal((await call(ok.handler, { action: "answer", video, answers: everyKey })).status, 200);
  const bad = [
    { action: "answer", video, answers: [] },
    { action: "answer", video, answers: "goal" },
    { action: "answer", video, answers: null },
    { action: "answer", video, answers: {} },
    { action: "answer", video, answers: { mood: "calm" } },
    { action: "answer", video, answers: { goal: 5 } },
    { action: "answer", video, answers: { goal: null } },
    { action: "answer", video, answers: { goal: ["Get customers"] } },
    { action: "answer", video, answers: { goal: "x".repeat(201) } },
    { action: "answer", video, answers: { goal: "x", mood: "calm" } },
    { action: "answer", video: "not-a-uuid", answers: { goal: "x" } },
    { action: "answer", video },
  ];
  for (const body of bad) {
    const { handler, log } = fake();
    assert.deepEqual((await call(handler, body)).body, { error: "invalid_request" }, JSON.stringify(body));
    assert.deepEqual(log, [`userId|${token}`], JSON.stringify(body));
  }
});

test("answer counts characters the way the database does: 200 emoji are fine, 201 are not", async () => {
  const { handler } = fake();
  assert.equal((await call(handler, { action: "answer", video, answers: { goal: "é".repeat(200) } })).status, 200);
  assert.equal((await call(handler, { action: "answer", video, answers: { goal: "😀".repeat(200) } })).status, 200);
  assert.deepEqual((await call(handler, { action: "answer", video, answers: { goal: "😀".repeat(201) } })).body, { error: "invalid_request" });
});

test("answer passes the database error codes on, and any other failure is 503", async () => {
  for (const [code, status] of [["not_found", 404], ["video_busy", 409], ["invalid_request", 400]]) {
    const { handler } = fake({ db: { answer: async () => { throw new Error(code); } } });
    const response = await call(handler, { action: "answer", video, answers: { goal: "Get customers" } });
    assert.equal(response.status, status);
    assert.deepEqual(response.body, { error: code });
  }
  const { handler } = fake({ db: { answer: async () => { throw new Error("database down"); } } });
  const response = await call(handler, { action: "answer", video, answers: { goal: "Get customers" } });
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { error: "unavailable" });
});

test("change starts a version from the database with the trimmed text, wakes the editing server and answers the new id", async () => {
  let woken = 0;
  const log = [];
  const handler = videoUploadHandler({
    origins: new Set([origin]),
    userId: async () => user,
    db: { changeVideo: async (userId, videoId, text) => { log.push([userId, videoId, text]); return changedId; } },
    storage: {},
    wake: () => { woken += 1; },
  });
  const response = await call(handler, { action: "change", video, text: "  Make it red  " });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { id: changedId });
  assert.deepEqual(log, [[user, video, "Make it red"]]);
  assert.equal(woken, 1);
});

test("change checks the video id and the text before the database, and wakes nothing", async () => {
  const bad = [
    { action: "change", video, text: "" },
    { action: "change", video, text: "   " },
    { action: "change", video, text: 5 },
    { action: "change", video, text: null },
    { action: "change", video, text: "x".repeat(1001) },
    { action: "change", video, text: "😀".repeat(1001) },
    { action: "change", video },
    { action: "change", video: "nope", text: "Make it red" },
    { action: "change", text: "Make it red" },
  ];
  for (const body of bad) {
    let woken = 0;
    const log = [];
    const handler = videoUploadHandler({
      origins: new Set([origin]),
      userId: async () => user,
      db: { changeVideo: async () => { log.push("changeVideo"); return changedId; } },
      storage: {},
      wake: () => { woken += 1; },
    });
    assert.deepEqual((await call(handler, body)).body, { error: "invalid_request" }, JSON.stringify(body));
    assert.deepEqual(log, [], JSON.stringify(body));
    assert.equal(woken, 0, JSON.stringify(body));
  }
  const { handler } = fake();
  assert.equal((await call(handler, { action: "change", video, text: "😀".repeat(1000) })).status, 200, "1000 characters are fine");
});

test("change passes the database codes on with their statuses, and wakes nothing on failure", async () => {
  const cases = [
    ["not_changeable", 409], ["not_found", 404], ["video_busy", 409], ["video_limit", 409], ["daily_limit", 429],
    ["storage_limit", 409], ["invalid_request", 400],
  ];
  for (const [code, status] of cases) {
    let woken = 0;
    const handler = videoUploadHandler({
      origins: new Set([origin]),
      userId: async () => user,
      db: { changeVideo: async () => { throw new Error(code); } },
      storage: {},
      wake: () => { woken += 1; },
    });
    const response = await call(handler, { action: "change", video, text: "Make it red" });
    assert.equal(response.status, status, code);
    assert.deepEqual(response.body, { error: code }, code);
    assert.equal(woken, 0, code);
  }
  const { handler } = fake({ db: { changeVideo: async () => { throw new Error("database down"); } } });
  const response = await call(handler, { action: "change", video, text: "Make it red" });
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { error: "unavailable" });
});

test("start passes the template version, and refuses one that is not a positive whole number", async () => {
  const listed = [{ name: "clip.mp4", size: 25 * MiB, mime: "video/mp4" }];
  const pinned = fake();
  assert.equal((await call(pinned.handler, { action: "start", prompt: "Make it", style: "t-neon", files: listed, templateVersion: 3 })).status, 200);
  assert.ok(pinned.log.includes(`createVideo|${user}|Make it|t-neon|normal|${JSON.stringify(listed)}||3`));
  for (const templateVersion of [0, -1, 1.5, "2"]) {
    const refused = fake();
    const response = await call(refused.handler, { action: "start", prompt: "Make it", style: "t-neon", files: listed, templateVersion });
    assert.deepEqual(response.body, { error: "invalid_request" });
    assert.ok(!refused.log.some((line) => line.startsWith("createVideo|")));
  }
});

test("style_unavailable is a 409 with its own code", async () => {
  const { handler } = fake({ db: { createVideo: async () => { throw new Error("style_unavailable"); } } });
  const response = await call(handler, { action: "start", prompt: "Make it", style: "t-gone", files: [{ name: "clip.mp4", size: 5, mime: "video/mp4" }] });
  assert.equal(response.status, 409);
  assert.deepEqual(response.body, { error: "style_unavailable" });
});

test("settings gets with no settings, sets with known boolean switches, and refuses anything else before the database", async () => {
  const get = fake();
  assert.deepEqual((await call(get.handler, { action: "settings", chat: video })).body, { settings: { captions: true, logo: false } });
  assert.deepEqual(get.log, [`userId|${token}`, `getSettings|${user}|${video}`]);
  const next = fake();
  await call(next.handler, { action: "settings" });
  assert.ok(next.log.includes(`getSettings|${user}|`));
  const set = fake();
  const response = await call(set.handler, { action: "settings", chat: video, settings: { music: false } });
  assert.deepEqual(response.body, { settings: { captions: true, music: false } });
  assert.ok(set.log.includes(`setSettings|${user}|${video}|{"music":false}`));
  for (const settings of [{}, [], "x", { music: "no" }, { colour: true }, { music: false, captions: true, graphics: true, sfx: true, pictures: true, logo: true, library: true, extra: true }]) {
    const refused = fake();
    assert.deepEqual((await call(refused.handler, { action: "settings", chat: video, settings })).body, { error: "invalid_request" });
    assert.ok(!refused.log.some((line) => line.startsWith("setSettings|")));
  }
  const badChat = fake();
  assert.deepEqual((await call(badChat.handler, { action: "settings", chat: "nope" })).body, { error: "invalid_request" });
  const missing = fake({ db: { getSettings: async () => { throw new Error("not_found"); } } });
  assert.equal((await call(missing.handler, { action: "settings", chat: video })).status, 404);
});

test("logo: sign checks the type and the 5 MB cap and signs a key under the user's folder", async () => {
  const { handler, log } = fake();
  const response = await call(handler, { action: "logo", step: "sign", mime: "image/jpeg", size: 5 * MiB });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { url: `https://r2.example/users/${user}/logo.jpg?put=image/jpeg&size=${5 * MiB}` });
  assert.deepEqual(log, [`userId|${token}`, `signPut|users/${user}/logo.jpg|image/jpeg|${5 * MiB}`]);
  for (const bad of [{ mime: "image/gif", size: 10 }, { mime: "image/png", size: 5 * MiB + 1 }, { mime: "image/png", size: 0 }, { mime: "image/png" }, { size: 10 }]) {
    const refused = fake();
    assert.deepEqual((await call(refused.handler, { action: "logo", step: "sign", ...bad })).body, { error: "invalid_request" });
    assert.ok(!refused.log.some((line) => line.startsWith("signPut|")));
  }
  assert.deepEqual((await call(fake().handler, { action: "logo", step: "other", mime: "image/png" })).body, { error: "invalid_request" });
});

test("logo: finish saves the new key and deletes the old one only when it differs", async () => {
  const replaced = fake({ db: { setLogo: async () => `users/${user}/logo.png` }, storage: { objectSize: async () => 4000 } });
  assert.deepEqual((await call(replaced.handler, { action: "logo", step: "finish", mime: "image/webp" })).body, { logo: true });
  assert.ok(replaced.log.includes(`setLogo|${user}|users/${user}/logo.webp`));
  assert.ok(replaced.log.includes(`deleteObject|users/${user}/logo.png`));
  const same = fake({ db: { setLogo: async () => `users/${user}/logo.png` }, storage: { objectSize: async () => 4000 } });
  await call(same.handler, { action: "logo", step: "finish", mime: "image/png" });
  assert.ok(!same.log.some((line) => line.startsWith("deleteObject|")));
  const first = fake({ db: { setLogo: async () => null }, storage: { objectSize: async () => 4000 } });
  await call(first.handler, { action: "logo", step: "finish", mime: "image/png" });
  assert.ok(!first.log.some((line) => line.startsWith("deleteObject|")));
});

test("logo: finish refuses a missing or oversize object and saves nothing; a failed old delete does not fail it", async () => {
  const missing = fake({ storage: { objectSize: async () => null } });
  assert.deepEqual((await call(missing.handler, { action: "logo", step: "finish", mime: "image/png" })).body, { error: "upload_incomplete" });
  const big = fake({ storage: { objectSize: async () => 5 * MiB + 1 } });
  assert.deepEqual((await call(big.handler, { action: "logo", step: "finish", mime: "image/png" })).body, { error: "invalid_request" });
  assert.ok(big.log.includes(`deleteObject|users/${user}/logo.png`), "the oversize upload is removed");
  for (const refused of [missing, big]) assert.ok(!refused.log.some((line) => line.startsWith("setLogo|")));
  const quiet = fake({ storage: { objectSize: async () => 10, deleteObject: async () => { throw new Error("r2"); } } });
  const mute = mock.method(console, "error", () => {});
  assert.deepEqual((await call(quiet.handler, { action: "logo", step: "finish", mime: "image/png" })).body, { logo: true });
  mute.mock.restore();
});

test("logo: remove clears the logo and deletes the key the database returns", async () => {
  const { handler, log } = fake({ db: { setLogo: async () => `users/${user}/logo.webp` } });
  assert.deepEqual((await call(handler, { action: "logo", step: "remove" })).body, { logo: false });
  assert.deepEqual(log, [`userId|${token}`, `setLogo|${user}|`, `deleteObject|users/${user}/logo.webp`]);
});

const base = "0123456789abcdef";
const spec = (ops, ask = null, extra = {}) => ({ v: 1, base, ops, ask, ...extra });
const target = { kind: "scene", words: "15-22", scene: "w15-22", t0: 8, t1: 12, element: null };
const goodSpecs = [
  spec([{ op: "text", at: "15-22", field: "title", value: "Hello" }]),
  spec([{ op: "text", at: "3", field: "items.2.sub", value: "" }]),
  spec([{ op: "text", at: "3-4", field: "left.label", value: "x".repeat(90) }]),
  spec([{ op: "layout", at: "1-5", value: "takeover" }]),
  spec([{ op: "remove_scene", at: "1-5" }]),
  spec([{ op: "fix", words: "4-6", text: "Oshwal" }]),
  spec([{ op: "highlight", words: "9", on: false }]),
  spec([{ op: "zoom", word: 0, type: "punch" }]),
  spec([{ op: "zoom", word: 99999, type: null }]),
  spec([{ op: "cut", words: "1-400" }]),
  spec([{ op: "restore", words: "10-20" }]),
  spec([{ op: "music", mood: "calm", level: null }]),
  spec([{ op: "music", mood: null, level: "high" }]),
  spec([{ op: "captions", position: "middle" }]),
  spec([], { text: "make it shorter", target: null }),
  spec([], { text: "  shorter  ", target }),
  spec([], { text: "x", target: { kind: "element", words: "1", t0: 0, t1: 0, element: "logo" } }),
  spec([{ op: "captions", position: null }], { text: "ok", target: { kind: "moment", words: "2-3", t0: 1, t1: 3600 } }),
  spec(Array.from({ length: 20 }, (_, i) => ({ op: "zoom", word: i, type: "push" }))),
];
const badSpecs = [
  null, "x", [], {}, { ...spec([{ op: "captions", position: "low" }]), extra: 1 },
  { v: 1, base, ops: [] },
  spec([{ op: "captions", position: "low" }], null, { v: 2 }),
  { ...spec([{ op: "captions", position: "low" }]), base: "0123456789ABCDEF" },
  { ...spec([{ op: "captions", position: "low" }]), base: "0123456789abcde" },
  spec([]),
  spec(Array.from({ length: 21 }, (_, i) => ({ op: "zoom", word: i, type: "push" }))),
  spec([{ op: "nope" }]),
  spec(["text"]),
  spec([{ op: "layout", at: "5-1", value: "full" }]),
  spec([{ op: "layout", at: "1-2-3", value: "full" }]),
  spec([{ op: "layout", at: "123456", value: "full" }]),
  spec([{ op: "layout", at: "1-5", value: "wide" }]),
  spec([{ op: "remove_scene", at: "1-5", extra: true }]),
  spec([{ op: "text", at: "1", field: "html", value: "x" }]),
  spec([{ op: "text", at: "1", field: "title", value: "a<b" }]),
  spec([{ op: "text", at: "1", field: "title", value: "a>b" }]),
  spec([{ op: "text", at: "1", field: "title", value: "line\nbreak" }]),
  spec([{ op: "text", at: "1", field: "title", value: "x".repeat(91) }]),
  spec([{ op: "text", at: "1", field: "items.4.text", value: "x" }]),
  spec([{ op: "fix", words: "1-4", text: "x" }]),
  spec([{ op: "fix", words: "1", text: "" }]),
  spec([{ op: "fix", words: "1", text: "x".repeat(61) }]),
  spec([{ op: "highlight", words: "1", on: "yes" }]),
  spec([{ op: "zoom", word: 1.5, type: "push" }]),
  spec([{ op: "zoom", word: -1, type: "push" }]),
  spec([{ op: "zoom", word: 100000, type: "push" }]),
  spec([{ op: "zoom", word: 1, type: "pull" }]),
  spec([{ op: "cut", words: "1-401" }]),
  spec([{ op: "music", mood: "loud", level: null }]),
  spec([{ op: "music", mood: null, level: "max" }]),
  spec([{ op: "captions", position: "top" }]),
  spec([], { text: "   ", target: null }),
  spec([], { text: "x".repeat(1001), target: null }),
  spec([], { text: "ok" }),
  spec([], { text: "ok", target: null, more: 1 }),
  spec([], { text: "ok", target: { ...target, kind: "page" } }),
  spec([], { text: "ok", target: { ...target, words: "9-2" } }),
  spec([], { text: "ok", target: { ...target, t0: 5, t1: 4 } }),
  spec([], { text: "ok", target: { ...target, t1: 3601 } }),
  spec([], { text: "ok", target: { ...target, scene: "15-22" } }),
  spec([], { text: "ok", target: { ...target, element: "video" } }),
  spec([], { text: "ok", target: { ...target, other: 1 } }),
  spec([], { text: "ok", target: { kind: "scene", t0: 0, t1: 1 } }),
  spec([], { text: "x".repeat(1001), target: null }),
];

test("changeSpecOf accepts good shapes and refuses bad ones, the same way the web client does", () => {
  assert.ok(goodSpecs.length + badSpecs.length >= 60);
  for (const value of goodSpecs) {
    assert.deepEqual(changeSpecOf(value), value, JSON.stringify(value));
    assert.equal(specProblem(value), null, JSON.stringify(value));
  }
  for (const value of badSpecs) {
    assert.throws(() => changeSpecOf(value), { message: "invalid_request" }, JSON.stringify(value));
    assert.notEqual(specProblem(value), null, JSON.stringify(value));
  }
});

test("changeSpecOf: a v1 spec is at most 8192 bytes (exactly 8192 passes, 8193 does not)", () => {
  const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
  const sized = (target) => {
    const value = spec(Array.from({ length: 20 }, () => ({ op: "text", at: "1", field: "title", value: "😀".repeat(70) })), { text: "😀".repeat(1000), target: null });
    assert.ok(bytes(value) > target);
    // Shrink the ask one byte at a time (ASCII) after trimming whole emoji.
    let emoji = 1000;
    while (bytes(value) - target >= 4) value.ask.text = "😀".repeat(--emoji);
    while (bytes(value) > target) value.ask.text = value.ask.text.slice(0, -1);
    while (bytes(value) < target) value.ask.text += "x";
    return value;
  };
  assert.equal(bytes(sized(8192)), 8192);
  assert.deepEqual(changeSpecOf(sized(8192)).ops.length, 20);
  assert.equal(bytes(sized(8193)), 8193);
  assert.throws(() => changeSpecOf(sized(8193)), { message: "invalid_request" });
});

const note = (id, extra = {}) => ({ id, text: "Make it smaller", kind: "text", kindBy: "rules", target, spot: { x: 540, y: 1100 }, asset: null, ai: true, ...extra });
const spec2 = (ops, notes, extra = {}) => ({ v: 2, base, ops, notes, ask: null, ...extra });
const asset = "0b9c63e4-3f8e-4b5b-9d3b-6a8e3b0f6f11";
const goodSpecs2 = [
  spec2([], [note("n1")]),
  spec2([], [note("n0", { text: "x".repeat(1000), target: null, spot: null })]),
  spec2([{ op: "text", at: "15-22", field: "title", value: "Hello", note: "n1" }], [note("n1", { ai: false })]),
  spec2([{ op: "sfx", at: "x523", do: "remove", note: "n2" }, { op: "sfx_add", word: 8, kind: "ding", note: "n3" }], [note("n2", { ai: false, kind: "sfx" }), note("n3", { ai: false, kind: "sfx", spot: null })]),
  spec2([{ op: "media", words: "1-3", asset, note: "n1" }, { op: "brand", note: "n1" }], [note("n1", { ai: false, kind: "picture", asset })]),
  spec2([{ op: "cut", words: "1-4", note: "n1" }], [note("n1", { ai: true, text: "cut this and tighten it" })]),
  spec2([], Array.from({ length: 10 }, (_, i) => note(`n${i + 1}`, { text: "a".repeat(280) }))),
  spec2(Array.from({ length: 10 }, (_, i) => ({ op: "zoom", word: i, type: "push", note: `n${i + 11}` })), [
    ...Array.from({ length: 10 }, (_, i) => note(`n${i + 1}`)), ...Array.from({ length: 10 }, (_, i) => note(`n${i + 11}`, { ai: false })),
  ]),
];
const badSpecs2 = [
  spec2([], []),
  spec2([], [note("n1")], { ask: { text: "x", target: null } }),
  spec2([], [note("n1")], { extra: 1 }),
  spec2([], [note("n1"), note("n1")]),
  spec2([], [note("n01x")]),
  spec2([], [note("n100")]),
  spec2([], [note("n1", { text: "" })]),
  spec2([], [note("n1", { text: "x".repeat(281) })]),
  spec2([], [note("n0", { text: "x".repeat(1001) })]),
  spec2([], [note("n1", { text: "a\u0000b" })]),
  spec2([], [note("n1", { kind: "nope" })]),
  spec2([], [note("n1", { kindBy: "model" })]),
  spec2([], [note("n1", { spot: { x: 1081, y: 5 } })]),
  spec2([], [note("n1", { spot: { x: 5 } })]),
  spec2([], [note("n1", { asset: "not-a-uuid" })]),
  spec2([], [note("n1", { ai: "yes" })]),
  spec2([], [{ ...note("n1"), extra: 1 }]),
  spec2([], [note("n1", { target: { ...target, kind: "page" } })]),
  spec2([{ op: "cut", words: "1-4", note: "n9" }], [note("n1")]),
  spec2([{ op: "cut", words: "1-4" }], [note("n1")]),
  spec2([{ op: "cut", words: "1-4", note: "n1", extra: 1 }], [note("n1")]),
  spec2([{ op: "sfx", at: "523", do: "remove", note: "n1" }], [note("n1", { ai: false })]),
  spec2([{ op: "sfx", at: "x523", do: "louder", note: "n1" }], [note("n1", { ai: false })]),
  spec2([{ op: "sfx_add", word: 1, kind: "rise", note: "n1" }], [note("n1", { ai: false })]),
  spec2([{ op: "media", words: "1-3", asset: "nope", note: "n1" }], [note("n1", { ai: false })]),
  spec2([{ op: "restyle", style: "t-x", note: "n1" }], [note("n1", { ai: false })]),
  spec2([], [note("n1", { ai: false })]),
  spec2([], Array.from({ length: 11 }, (_, i) => note(`n${i + 1}`))),
  spec2([], Array.from({ length: 21 }, (_, i) => note(`n${i + 1}`, { ai: i < 10 }))),
  spec2(Array.from({ length: 21 }, (_, i) => ({ op: "zoom", word: i, type: "push", note: "n1" })), [note("n1")]),
];

test("changeSpecOf takes notes (v2) the same way the web client does, and refuses restyle in a change", () => {
  for (const value of goodSpecs2) {
    assert.deepEqual(changeSpecOf(value), value, JSON.stringify(value));
    assert.equal(specProblem(value), null, JSON.stringify(value));
  }
  for (const value of badSpecs2) {
    assert.throws(() => changeSpecOf(value), { message: "invalid_request" }, JSON.stringify(value));
    assert.notEqual(specProblem(value), null, JSON.stringify(value));
  }
  assert.throws(() => changeSpecOf({ ...goodSpecs2[0], v: 3 }), { message: "invalid_request" });
});

function changeHarness(db = {}, wake = true) {
  const log = [];
  let woken = 0;
  const handler = videoUploadHandler({
    origins: new Set([origin]),
    userId: async () => user,
    db: { changeVideo: async (...args) => { log.push(args); return changedId; }, ...db },
    storage: {},
    wake: wake ? () => { woken += 1; } : undefined,
  });
  return { handler, log, woken: () => woken };
}

test("change with a spec passes it to the database; without one, or with null, the database gets null", async () => {
  const value = goodSpecs[0];
  const withSpec = changeHarness();
  const response = await call(withSpec.handler, { action: "change", video, text: "Quick edits: x", spec: value });
  assert.deepEqual(response.body, { id: changedId });
  assert.deepEqual(withSpec.log, [[user, video, "Quick edits: x", value]]);
  assert.equal(withSpec.woken(), 1);
  for (const body of [{ action: "change", video, text: "Make it red" }, { action: "change", video, text: "Make it red", spec: null }]) {
    const plain = changeHarness();
    assert.equal((await call(plain.handler, body)).status, 200);
    assert.deepEqual(plain.log, [[user, video, "Make it red", null]]);
  }
});

test("change with a bad spec is refused before the database and wakes nothing", async () => {
  for (const value of [spec([]), { ...goodSpecs[0], extra: 1 }, "x", 5]) {
    const harness = changeHarness();
    const response = await call(harness.handler, { action: "change", video, text: "Make it red", spec: value });
    assert.equal(response.status, 400);
    assert.deepEqual(response.body, { error: "invalid_request" });
    assert.deepEqual(harness.log, []);
    assert.equal(harness.woken(), 0);
  }
});

test("stale_selection is a 409 with its own code", async () => {
  const harness = changeHarness({ changeVideo: async () => { throw new Error("stale_selection"); } });
  const response = await call(harness.handler, { action: "change", video, text: "x", spec: goodSpecs[0] });
  assert.equal(response.status, 409);
  assert.deepEqual(response.body, { error: "stale_selection" });
  assert.equal(harness.woken(), 0);
});

test("warm wakes the editing server only when the database says so, and never fails", async () => {
  const run = async (warmEditor, wake = true) => {
    const calls = [];
    let woken = 0;
    const handler = videoUploadHandler({
      origins: new Set([origin]),
      userId: async () => user,
      db: { warmEditor: async (id) => { calls.push(id); return warmEditor(); } },
      storage: {},
      wake: wake ? () => { woken += 1; } : undefined,
    });
    const response = await call(handler, { action: "warm" });
    return { response, calls, woken };
  };
  const until = "2026-12-18T10:00:00+00:00";
  const yes = await run(async () => ({ until, wake: true }));
  assert.equal(yes.response.status, 200);
  assert.deepEqual(yes.response.body, { until });
  assert.deepEqual(yes.calls, [user]);
  assert.equal(yes.woken, 1);
  const no = await run(async () => ({ until, wake: false }));
  assert.deepEqual(no.response.body, { until });
  assert.equal(no.woken, 0);
  const quiet = await run(async () => ({ until: null, wake: false }));
  assert.deepEqual(quiet.response.body, { until: null });
  assert.equal(quiet.woken, 0);
  const down = await run(async () => { throw new Error("database down"); });
  assert.equal(down.response.status, 200);
  assert.deepEqual(down.response.body, { until: null });
  assert.equal(down.woken, 0);
  const noWake = await run(async () => ({ until, wake: true }), false);
  assert.equal(noWake.response.status, 200);
  // A signed-out caller is still refused.
  const handler = videoUploadHandler({ origins: new Set([origin]), userId: async () => null, db: {}, storage: {} });
  assert.equal((await call(handler, { action: "warm" })).status, 401);
});

test("settings with feel: null forgets the chat's remembered feel; anything else with feel is refused", async () => {
  const ok = fake();
  const response = await call(ok.handler, { action: "settings", chat: video, feel: null });
  assert.deepEqual(response.body, { settings: { captions: true, feel_label: null } });
  assert.ok(ok.log.includes(`clearFeel|${user}|${video}`));
  for (const body of [{ action: "settings", feel: null }, { action: "settings", chat: video, feel: "Calm" }, { action: "settings", chat: video, feel: {} },
    { action: "settings", chat: video, feel: null, settings: { music: false } }]) {
    const refused = fake();
    assert.deepEqual((await call(refused.handler, body)).body, { error: "invalid_request" });
    assert.ok(!refused.log.some((line) => line.startsWith("clearFeel|")));
  }
});
