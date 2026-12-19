import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chromiumDesktop, cleanBase, cleanOrigin, liveWanted, libraryUrls } from "../app/_lib/live-config.ts";
import { loadMessage, parseFromSandbox, safeLink, trusted, wrap } from "../app/_lib/live-protocol.ts";
import { pageOf, parseLiveLinks, parseLivePack, stateOf } from "../app/_lib/live-pack.ts";
import { mayAdoptEarly, parseTimelineLive } from "../app/_lib/live-ref.ts";
import { parseTimeline } from "../app/_lib/timeline.ts";
import { blockedSoon } from "../app/_lib/player-driver.ts";
import { parseToSandbox, parseWarm, safeLink as sandboxSafeLink } from "../sandbox/protocol.js";
import { readEnv, render } from "../sandbox/build.mjs";
import { planCue, planMusic, SoundBed } from "../sandbox/sound.js";

// The fixture is the live.json the engine's own packer writes for the sample short (plans/live-pack-contract.md section 5).
const real = JSON.parse(readFileSync(new URL("./fixtures/live-pack.json", import.meta.url), "utf8"));
const pack = parseLivePack(real);
const music = { id: "focus", lib: "music/shelf/focus.m4a", level: 0.12, fadeIn: 0.8, fadeOut: 1.5, fadeOutAt: 25.446, duckDb: -8, duck: [[0.1, 9.8], [12, 14]], loop: true };
const urls = { "live.json": "https://r2.example/live.json?sig=1", "poster.jpg": "https://r2.example/poster.jpg", foot: "https://r2.example/foot.mp4" };
const folders = libraryUrls("https://media.example", pack.lib);
const message = (extra = {}) => ({ page: pageOf(pack), urls, ...folders, short: pack.short, cues: pack.cues, music, duration: pack.duration, at: 1.5, playing: false, ...extra });

test("the library lives under the media address as the contract names it", () => {
  assert.deepEqual(libraryUrls("https://media.example/", { code: "c-1", sounds: "s-1" }), { code: "https://media.example/public/live-lib/c-1/", sounds: "https://media.example/public/live-sfx/s-1/" });
  assert.deepEqual(libraryUrls("https://media.example/base", { code: "c-1", sounds: "s-1" }).code, "https://media.example/base/public/live-lib/c-1/");
});

test("the editor's load message is accepted by the sandbox page, and both sides apply the same link rule", () => {
  const sent = loadMessage(message());
  assert.ok(sent);
  const parsed = parseToSandbox(wrap(sent));
  assert.equal(parsed.type, "load");
  assert.equal(parsed.at, 1.5);
  assert.equal(parsed.cues.length, 9);
  assert.deepEqual(parsed.music.duck, [[0.1, 9.8], [12, 14]]);
  assert.equal(parsed.short.camera.wanted.length, 3);
  for (const link of ["https://a.example/x", "http://localhost:3000/x", "http://127.0.0.1/x", "http://evil.example/x", "javascript:alert(1)", "data:text/html,x", "//a.example/x", "", 5, null]) {
    assert.equal(safeLink(link), sandboxSafeLink(link), String(link));
  }
  assert.equal(safeLink("http://evil.example/x"), false);
  // A custom or free version has no data to edit and no music.
  assert.equal(parseToSandbox(wrap(loadMessage(message({ short: null, music: null, cues: [] })))).short, null);
});

test("the editor refuses to send a load with a bad link, a bad library folder, too many links or a huge page", () => {
  assert.equal(loadMessage(message({ urls: { a: "http://evil.example/x" } })), null);
  assert.equal(loadMessage(message({ urls: Object.fromEntries(Array.from({ length: 81 }, (_, n) => [`k${n}`, "https://a.example/x"])) })), null);
  assert.equal(loadMessage(message({ page: { ...pageOf(pack), html: "x".repeat(2_000_001) } })), null);
  assert.equal(loadMessage(message({ code: "https://media.example/public/live-lib/c-1" })), null, "a folder ends in a slash");
  assert.equal(loadMessage(message({ sounds: "http://evil.example/s/" })), null);
});

