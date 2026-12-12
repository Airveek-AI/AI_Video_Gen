import assert from "node:assert/strict";
import { test } from "node:test";
import { accountDeletionHandler } from "../supabase/functions/delete-account/handler.ts";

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
