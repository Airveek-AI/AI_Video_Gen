import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const app = new URL("../app/", import.meta.url);
// A small set of useful DevTools entry points, not an ID requirement on every tag.
const keyIds = ["video-editor", "sidebar", "composer", "send-prompt", "profile-settings", "upgrade-dialog", "chat-editor", "editor-timeline"];
// The editing guide (editor UX v2): its steps and the controls that matter. Other ids are built per item (`graphic-{id}`, `timeline-pin-{n}`).
keyIds.push(
  "edit-guide", "guide-back", "guide-title", "guide-add", "guide-captions", "guide-graphics", "guide-cut", "guide-music", "guide-zoom", "guide-ask",
  "guide-making", "guide-next-change", "guide-settings-link", "graphic-detail", "graphic-play", "graphic-more", "graphic-remove",
  "editor-tabs-v3", "tool-toggle", "tool-select", "tool-comment", "note-title", "note-text", "note-add", "note-cancel", "notes-empty", "notes-helper-open",
  "notes-helper-back", "note-quick", "note-quick-off", "notes-result", "notes-past", "timeline-lane-sfx", "sfx-detail", "sfx-play", "sfx-remove", "sfx-swap", "sfx-quieter", "sfx-add",
  "player-comment-hint", "versions-panel", "notes-list",
  // Phase B: the start tiles, the style picker (own side and library) and the team's industries.
  "start-title", "start-tiles", "start-tile-raw", "start-tile-style", "start-tile-assets", "start-raw-remove", "start-style-clear", "start-hint",
  "style-picker", "style-picker-close", "style-own", "style-own-upload", "style-own-link", "style-own-link-go", "style-own-name", "style-own-list",
  "style-own-fallback", "style-status", "style-status-retry", "style-status-upload", "style-link-row", "style-link-use", "style-link-keep", "style-new-video-note", "style-new-video", "style-library", "style-picker-clear", "style-picker-apply", "template-industries", "template-niches-save",
  "word-picker", "word-fix-input", "player-outline", "player-play-change", "timeline-lane-labels", "timeline-selection", "edit-tray", "apply-edits", "edit-callout",
);
const kebabCase = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

test("key UI elements have IDs and literal IDs are unique kebab-case", () => {
  const findings = [];
  const literals = new Map();
  const files = readdirSync(app, { recursive: true }).filter((file) => file.endsWith(".tsx"));

  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, app), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const id = node.attributes.properties.find((attr) => ts.isJsxAttribute(attr) && attr.name.getText(source) === "id");
        const at = `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
        if (id?.initializer && ts.isStringLiteral(id.initializer)) {
          const value = id.initializer.text;
          if (!kebabCase.test(value)) findings.push(`${at} invalid id: ${value}`);
          if (literals.has(value)) findings.push(`${at} duplicate id "${value}" (first at ${literals.get(value)})`);
          literals.set(value, at);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  for (const id of keyIds) {
    if (!literals.has(id)) findings.push(`Missing key UI id "${id}"`);
  }
  assert.deepEqual(findings, []);
});