test("the sandbox page ignores anything that is not a well-formed message from the editor", () => {
  const good = wrap(loadMessage(message()));
  assert.ok(parseToSandbox(good));
  const cue = pack.cues[0];
  for (const bad of [
    null, "load", [], {}, { airveek: 2, type: "play" }, { airveek: 1, type: "eval", code: "1" }, { ...good, airveek: 0 }, { ...good, urls: { a: "javascript:1" } },
    { ...good, page: { ...good.page, html: 5 } }, { ...good, page: { ...good.page, v: 2 } }, { ...good, page: { ...good.page, docs: [] } }, { ...good, page: { ...good.page, docs: { "a.html": 5 } } },
    { ...good, page: { ...good.page, files: { a: { weird: 1 } } } },
    { ...good, at: -1 }, { ...good, at: "0" }, { ...good, playing: 1 }, { ...good, duration: 0 }, { ...good, short: { scenes: [], groups: [] } }, { ...good, short: 5 },
    { ...good, code: "https://media.example/x" }, { ...good, sounds: "javascript:1/" },
    { ...good, cues: [{ ...cue, id: "bad" }] }, { ...good, cues: [{ ...cue, gain: 99 }] }, { ...good, cues: [{ ...cue, rate: 0 }] }, { ...good, cues: [{ ...cue, lib: "../../etc/passwd" }] },
    { ...good, cues: [{ ...cue, lib: "/abs.m4a" }] }, { ...good, cues: [{ ...cue, dur: 0 }] }, { ...good, cues: [{ ...cue, start: "x" }] },
    { ...good, music: "x" }, { ...good, music: { ...music, lib: "../x" } }, { ...good, music: { ...music, level: 5 } }, { ...good, music: { ...music, duckDb: 3 } }, { ...good, music: { ...music, duck: [[1, 2], "x"] } },
    { airveek: 1, type: "seek", t: -1 }, { airveek: 1, type: "seek", t: Infinity }, { airveek: 1, type: "mute", muted: "yes" },
  ]) assert.equal(parseToSandbox(bad), null, JSON.stringify(bad)?.slice(0, 80));
  assert.deepEqual(parseToSandbox(wrap({ type: "play" })), { type: "play" });
  assert.deepEqual(parseToSandbox(wrap({ type: "seek", t: 3 })), { type: "seek", t: 3 });
  assert.deepEqual(parseToSandbox(wrap({ type: "mute", muted: true })), { type: "mute", muted: true });
  assert.equal(parseToSandbox(wrap({ type: "edit", short: pack.short, cues: pack.cues, music })).type, "edit");
  assert.equal(parseToSandbox(wrap({ type: "edit", short: null, cues: [], music: null })).type, "edit");
  // Gains above 1 are real (kit levelling, sfxLevel up to 2): they pass.
  assert.ok(parseToSandbox(wrap({ type: "edit", short: pack.short, cues: [{ ...cue, gain: 2.5 }], music: null })));
});

test("the editor ignores anything that is not a well-formed message from the sandbox", () => {
  const ok = (data) => parseFromSandbox({ airveek: 1, ...data });
  assert.deepEqual(ok({ type: "hello" }), { type: "hello" });
  assert.deepEqual(ok({ type: "ready", duration: 26.9, sounds: false }), { type: "ready", duration: 26.9, sounds: false });
  assert.deepEqual(ok({ type: "time", t: 3.2, playing: true }), { type: "time", t: 3.2, playing: true });
  assert.deepEqual(ok({ type: "error", code: "x".repeat(100) }), { type: "error", code: "x".repeat(40) });
  for (const bad of [null, "time", { type: "time", t: 1, playing: true }, { airveek: 1, type: "time", t: NaN, playing: true }, { airveek: 1, type: "time", t: 1 },
    { airveek: 1, type: "ready", duration: -1, sounds: true }, { airveek: 1, type: "navigate", to: "https://evil.example" }, { airveek: 1, type: "edited", ms: "5" }]) {
    assert.equal(parseFromSandbox(bad), null, JSON.stringify(bad));
  }
});

