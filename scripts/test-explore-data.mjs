import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

// The client reads its settings when it loads, so they are set before the import.
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.example";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable-test-key";
const {
  canShare, CONSENT_VERSION, getExplore, isShareId, likesText, listExplore, parseItem, reportVideo, shareVideo, styleHref, usesText,
} = await import("../app/_lib/explore.ts");

const share = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const other = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const row = (id, styleId = "daily-diary") => ({ id, title: "Morning routine", styleId, creator: "", uses: 3, likes: 2, liked: false, sharedAt: "2026-12-18T09:00:00.123456+00:00" });

// Answers each call to the function in turn and records what was sent.
function fakeFetch(answers) {
  const calls = [];
  mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const [status, body] = answers.shift() ?? [500, { error: "unavailable" }];
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
  return calls;
}
afterEach(() => mock.restoreAll());

test("signed-out list asks the explore function, then fetches the video links of the page in one call", async () => {
  const calls = fakeFetch([
    [200, { items: [row(share), row(other, null)], next: "2026-12-18T09:00:00.123456+00:00" }],
    [200, { urls: { [share]: "https://r2.example/v.mp4?sig=1", [other]: "javascript:alert(1)" }, expiresIn: 900 }],
  ]);
  const page = await listExplore(null);
  assert.equal(calls[0].url, "https://supabase.example/functions/v1/explore");
  assert.deepEqual(calls.map((call) => call.body), [{ action: "list" }, { action: "watch", ids: [share, other] }]);
  assert.equal(calls[0].headers.apikey, "publishable-test-key");
  assert.equal(calls[0].headers.Authorization, undefined, "no sign-in is sent for a signed-out visitor");
  assert.equal(page.next, "2026-12-18T09:00:00.123456+00:00");
  assert.equal(page.items[0].creator, "Airveek creator");
  assert.equal(page.items[0].posterUrl, "/styles/daily-diary.webp");
  assert.equal(page.items[0].videoUrl, "https://r2.example/v.mp4?sig=1");
  assert.equal(page.items[1].posterUrl, null);
  assert.equal(page.items[1].videoUrl, null, "only https links are played");
});

test("the list still shows when the video links are refused, and the next page sends its cursor", async () => {
  const calls = fakeFetch([[200, { items: [row(share)], next: null }], [429, { error: "rate_limited" }]]);
  const page = await listExplore(null, "2026-12-18T09:00:00Z");
  assert.deepEqual(calls[0].body, { action: "list", before: "2026-12-18T09:00:00Z" });
  assert.equal(page.items[0].videoUrl, null);
  assert.equal(page.next, null);
});

test("a video that is not on Explore is null; a malformed id never reaches the function", async () => {
  const calls = fakeFetch([[404, { error: "not_found" }]]);
  assert.equal(await getExplore(share), null);
  assert.equal(await getExplore("sample-01"), null);
  assert.equal(calls.length, 1);
  fakeFetch([[503, { error: "unavailable" }]]);
  await assert.rejects(getExplore(share), /Couldn’t reach Explore/);
});

test("reports check the reason and the note before sending, and work signed out", async () => {
  const calls = fakeFetch([[204]]);
  await reportVideo(share, "spam", "");
  assert.deepEqual(calls[0].body, { action: "report", id: share, reason: "spam" });
  await assert.rejects(reportVideo(share, "boring", ""), /Choose a reason/);
  await assert.rejects(reportVideo(share, "other", "x".repeat(501)), /500/);
  fakeFetch([[429, { error: "rate_limited" }]]);
  await assert.rejects(reportVideo(share, "spam", ""), /Too many tries/);
});

test("sharing needs the current consent version and a sign-in", async () => {
  assert.equal(canShare(null), false);
  assert.equal(canShare("explore-v0"), false);
  assert.equal(canShare(CONSENT_VERSION), true);
  const calls = fakeFetch([]);
  await assert.rejects(shareVideo("user-a", "video-a", null), /Tick the box/);
  await assert.rejects(shareVideo("user-a", "video-a", CONSENT_VERSION), /Log in again/);
  assert.equal(calls.length, 0);
});

test("items from the function are checked field by field", () => {
  assert.throws(() => parseItem({ ...row(share), likes: "2" }));
  assert.throws(() => parseItem(null));
  assert.equal(parseItem({ ...row(share), creator: "  Maya " }).creator, "Maya");
});

test("text and links", () => {
  assert.equal(usesText(1), "1 use");
  assert.equal(usesText(0), "0 uses");
  assert.equal(usesText(2210), "2.2K uses");
  assert.equal(likesText(0), "");
  assert.equal(likesText(342), "342");
  assert.equal(styleHref({ id: share, styleId: "daily-diary" }), `/?style_source=${share}&style=daily-diary`);
  assert.equal(styleHref({ id: share, styleId: null }), `/?style_source=${share}`);
  assert.equal(isShareId(share), true);
  assert.equal(isShareId("sample-01"), false);
});

test("Use this style only shows for a style the editor can apply", async () => {
  const { canUseStyle } = await import("../app/_lib/explore.ts");
  const library = new Set(["secret-recipe", "daily-diary"]);
  assert.equal(canUseStyle("secret-recipe", library), true);
  assert.equal(canUseStyle(null, library), false);
  assert.equal(canUseStyle("t-team-look", library), false);
});
