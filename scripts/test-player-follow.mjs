import assert from "node:assert/strict";
import { test } from "node:test";
import { followVideo, videoDriver } from "../app/_lib/player-driver.ts";

// A stand-in for <video>: events, a clock and requestVideoFrameCallback, enough for followVideo.
function fakeVideo({ paused = true } = {}) {
  const listeners = new Map();
  const frames = new Map();
  let next = 1;
  return {
    currentTime: 0, paused, ended: false, duration: 20,
    addEventListener(type, fn) { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    requestVideoFrameCallback(fn) { const id = next++; frames.set(id, fn); return id; },
    cancelVideoFrameCallback(id) { frames.delete(id); },
    emit(type) { for (const fn of [...(listeners.get(type) ?? [])]) fn(); },
    paint() { const due = [...frames.values()]; frames.clear(); for (const fn of due) fn(); },
    count() { return [...listeners.values()].reduce((sum, set) => sum + set.size, 0) + frames.size; },
  };
}
function recorder() {
  const log = { time: [], playing: [] };
  return { log, report: { onTime: (t) => log.time.push(t), onPlaying: (p) => log.playing.push(p) } };
}

test("the clock and the Play button follow the video's frames and events", () => {
  const video = fakeVideo();
  const { log, report } = recorder();
  let played = 0;
  const stop = followVideo(video, report, () => { played += 1; });
  assert.deepEqual(log.playing, [false]);
  video.paused = false; video.emit("play");
  assert.equal(log.playing.at(-1), true);
  assert.equal(played, 1);
  video.currentTime = 3.15; video.paint();
  assert.equal(log.time.at(-1), 3.15);
  video.currentTime = 5; video.paint();
  assert.equal(log.time.at(-1), 5);
  video.paused = true; video.ended = true; video.emit("ended");
  assert.equal(log.playing.at(-1), false);
  stop();
  assert.equal(video.count(), 0);
});

test("a video that replaces another is followed, and the old one no longer moves the clock", () => {
  const { log, report } = recorder();
  const first = fakeVideo();
  const stopFirst = followVideo(first, report);
  stopFirst();
  // The live player failed while playing: the new preview video starts paused and says so at once.
  const second = fakeVideo({ paused: true });
  const stopSecond = followVideo(second, report);
  assert.equal(log.playing.at(-1), false);
  first.currentTime = 9; first.paint(); first.emit("timeupdate"); first.emit("play");
  assert.equal(log.time.includes(9), false);
  assert.equal(log.playing.at(-1), false);
  second.paused = false; second.emit("play");
  second.currentTime = 3.15; second.paint();
  assert.equal(log.playing.at(-1), true);
  assert.equal(log.time.at(-1), 3.15);
  stopSecond();
  assert.equal(second.count(), 0);
});

test("an element that is already playing when followed says so", () => {
  const { log, report } = recorder();
  const stop = followVideo(fakeVideo({ paused: false }), report);
  assert.deepEqual(log.playing, [true]);
  stop();
});

test("the video driver seeks, plays and reads the element it was made for", async () => {
  const video = fakeVideo();
  video.play = async () => { video.paused = false; };
  video.pause = () => { video.paused = true; };
  const driver = videoDriver(video);
  driver.seek(12.74);
  assert.equal(driver.time(), 12.74);
  await driver.play();
  assert.equal(driver.paused(), false);
  driver.pause();
  assert.equal(driver.paused(), true);
  assert.equal(driver.duration(), 20);
});
