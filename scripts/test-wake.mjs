import assert from "node:assert/strict";
import { test } from "node:test";
import { wakeEngine } from "../supabase/functions/_shared/wake.ts";

test("the wake call sends the secret and never throws", async (t) => {
  t.mock.method(console, "error", () => {});
  let sent;
  const answer = (status) => async (url, init) => { sent = { url, ...init }; return new Response(null, { status }); };
  assert.equal(await wakeEngine("https://wake.example", "s3", answer(204)), true);
  assert.equal(sent.method, "POST");
  assert.equal(sent.headers.Authorization, "Bearer s3");
  assert.equal(await wakeEngine("https://wake.example", "s3", answer(503)), false);
  assert.equal(await wakeEngine("https://wake.example", "s3", async () => { throw new Error("down"); }), false);
});
