import assert from "node:assert/strict";
import { test } from "node:test";
import { groupVideos } from "../app/_lib/video-groups.ts";

const now = new Date(2026, 11, 15, 12, 0);
const at = (year, month, day, hour = 0, minute = 0, second = 0, ms = 0) => ({
  id: `${year}-${month}-${day}-${hour}:${minute}:${second}`,
  createdAt: new Date(year, month, day, hour, minute, second, ms).toISOString(),
});
const ids = (group) => group.videos.map((video) => video.id);

test("groups by local calendar day with midnight edges", () => {
  const today = at(2026, 11, 15);
  const lateYesterday = at(2026, 11, 14, 23, 59, 59, 999);
  const yesterday = at(2026, 11, 14);
  const previous = at(2026, 11, 8);
  const older = at(2026, 11, 7, 23, 59, 59, 999);
  const groups = groupVideos([older, previous, yesterday, lateYesterday, today], now);

  assert.deepEqual(groups.map((group) => group.label), ["Today", "Yesterday", "Previous 7 days", "Older"]);
  assert.deepEqual(ids(groups[0]), [today.id]);
  assert.deepEqual(ids(groups[1]), [lateYesterday.id, yesterday.id]);
  assert.deepEqual(ids(groups[2]), [previous.id]);
  assert.deepEqual(ids(groups[3]), [older.id]);
});

test("the seven-day edge is inside Previous 7 days and one day further is Older", () => {
  const edge = at(2026, 11, 8, 0, 0, 0);
  const justPast = at(2026, 11, 7, 0, 0, 0);
  const groups = groupVideos([justPast, edge], now);
  assert.deepEqual(groups.map((group) => group.key), ["previous7", "older"]);
  assert.deepEqual(ids(groups[0]), [edge.id]);
  assert.deepEqual(ids(groups[1]), [justPast.id]);
});

test("a time after midnight today is Today even at the start of the day", () => {
  const start = at(2026, 11, 15, 0, 0, 0);
  const groups = groupVideos([start], new Date(2026, 11, 15, 0, 0, 1));
  assert.deepEqual(groups.map((group) => group.key), ["today"]);
});

test("empty groups are hidden and each group lists newest first", () => {
  const first = at(2026, 11, 13, 9);
  const second = at(2026, 11, 13, 18);
  const third = at(2026, 11, 13, 7);
  const groups = groupVideos([first, third, second], now);
  assert.deepEqual(groups.map((group) => group.key), ["previous7"]);
  assert.deepEqual(ids(groups[0]), [second.id, first.id, third.id]);
  assert.deepEqual(groupVideos([], now), []);
});

test("the input array is not reordered", () => {
  const videos = [at(2026, 11, 7), at(2026, 11, 15)];
  const copy = [...videos];
  groupVideos(videos, now);
  assert.deepEqual(videos, copy);
});

test("across a daylight saving change the day counts stay calendar days", () => {
  const march = new Date(2026, 2, 12, 12);
  const edge = new Date(2026, 2, 5, 0, 0);
  const groups = groupVideos([{ createdAt: edge.toISOString(), id: "edge" }], march);
  assert.deepEqual(groups.map((group) => group.key), ["previous7"]);
});
