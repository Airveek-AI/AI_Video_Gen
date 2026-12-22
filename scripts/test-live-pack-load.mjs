import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { watchLivePack } from "../app/_lib/live-pack-load.ts";

const real = JSON.parse(readFileSync(new URL("./fixtures/live-pack.json", import.meta.url), "utf8"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The browser's fetch, as far as this file needs it: it answers after `ms`, and a signal that is aborted rejects it with the signal's reason.
const answerAfter = (ms, body, ok = true) => (_link, init) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => resolve({ ok, json: async () => body }), ms);
  init.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(init.signal.reason); });
});
// Browser extensions and monitoring scripts wrap window.fetch and watch the same request on a promise of their own, without a catch.
const watched = (get) => (link, init) => {
  const answer = get(link, init);
  answer.then(() => undefined);
  return answer;
};
async function unhandled(run) {
  const seen = [];
  const listeners = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  const note = (reason) => seen.push(reason);
  process.on("unhandledRejection", note);
  try { await run(); await wait(40); } finally {
    process.off("unhandledRejection", note);
    listeners.forEach((listener) => process.on("unhandledRejection", listener));
  }
  return seen;
}

test("leaving a version while its live pack loads ends quietly: no uncaught AbortError, and the late pack is not used", async () => {
  const got = [];
  const seen = await unhandled(async () => {
    const stop = watchLivePack("https://r2.example/live.json", real.id, (pack) => got.push(pack), watched(answerAfter(20, real)));
    await wait(5);
    stop();
  });
  assert.deepEqual(seen.map(String), []);
  assert.deepEqual(got, []);
});

test("the pack is handed over once; a wrong id, a bad answer and a failed request give null, so the preview video plays", async () => {
  const load = async (get, id = real.id) => {
    const got = [];
    const seen = await unhandled(async () => { watchLivePack("https://r2.example/live.json", id, (pack) => got.push(pack), get); });
    assert.deepEqual(seen, []);
    return got;
  };
  const good = await load(answerAfter(1, real));
  assert.equal(good.length, 1);
  assert.equal(good[0].id, real.id);
  assert.deepEqual(await load(answerAfter(1, real), "another"), [null]);
  assert.deepEqual(await load(answerAfter(1, {}, false)), [null]);
  assert.deepEqual(await load(() => Promise.reject(new TypeError("Failed to fetch"))), [null]);
});
