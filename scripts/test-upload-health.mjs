import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dismissTutorial, hasVideoMagic, isStaleUpload, isTutorialDismissed, shouldBlockVideo, STALE_UPLOAD_MS, TUTORIAL_DISMISSED_KEY } from "../app/_lib/upload-health.ts";

test("an upload with no progress for 60 minutes is stale; fresh uploads and other statuses are not", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const ago = (ms) => new Date(now - ms).toISOString();
  assert.equal(isStaleUpload("uploading", ago(STALE_UPLOAD_MS + 1000), now), true);
  assert.equal(isStaleUpload("uploading", ago(20 * 60 * 1000), now), false); // a slow 20-minute upload is still going
  assert.equal(isStaleUpload("uploading", ago(STALE_UPLOAD_MS - 1000), now), false);
  assert.equal(isStaleUpload("processing", ago(STALE_UPLOAD_MS * 10), now), false);
  assert.equal(isStaleUpload("uploading", "not a date", now), false);
});

test("the database rule uses the same 60 minutes and leaves the other limits", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261227090000_airveek_stale_uploads.sql", import.meta.url), "utf8");
  assert.match(sql, /v\.status = 'uploading' and v\.updated_at >= now\(\) - interval '60 minutes'/);
  assert.doesNotMatch(sql, /status = 'uploading' and v\.created_at >= now\(\) - interval '24 hours'/);
  assert.match(sql, /active_count >= 3/);
});

test("airveek_change_video counts uploads by the same 60-minute rule and nothing else changes", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261228090000_airveek_stale_uploads_changes.sql", import.meta.url), "utf8");
  assert.match(sql, /create or replace function public\.airveek_change_video\(p_user uuid, p_parent uuid, p_text text, p_total_cap bigint, p_spec jsonb default null\)/);
  assert.match(sql, /v\.status = 'uploading' and v\.updated_at >= now\(\) - interval '60 minutes'/);
  assert.doesNotMatch(sql, /status = 'uploading' and v\.created_at >= now\(\) - interval '24 hours'/);
  assert.match(sql, /active_count >= 3/);
  // No other migration after the first stale-upload one redefines the cap with the old rule.
  const old = readFileSync(new URL("../supabase/migrations/20261219090000_airveek_chat_editor.sql", import.meta.url), "utf8");
  assert.match(old, /airveek_change_video\(p_user uuid, p_parent uuid, p_text text, p_total_cap bigint, p_spec jsonb default null\)/);
});

test("magic bytes: ftyp, EBML and RIFF are videos; text is not", () => {
  const mp4 = Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]);
  const avi = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0]);
  const text = new TextEncoder().encode("hello, this is not a video");
  assert.ok(hasVideoMagic(mp4) && hasVideoMagic(webm) && hasVideoMagic(avi));
  assert.equal(hasVideoMagic(text), false);
  assert.equal(hasVideoMagic(new Uint8Array()), false);
});

test("only a decode error on a non-container file blocks; an unreadable real codec or a timeout does not", () => {
  const mp4 = Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70]);
  const text = new TextEncoder().encode("plain text renamed to .mp4");
  assert.equal(shouldBlockVideo("error", text), true);
  assert.equal(shouldBlockVideo("error", mp4), false);
  assert.equal(shouldBlockVideo("ok", text), false);
  assert.equal(shouldBlockVideo("timeout", text), false);
});

test("the tutorial dismissal is stored under its own key and survives a reload", () => {
  const data = new Map();
  const store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  assert.equal(TUTORIAL_DISMISSED_KEY, "airveek.tutorial.dismissed");
  assert.equal(isTutorialDismissed(store), false);
  dismissTutorial(store);
  assert.equal(isTutorialDismissed(store), true);
  assert.equal(isTutorialDismissed(null), false);
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(isTutorialDismissed(broken), false);
  dismissTutorial(broken);
});
