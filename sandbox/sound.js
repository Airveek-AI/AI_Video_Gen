// The live player's sound: the sound effects and the music bed, played with Web Audio from the shared sounds library, exactly as the
// final mix plays them (plans/live-pack-contract.md section 5): a cue's gain can be above 1 and its pitch follows its rate, which a
// media element cannot do (it caps the volume at 1, and iOS ignores it). The film itself (picture and the voice) is the player's.
// Pure scheduling lives in `planCue` and `planMusic`; `SoundBed` wraps an AudioContext (injected, so tests can fake it).

// Where a cue plays when the film is played from film time `from`: seconds to wait, where in its file to start, and how many seconds
// of the file to play. Null when it is already over. `buffer` is the file's length in seconds.
export function planCue(cue, from, buffer) {
  const rate = cue.rate > 0 ? cue.rate : 1;
  const onFilm = cue.dur ?? Math.max(0, (buffer - cue.mediaStart) / rate);
  if (cue.start + onFilm <= from + 0.005) return null;
  const skipped = Math.max(0, from - cue.start);
  const wait = Math.max(0, cue.start - from);
  const offset = cue.mediaStart + skipped * rate;
  const seconds = Math.min((onFilm - skipped) * rate, buffer - offset);
  if (!(seconds > 0.001) || offset >= buffer) return null;
  return { wait, offset, seconds, fadeIn: skipped === 0 ? cue.fadeIn : 0 };
}

// Where the music bed plays from film time `from`: its position in the file (the bed loops), or null when it does not loop and is over.
export function planMusic(music, from, buffer) {
  if (!(buffer > 0)) return null;
  if (music.loop) return { offset: from % buffer, loop: true };
  return from < buffer ? { offset: from, loop: false } : null;
}

const RESYNC_DRIFT = 0.15;
const RESYNC_EVERY = 1.5;

export class SoundBed {
  // `Context` is AudioContext (or a test double); `fetchBytes(url)` gives an ArrayBuffer.
  constructor(Context, fetchBytes, gainAt) {
    this.Context = Context;
    this.fetchBytes = fetchBytes;
    this.gainAt = gainAt;
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.buffers = new Map();
    this.pending = new Map();
    this.sounds = "";
    this.cues = [];
    this.music = null;
    this.duration = 0;
    this.sources = new Set();
    this.musicSource = null;
    this.anchor = null;
    this.lastSync = 0;
    this.muted = false;
    this.alive = true;
  }

  context() {
    if (this.ctx || !this.Context) return this.ctx;
    try {
      this.ctx = new this.Context();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0;
      this.musicGain.connect(this.master);
    } catch { this.ctx = null; }
    return this.ctx;
  }

  // Fetches and decodes every sound the state names. Resolves when all are decoded or have failed (a failed one is just silent).
  async load(sounds, cues, music, duration) {
    this.sounds = sounds;
    this.duration = duration;
    this.cues = cues;
    this.music = music;
    return this.fill();
  }

  fill() {
    const ctx = this.context();
    if (!ctx) return Promise.resolve();
    const libs = new Set(this.cues.map((cue) => cue.lib));
    if (this.music) libs.add(this.music.lib);
    const work = [];
    for (const lib of libs) {
      if (this.buffers.has(lib)) continue;
      if (!this.pending.has(lib)) {
        const url = this.sounds + lib;
        this.pending.set(lib, this.fetchBytes(url).then((bytes) => ctx.decodeAudioData(bytes)).then((buffer) => { if (this.alive) this.buffers.set(lib, buffer); }, () => undefined).finally(() => this.pending.delete(lib)));
      }
      work.push(this.pending.get(lib));
    }
    return Promise.all(work).then(() => undefined);
  }

  // New cues and music after a quick edit. Sounds not seen before are fetched; returns their promise.
  update(cues, music) {
    this.cues = cues;
    this.music = music;
    return this.fill();
  }

  // The browser may refuse to start audio before a tap: false then.
  async resume() {
    const ctx = this.context();
    if (!ctx) return true;
    if (ctx.state === "suspended") { try { await ctx.resume(); } catch { return false; } }
    return ctx.state === "running";
  }

  stop() {
    for (const source of this.sources) { try { source.stop(); } catch { /* already over */ } try { source.disconnect(); } catch { /* gone */ } }
    this.sources.clear();
    if (this.musicSource) {
      try { this.musicSource.stop(); } catch { /* already over */ }
      try { this.musicSource.disconnect(); } catch { /* gone */ }
      this.musicSource = null;
    }
    this.anchor = null;
  }

  // Plays from film time `at`: every cue still to come, and the bed from its place.
  start(at) {
    this.stop();
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime + 0.03;
    this.anchor = { ctx: now, film: at };
    this.lastSync = now;
    for (const cue of this.cues) {
      const buffer = this.buffers.get(cue.lib);
      if (!buffer) continue;
      const plan = planCue(cue, at, buffer.duration);
      if (!plan) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = cue.rate;
      const gain = ctx.createGain();
      const when = now + plan.wait;
      if (plan.fadeIn > 0) {
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(cue.gain, when + plan.fadeIn);
      } else gain.gain.value = cue.gain;
      source.connect(gain);
      gain.connect(this.master);
      source.onended = () => { this.sources.delete(source); try { gain.disconnect(); } catch { /* gone */ } };
      this.sources.add(source);
      source.start(when, plan.offset, plan.seconds);
    }
    const music = this.music;
    const bed = music ? this.buffers.get(music.lib) : null;
    if (music && bed && this.musicGain) {
      const plan = planMusic(music, at, bed.duration);
      if (plan) {
        const source = ctx.createBufferSource();
        source.buffer = bed;
        source.loop = plan.loop;
        source.connect(this.musicGain);
        this.musicGain.gain.cancelScheduledValues(now);
        this.musicGain.gain.setValueAtTime(this.gainAt(music, at, this.duration), now);
        source.start(now, plan.offset);
        this.musicSource = source;
      }
    }
  }

  // Every frame while playing: the bed's level follows the film's time (fades, ducking); and if the film's clock and the sound's have
  // drifted apart, play on from the film's time. Returns true when it had to restart.
  tick(film) {
    const ctx = this.ctx;
    if (!ctx || !this.anchor) return false;
    if (this.music && this.musicGain) this.musicGain.gain.setTargetAtTime(this.gainAt(this.music, film, this.duration), ctx.currentTime, 0.05);
    const expected = this.anchor.film + (ctx.currentTime - this.anchor.ctx);
    if (Math.abs(expected - film) > RESYNC_DRIFT && ctx.currentTime - this.lastSync > RESYNC_EVERY) { this.start(film); return true; }
    return false;
  }

  mute(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 1;
  }

  dispose() {
    this.alive = false;
    this.stop();
    if (this.ctx) { try { void this.ctx.close(); } catch { /* closed */ } }
    this.ctx = null;
  }
}
