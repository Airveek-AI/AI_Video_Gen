import assert from "node:assert/strict";
import { test } from "node:test";
import {
  anyMaking, checkOwnFile, defaultOwnName, failureOffersUpload, failureText, linkLooksValid, linkSupported, makingLine, normalizeLink, ownLimitsLine, ownMime, ownStateOf,
  ownToVideoStyle, parseOwnStyles, siteOfLink,
} from "../app/_lib/own-styles.ts";

const MiB = 1024 * 1024;
const row = (extra = {}) => ({
  id: "i1", slug: "t-u-abcdefghij", name: "My style 1", ready: false, referenceKind: "video", tries: 1, canRetry: false,
  poster: "https://r2.example/p.jpg", loop: "https://r2.example/l.mp4", run: { status: "processing", step: "Reading the look", failCode: null, site: null }, ...extra,
});

test("the list is read row by row; a bad row or link is dropped, not the list", () => {
  const list = parseOwnStyles({ styles: [row(), null, { id: 5 }, row({ id: "i2", poster: "javascript:alert(1)", loop: null, run: { status: "failed", failCode: "nope", step: null, site: "TikTok" } })] });
  assert.deepEqual(list.map((item) => item.id), ["i1", "i2"]);
  assert.equal(list[1].poster, null);
  assert.equal(list[1].run.failCode, null);
  assert.throws(() => parseOwnStyles(null));
  assert.throws(() => parseOwnStyles({}));
});

test("a style is making, ready or failed, and the line says which step", () => {
  const making = parseOwnStyles({ styles: [row()] })[0];
  assert.equal(ownStateOf(making), "making");
  assert.equal(makingLine(making), "Making your style · Reading the look");
  assert.equal(makingLine({ run: null }), "Making your style · Waiting to start");
  assert.equal(ownStateOf({ ready: true, run: { status: "done" } }), "ready");
  assert.equal(ownStateOf({ ready: false, run: { status: "failed" } }), "failed");
  assert.equal(anyMaking([making]), true);
  assert.equal(anyMaking([{ ready: true, run: null }]), false);
});

test("an own style goes out with its slug and no version (the server pins it), and is marked own", () => {
  assert.deepEqual(ownToVideoStyle(parseOwnStyles({ styles: [row({ poster: null, loop: null })] })[0]), { id: "t-u-abcdefghij", label: "My style 1", poster: "", clip: "", own: true });
});

test("names count up to the first free one", () => {
  assert.equal(defaultOwnName([]), "My style 1");
  assert.equal(defaultOwnName([{ name: "My style 1" }, { name: "My style 3" }]), "My style 2");
});

test("no limits: any number of styles can be added, the line only counts them", () => {
  const ready = (n) => ({ name: `s${n}`, ready: true, run: null });
  assert.equal(ownLimitsLine(0), "");
  assert.equal(ownLimitsLine(1), "You have 1 style.");
  assert.equal(ownLimitsLine(6), "You have 6 styles.");
  assert.equal(defaultOwnName(Array.from({ length: 6 }, (_, n) => ({ name: `My style ${n + 1}` }))), "My style 7");
  assert.equal(ready(1).ready, true);
});

test("a link must be https with a dotted host; a bare address gets https once", () => {
  assert.equal(linkLooksValid("https://www.tiktok.com/@a/video/1"), true);
  for (const bad of ["", "tiktok.com/x", "http://tiktok.com/x", "javascript:alert(1)", "https://localhost", "not a link", `https://a.com/${"x".repeat(600)}`]) assert.equal(linkLooksValid(bad), false, bad);
  assert.equal(normalizeLink(" tiktok.com/@a/video/1 "), "https://tiktok.com/@a/video/1");
  assert.equal(normalizeLink("http://x.com/a"), "http://x.com/a");
  assert.equal(normalizeLink("nonsense"), "nonsense");
  assert.equal(linkLooksValid(normalizeLink("instagram.com/reel/abc")), true);
});

test("each site is named for the wait line, and any other link is 'the link'", () => {
  const cases = [["https://www.instagram.com/reel/a", "Instagram"], ["https://vm.tiktok.com/a", "TikTok"], ["https://youtu.be/a", "YouTube"], ["https://x.com/a/status/1", "X"],
    ["https://fb.watch/a", "Facebook"], ["https://vimeo.com/1", "Vimeo"], ["https://www.linkedin.com/posts/a", "LinkedIn"], ["https://cdn.example.com/a.mp4", "the link"]];
  for (const [url, site] of cases) assert.equal(siteOfLink(url), site, url);
  assert.equal(siteOfLink("https://notinstagram.com/x"), "the link");
});

test("each failure has its own copy, and only link problems offer the file instead", () => {
  assert.equal(failureText("link_failed", "Instagram"), "We couldn’t get this video from Instagram. Save it to your phone or computer and upload the file instead.");
  assert.equal(failureText("link_failed", null), "We couldn’t get this video from this link. Save it to your phone or computer and upload the file instead.");
  assert.equal(failureText("link_private", "TikTok"), "This video is private or needs a login. Save it and upload the file instead.");
  assert.equal(failureText("link_too_long", null), "This video is longer than 3 minutes. Pick a shorter one, or upload just the part you like.");
  assert.equal(failureText("link_not_video", null), "That link isn’t a video we can read. Try a Reels, TikTok, Shorts or YouTube link, or upload the file.");
  assert.equal(failureText("make_failed", null), "We couldn’t make a style from this video. Try another one.");
  assert.deepEqual(["link_failed", "link_private", "link_too_long", "link_not_video", "make_failed", null].map(failureOffersUpload), [true, true, true, true, false, false]);
});

test("a file is a video up to 300 MB or a picture up to 15 MB", () => {
  assert.equal(ownMime({ name: "a.MOV", type: "" }), "video/quicktime");
  assert.equal(ownMime({ name: "a.jpeg", type: "" }), "image/jpeg");
  assert.equal(ownMime({ name: "a.gif", type: "image/gif" }), null);
  assert.equal(ownMime({ name: "a.mp4", type: "audio/mpeg" }), null);
  assert.equal(checkOwnFile({ name: "a.mp4", type: "video/mp4", size: 300 * MiB }), "");
  assert.equal(checkOwnFile({ name: "a.mp4", type: "video/mp4", size: 300 * MiB + 1 }), "Videos can be up to 300 MB.");
  assert.equal(checkOwnFile({ name: "a.png", type: "image/png", size: 15 * MiB }), "");
  assert.equal(checkOwnFile({ name: "a.png", type: "image/png", size: 15 * MiB + 1 }), "Pictures can be up to 15 MB.");
  assert.equal(checkOwnFile({ name: "a.mp4", type: "video/mp4", size: 0 }), "That file is empty.");
  assert.match(checkOwnFile({ name: "a.pdf", type: "application/pdf", size: 5 }), /^Choose an mp4/);
});

test("only readable sites and direct video files are supported links", () => {
  assert.equal(linkSupported("https://www.youtube.com/watch?v=abc"), true);
  assert.equal(linkSupported("youtu.be/abc"), true);
  assert.equal(linkSupported("https://www.tiktok.com/@a/video/1"), true);
  assert.equal(linkSupported("https://cdn.example.com/clip.mp4"), true);
  assert.equal(linkSupported("https://example.com/page"), false);
  assert.equal(linkSupported("https://example.com/video.pdf"), false);
  assert.equal(linkSupported("not a link"), false);
});