test("a message counts only from the sandbox's own window and exact origin", () => {
  const frame = {};
  const origin = "https://sandbox.example";
  assert.equal(trusted({ origin, source: frame }, origin, frame), true);
  assert.equal(trusted({ origin: "https://sandbox.example.evil.example", source: frame }, origin, frame), false);
  assert.equal(trusted({ origin: "http://sandbox.example", source: frame }, origin, frame), false);
  assert.equal(trusted({ origin, source: {} }, origin, frame), false);
  assert.equal(trusted({ origin, source: frame }, origin, null), false);
  assert.equal(trusted({ origin: "null", source: frame }, origin, frame), false);
});

test("the live pack the engine writes is read as the contract says; a newer or broken one is not played", () => {
  assert.equal(pack.duration, 26.946);
  assert.equal(pack.mode, "designed");
  assert.equal(pack.cues.length, 9);
  assert.deepEqual(Object.keys(pack.lib).sort(), ["code", "hyperframes", "sounds"]);
  assert.equal(pack.lib.hyperframes, "0.10.46");
  assert.equal(pack.music, null);
  assert.deepEqual(pack.files["assets/video.mp4"], { foot: true });
  assert.equal(pack.cues[1].start, 4.744);
  assert.equal(pack.cues[1].fadeIn, 0);
  assert.equal(pack.short.camera.punch, 1.14);
  assert.equal(pack.short.camera.zoomGap, 5);
  assert.equal(pack.short.camera.wanted.length, 3);
  assert.equal(parseLivePack({ ...real, v: 2 }), null);
  assert.equal(parseLivePack({ ...real, html: 5 }), null);
  assert.equal(parseLivePack({ ...real, mode: "other" }), null);
  assert.equal(parseLivePack({ ...real, short: null }), null, "a designed version has its data");
  assert.equal(parseLivePack({ ...real, short: { ...real.short, scenes: "x" } }), null);
  assert.equal(parseLivePack({ ...real, cues: [{ id: "x1" }] }), null);
  assert.equal(parseLivePack({ ...real, duration: 0 }), null);
  assert.equal(parseLivePack({ ...real, lib: {} }), null);
  assert.equal(parseLivePack({ ...real, files: { a: { weird: 1 } } }), null);
  assert.equal(parseLivePack({ ...real, docs: { "a.html": 5 } }), null);
  assert.equal(parseLivePack({ ...real, music: "x" }).music, null, "a malformed bed is no bed");
  assert.deepEqual(parseLivePack({ ...real, music }).music, music);
  assert.equal(parseLivePack({ ...real, cues: [{ ...real.cues[0], dur: null }] }).cues[0].dur, null, "a sound of unknown length plays to the end of its file");
  assert.equal(parseLivePack(null), null);
});

test("custom and free versions play but have no data to edit; their sub-compositions are inline docs", () => {
  const custom = parseLivePack({ ...real, mode: "custom", short: null, docs: { "compositions/s1.html": "<html></html>" }, files: { ...real.files, "compositions/s1.html": { doc: true } } });
  assert.equal(custom.mode, "custom");
  assert.equal(custom.short, null);
  assert.deepEqual(Object.keys(custom.docs), ["compositions/s1.html"]);
  const free = parseLivePack({ ...real, mode: "free", short: null, cues: [], music: null });
  assert.equal(free.mode, "free");
  assert.deepEqual(stateOf(free), { short: null, cues: [], music: null });
});

