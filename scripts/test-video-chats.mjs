import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { branchOf, changeBase, changeFinished, chatDefaults, chatIdOf, chatsOf, failedChangeOf, versionNumber } from "../app/_lib/video-chats.ts";

const video = (id, extra = {}) => ({
  id, title: `Title ${id}`, prompt: `prompt ${id}`, status: "done", createdAt: "2026-12-16T10:00:00.000Z",
  parent: null, root: null, changeable: false, style: null, quality: "normal", answers: {}, ...extra,
});

test("a root and its versions form one chat, oldest first, with the newest version last", () => {
  const videos = [
    video("v3", { createdAt: "2026-12-16T12:00:00.000Z", parent: "v2", root: "r", changeable: true }),
    video("r", { createdAt: "2026-12-16T10:00:00.000Z", changeable: true }),
    video("v2", { createdAt: "2026-12-16T11:00:00.000Z", parent: "r", root: "r", status: "processing" }),
  ];
  const [chat] = chatsOf(videos);
  assert.equal(chat.id, "r");
  assert.deepEqual(chat.videos.map((item) => item.id), ["r", "v2", "v3"]);
  assert.equal(chat.newest.id, "v3");
  assert.equal(chat.title, "Title r");
});

test("chats are separate per root and a video without a root is its own chat", () => {
  const videos = [video("a"), video("b", { parent: "a", root: "a" }), video("c")];
  const chats = chatsOf(videos);
  assert.deepEqual(chats.map((chat) => chat.id), ["a", "c"]);
  assert.equal(chatIdOf({ id: "x", root: null }), "x");
  assert.equal(chatIdOf({ id: "x", root: "r" }), "r");
});

test("versions whose root fell outside the list still form a chat by root, titled from the oldest version", () => {
  const videos = [
    video("v2", { createdAt: "2026-12-16T11:00:00.000Z", parent: "r", root: "r", title: "Kept title" }),
    video("v3", { createdAt: "2026-12-16T12:00:00.000Z", parent: "v2", root: "r", title: "Kept title" }),
  ];
  const [chat] = chatsOf(videos);
  assert.equal(chat.id, "r");
  assert.equal(chat.title, "Kept title");
  assert.equal(chat.newest.id, "v3");
});

test("a change starts from the newest finished version, with nothing active and no upload", () => {
  const root = video("r", { changeable: true });
  const change = video("v2", { parent: "r", root: "r", changeable: true });
  assert.equal(changeBase([root], false), root);
  assert.equal(changeBase([root, change], false), change);
  assert.equal(changeBase([root, { ...change, status: "failed" }], false), root, "a failed change can be tried again");
  assert.equal(changeBase([root, change], true), undefined);
  assert.equal(changeBase([{ ...root, changeable: false }], false), undefined);
  assert.equal(changeBase([root, { ...change, changeable: false }], false), undefined);
  assert.equal(changeBase([root, { ...change, status: "queued" }], false), undefined);
  assert.equal(changeBase([], false), undefined);
});

test("versionNumber counts finished versions from the root, and zero means there is no number", () => {
  const [chat] = chatsOf([
    video("r", { createdAt: "2026-12-16T10:00:00.000Z" }),
    video("failed", { createdAt: "2026-12-16T10:30:00.000Z", parent: "r", root: "r", status: "failed" }),
    video("v2", { createdAt: "2026-12-16T11:00:00.000Z", parent: "r", root: "r" }),
  ]);
  assert.equal(versionNumber({ id: "failed" }, chat), 0);
  assert.equal(versionNumber({ id: "r" }, chat), 1);
  assert.equal(versionNumber({ id: "v2" }, chat), 2);
  assert.equal(versionNumber({ id: "other" }, chat), 0);
});

test("branchOf returns the video and every version made from it, through any depth", () => {
  const videos = [
    video("r"), video("a", { parent: "r", root: "r" }), video("b", { parent: "a", root: "r" }), video("c", { parent: "r", root: "r" }),
    video("unrelated"),
  ];
  assert.deepEqual(branchOf(videos, "a").sort(), ["a", "b"]);
  assert.deepEqual(branchOf(videos, "r").sort(), ["a", "b", "c", "r"]);
  assert.deepEqual(branchOf(videos, "missing"), ["missing"]);
});

test("a new upload sent in a chat (root set, no parent) stays in that chat instead of starting a new one", () => {
  const videos = [
    video("next", { createdAt: "2026-12-17T09:00:00.000Z", root: "r", changeable: true }),
    video("v2", { createdAt: "2026-12-17T08:30:00.000Z", parent: "r", root: "r" }),
    video("r", { createdAt: "2026-12-17T08:00:00.000Z", changeable: true }),
  ];
  const chats = chatsOf(videos);
  assert.equal(chats.length, 1);
  assert.deepEqual(chats[0].videos.map((item) => item.id), ["r", "v2", "next"]);
  assert.equal(chats[0].newest.id, "next");
  assert.equal(changeBase(chats[0].videos, false).id, "next", "the next change starts from the new upload's video");
  assert.equal(versionNumber({ id: "next" }, chats[0]), 3);
});

test("deleting a chat's first video also takes the uploads sent in it; deleting a later one does not", () => {
  const videos = [
    video("r"), video("a", { parent: "r", root: "r" }), video("u", { root: "r" }), video("uc", { parent: "u", root: "r" }), video("other"),
  ];
  assert.deepEqual(branchOf(videos, "r").sort(), ["a", "r", "u", "uc"]);
  assert.deepEqual(branchOf(videos, "a"), ["a"]);
  assert.deepEqual(branchOf(videos, "u").sort(), ["u", "uc"]);
});

