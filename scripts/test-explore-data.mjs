import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  canShare, CONSENT_VERSION, getExplore, isShared, likesText, likeVideo, listExplore, myShares, reportVideo, sampleItems,
  setSampleDelay, shareVideo, styleHref, unlikeVideo, unshareVideo, usesText,
} from "../app/_lib/explore.ts";

setSampleDelay(0);
const video = (videoId, family = videoId) => ({ userId: "user-a", videoId, family, title: "My cooking video", styleId: "secret-recipe", creator: "" });
beforeEach(async () => {
  for (const share of await myShares("user-a")) await unshareVideo("user-a", share.id);
});

test("sample data: 12 items, local posters only, no video files", () => {
  assert.equal(sampleItems.length, 12);
  for (const item of sampleItems) {
    assert.match(item.posterUrl, /^\/styles\/[a-z-]+\.webp$/);
    assert.equal(item.previewUrl, null);
    assert.equal(item.liked, false);
    assert.ok(item.likes >= 0 && item.uses >= 0);
  }
  assert.equal(new Set(sampleItems.map((item) => item.id)).size, 12);
});

test("the consent rule: sharing needs the current consent version", async () => {
  assert.equal(canShare(null), false);
  assert.equal(canShare("explore-v0"), false);
  assert.equal(canShare(CONSENT_VERSION), true);
  await assert.rejects(shareVideo(video("v1"), null), /Tick the box/);
  await assert.rejects(shareVideo(video("v1"), "explore-v0"), /Tick the box/);
  assert.deepEqual(await myShares("user-a"), []);
});

test("share shows at once, a newer version replaces the family's share, unshare removes it", async () => {
  const first = await shareVideo(video("v1", "fam"), CONSENT_VERSION);
  assert.equal(await isShared("user-a", "v1"), first.id);
  const item = await getExplore(first.id);
  assert.equal(item.creator, "Airveek creator");
  assert.equal(item.posterUrl, "/styles/secret-recipe.webp");
  assert.equal((await listExplore())[0].id, first.id);

  const second = await shareVideo(video("v2", "fam"), CONSENT_VERSION);
  assert.equal(await isShared("user-a", "v1"), null);
  assert.equal(await isShared("user-a", "v2"), second.id);
  assert.equal(await getExplore(first.id), null);
  assert.equal((await myShares("user-a")).length, 1);

  await unshareVideo("user-a", second.id);
  assert.equal(await getExplore(second.id), null);
  assert.equal((await listExplore()).length, 12);
});

test("there is no limit on how many videos a user shares", async () => {
  for (let index = 0; index < 25; index += 1) await shareVideo(video(`v${index}`), CONSENT_VERSION);
  assert.equal((await myShares("user-a")).length, 25);
});

test("likes: one per person, a second like changes nothing, unlike removes it", async () => {
  const id = sampleItems[0].id;
  const base = sampleItems[0].likes;
  await likeVideo("user-b", id);
  await likeVideo("user-b", id);
  assert.deepEqual([(await getExplore(id, "user-b")).likes, (await getExplore(id, "user-b")).liked], [base + 1, true]);
  assert.equal((await getExplore(id, "user-c")).liked, false);
  assert.equal((await getExplore(id)).liked, false);
  await unlikeVideo("user-b", id);
  assert.deepEqual([(await getExplore(id, "user-b")).likes, (await getExplore(id, "user-b")).liked], [base, false]);
  await assert.rejects(likeVideo("", id), /Log in/);
});

test("reports check the reason and the note length", async () => {
  await reportVideo(sampleItems[0].id, "spam", "");
  await assert.rejects(reportVideo(sampleItems[0].id, "boring", ""), /Choose a reason/);
  await assert.rejects(reportVideo(sampleItems[0].id, "other", "x".repeat(501)), /500/);
});

test("text and links", () => {
  assert.equal(usesText(1), "1 use");
  assert.equal(usesText(0), "0 uses");
  assert.equal(usesText(2210), "2.2K uses");
  assert.equal(likesText(0), "");
  assert.equal(likesText(342), "342");
  assert.equal(styleHref({ id: "sample-01", styleId: "daily-diary" }), "/?style_source=sample-01&style=daily-diary");
  assert.equal(styleHref({ id: "s", styleId: null }), "/?style_source=s");
});
