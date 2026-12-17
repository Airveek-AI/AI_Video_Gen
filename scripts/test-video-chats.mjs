import assert from "node:assert/strict";
import { test } from "node:test";
import { branchOf, changeBase, chatIdOf, chatsOf, versionNumber } from "../app/_lib/video-chats.ts";

const video = (id, extra = {}) => ({
  id, title: `Title ${id}`, prompt: `prompt ${id}`, status: "done", createdAt: "2026-12-16T10:00:00.000Z",
  parent: null, root: null, changeable: false, ...extra,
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
