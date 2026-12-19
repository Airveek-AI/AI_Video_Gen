import assert from "node:assert/strict";
import { test } from "node:test";
import { accountDeletionHandler, removeUserFiles, removeUserLive, removeUserLogos, removeUserObjects, removeUserProjects, templateObjects, withPreviewObjects } from "../supabase/functions/delete-account/handler.ts";

const origin = "https://airveek.example";
const user = "7368b4bc-4c12-4222-882a-6b51622c0b64";
const session = "1bcedfab-4570-48d0-9772-292ccd3b7f1a";
const tokenFor = (sub = user) => `signed.${Buffer.from(JSON.stringify({ sub, session_id: session })).toString("base64url")}.token`;
const request = ({ token = tokenFor(), body = { confirmation: "DELETE" }, requestOrigin = origin, method = "POST" } = {}) => new Request("https://supabase.example/functions/v1/delete-account", {
  method,
  headers: { origin: requestOrigin, "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
  ...(method === "POST" && { body: JSON.stringify(body) }),
});

test("delete endpoint only accepts explicit confirmation and a verified, recent session", async () => {
  let recent = false;
  const deleted = [];
  const handler = accountDeletionHandler({
    origins: new Set([origin]),
    getUserId: async (value) => value === "bad.signature.token" ? null : user,
    sessionIsRecent: async (actualUser, actualSession) => {
      assert.equal(actualUser, user);
      assert.equal(actualSession, session);
      return recent;
    },
    deleteFiles: async () => {},
    deleteUser: async id => { deleted.push(id); },
  });
  assert.equal((await handler(request({ method: "OPTIONS" }))).headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal((await handler(request({ requestOrigin: "https://example.invalid" }))).status, 403);
  assert.equal((await handler(request({ method: "GET" }))).status, 405);
  assert.equal((await handler(request({ token: "" }))).status, 401);
  assert.equal((await handler(request({ token: "bad.signature.token" }))).status, 401);
  assert.equal((await handler(request({ token: tokenFor("different-user") }))).status, 401);
  assert.equal((await handler(request({ body: { confirmation: "cancel" } }))).status, 400);
  assert.equal((await handler(request({ body: { confirmation: "A".repeat(256) } }))).status, 413);
  assert.equal((await handler(request())).status, 409);
  assert.deepEqual(deleted, []);
  recent = true;
  assert.equal((await handler(request({ body: { confirmation: "DELETE", userId: "other-person" } }))).status, 204);
  assert.deepEqual(deleted, [user]);
});

test("account deletion removes uploaded files before the user and keeps the user when that fails", async () => {
  let recent = true;
  let failFiles = false;
  const calls = [];
  const handler = accountDeletionHandler({
    origins: new Set([origin]),
    getUserId: async () => user,
    sessionIsRecent: async () => recent,
    deleteFiles: async id => {
      calls.push(`files:${id}`);
      if (failFiles) throw new Error("storage unavailable");
    },
    deleteUser: async id => { calls.push(`user:${id}`); },
  });
  failFiles = true;
  assert.equal((await handler(request())).status, 503);
  assert.deepEqual(calls, [`files:${user}`]);
  calls.length = 0;
  failFiles = false;
  assert.equal((await handler(request())).status, 204);
  assert.deepEqual(calls, [`files:${user}`, `user:${user}`]);
  calls.length = 0;
  recent = false;
  assert.equal((await handler(request())).status, 409);
  assert.deepEqual(calls, []);
});

test("account file removal pages through every row, aborts uploads before deleting objects, and never runs more than ten at once", async () => {
  const rows = Array.from({ length: 1203 }, (_, index) => ({
    id: String(index).padStart(5, "0"),
    path: `user/video/${index}.mp4`,
    uploadId: index % 2 === 0 ? `up-${index}` : null,
  }));
  const cursors = [];
  const events = [];
  let running = 0;
  let peak = 0;
  const storage = {
    async abortUpload(path, uploadId) {
      events.push(`abort:${path}:${uploadId}`);
    },
    async deleteObject(path) {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      events.push(`delete:${path}`);
    },
  };
  await removeUserFiles(async (after) => {
    cursors.push(after ?? null);
    const start = after === undefined ? 0 : rows.findIndex((row) => row.id === after) + 1;
    return rows.slice(start, start + 500);
  }, storage);
  assert.deepEqual(cursors, [null, "00499", "00999", "01202"]);
  assert.equal(events.filter((event) => event.startsWith("delete:")).length, 1203);
  assert.equal(peak, 10);
  for (const row of rows.filter((item) => item.uploadId !== null)) {
    assert.ok(events.indexOf(`abort:${row.path}:${row.uploadId}`) < events.indexOf(`delete:${row.path}`), row.path);
  }
  assert.ok(!events.some((event) => event.startsWith("abort:") && event.endsWith("null")));
});

test("account removal deletes finished results after the uploaded files, paged, and never aborts a result", async () => {
  const pageOf = (rows, cursors) => async (after) => {
    cursors.push(after ?? null);
    const start = after === undefined ? 0 : rows.findIndex((row) => row.id === after) + 1;
    return rows.slice(start, start + 500);
  };
  const files = Array.from({ length: 3 }, (_, index) => ({ id: `f${index}`, path: `${user}/v/${index}.mp4`, uploadId: `up-${index}` }));
  const results = Array.from({ length: 1203 }, (_, index) => ({
    id: String(index).padStart(5, "0"),
    path: `${user}/r${index}/result-${index}.mp4`,
    uploadId: null,
  }));
  const fileCursors = [];
  const resultCursors = [];
  const events = [];
  const storage = {
    async abortUpload(path, uploadId) { events.push(`abort:${path}:${uploadId}`); },
    async deleteObject(path) { events.push(`delete:${path}`); },
  };
  await removeUserObjects([pageOf(files, fileCursors), pageOf(results, resultCursors)], storage);
  assert.deepEqual(fileCursors, [null, "f2"]);
  assert.deepEqual(resultCursors, [null, "00499", "00999", "01202"]);
  assert.equal(events.filter((event) => event.startsWith("delete:")).length, 1206);
  assert.equal(events.filter((event) => event.startsWith("abort:")).length, 3);
  assert.ok(!events.some((event) => results.some((row) => event === `abort:${row.path}:null`)));
  assert.ok(events.indexOf(`delete:${results[0].path}`) > events.indexOf(`delete:${files[2].path}`), "files go before results");
  assert.ok(events.includes(`delete:${results[1202].path}`));
});

test("account removal deletes the user's logo under every extension", async () => {
  const deleted = [];
  await removeUserLogos(user, { deleteObject: async (path) => { deleted.push(path); } });
  assert.deepEqual(deleted, [`users/${user}/logo.png`, `users/${user}/logo.jpg`, `users/${user}/logo.webp`]);
});

test("account removal also deletes each result's light preview and scene pictures, and paging still moves by video", async () => {
  const results = Array.from({ length: 3 }, (_, index) => ({ id: `0000${index}`, path: `${user}/r${index}/result-${index}.mp4`, uploadId: null }));
  const mixed = withPreviewObjects([...results, { id: "00009", path: `${user}/r9/other.bin`, uploadId: null }]);
  assert.equal(mixed.length, 3 * 3 + 1);
  assert.deepEqual(mixed.slice(0, 3).map((row) => row.path), [results[0].path, `proxy/${results[0].path}`, `proxy/${user}/r0/result-0-scenes.jpg`]);
  assert.ok(mixed.every((row) => row.uploadId === null));
  assert.equal(mixed.at(-1).path, `${user}/r9/other.bin`);
  const cursors = [];
  const page = async (after) => {
    cursors.push(after ?? null);
    return after === undefined ? withPreviewObjects(results) : [];
  };
  const deleted = [];
  await removeUserObjects([page], { abortUpload: async () => { throw new Error("never aborted"); }, deleteObject: async (path) => { deleted.push(path); } });
  assert.deepEqual(cursors, [null, "00002"]);
  assert.equal(deleted.length, 9);
  assert.ok(deleted.includes(`proxy/${user}/r2/result-2.mp4`) && deleted.includes(`proxy/${user}/r2/result-2-scenes.jpg`));
});

test("account removal deletes the user's own styles: the reference (upload aborted first) and every version's previews, paged by template", async () => {
  const id = "9d3c1a00-0000-4000-8000-000000000001";
  const other = "9d3c1a00-0000-4000-8000-000000000002";
  const rows = [
    { id, reference_path: `templates/${id}/reference.mp4`, reference_upload_id: "up-1", airveek_template_versions: [
      { preview_path: `templates/${id}/v1/preview.mp4`, loop_path: `templates/${id}/v1/loop.mp4`, poster_path: `templates/${id}/v1/poster.jpg` },
      { preview_path: `templates/${id}/v2/preview.mp4`, loop_path: null, poster_path: null }] },
    { id: other, reference_path: null, reference_upload_id: null, airveek_template_versions: [] },
  ];
  const objects = templateObjects(rows);
  assert.deepEqual(objects.slice(0, 6).map((row) => row.path), [`templates/${id}/reference.mp4`, `templates/${id}/v1/preview.mp4`, `templates/${id}/v1/loop.mp4`,
    `templates/${id}/v1/poster.jpg`, `templates/${id}/v2/preview.mp4`, `templates/${other}/none`].slice(0, 6));
  assert.equal(objects[0].uploadId, "up-1");
  assert.ok(objects.slice(1).every((row) => row.uploadId === null));
  assert.equal(objects.at(-1).id, other, "a template with no object still moves the page cursor");
  // a key outside templates/<its own id>/ is never deleted
  const forged = templateObjects([{ id, reference_path: `${user}/v/secret.mp4`, reference_upload_id: null, airveek_template_versions: [{ preview_path: `templates/${other}/v1/preview.mp4`, loop_path: null, poster_path: null }] }]);
  assert.deepEqual(forged.map((row) => row.path), [`templates/${id}/none`]);
  const events = [];
  const cursors = [];
  const page = async (after) => { cursors.push(after ?? null); return after === undefined ? objects : []; };
  await removeUserObjects([page], { abortUpload: async (path, up) => { events.push(`abort:${path}:${up}`); }, deleteObject: async (path) => { events.push(`delete:${path}`); } });
  assert.deepEqual(cursors, [null, other]);
  assert.ok(events.indexOf(`abort:templates/${id}/reference.mp4:up-1`) < events.indexOf(`delete:templates/${id}/reference.mp4`));
  assert.ok(events.includes(`delete:templates/${id}/v2/preview.mp4`));
  assert.equal(events.filter((event) => event.startsWith("abort:")).length, 1);
});

test("removeUserLive deletes everything under live/<user>/ (every pack and the shared footage) and nothing outside it", async () => {
  const user = "7368b4bc-4c12-4222-882a-6b51622c0b64";
  const asked = [];
  const deleted = [];
  const keys = [`live/${user}/v1/c1/live.json`, `live/${user}/v1/c1/f/assets/logo.png`, `live/${user}/foot/${"a".repeat(32)}.mp4`, `live/${user}x/v/c/live.json`, `proxy/${user}/x.mp4`, `live/${user}/../other/x`];
  await removeUserLive(user, { listObjects: async (prefix) => { asked.push(prefix); return keys; }, deleteObject: async (key) => { deleted.push(key); } });
  assert.deepEqual(asked, [`live/${user}/`]);
  assert.deepEqual(deleted.sort(), keys.slice(0, 3).sort());
  // Best effort: a listing that fails, or a delete that fails, never fails the account deletion.
  await removeUserLive(user, { listObjects: async () => { throw new Error("no list"); }, deleteObject: async () => {} });
  const left = [];
  await removeUserLive(user, { listObjects: async () => keys.slice(0, 3), deleteObject: async (key) => { if (key.endsWith("live.json")) throw new Error("no delete"); left.push(key); } });
  assert.equal(left.length, 2, "the other objects are still removed");
});

test("removeUserProjects deletes everything under projects/<user>/ and nothing outside it, and never fails", async () => {
  const user = "7368b4bc-4c12-4222-882a-6b51622c0b64";
  const asked = [];
  const deleted = [];
  const keys = [`projects/${user}/c1/b/${"a".repeat(64)}`, `projects/${user}/c1/v/v1.json`, `projects/${user}x/c/v/v.json`, `live/${user}/x`, `projects/${user}/../other/x`];
  await removeUserProjects(user, { listObjects: async (prefix) => { asked.push(prefix); return keys; }, deleteObject: async (key) => { deleted.push(key); } });
  assert.deepEqual(asked, [`projects/${user}/`]);
  assert.deepEqual(deleted.sort(), keys.slice(0, 2).sort());
  await removeUserProjects(user, { listObjects: async () => { throw new Error("no list"); }, deleteObject: async () => {} });
  const left = [];
  await removeUserProjects(user, { listObjects: async () => keys.slice(0, 2), deleteObject: async (key) => { if (key.endsWith(".json")) throw new Error("no delete"); left.push(key); } });
  assert.equal(left.length, 1, "the other objects are still removed");
});
