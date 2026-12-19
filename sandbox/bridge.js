// The live player's page. It lives on its own origin: it holds no session, no keys, and talks only to the editor that
// embeds it, by postMessage. The editor sends the composition and its edits as data; nothing here evals anything.
// The player, the runtime, the fonts and `airveek-live.mjs` come from the shared library the pack names (never a public CDN);
// the sound effects and the music bed are played with Web Audio from the sounds library (sound.js).
import { PROTOCOL, parseToSandbox, parseWarm, typeOfDoc } from "./protocol.js";
import { SoundBed } from "./sound.js";

const parents = (window.AIRVEEK_SANDBOX && Array.isArray(window.AIRVEEK_SANDBOX.parents) ? window.AIRVEEK_SANDBOX.parents : []).filter((origin) => typeof origin === "string");
const SOUNDS_MS = 15_000;
const BUILD_MS = 3_000;
let parentOrigin = null;
let player = null;
let current = null; // what the page was made from: { page, urls, code, sounds, lib, docs }
let sound = null;
let blobs = [];
let ready = false;
let loading = false; // a load message is being handled (the first one, or a link refresh)
let pending = null; // the latest edit that came while loading: applied once the page is ready
let generation = 0;
let timer = 0;
let lastSent = -1;
let lastPlaying = null;
let muted = false;
const modules = new Map(); // library folder -> airveek-live.mjs

function send(message) {
  if (parentOrigin) window.parent.postMessage({ airveek: PROTOCOL, ...message }, parentOrigin);
}
const fail = (code) => send({ type: "error", code });

function api() {
  try { return player && player.iframeElement ? player.iframeElement.contentWindow.__airveek : null; } catch { return null; }
}

function dispose() {
  generation += 1;
  cancelAnimationFrame(timer);
  if (sound) { sound.dispose(); sound = null; }
  if (player) { try { player.pause(); } catch { /* already gone */ } player.remove(); }
  player = null;
  current = null;
  for (const url of blobs) URL.revokeObjectURL(url);
  blobs = [];
  ready = false;
  loading = false;
  lastSent = -1;
  lastPlaying = null;
}

function report(force) {
  if (!player) return;
  const t = player.currentTime;
  const playing = !player.paused;
  if (force || playing !== lastPlaying || Math.abs(t - lastSent) >= 0.02) {
    lastSent = t;
    lastPlaying = playing;
    send({ type: "time", t, playing });
  }
}
function loop() {
  report(false);
  if (sound && player && !player.paused) sound.tick(player.currentTime);
  timer = requestAnimationFrame(loop);
}

// The library's own code, once per folder: airveek-live.mjs (resolves the page, gives the music's level) and the player element.
async function library(code) {
  if (!modules.has(code)) modules.set(code, import(`${code}airveek-live.mjs`));
  const mod = await modules.get(code);
  if (!customElements.get("hyperframes-player")) {
    await new Promise((done, bad) => {
      const script = document.createElement("script");
      script.src = `${code}hyperframes/hyperframes-player.global.js`;
      script.onload = done;
      script.onerror = () => bad(new Error("player"));
      document.head.append(script);
    });
  }
  return mod;
}

// The page of the pack with every path as a link (the library's resolveLive); `short` is the (edited) data, null for a version without.
function resolve(mod, short) {
  const { page, urls, code, sounds } = current;
  const docUrl = (path, text) => {
    if (current.docs.has(path)) return current.docs.get(path);
    const url = URL.createObjectURL(new Blob([text], { type: typeOfDoc(path) }));
    blobs.push(url);
    current.docs.set(path, url);
    return url;
  };
  return mod.resolveLive({ v: 1, html: page.html, docs: page.docs, files: page.files, short, cues: [], music: null }, { code, sounds, urls, docUrl, cueAudio: false });
}

const bytes = (url) => fetch(url, { credentials: "omit" }).then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error("sound"))));
const withTimeout = (promise, ms) => Promise.race([promise, new Promise((done) => setTimeout(done, ms))]);

async function load(message) {
  dispose();
  loading = true;
  pending = null;
  const mine = generation;
  const bail = (code) => { loading = false; fail(code); };
  let mod;
  try { mod = await library(message.code); } catch { if (mine === generation) bail("library"); return; }
  if (mine !== generation) return;
  current = { page: message.page, urls: message.urls, code: message.code, sounds: message.sounds, docs: new Map() };
  let resolved;
  try { resolved = resolve(mod, message.short); } catch { bail("resolve"); return; }
  // A file the page needs has no link: the editor plays the preview video instead.
  if (resolved.missing.length > 0) { bail("missing"); return; }
  const element = document.createElement("hyperframes-player");
  element.setAttribute("runtime-src", `${message.code}hyperframes/hyperframe.runtime.iife.js`);
  element.setAttribute("srcdoc", resolved.html);
  player = element;
  const mineEl = element;
  sound = new SoundBed(window.AudioContext || window.webkitAudioContext, bytes, mod.musicGainAt);
  const decoded = withTimeout(sound.load(message.sounds, message.cues, message.music, message.duration), SOUNDS_MS);
  mineEl.addEventListener("ready", async () => {
    if (player !== mineEl) return;
    ready = true;
    loading = false;
    // The page's first build used the pack's own data; the (edited) data is built once more, synchronously (contract section 7).
    if (resolved.short) await rebuildWhenReady(resolved.short);
    if (player !== mineEl) return;
    mineEl.seek(message.at);
    send({ type: "ready", duration: mineEl.duration, sounds: false });
    report(true);
    timer = requestAnimationFrame(loop);
    if (pending) { const later = pending; pending = null; await edit(later); if (player !== mineEl) return; }
    await decoded;
    if (player !== mineEl) return;
    send({ type: "sounds" });
    if (message.playing) void play();
  });
  mineEl.addEventListener("ended", () => { if (sound) sound.stop(); send({ type: "ended" }); report(true); });
  mineEl.addEventListener("playbackerror", () => send({ type: "blocked" }));
  mineEl.addEventListener("error", () => fail("player"));
  document.body.append(mineEl);
}