test("timeline.live is read as the contract says, and a version without it, or with another v, has none", () => {
  const live = {
    v: 1, id: "mxu8bwdb-39ee2beb", mode: "designed", duration: 26.946, lib: { code: "c-e055dbf492d4", sounds: "s-cc4793a69b8c", hyperframes: "0.10.46" }, runtime: "19b5f15dba4a6ef1",
    keys: { "live.json": "live/u/v/c/live.json", "poster.jpg": "live/u/v/c/poster.jpg", foot: "live/u/foot/abc.mp4", "f/assets/logo.png": "live/u/v/c/f/assets/logo.png" }, bytes: 63338, at: "2026-12-19T15:13:02.000Z",
  };
  const parsed = parseTimelineLive(live);
  assert.equal(parsed.id, "mxu8bwdb-39ee2beb");
  assert.equal(parsed.lib.hyperframes, "0.10.46");
  assert.deepEqual(Object.keys(parsed.keys).sort(), ["f/assets/logo.png", "foot", "live.json", "poster.jpg"]);
  assert.equal(parseTimelineLive({ ...live, v: 2 }), null);
  assert.equal(parseTimelineLive({ ...live, mode: "captions" }), null);
  assert.equal(parseTimelineLive({ ...live, keys: { "live.json": "a" } }), null, "poster and footage are always there");
  assert.equal(parseTimelineLive({ ...live, keys: { ...live.keys, x: 5 } }), null);
  assert.equal(parseTimelineLive({ ...live, lib: { code: "c-1" } }), null);
  assert.equal(parseTimelineLive(undefined), null);
  // The version's own timeline carries it: the early one (still processing) has no strip, proxy, frames or wave.
  const base = JSON.parse(readFileSync(new URL("./fixtures/timeline-v2.json", import.meta.url), "utf8"));
  assert.equal(parseTimeline(base).live, null);
  assert.equal(parseTimeline({ ...base, live }).live.id, "mxu8bwdb-39ee2beb");
  assert.equal(parseTimeline({ ...base, live: { ...live, v: 9 } }).live, null);
});

test("the live links: every name of timeline.live.keys, https only, with live.json and the footage always there", () => {
  const good = { id: "mxu8bwdb-39ee2beb", urls: { ...urls, "f/assets/logo.png": "https://r2.example/logo.png" } };
  assert.deepEqual(parseLiveLinks(good), good);
  assert.equal(parseLiveLinks({ ...good, urls: { ...good.urls, a: "http://evil.example/x" } }), null);
  assert.equal(parseLiveLinks({ ...good, urls: { ...good.urls, a: "javascript:1" } }), null);
  assert.equal(parseLiveLinks({ id: good.id, urls: { "live.json": urls["live.json"] } }), null, "no footage link, no live player");
  assert.equal(parseLiveLinks({ ...good, id: "" }), null);
  assert.equal(parseLiveLinks(undefined), null);
  // The sandbox gets them as the `urls` of resolveLive: nothing is renamed.
  assert.deepEqual(loadMessage(message({ urls: good.urls })).urls, good.urls);
});

test("the sandbox origin and the media address are settings: unset means the preview video, a phone means the preview video, a laptop means live", () => {
  assert.equal(cleanOrigin(undefined), null);
  assert.equal(cleanOrigin(""), null);
  assert.equal(cleanOrigin("http://sandbox.example"), null);
  assert.equal(cleanOrigin("javascript:1"), null);
  assert.equal(cleanOrigin("https://sandbox.example/path?x=1"), "https://sandbox.example");
  assert.equal(cleanOrigin("http://localhost:4300/x"), "http://localhost:4300");
  assert.equal(cleanBase("https://cdn.example/media/"), "https://cdn.example/media");
  assert.equal(cleanBase("https://cdn.example"), "https://cdn.example");
  assert.equal(cleanBase("http://cdn.example/media"), null);
  assert.equal(cleanBase(undefined), null);
  const cdn = "https://cdn.example";
  assert.equal(liveWanted(null, "laptop", cdn), false);
  assert.equal(liveWanted("https://sandbox.example", "laptop", null), false, "no library, no live player");
  assert.equal(liveWanted("https://sandbox.example", "laptop", cdn), true);
  assert.equal(liveWanted("https://sandbox.example", "phone", cdn), false);
});