test("chatDefaults: the next message keeps the newest style and quality, and the newest upload's first answers", () => {
  const chat = [
    video("r", { style: "retro-screen", quality: "high", answers: { goal: "Get customers", look: "Bold and energetic", q1: "Asha" } }),
    video("v2", { parent: "r", root: "r", style: "retro-screen", quality: "high", answers: {} }),
  ];
  assert.deepEqual(chatDefaults(chat), { style: "retro-screen", quality: "high", answers: { goal: "Get customers", look: "Bold and energetic" } });
  const later = [...chat, video("u", { root: "r", style: null, quality: "medium", answers: { length: "About 15 seconds" } })];
  assert.deepEqual(chatDefaults(later), { style: null, quality: "medium", answers: { length: "About 15 seconds" } });
  assert.equal(chatDefaults([]), undefined);
});

test("version rows list newest first, number finished versions from 1 and name the first edit", async () => {
  const { versionRows } = await import("../app/_lib/video-chats.ts");
  const list = [
    video("r", { prompt: "" }),
    video("a", { parent: "r", root: "r", prompt: "Make it shorter", changeable: true }),
    video("b", { parent: "a", root: "r", prompt: "Fix name", status: "failed" }),
    video("c", { parent: "a", root: "r", prompt: "Blue", status: "uploading" }),
  ];
  const rows = versionRows(list);
  assert.deepEqual(rows.map((row) => [row.video.id, row.number]), [["b", 0], ["a", 2], ["r", 1]]);
  assert.equal(rows[2].request, "First edit");
  assert.equal(rows[1].request, "Make it shorter");
});

test("a version can be continued only when finished, changeable and nothing is being made", async () => {
  const { canChangeFrom } = await import("../app/_lib/video-chats.ts");
  const list = [video("r", { changeable: true }), video("a", { changeable: false, parent: "r", root: "r" })];
  assert.equal(canChangeFrom(list, "r", false), true);
  assert.equal(canChangeFrom(list, "a", false), false);
  assert.equal(canChangeFrom(list, "r", true), false);
  assert.equal(canChangeFrom([...list, video("n", { status: "processing" })], "r", false), false);
});

test("failedChangeOf: only the newest change made from this version, and only while it is the failed one", () => {
  const v1 = video("v1", { root: null });
  const failed = video("f1", { parent: "v1", root: "v1", status: "failed" });
  assert.equal(failedChangeOf([v1, failed], "v1"), failed);
  // Tried again since: the newer change is being made, then made.
  assert.equal(failedChangeOf([v1, failed, video("v2", { parent: "v1", root: "v1", status: "processing" })], "v1"), undefined);
  assert.equal(failedChangeOf([v1, failed, video("v2", { parent: "v1", root: "v1" })], "v1"), undefined);
  // The change that is still on its way to the server does not hide the failure.
  assert.equal(failedChangeOf([v1, failed, video("pending", { parent: "v1", root: "v1", status: "queued" })], "v1"), failed);
  // A failure from another version is not this version's.
  assert.equal(failedChangeOf([v1, video("v2", { parent: "v1", root: "v1" }), video("f2", { parent: "v2", root: "v1", status: "failed" })], "v1"), undefined);
  assert.equal(failedChangeOf([v1, failed], undefined), undefined);
});

test("changeFinished: still on the version it was made from opens the new one; another version gets an offer", () => {
  const base = { was: true, busy: false, earlyId: null };
  // Still on v1, where the change was made: open v2 (results panel, auto-play, glow).
  assert.deepEqual(changeFinished({ ...base, openId: "v1", newestDoneId: "v2", fromId: "v1" }), { kind: "open", id: "v2" });
  // Opened v1 while v3 was made from v2: stay, offer v3 (the button gives the same result as the automatic open).
  assert.deepEqual(changeFinished({ ...base, openId: "v1", newestDoneId: "v3", fromId: "v2" }), { kind: "offer", id: "v3" });
  // The origin is not known (page reloaded): never jump, offer.
  assert.deepEqual(changeFinished({ ...base, openId: "v1", newestDoneId: "v2", fromId: null }), { kind: "offer", id: "v2" });
  // The version shown early from its live preview gets its final file: said once, nothing to open or offer.
  assert.deepEqual(changeFinished({ was: true, busy: false, openId: "v2", earlyId: "v2", newestDoneId: "v2", fromId: "v1" }), { kind: "final-ready" });
  // Already on the newest version, still busy, never busy, or the editor is closed: nothing.
  assert.equal(changeFinished({ ...base, openId: "v2", newestDoneId: "v2", fromId: "v1" }), null);
  assert.equal(changeFinished({ ...base, busy: true, openId: "v1", newestDoneId: "v1", fromId: "v1" }), null);
  assert.equal(changeFinished({ ...base, was: false, openId: "v1", newestDoneId: "v2", fromId: "v1" }), null);
  assert.equal(changeFinished({ ...base, openId: null, newestDoneId: "v2", fromId: "v1" }), null);
});

test("opening an offered version lands on the results: landed() brings the Notes tab back", () => {
  const source = readFileSync(new URL("../app/_components/use-chat-editor.ts", import.meta.url), "utf8");
  const body = source.slice(source.indexOf("const landed = useCallback"));
  assert.match(body.slice(0, body.indexOf("}, [sent]);")), /setTab\("notes"\)/);
  const editor = readFileSync(new URL("../app/_components/editor.tsx", import.meta.url), "utf8");
  // The button and the automatic open share goToVersion, which calls landed first.
  assert.match(editor, /const goToVersion = useCallback\(\(id: string\) => \{\s*editorLanded\(id\);/);
  assert.match(editor, /openOffered[\s\S]{0,200}goToVersion\(offered\.id\)/);
});