async function rebuildWhenReady(short) {
  const started = performance.now();
  let runtime = api();
  while ((!runtime || runtime.ready !== true) && performance.now() - started < BUILD_MS) {
    await new Promise((done) => setTimeout(done, 25));
    runtime = api();
  }
  if (runtime && runtime.ready === true && typeof runtime.rebuild === "function") { try { runtime.rebuild(short); } catch { fail("rebuild"); } }
}

async function play() {
  if (!player || !ready) return;
  // Web Audio needs the browser's leave to make sound, like a video does.
  if (sound && !(await sound.resume())) { send({ type: "blocked" }); report(true); return; }
  try { await player.play(); } catch { send({ type: "blocked" }); report(true); return; }
  if (sound) sound.start(player.currentTime);
  report(true);
}

function pause() {
  if (!player) return;
  player.pause();
  if (sound) sound.stop();
  report(true);
}

function seek(t) {
  if (!player || !ready) return;
  player.seek(t);
  if (sound && !player.paused) sound.start(t);
  report(true);
}

async function edit(message) {
  // While the page loads (a link refresh), the latest edit waits and is applied on ready.
  if (loading && !ready) { pending = message; return; }
  const runtime = api();
  if (!player || !ready || !current || !modules.has(current.code)) { fail("edit"); return; }
  const t0 = performance.now();
  if (message.short) {
    if (!runtime || typeof runtime.rebuild !== "function") { fail("edit"); return; }
    let resolved;
    try { resolved = resolve(await modules.get(current.code), message.short); } catch { fail("resolve"); return; }
    try { runtime.rebuild(resolved.short); } catch { fail("rebuild"); return; }
  }
  if (sound) {
    const playing = !player.paused;
    // A rebuild keeps the player's time and play state itself; the sound plays on from where the film is.
    void sound.update(message.cues, message.music).then(() => { if (sound && player && !player.paused && playing) sound.start(player.currentTime); });
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    send({ type: "edited", ms: Math.round((performance.now() - t0) * 10) / 10 });
    report(true);
  }));
}

window.addEventListener("message", (event) => {
  // Only the editor that embeds this page, from one of the origins set at deploy time.
  if (event.source !== window.parent || !parents.includes(event.origin)) return;
  const message = parseToSandbox(event.data);
  if (!message) return;
  parentOrigin = event.origin;
  switch (message.type) {
    case "load": void load(message); break;
    case "edit": void edit(message); break;
    case "play": void play(); break;
    case "pause": pause(); break;
    case "seek": seek(message.t); break;
    case "mute": muted = message.muted; if (player) player.muted = muted; if (sound) sound.mute(muted); break;
    case "dispose": dispose(); break;
  }
});

// The editor loads this page hidden, once, while the browser is idle (?warm&lib=<media base>): the current library's player, runtime,
// scripts, styles, fonts and airveek-live.mjs are then in the cache under this page's own key, so the first real film starts fast.
// Nothing else happens in a warm page.
async function warm(base) {
  try {
    const current = await (await fetch(`${base}/public/live-lib/current.json`, { credentials: "omit" })).json();
    if (!current || typeof current.code !== "string" || !/^c-[0-9a-f]{6,32}$/.test(current.code)) return;
    const folder = `${base}/public/live-lib/${current.code}/`;
    const manifest = await (await fetch(`${folder}manifest.json`, { credentials: "omit" })).json();
    const wanted = (Array.isArray(manifest.files) ? manifest.files : []).map((file) => file && file.path).filter((path) => typeof path === "string"
      && /^(hyperframes\/[\w.-]+|airveek-live\.mjs|assets\/(gsap\.min\.js|runtime\.js|base\.css|easing\.js|part-layer\.js)|assets\/fonts\/[\w.-]+\.woff2)$/.test(path));
    for (const path of wanted) await fetch(folder + path, { credentials: "omit" }).then((response) => response.arrayBuffer()).catch(() => undefined);
  } catch { /* a warm page that fails costs nothing */ }
}
const warmBase = parseWarm(location.search);
if (warmBase) void warm(warmBase);

// Say hello to each editor origin that may embed this page; a message to any other origin is dropped by the browser.
for (const origin of parents) window.parent.postMessage({ airveek: PROTOCOL, type: "hello" }, origin);
