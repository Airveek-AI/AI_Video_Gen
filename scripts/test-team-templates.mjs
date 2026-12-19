import assert from "node:assert/strict";
import { test } from "node:test";
import { canUnpublish, checkReference, parseDetail, parseList, parseRole, referenceMime, runActive, safeLink, statusLabel, templateSlug } from "../app/_lib/team-templates.ts";

test("a name becomes a server-valid slug, with room for a suffix", () => {
  assert.equal(templateSlug("Bold Pop!"), "t-bold-pop");
  assert.equal(templateSlug("  Café   Nuit  "), "t-cafe-nuit");
  assert.equal(templateSlug("!!!"), "t-template");
  const long = templateSlug("a".repeat(80), "x7k2");
  assert.match(long, /^t-[a-z0-9-]{1,38}$/);
  assert.ok(long.endsWith("-x7k2"));
  assert.match(templateSlug("-".repeat(5) + "ab".repeat(40), "zz"), /^t-[a-z0-9-]{1,38}$/);
});

test("reference videos are checked by type, extension and size", () => {
  assert.equal(referenceMime({ name: "a.mov", type: "" }), "video/quicktime");
  assert.equal(referenceMime({ name: "a.mp4", type: "video/mp4" }), "video/mp4");
  assert.equal(referenceMime({ name: "a.mp4", type: "image/png" }), null);
  assert.equal(referenceMime({ name: "a.avi", type: "" }), null);
  assert.equal(checkReference({ name: "a.mp4", type: "video/mp4", size: 1000 }), "");
  assert.notEqual(checkReference({ name: "a.mp4", type: "video/mp4", size: 301 * 1024 * 1024 }), "");
  assert.notEqual(checkReference({ name: "a.mp4", type: "video/mp4", size: 0 }), "");
});

test("roles and the unpublish right", () => {
  assert.equal(parseRole({ role: "admin" }), "admin");
  assert.equal(parseRole({ role: null }), null);
  assert.equal(parseRole({ role: "boss" }), null);
  assert.deepEqual(["owner", "admin", "member", null].map(canUnpublish), [true, true, false, false]);
});

test("the list keeps good rows, drops bad ones and refuses unsafe links", () => {
  const row = { id: "i1", slug: "t-a", name: "A", category: "promo", status: "published", liveVersion: 2, latestVersion: 3, poster: "https://x.test/p.jpg", updatedAt: "2026-12-18", run: { status: "processing", kind: "tweak" } };
  const data = parseList({ role: "member", categories: [{ id: "promo", name: "Promo" }, 4], templates: [row, { ...row, id: 5 }, { ...row, id: "i2", poster: "javascript:alert(1)", run: null }] });
  assert.equal(data.templates.length, 2);
  assert.equal(data.templates[1].poster, null);
  assert.equal(data.categories.length, 1);
  assert.throws(() => parseList({ role: null, templates: [] }));
  assert.equal(statusLabel(data.templates[0]), "Updating");
  assert.equal(statusLabel(data.templates[1]), "Live v2");
  assert.equal(safeLink("http://localhost:3000/a"), "http://localhost:3000/a");
  assert.equal(safeLink("http://evil.test/a"), null);
});

test("a template detail sorts versions newest first and finds active runs", () => {
  const detail = parseDetail({ template: { id: "i", slug: "t-a", name: "A", versions: [{ n: 1, preview: "https://x.test/1" }, { n: 2 }, { nope: true }], runs: [{ id: "r", kind: "extract", status: "queued" }, { id: "s", kind: "other", status: "done" }] } });
  assert.deepEqual(detail.versions.map((version) => version.n), [2, 1]);
  assert.equal(detail.runs.length, 1);
  assert.equal(runActive(detail.runs[0]), true);
  assert.throws(() => parseDetail({}));
});

test("industries are read for the list, each template and the detail, at most three", () => {
  const list = parseList({ role: "member", categories: [], niches: [{ id: "tech", name: "Tech & SaaS", moves: "Screen callouts" }, { name: "x" }], templates: [{ id: "i", slug: "t-a", name: "A", niches: ["tech", 3, "a", "b", "c"] }] });
  assert.deepEqual(list.niches, [{ id: "tech", name: "Tech & SaaS", moves: "Screen callouts" }]);
  assert.deepEqual(list.templates[0].niches, ["tech", "a", "b"]);
  assert.deepEqual(parseList({ role: "member", templates: [] }).niches, []);
  assert.deepEqual(parseDetail({ template: { id: "i", slug: "t-a", name: "A", niches: ["tech"] } }).niches, ["tech"]);
  assert.deepEqual(parseDetail({ template: { id: "i", slug: "t-a", name: "A" } }).niches, []);
});
