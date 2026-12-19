import assert from "node:assert/strict";
import { test } from "node:test";
import { libraryOf, mediaUrl, parseTemplates } from "../app/_lib/templates.ts";

const base = "https://media.example.test/";
const row = (extra = {}) => ({ slug: "neon-pop", name: "Neon Pop", category: "promo", version: 3, loop: "templates/a/loop.mp4", poster: "templates/a/poster.webp", uses: 4, ...extra });

test("a template becomes a t- style with its version and public media links", () => {
  const { templates, categories } = parseTemplates({ categories: [{ id: "promo", name: "Promo" }], templates: [row()] }, base);
  assert.deepEqual(categories, [{ id: "promo", name: "Promo" }]);
  assert.deepEqual(templates, [{
    id: "t-neon-pop", label: "Neon Pop", category: "promo", version: 3,
    poster: "https://media.example.test/templates/a/poster.webp", clip: "https://media.example.test/templates/a/loop.mp4", niches: [], uses: 4,
  }]);
});

test("rows that are not well formed are dropped and the rest stay", () => {
  const { templates } = parseTemplates({ categories: [], templates: [row({ slug: "Bad Slug" }), row({ version: 0 }), row({ name: " " }), null, row({ slug: "ok" })] }, base);
  assert.deepEqual(templates.map((item) => item.id), ["t-ok"]);
});

test("an answer that is not a gallery is an error", () => {
  assert.throws(() => parseTemplates(null, base));
  assert.throws(() => parseTemplates({ templates: [] }, base));
});

test("media links need a public https base and a safe key", () => {
  assert.equal(mediaUrl("a/b c.webp", base), "https://media.example.test/a/b%20c.webp");
  assert.equal(mediaUrl("a/b.webp", ""), "");
  assert.equal(mediaUrl("a/b.webp", "http://media.example.test"), "");
  assert.equal(mediaUrl("../x", base), "");
  assert.equal(mediaUrl(null, base), "");
});

test("industries and each template's industries are read, and a server without them still works", () => {
  const list = parseTemplates({
    categories: [], niches: [{ id: "tech", name: "Tech & SaaS", moves: "Screen callouts" }, { id: 3 }, { id: "fitness", name: "Fitness" }],
    templates: [row({ niches: ["tech", 5, "fitness"] })],
  }, base);
  assert.deepEqual(list.niches, [{ id: "tech", name: "Tech & SaaS", moves: "Screen callouts" }, { id: "fitness", name: "Fitness", moves: "" }]);
  assert.deepEqual(list.templates[0].niches, ["tech", "fitness"]);
  assert.deepEqual(parseTemplates({ categories: [], templates: [row()] }, base).niches, []);
});

test("the library filters by industry and style, most used first", () => {
  const list = parseTemplates({
    categories: [], niches: [],
    templates: [row({ slug: "a", uses: 1, niches: ["tech"] }), row({ slug: "b", uses: 9, niches: ["tech", "fitness"], category: "bold" }), row({ slug: "c", uses: 9 }), row({ slug: "d", uses: 0, niches: ["fitness"] })],
  }, base);
  assert.deepEqual(libraryOf(list, "", "").map((item) => item.id), ["t-b", "t-c", "t-a", "t-d"]);
  assert.deepEqual(libraryOf(list, "tech", "").map((item) => item.id), ["t-b", "t-a"]);
  assert.deepEqual(libraryOf(list, "tech", "bold").map((item) => item.id), ["t-b"]);
  assert.deepEqual(libraryOf(list, "realestate", ""), []);
});