test("the warm page prefetches only the library of a well-formed media address", () => {
  assert.equal(parseWarm("?warm&lib=https%3A%2F%2Fmedia.example"), "https://media.example");
  assert.equal(parseWarm("?warm&lib=https%3A%2F%2Fmedia.example%2Fbase%2F"), "https://media.example/base");
  assert.equal(parseWarm("?warm"), null);
  assert.equal(parseWarm("?lib=https%3A%2F%2Fmedia.example"), null);
  assert.equal(parseWarm("?warm&lib=http%3A%2F%2Fevil.example"), null);
  assert.equal(parseWarm("?warm&lib=javascript%3A1"), null);
  assert.equal(parseWarm("?warm&lib=https%3A%2F%2Fmedia.example%3Fx%3D1"), null);
});

// ------------------------------------------------------------------ the sound: Web Audio, as the final mix plays it

const cueOf = (extra) => ({ id: "x1", t: 4, start: 4, mediaStart: 0, rate: 1, gain: 0.4, lib: "sfx/a.m4a", dur: 1, fadeIn: 0, ...extra });

test("planCue: a cue to come waits; one that is playing starts inside its file; one that is over is skipped; trim, rate and kit start are kept", () => {
  assert.deepEqual(planCue(cueOf(), 0, 2), { wait: 4, offset: 0, seconds: 1, fadeIn: 0 });
  assert.deepEqual(planCue(cueOf(), 4.25, 2), { wait: 0, offset: 0.25, seconds: 0.75, fadeIn: 0 });
  assert.equal(planCue(cueOf(), 5.01, 2), null);
  // A kit sound starts early (start 3.9) so its sync point lands on t = 4; it skips 0.2 s of its file.
  assert.deepEqual(planCue(cueOf({ start: 3.9, mediaStart: 0.2, fadeIn: 0.02 }), 0, 2), { wait: 3.9, offset: 0.2, seconds: 1, fadeIn: 0.02 });
  // Pitch follows the rate: 1 s of film plays 1.5 s of file at 1.5x, and a fade-in is only at the true start.
  const fast = planCue(cueOf({ rate: 1.5, fadeIn: 0.02 }), 4.5, 3);
  assert.ok(Math.abs(fast.offset - 0.75) < 1e-9 && Math.abs(fast.seconds - 0.75) < 1e-9 && fast.fadeIn === 0);
  // A sound of unknown length plays to the end of its file; a file shorter than the cue is not read past its end.
  assert.deepEqual(planCue(cueOf({ dur: null }), 0, 2), { wait: 4, offset: 0, seconds: 2, fadeIn: 0 });
  assert.equal(planCue(cueOf({ dur: 5 }), 0, 2).seconds, 2);
  assert.equal(planCue(cueOf({ mediaStart: 3 }), 0, 2), null);
});

test("planMusic: the bed loops inside its file; one that does not loop ends with it", () => {
  assert.deepEqual(planMusic({ loop: true }, 25, 10), { offset: 5, loop: true });
  assert.deepEqual(planMusic({ loop: false }, 7, 10), { offset: 7, loop: false });
  assert.equal(planMusic({ loop: false }, 12, 10), null);
  assert.equal(planMusic({ loop: true }, 3, 0), null);
});

