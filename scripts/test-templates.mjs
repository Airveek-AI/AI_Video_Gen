import assert from "node:assert/strict";
import { test } from "node:test";
import { mediaUrl, parseTemplates } from "../app/_lib/templates.ts";

const base = "https://media.example.test/";
const row = (extra = {}) => ({ slug: "neon-pop", name: "Neon Pop", category: "promo", version: 3, loop: "templates/a/loop.mp4", poster: "templates/a/poster.webp", uses: 4, ...extra });

test("a template becomes a t- style with its version and public media links", () => {
  const { templates, categories } = parseTemplates({ categories: [{ id: "promo", name: "Promo" }], templates: [row()] }, base);
  assert.deepEqual(categories, [{ id: "promo", name: "Promo" }]);
  assert.deepEqual(templates, [{
    id: "t-neon-pop", label: "Neon Pop", category: "promo", version: 3,
    poster: "https://media.example.test/templates/a/poster.webp", clip: "https://media.example.test/templates/a/loop.mp4",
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
