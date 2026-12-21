import assert from "node:assert/strict";
import { test } from "node:test";
import { beforeSend, scrubUrl } from "../app/_lib/sentry-scrub.ts";

test("scrubUrl keeps the path and parameter names, drops values and hash", () => {
  assert.equal(scrubUrl("https://airveek.com/?edit=abc123"), "https://airveek.com/?edit=");
  assert.equal(scrubUrl("https://airveek.com/explore/video?v=1&t=20#x"), "https://airveek.com/explore/video?v=&t=");
  assert.equal(scrubUrl("https://airveek.com/profile/settings"), "https://airveek.com/profile/settings");
  assert.equal(scrubUrl("https://airveek.com/?"), "https://airveek.com/");
});

test("beforeSend scrubs request, frames and breadcrumbs", () => {
  const event = {
    request: { url: "https://airveek.com/?edit=secret", query_string: "edit=secret", headers: { Referer: "https://airveek.com/?edit=secret" } },
    exception: { values: [{ stacktrace: { frames: [{ filename: "https://airveek.com/_next/static/a.js?x=1" }] } }] },
    breadcrumbs: [{ data: { url: "https://x.supabase.co/rest?id=eq.5" } }],
  };
  const out = beforeSend(event);
  assert.equal(out.request.url, "https://airveek.com/?edit=");
  assert.equal(out.request.query_string, "");
  assert.equal(out.request.headers.Referer, "https://airveek.com/?edit=");
  assert.equal(out.exception.values[0].stacktrace.frames[0].filename, "https://airveek.com/_next/static/a.js?x=");
  assert.equal(out.breadcrumbs[0].data.url, "https://x.supabase.co/rest?id=");
});

test("beforeSend drops events from browser extensions", () => {
  const chrome = { exception: { values: [{ stacktrace: { frames: [{ filename: "chrome-extension://abc/content.js" }] } }] } };
  const moz = { exception: { values: [{ stacktrace: { frames: [{ filename: "moz-extension://abc/content.js" }] } }] } };
  assert.equal(beforeSend(chrome), null);
  assert.equal(beforeSend(moz), null);
  assert.notEqual(beforeSend({ exception: { values: [{ stacktrace: { frames: [{ filename: "https://airveek.com/a.js" }] } }] } }), null);
});