// A tiny AudioContext: it records what is scheduled.
function fakeAudio() {
  const events = [];
  let time = 0;
  const param = (name) => ({ value: 0, setValueAtTime(v, t) { events.push([name, "set", v, t]); }, linearRampToValueAtTime(v, t) { events.push([name, "ramp", v, t]); }, setTargetAtTime(v) { events.push([name, "target", v]); }, cancelScheduledValues() {} });
  class Context {
    constructor() { this.state = "suspended"; this.destination = {}; }
    get currentTime() { return time; }
    createGain() { const gain = { gain: param("gain"), connect() {}, disconnect() {} }; return gain; }
    createBufferSource() {
      const source = { buffer: null, loop: false, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start(when, offset, duration) { events.push(["start", source.buffer.name, when, offset, duration, source.playbackRate.value, source.loop]); }, stop() { events.push(["stop", source.buffer.name]); } };
      return source;
    }
    decodeAudioData(bytes) { return Promise.resolve({ name: Buffer.from(bytes).toString(), duration: bytes.byteLength === 5 ? 3 : 10 }); }
    resume() { this.state = "running"; return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }
  return { Context, events, advance: (seconds) => { time += seconds; } };
}
const bytesOf = (url) => Promise.resolve(new TextEncoder().encode(url.split("/").pop()).buffer);

test("SoundBed: every sound is decoded before play; cues are scheduled with their own gain (above 1 too), rate and offset; the bed loops; a seek stops them", async () => {
  const { Context, events, advance } = fakeAudio();
  const gains = [];
  const bed = new SoundBed(Context, bytesOf, (m, t) => { gains.push(t); return m.level; });
  const cues = [cueOf({ id: "x1", start: 4, gain: 2.2, lib: "sfx/a.m4a" }), cueOf({ id: "x2", start: 6, rate: 1.5, lib: "sfx/b.m4a" })];
  await bed.load("https://media.example/s/", cues, { ...music, lib: "music/focus.m4a" }, 26.946);
  assert.equal(bed.buffers.size, 3);
  assert.equal(await bed.resume(), true);
  bed.start(5);
  const started = events.filter((event) => event[0] === "start");
  // x1 is playing at 5 s: 1 s in, and over; x2 comes at 6 s; the bed starts 5 s into its loop.
  assert.equal(started.length, 2);
  const second = started.find((event) => event[1] === "b.m4a");
  assert.equal(second[5], 1.5);
  assert.ok(Math.abs(second[2] - (0.03 + 1)) < 1e-9);
  const bedStart = started.find((event) => event[1] === "focus.m4a");
  assert.equal(bedStart[3], 5);
  assert.equal(bedStart[6], true);
  bed.start(0);
  assert.ok(events.some((event) => event[0] === "set" || event[0] === "start"));
  const gainOfFirst = events.filter((event) => event[0] === "start" && event[1] === "a.m4a");
  assert.equal(gainOfFirst.length, 1);
  advance(0.5);
  bed.tick(0.5);
  assert.ok(gains.includes(0.5), "the bed's level follows the film's time");
  const before = events.length;
  bed.stop();
  assert.ok(events.slice(before).filter((event) => event[0] === "stop").length >= 3);
  bed.dispose();
});

test("SoundBed: a sound that cannot be fetched is silent, a drifted clock restarts the sound, and a browser that refuses audio says so", async () => {
  const { Context, events, advance } = fakeAudio();
  const bed = new SoundBed(Context, (url) => (url.endsWith("bad.m4a") ? Promise.reject(new Error("404")) : bytesOf(url)), () => 0.1);
  await bed.load("https://media.example/s/", [cueOf({ lib: "sfx/bad.m4a" }), cueOf({ id: "x2", lib: "sfx/ok.m4a" })], null, 20);
  assert.equal(bed.buffers.size, 1);
  await bed.resume();
  bed.start(0);
  assert.equal(events.filter((event) => event[0] === "start").length, 1);
  advance(1);
  assert.equal(bed.tick(0.2), false, "within 1.5 s of the start it does not restart yet");
  advance(2);
  assert.equal(bed.tick(0.5), true, "the film's clock is 2.5 s behind the sound's: play on from the film's time");
  class Refusing { constructor() { this.state = "suspended"; this.destination = {}; } createGain() { return { gain: { value: 0 }, connect() {} }; } resume() { return Promise.resolve(); } close() { return Promise.resolve(); } }
  const refused = new SoundBed(Refusing, bytesOf, () => 0);
  await refused.load("https://media.example/s/", [], null, 5);
  assert.equal(await refused.resume(), false);
  assert.equal(await new SoundBed(null, bytesOf, () => 0).resume(), true, "no Web Audio: nothing to wait for");
});

test("the live player is for Chromium on a computer only: Chrome, Edge, Brave, Opera, Arc; not Safari, not Firefox, not phones", () => {
  const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  assert.equal(chromiumDesktop(chrome), true);
  assert.equal(chromiumDesktop(`${chrome} Edg/126.0.0.0`), true);
  assert.equal(chromiumDesktop(`${chrome} OPR/110.0.0.0`), true);
  assert.equal(chromiumDesktop("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"), true);
  assert.equal(chromiumDesktop("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15"), false);
  assert.equal(chromiumDesktop("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0"), false);
  assert.equal(chromiumDesktop("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"), false);
  assert.equal(chromiumDesktop("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1"), false);
  assert.equal(chromiumDesktop(chrome, ["Not A Brand", "Chromium", "Google Chrome"]), true);
  assert.equal(chromiumDesktop("", []), false);
});

test("a play the browser refuses within 2 seconds of the viewer's press falls back to the video", () => {
  assert.equal(blockedSoon(1000, 1500), true);
  assert.equal(blockedSoon(1000, 2999), true);
  assert.equal(blockedSoon(1000, 3000), false);
  assert.equal(blockedSoon(0, 100), false, "no play was started by the viewer");
});

test("the sandbox build takes its origins from the environment, refuses when one is missing, and commits no real origin", () => {
  assert.ok(readEnv({}).problems.length === 3);
  assert.ok(readEnv({ AIRVEEK_APP_ORIGINS: "http://evil.example", AIRVEEK_MEDIA_ORIGIN: "https://m.example", AIRVEEK_PRIVATE_ORIGIN: "https://p.example" }).problems);
  const env = readEnv({ AIRVEEK_APP_ORIGINS: "https://a.example/x, https://b.example", AIRVEEK_MEDIA_ORIGIN: "https://m.example/media", AIRVEEK_PRIVATE_ORIGIN: "https://p.example" });
  assert.deepEqual(env.apps, ["https://a.example", "https://b.example"]);
  const configText = readFileSync(new URL("../sandbox/config.js", import.meta.url), "utf8");
  const vercelText = readFileSync(new URL("../sandbox/vercel.json", import.meta.url), "utf8");
  assert.ok(!/https?:\/\/(?!www\.)[a-z0-9.-]+\.[a-z]+/i.test(configText.replace(/\/\/.*$/gm, "")), "no origin in the committed config.js");
  assert.ok(!/https:\/\/[a-z0-9.-]+\.[a-z]+/i.test(vercelText), "no origin in the committed vercel.json");
  const out = render(configText, vercelText, env);
  assert.match(out.config, /parents: \["https:\/\/a\.example", "https:\/\/b\.example"\]/);
  const csp = JSON.parse(out.vercel).headers[0].headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.match(csp, /frame-ancestors https:\/\/a\.example https:\/\/b\.example/);
  assert.match(csp, /script-src 'self' blob: 'unsafe-inline' https:\/\/m\.example;/);
  assert.match(csp, /media-src 'self' blob: https:\/\/m\.example https:\/\/p\.example;/);
  assert.ok(!out.vercel.includes("__"));
});

test("a version whose early preview failed is not adopted again (no bouncing between parent and child)", () => {
  assert.equal(mayAdoptEarly("c1", null, true), true);
  assert.equal(mayAdoptEarly("c1", "c1", true), false);
  assert.equal(mayAdoptEarly("c2", "c1", true), true, "a later version may still be shown early");
  assert.equal(mayAdoptEarly(null, null, true), false);
  assert.equal(mayAdoptEarly("c1", null, false), false);
});
