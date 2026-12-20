"use client";

import { AudioLines, Film, Music2, Sparkles, Subtitles, Type } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { graphicText, mergeRanges, pathOfScene, spanText, type Lane, type Range } from "../_lib/edit-guide";
import { clock as clockText, sceneAt, wordAt, wordsIn, type Scene, type Timeline } from "../_lib/timeline";
import { timeOf } from "../_lib/notes";
import { useEditorTime, type ChatEditor } from "./use-chat-editor";

// "Phone" is the same breakpoint as the rest of the editor: only one layout is mounted at a time.
const phoneQuery = "(width < 48rem)";
const watchPhone = (notify: () => void) => {
  const query = window.matchMedia(phoneQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const isPhone = () => window.matchMedia(phoneQuery).matches;
export const usePhone = () => useSyncExternalStore(watchPhone, isPhone, () => false);

const PHONE_PPS = 48;
const LONG_PPS = 16;
const FIT_SECONDS = 90;
const MIN_BLOCK = 44;
const DRAG_PX = 8;

// Every lane has one hue (editor-dark.css: .lane-clip + .hue-*), the same as the note type tag in the panel. States are drawn by
// the clip's own attributes: aria-pressed (selected, ink ring), data-pending (a note waits on it, amber foot), data-glow (lime).
const clip = "lane-clip absolute top-0 flex h-full min-w-0 items-center overflow-hidden rounded-[4px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1 focus-visible:ring-offset-panel disabled:cursor-default";

// The playhead moves outside React: one transform per animation frame, so a playing video re-renders nothing here. Its slider
// values (whole seconds) are written only when the second changes.
function Playhead({ editor, pps, pad, phone, height }: { editor: ChatEditor; pps: number; pad: number; phone: boolean; height: number }) {
  const line = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const duration = editor.timeline?.duration ?? 0;
  const { clock } = editor;
  useEffect(() => {
    let frame = 0;
    let second = -1;
    const paint = () => {
      frame = 0;
      const time = clock.get();
      if (line.current) line.current.style.transform = `translate3d(${time * pps + pad}px,0,0) translateX(-50%)`;
      const now = Math.round(time);
      if (handle.current && now !== second) {
        second = now;
        handle.current.setAttribute("aria-valuenow", String(now));
        handle.current.setAttribute("aria-valuetext", clockText(time));
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
    paint();
    const stop = clock.subscribe(schedule);
    return () => { stop(); cancelAnimationFrame(frame); };
  }, [clock, pps, pad]);
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    editor.pause();
    editor.seek(editor.clock.get() + step * (event.shiftKey ? 5 : 1));
  }
  return (
    <div ref={line} id="timeline-playhead" className={`pointer-events-none absolute top-0 left-0 z-30 w-0.5 bg-ink will-change-transform ${phone ? "hidden" : ""}`} style={{ height }}>
      <div
        ref={handle}
        role="slider"
        tabIndex={0}
        aria-label="Playhead"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(clock.get())}
        aria-valuetext={clockText(clock.get())}
        onKeyDown={onKey}
        data-scrub=""
        className="pointer-events-auto absolute -top-3 left-1/2 grid size-11 -translate-x-1/2 cursor-ew-resize place-items-center outline-none focus-visible:*:ring-2 focus-visible:*:ring-ink focus-visible:*:ring-offset-2 focus-visible:*:ring-offset-panel"
      >
        <span className="size-3.5 rounded-full bg-ink shadow-[0_0_0_2px_var(--color-panel)]" />
      </div>
    </div>
  );
}

// Reports the playhead time to `apply`, which moves the lane (kept in the parent, which owns the scroller).
function Follow({ editor, apply }: { editor: ChatEditor; apply: (time: number, playing: boolean) => void }) {
  const time = useEditorTime(editor);
  const { playing } = editor;
  useLayoutEffect(() => apply(time, playing), [time, playing, apply]);
  return null;
}

// One tile of the one-picture-per-graphic image, drawn with percentages so it fits any lane height.
function Frame({ url, count, index, width, className = "" }: { url: string; count: number; index: number; width: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`h-full shrink-0 bg-no-repeat ${className}`}
      style={{ width, backgroundImage: `url(${url})`, backgroundSize: `${count * 100}% 100%`, backgroundPosition: `${count > 1 ? (index / (count - 1)) * 100 : 0}% 0` }}
    />
  );
}

type SceneBlockProps = {
  scene: Scene; editor: ChatEditor; left: number; width: number;
  selected: boolean; touched: boolean; fresh: boolean; glow: boolean;
};

function SceneBlock({ scene, editor, left, width, selected, touched, fresh, glow }: SceneBlockProps) {
  const { main } = graphicText(scene);
  const wide = width >= 40;
  return (
    <button
      id={`scene-block-${scene.id}`}
      type="button"
      data-block=""
      data-glow={glow || undefined}
      data-pending={touched || undefined}
      aria-pressed={selected}
      title={main || undefined}
      aria-label={`Text on screen, ${main || scene.type}, ${clockText(scene.t0)} to ${clockText(scene.t1)}`}
      disabled={editor.readOnly}
      onClick={() => {
        if (editor.tool === "comment" && editor.canNote) { editor.startDraft({ t0: scene.t0, t1: scene.t1, lane: "text" }); return; }
        // In "Something else" the tap only picks the part to ask about; it stays on that step.
        if (editor.guide !== "ask") editor.go(pathOfScene(scene));
        editor.selectScene(scene.id);
      }}
      className={`${clip} hue-text px-2 text-[12px] leading-4 font-medium`}
      style={{ left, width }}
    >
      <span className={`block min-w-0 truncate ${wide ? "" : "sr-only"}`}>{main || scene.type}</span>
      {fresh && <span aria-hidden="true" className="absolute top-1 right-1 size-1.5 rounded-full bg-lime-600 ring-2 ring-panel" />}
    </button>
  );
}

function CaptionLane({ editor, timeline, x, pps, touched, glow }: { editor: ChatEditor; timeline: Timeline; x: (t: number) => number; pps: number; touched: (a: number, b: number) => boolean; glow: boolean }) {
  const off = timeline.captions?.on === false || timeline.settings?.captions === false;
  const blocks = useMemo(() => timeline.phrases.flatMap(([a, b]) => {
    const words = wordsIn(timeline, a, b);
    const first = words[0];
    const last = words[words.length - 1];
    return first && last ? [{ a, b, t0: first.t0, t1: last.t1, text: words.map((word) => word.text).join(" "), marks: words.filter((word) => word.hl) }] : [];
  }), [timeline]);
  if (off) return <p className="flex h-full items-center px-2 text-[12px] text-muted">Captions are off</p>;
  return (
    <>
      {blocks.map((block) => {
        const left = x(block.t0);
        const width = Math.max(MIN_BLOCK, x(block.t1) - left - 3);
        const selected = editor.selection?.kind === "words" && editor.selection.a >= block.a && editor.selection.b <= block.b;
        const pending = touched(block.a, block.b);
        function onClick(event: MouseEvent<HTMLButtonElement>) {
          if (editor.tool === "comment" && editor.canNote) { editor.startDraft({ t0: block.t0, t1: block.t1, lane: "captions" }); return; }
          // The tap lands on one word: that is the one to fix.
          const at = block.t0 + (event.clientX - event.currentTarget.getBoundingClientRect().left) / pps;
          const word = wordAt(timeline, at) ?? wordsIn(timeline, block.a, block.b)[0];
          if (editor.guide !== "ask") editor.go("captions.fix");
          if (word) editor.selectWords(word.i, word.to ?? word.i);
        }
        return (
          <button
            key={block.a}
            id={`caption-block-${block.a}`}
            type="button"
            data-block=""
            data-glow={glow || undefined}
            data-pending={pending || undefined}
            aria-pressed={selected}
            aria-label={`Caption, ${block.text}, ${clockText(block.t0)}`}
            disabled={editor.readOnly && !editor.canNote}
            onClick={onClick}
            className={`${clip} hue-captions overflow-visible px-2 text-[12px] leading-4 after:absolute after:inset-x-0 after:-inset-y-1`}
            style={{ left, width }}
          >
            <span className={`block min-w-0 truncate ${width >= 48 ? "" : "sr-only"}`}>{block.text}</span>
            {block.marks.map((word) => (
              <span key={word.i} aria-hidden="true" className="absolute bottom-0.5 size-1 -translate-x-1/2 rounded-full bg-lime-600" style={{ left: x(word.t0) - left + (x(word.t1) - x(word.t0)) / 2 }} />
            ))}
          </button>
        );
      })}
    </>
  );
}

// The sound effects lane: one chip per cue, as wide as the sound (at least 44 px, 28 px on a phone).
function SfxLane({ editor, timeline, x, phone, height }: { editor: ChatEditor; timeline: Timeline; x: (t: number) => number; phone: boolean; height: number }) {
  const cues = timeline.sfx ?? [];
  const off = timeline.settings?.sfx === false;
  if (off) return <p className="flex h-full items-center truncate px-2 text-[12px] text-muted">Sound effects are off. Turn them on in Edit settings.</p>;
  if (cues.length === 0) return <p className="flex h-full items-center truncate px-2 text-[12px] text-muted">{phone ? "No sound effects" : "No sound effects in this video. Add one: choose Comment, then click this lane."}</p>;
  const min = phone ? 28 : 56;
  // Wide enough to read the name on a laptop ("Bell chime"), never narrower than the sound itself.
  const named = (name: string) => (phone ? min : Math.max(min, name.length * 6 + 28));
  return (
    <>
      {cues.map((cue) => {
        const left = x(cue.t);
        const width = Math.max(named(cue.name), x(cue.t + cue.dur) - left);
        const pending = editor.tray.some((item) => item.op.op === "sfx" && item.op.at === cue.id);
        const open = editor.sfxPanel?.id === cue.id;
        return (
          <button
            key={cue.id} id={`timeline-sfx-${cue.id}`} type="button" data-block="" data-pending={pending || undefined} aria-label={`Sound effect, ${cue.name}, ${clockText(cue.t)}`} aria-pressed={open}
            onClick={() => {
              if (editor.tool === "comment" && editor.canNote) editor.startDraft({ t0: cue.t, t1: cue.t + cue.dur, lane: "sfx" }, "sfx");
              else editor.openSfx(cue.id);
            }}
            className={`${clip} hue-sfx gap-1 overflow-visible px-1.5 text-[11px] leading-none font-medium after:absolute ${phone ? "after:-inset-y-3" : "after:-inset-y-1"} after:inset-x-0`}
            style={{ left, width, height }}
          >
            <AudioLines aria-hidden="true" size={11} className="shrink-0 opacity-70" />
            <span className={`truncate ${width >= 52 ? "" : "sr-only"}`}>{cue.name}</span>
          </button>
        );
      })}
    </>
  );
}

const MAX_TILES = 200;

// A film strip under the lanes: the one-picture-per-graphic image (or the strip picture of older versions) laid out in time,
// one tile per slot. It is only a drawing, so it takes no taps; the track under it still scrubs.
function FilmLane({ editor, timeline, pps, height }: { editor: ChatEditor; timeline: Timeline; pps: number; height: number }) {
  const { frames, strip } = timeline;
  // The time strip first (a picture about every second), so the lane shows the video moving; the one-picture-per-graphic image
  // repeats the same frame along a whole graphic, so it is only the fallback.
  const tiled = editor.strip && strip ? { url: editor.strip, w: strip.w, h: strip.h } : editor.frames && frames ? { url: editor.frames, w: frames.w, h: frames.h } : null;
  const tile = tiled ? Math.round(height * (tiled.w / tiled.h)) : 0;
  const count = tile > 0 ? Math.ceil((timeline.duration * pps) / tile) : 0;
  if (!tiled || count < 1 || count > MAX_TILES) return null;
  return (
    <>
      {Array.from({ length: count }, (_, at) => {
        const t = Math.min(timeline.duration, ((at + 0.5) * tile) / pps);
        if (tiled.url === editor.frames && frames) {
          const scene = sceneAt(timeline, t) ?? timeline.scenes[t < (timeline.scenes[0]?.t0 ?? 0) ? 0 : timeline.scenes.length - 1];
          const index = Math.max(0, scene ? timeline.scenes.indexOf(scene) : 0);
          return <Frame key={at} url={tiled.url} count={frames.at.length} index={index} width={tile} className="border-r border-black/30" />;
        }
        const tiles = strip?.tiles ?? 1;
        const index = Math.min(tiles - 1, Math.floor(t / (strip?.every ?? 1)));
        return <span key={at} aria-hidden="true" className="h-full shrink-0 border-r border-black/30 bg-no-repeat" style={{ width: tile, backgroundImage: `url(${tiled.url})`, backgroundSize: `${tile * tiles}px ${height}px`, backgroundPosition: `${-index * tile}px 0` }} />;
      })}
    </>
  );
}

// The voice under the film: loudness on a dB scale (20·log10 of the peak over a −50 dB floor), so quiet speech still shows,
// drawn as 1 px bars, one per 3 px column, each the loudest peak inside its column (no sampling flicker).
function WaveLane({ wave, width }: { wave: number[]; width: number }) {
  const { d, columns } = useMemo(() => {
    const count = Math.max(1, Math.min(wave.length, Math.floor(width / 3)));
    let path = "";
    for (let column = 0; column < count; column += 1) {
      const from = Math.floor((column * wave.length) / count);
      const to = Math.max(from + 1, Math.floor(((column + 1) * wave.length) / count));
      let peak = 0;
      for (let at = from; at < to; at += 1) peak = Math.max(peak, wave[at] ?? 0);
      const db = peak > 0 ? 20 * Math.log10(peak / 100) : -Infinity;
      const half = Math.max(0.04, Math.min(1, (db + 50) / 50)) * 46;
      path += `M${column + 0.5} ${(50 - half).toFixed(1)}V${(50 + half).toFixed(1)}`;
    }
    return { d: path, columns: count };
  }, [wave, width]);
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${columns} 100`} preserveAspectRatio="none" className="size-full text-muted">
      <path d={d} stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />
    </svg>
  );
}

// The band the creator is drawing in Comment mode, or the part marked on a phone, up to the playhead.
function MarkBand({ editor, from, x, top, height }: { editor: ChatEditor; from: number; x: (t: number) => number; top: number; height: number }) {
  const time = useEditorTime(editor);
  const a = Math.min(from, time);
  const b = Math.max(from, time);
  return <div aria-hidden="true" className="pointer-events-none absolute border-x border-note bg-note/15" style={{ top, left: x(a), width: Math.max(3, x(b) - x(a)), height }} />;
}

// What the thin music lane says.
function musicText(timeline: Timeline, editor: ChatEditor, state: "busy" | "new" | null): string {
  const sound = timeline.sound;
  if (timeline.settings?.music === false || sound === null) return "No music";
  const pending = editor.tray.find((item) => item.op.op === "music")?.op;
  if (pending && pending.op === "music") {
    const mood = pending.mood ? pending.mood[0]!.toUpperCase() + pending.mood.slice(1) : sound.music[0]?.toUpperCase() + sound.music.slice(1);
    const level = pending.level === "low" ? " · quieter" : pending.level === "high" ? " · louder" : "";
    return `${mood}${level} (after you apply)`;
  }
  const name = sound.music ? sound.music[0]!.toUpperCase() + sound.music.slice(1) : "Music";
  const base = sound.auto ? `${name} · chosen for you` : name;
  return state === "busy" ? `${base} (mixing now)` : state === "new" ? `${base} · new` : base;
}

const stripes = "bg-[repeating-linear-gradient(135deg,color-mix(in_oklab,var(--color-lime-600)_18%,transparent)_0_6px,transparent_6px_12px)] motion-safe:animate-[stripes_1.2s_linear_infinite]";

export function TimelineStrip({ editor }: { editor: ChatEditor }) {
  const timeline = editor.timeline;
  const phone = usePhone();
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // The scrollLeft this component last set itself; a different value means the creator is scrolling.
  const ownScroll = useRef(0);
  const seekFrame = useRef(0);
  const drag = useRef<{ id: number; x: number; moved: boolean; from: number; lane: "text" | "captions" | "sfx" | "music" | null; mark: boolean; block: HTMLElement | null } | null>(null);
  // The range being dragged: a note's part in Comment mode, the words to ask about in Select mode.
  const [band, setBand] = useState<{ a: number; b: number; note: boolean } | null>(null);
  // Phone: "Mark a part" sets the start; "End here" sets the end.
  const [markFrom, setMarkFrom] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    // The track fits inside the scroller's padding.
    const measure = () => {
      const style = getComputedStyle(element);
      setWidth(element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [timeline]);

  const duration = timeline?.duration ?? 0;
  const pps = phone ? PHONE_PPS : duration <= FIT_SECONDS && width > 0 ? width / Math.max(duration, 1) : LONG_PPS;
  const pad = phone ? width / 2 : 0;
  const trackWidth = duration * pps;

  // Phone: the lane follows the playhead. Wide: it only scrolls to keep the playhead in view while playing.
  const follow = useCallback((time: number, playing: boolean) => {
    const element = scroller.current;
    if (!element) return;
    let wanted: number | null = null;
    if (phone) wanted = time * pps;
    else if (playing) {
      const left = time * pps;
      if (left < element.scrollLeft || left > element.scrollLeft + element.clientWidth - 24) wanted = Math.max(0, left - element.clientWidth / 2);
    }
    if (wanted === null || Math.abs(element.scrollLeft - wanted) < 0.5) return;
    element.scrollLeft = wanted;
    ownScroll.current = element.scrollLeft;
  }, [phone, pps]);

  const seekSoon = useCallback((seconds: number, fast: boolean) => {
    cancelAnimationFrame(seekFrame.current);
    seekFrame.current = requestAnimationFrame(() => editor.seek(seconds, fast));
  }, [editor]);
  useEffect(() => () => cancelAnimationFrame(seekFrame.current), []);

  const { tray, applied, fresh, glow } = editor;
  const busyRanges = useMemo<Range[]>(() => (editor.busy && applied ? mergeRanges(applied.ranges) : []), [editor.busy, applied]);
  const musicBusy = editor.busy && applied !== null && applied.ops.some((op) => op.op === "music");
  const musicNew = fresh !== null && applied !== null && applied.ops.some((op) => op.op === "music");
  const { notes } = editor;
  const pins = useMemo(() => {
    if (!timeline) return [];
    return notes.flatMap((note, index) => {
      const t = timeOf(note.at);
      if (t === null) return [];
      const span = note.at && "t0" in note.at ? { t0: note.at.t0, t1: note.at.t1 } : null;
      const lane = note.at && "t0" in note.at ? note.at.lane : null;
      return [{ n: index + 1, id: note.id, t, span, lane, text: note.text }];
    });
  }, [notes, timeline]);
  const draftAt = editor.draft?.at && "t0" in editor.draft.at ? editor.draft.at : null;

  if (!timeline) return null;
  const selected = editor.selection;
  const target = editor.target;
  const glows = (lane: Lane) => glow.includes(lane);

  // Phone: the lane scrolls and the centred playhead reads the time off scrollLeft.
  function onScroll() {
    const element = scroller.current;
    if (!element || !phone || Math.abs(element.scrollLeft - ownScroll.current) < 1) return;
    ownScroll.current = element.scrollLeft;
    editor.pause();
    seekSoon(element.scrollLeft / pps, true);
  }

  // Desktop: pressing the ruler, an empty lane or the handle pauses and moves the playhead; releasing leaves it paused.
  function timeAt(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.min(duration, Math.max(0, (event.clientX - rect.left) / pps));
  }
  // Which lane a press landed on (by its height in the track), for the tag a drag starts with.
  function laneAt(event: PointerEvent<HTMLDivElement>): "text" | "captions" | "sfx" | "music" | null {
    const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
    if (y < lanesTop || y >= lanesEnd) return null;
    if (y < lanesTop + sceneH + laneGap) return "text";
    if (y < lanesTop + sceneH + laneGap + captionsH + laneGap) return "captions";
    if (hasSfx && y < lanesTop + sceneH + captionsH + sfxH + 3 * laneGap) return "sfx";
    return "music";
  }
  const commenting = editor.tool === "comment" && editor.canNote;
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    const hit = event.target as Element;
    if (phone || event.button !== 0 || hit.closest("[data-pin]")) return;
    // In Comment mode a drag may start on a block too; a press that moves under DRAG_PX is the block's own click.
    const block = hit.closest<HTMLElement>("[data-block]");
    if (block && !commenting) return;
    const scrub = hit.closest("[data-scrub]") !== null;
    const at = timeAt(event);
    // A drag on the lanes marks a part: in Comment mode for a note, in Select mode to put what is said there in the chat box.
    drag.current = { id: event.pointerId, x: event.clientX, moved: false, from: at, lane: laneAt(event), mark: !scrub && !(block && !commenting), block };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (block) return;
    editor.pause();
    editor.seek(at);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    if (!state.moved && Math.abs(event.clientX - state.x) < DRAG_PX) return;
    if (!state.moved && state.block) editor.pause();
    state.moved = true;
    const at = timeAt(event);
    if (state.mark) setBand({ a: Math.min(state.from, at), b: Math.max(state.from, at), note: commenting });
    seekSoon(at, true);
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(seekFrame.current);
    if (state.block && !state.moved) {
      if (event.type !== "pointercancel") state.block.click();
      return;
    }
    const at = timeAt(event);
    editor.seek(at);
    setBand(null);
    if (!state.mark || event.type === "pointercancel") return;
    // A drag of under 0.3 s is a click: a note at that moment (the next second); in Select mode, only a seek.
    const a = Math.min(state.from, at);
    const b = Math.max(state.from, at);
    if (!commenting) {
      if (b - a < 0.3 || !timeline) return;
      const words = timeline.words.filter((word) => word.t1 > a && word.t0 < b);
      const first = words[0];
      const last = words[words.length - 1];
      if (first && last) editor.selectWords(first.i, last.to ?? last.i);
      return;
    }
    if (b - a < 0.3) editor.startDraft({ t0: a, t1: Math.min(duration, a + 1), lane: state.lane });
    else editor.startDraft({ t0: a, t1: b, lane: state.lane });
  }
  function markPart() {
    if (markFrom === null) { editor.pause(); setMarkFrom(editor.clock.get()); return; }
    const now = editor.clock.get();
    const a = Math.min(markFrom, now);
    const b = Math.max(markFrom, now);
    setMarkFrom(null);
    editor.startDraft({ t0: a, t1: b - a < 0.3 ? Math.min(duration, a + 1) : b, lane: null });
  }

  // Track rows of one rhythm. Laptop: ruler 24 · text 30 · captions 26 · sound effects 24 · music 24 · video 44 + voice 16.
  const rulerH = phone ? 18 : 24;
  const laneGap = phone ? 3 : 4;
  const sceneH = phone ? 24 : 30;
  const captionsH = phone ? 22 : 26;
  const soundH = phone ? 16 : 24;
  const hasSfx = timeline.sfx !== null && timeline.mode !== "captions";
  const sfxH = hasSfx ? (phone ? 20 : 24) : 0;
  // On a phone the music lane's 44 px touch area reaches below the lane, so the track keeps room for it.
  function markMusic() {
    if (!commenting) return;
    editor.startDraft({ t0: editor.clock.get(), t1: duration, lane: "music" }, "music");
  }
  const film = Boolean(timeline.frames && editor.frames) || Boolean(timeline.strip && editor.strip);
  const filmH = film ? (phone ? 26 : 44) : 0;
  const wave = timeline.wave;
  const waveH = wave ? (phone ? 10 : 16) : 0;
  const videoH = filmH + waveH;
  const lanesEnd = rulerH + laneGap + sceneH + laneGap + captionsH + (hasSfx ? laneGap + sfxH : 0) + laneGap + soundH;
  const trackH = lanesEnd + (videoH > 0 ? laneGap + videoH : 0) + 2;
  const touchPad = phone ? 13 : 0;
  const lanesTop = rulerH + laneGap;
  // A label every 1, 2, 5, 10… seconds, at least 56 px apart, and a small tick halfway.
  const step = [1, 2, 5, 10, 15, 30, 60, 120].find((seconds) => seconds * pps >= 56) ?? 300;
  const ticks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, at) => at * step);
  const musicLabel = musicText(timeline, editor, musicBusy ? "busy" : musicNew ? "new" : null);
  const musicPending = tray.some((item) => item.op.op === "music");
  const touchedScene = (scene: Scene) => tray.some((item) => "at" in item.op && item.op.at === scene.words);
  const touchedWords = (a: number, b: number) => tray.some((item) => {
    const op = item.op;
    if (op.op !== "fix" && op.op !== "highlight" && op.op !== "cut") return false;
    const first = Number(op.words.split("-")[0]);
    return first >= a && first <= b;
  });
  const freshScene = (scene: Scene) => fresh !== null && fresh.ranges.some((range) => scene.t0 < range.t1 && scene.t1 > range.t0);
  const showSelection = target !== null && target.t1 >= target.t0;
  // The top and height of one lane (or of all of them), for the marks drawn over the track.
  function laneSpan(lane: "text" | "captions" | "sfx" | "music" | null): [number, number] {
    const sfxTop = lanesTop + sceneH + laneGap + captionsH + laneGap;
    const musicTop = sfxTop + (hasSfx ? sfxH + laneGap : 0);
    if (lane === "text") return [lanesTop, sceneH];
    if (lane === "captions") return [lanesTop + sceneH + laneGap, captionsH];
    if (lane === "sfx" && hasSfx) return [sfxTop, sfxH];
    if (lane === "music") return [musicTop, soundH];
    return [lanesTop, trackH - lanesTop];
  }

  // The lane names: the creator's words, each beside its own row, with the lane's hue on the icon.
  const laneName = "flex min-w-0 items-center gap-2 text-[12px] leading-4 font-medium text-ink max-md:gap-1.5 max-md:text-[11px] max-md:leading-[14px]";
  const laneIcon = "shrink-0 text-(--hue) max-md:hidden";
  // Each lane sits on a faint track row as wide as the film.
  const row = "relative rounded-[5px] bg-stage/60";

  return (
    <section id="editor-timeline" aria-label="Timeline" aria-busy={editor.busy || undefined} className="relative min-w-0 border-line max-md:rounded-[12px] max-md:border max-md:bg-panel md:border-t">
      <div className="flex min-w-0 pt-1.5 pb-2 max-md:pt-2 max-md:pb-1">
        <div id="timeline-lane-labels" className={`shrink-0 ${phone ? "w-[60px] pl-2.5" : "w-[176px] pl-4"}`}>
          <p className="flex items-end truncate pr-2 pb-1 text-[11px] leading-[14px] text-muted max-md:hidden" style={{ height: rulerH }}>{commenting ? "Drag to mark a part" : "Click a clip, or drag to ask"}</p>
          <div className={`${laneName} hue-text max-md:mt-[21px]`} style={{ height: sceneH, marginTop: phone ? undefined : laneGap }} title="On-screen text: the titles and cards">
            <Type aria-hidden="true" size={14} className={laneIcon} />
            <span className="truncate">{phone ? "Text" : "On-screen text"}</span>
          </div>
          <div className={`${laneName} hue-captions`} style={{ height: captionsH, marginTop: laneGap }} title="Captions: what you say">
            <Subtitles aria-hidden="true" size={14} className={laneIcon} />
            <span className="truncate">Captions{!phone && <span className="font-normal text-muted"> · what you say</span>}</span>
          </div>
          {hasSfx && (
            <div id="timeline-lane-sfx" className={`${laneName} hue-sfx`} style={{ height: sfxH, marginTop: laneGap }} title="Sound effects: pops and swooshes">
              <Sparkles aria-hidden="true" size={14} className={laneIcon} />
              <span className="truncate">{phone ? "Effects" : "Sound effects"}</span>
            </div>
          )}
          <div className={`${laneName} hue-music`} style={{ height: soundH, marginTop: laneGap }}>
            <Music2 aria-hidden="true" size={14} className={laneIcon} />
            <span className="truncate">Music</span>
          </div>
          {videoH > 0 && (
            <div className={`${laneName} items-start pt-1.5`} style={{ height: videoH, marginTop: laneGap }}>
              {film ? <Film aria-hidden="true" size={14} className="shrink-0 text-muted max-md:hidden" /> : <AudioLines aria-hidden="true" size={14} className="shrink-0 text-muted max-md:hidden" />}
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{film ? "Video" : "Voice"}</span>
                {film && wave && !phone && <span className="truncate font-normal text-muted">and your voice</span>}
              </span>
            </div>
          )}
        </div>
        <div className="relative min-w-0 flex-1">
          <div ref={scroller} onScroll={onScroll} className="overflow-x-auto overflow-y-hidden overscroll-x-contain pr-4 pl-1 [scrollbar-width:none] max-md:px-0">
            <div
              className="relative touch-pan-x select-none"
              style={{ width: trackWidth + 2 * pad, height: trackH + touchPad, paddingInline: pad }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              <div id="timeline-ruler" aria-hidden="true" className="relative cursor-ew-resize border-b border-line" style={{ height: rulerH }}>
                {ticks.map((second) => (
                  <Fragment key={second}>
                    <span className="absolute bottom-0 h-1.5 border-l border-stone-300" style={{ left: second * pps }}>
                      <span className={`absolute bottom-full left-0 mb-0.5 text-[11px] leading-none font-medium text-muted tabular-nums ${second === 0 ? "translate-x-2.5" : "-translate-x-1/2"}`}>{clockText(second)}</span>
                    </span>
                    {(second + step / 2) <= duration && <span className="absolute bottom-0 h-1 border-l border-line" style={{ left: (second + step / 2) * pps }} />}
                  </Fragment>
                ))}
              </div>
              {phone && commenting && <span id="timeline-music-touch" aria-hidden="true" className="absolute inset-x-0" style={{ top: lanesEnd - soundH - 10, height: 44 }} onClick={markMusic} />}
              <div id="timeline-scenes" role="group" aria-label="Text on screen" data-glow={glows("text") || undefined} className={`${row} data-[glow]:bg-lime-50`} style={{ height: sceneH, marginTop: laneGap }}>
                {timeline.scenes.map((scene) => (
                  <SceneBlock
                    key={scene.id}
                    scene={scene}
                    editor={editor}
                    left={scene.t0 * pps}
                    width={Math.max(MIN_BLOCK, (scene.t1 - scene.t0) * pps - 3)}
                    selected={selected?.scene === scene.id}
                    touched={touchedScene(scene)}
                    fresh={freshScene(scene)}
                    glow={glows("text")}
                  />
                ))}
              </div>
              <div id="timeline-captions" role="group" aria-label="Captions, what you say" data-glow={glows("captions") || undefined} className={`${row} data-[glow]:bg-lime-50`} style={{ height: captionsH, marginTop: laneGap }}>
                <CaptionLane editor={editor} timeline={timeline} x={(t) => t * pps} pps={pps} touched={touchedWords} glow={glows("captions")} />
              </div>
              {hasSfx && (
                <div id="timeline-sfx" role="group" aria-label="Sound effects" className={row} style={{ height: sfxH, marginTop: laneGap }}>
                  <SfxLane editor={editor} timeline={timeline} x={(t) => t * pps} phone={phone} height={sfxH} />
                </div>
              )}
              <div
                id="timeline-sound"
                data-glow={glows("music") || undefined}
                data-pending={musicPending || undefined}
                className={`lane-clip hue-music relative flex items-center overflow-hidden rounded-[4px] ${musicBusy ? `${stripes} border-lime-600/50!` : musicNew ? "border-lime-600!" : ""}`}
                style={{ height: soundH, marginTop: laneGap }}
                title={musicLabel}
                onClick={markMusic}
              >
                <p className={phone ? "sr-only" : "flex min-w-0 items-center gap-1.5 truncate px-2 text-[12px] leading-none font-medium"}>
                  <Music2 aria-hidden="true" size={12} className="shrink-0 opacity-70" /><span className="truncate">{musicLabel}</span>
                </p>
              </div>
              {videoH > 0 && (
                <div id="timeline-film" aria-hidden="true" className="flex flex-col overflow-hidden rounded-[6px] border border-line bg-stage" style={{ height: videoH, marginTop: laneGap }}>
                  {film && <div className="flex shrink-0 overflow-hidden" style={{ height: filmH }}><FilmLane editor={editor} timeline={timeline} pps={pps} height={filmH} /></div>}
                  {wave && <div id="timeline-wave" className="shrink-0 px-px py-0.5" style={{ height: waveH }}><WaveLane wave={wave} width={trackWidth} /></div>}
                </div>
              )}

              {pins.map((pin) => {
                if (!pin.span) return null;
                // A note on one lane marks that lane only; a note on a moment of the film marks every lane.
                const [top, height] = laneSpan(pin.lane);
                return <div key={`band-${pin.n}`} id={`timeline-note-band-${pin.n}`} aria-hidden="true" className={`pointer-events-none absolute rounded-[3px] border-x border-note/70 ${editor.selectedNote === pin.id ? "bg-note/25" : "bg-note/[0.12]"}`} style={{ top, left: pin.span.t0 * pps + pad, width: Math.max(4, (pin.span.t1 - pin.span.t0) * pps), height }} />;
              })}
              {draftAt && (
                <div id="timeline-draft-band" aria-hidden="true" className="pointer-events-none absolute rounded-[3px] border-x-2 border-note bg-note/20" style={{ top: laneSpan(draftAt.lane)[0], left: draftAt.t0 * pps + pad, width: Math.max(4, (draftAt.t1 - draftAt.t0) * pps), height: laneSpan(draftAt.lane)[1] }} />
              )}
              {band && (
                <div id="timeline-drag-band" aria-hidden="true" className={`pointer-events-none absolute border-x-2 ${band.note ? "border-note bg-note/15" : "border-ink bg-ink/[0.06]"}`} style={{ top: lanesTop, left: band.a * pps + pad, width: Math.max(3, (band.b - band.a) * pps), height: trackH - lanesTop }}>
                  <span className={`absolute bottom-full left-0 mb-0.5 rounded-[4px] px-1.5 text-[11px] leading-4 font-semibold whitespace-nowrap tabular-nums ${band.note ? "bg-note text-stone-950" : "bg-ink text-canvas"}`}>{clockText(band.a)}–{clockText(band.b)}</span>
                </div>
              )}
              {markFrom !== null && <MarkBand editor={editor} from={markFrom} x={(t) => t * pps + pad} top={lanesTop} height={trackH - lanesTop} />}
              {showSelection && target && (
                <div id="timeline-selection" aria-hidden="true" className="pointer-events-none absolute z-[5] border-x-2 border-ink bg-ink/[0.05]" style={{ top: lanesTop, left: target.t0 * pps + pad, width: Math.max(3, (target.t1 - target.t0) * pps), height: trackH - lanesTop }}>
                  {!phone && <span className="absolute bottom-full left-0 mb-0.5 rounded-[4px] bg-ink px-1.5 text-[11px] leading-4 font-medium whitespace-nowrap text-white tabular-nums">Selected {spanText(target.t0, target.t1)}</span>}
                </div>
              )}
              {busyRanges.map((range, index) => (
                <div key={`${range.t0}-${range.t1}`} id={`timeline-busy-${index + 1}`} aria-hidden="true" className={`pointer-events-none absolute z-[6] rounded-[4px] border border-dashed border-ink/55 bg-ink/[0.06] ${stripes}`} style={{ top: lanesTop, left: range.t0 * pps + pad, width: Math.max(6, (range.t1 - range.t0) * pps), height: trackH - lanesTop }}>
                  {index === 0 && <span className="absolute bottom-full left-0 mb-0.5 rounded-[4px] bg-ink px-1.5 text-[11px] leading-4 font-medium whitespace-nowrap text-canvas">Working on it…</span>}
                </div>
              ))}
              {fresh?.ranges.map((range, index) => (
                <Fragment key={`${range.t0}-${range.t1}`}>
                  <div id={`timeline-new-${index + 1}`} aria-hidden="true" className="pointer-events-none absolute rounded-[6px] border-2 border-lime-600 bg-lime-600/[0.06]" style={{ top: lanesTop, left: range.t0 * pps + pad, width: Math.max(6, (range.t1 - range.t0) * pps), height: trackH - lanesTop }} />
                  <span id={`timeline-pin-new-${index + 1}`} aria-hidden="true" className="pointer-events-none absolute z-20 grid size-[18px] -translate-x-1/2 place-items-center rounded-full bg-lime-700 text-[11px] font-semibold text-white tabular-nums ring-2 ring-panel" style={{ top: rulerH - 9, left: range.t0 * pps + pad }}>{index + 1}</span>
                </Fragment>
              ))}
              {pins.map((pin) => (
                <div key={pin.n} className="absolute inset-y-0 z-20" style={{ left: pin.t * pps + pad }}>
                  <span aria-hidden="true" className="pointer-events-none absolute w-px -translate-x-1/2 bg-note" style={{ top: rulerH, height: trackH - rulerH }} />
                  <button
                    id={`timeline-pin-${pin.n}`}
                    type="button"
                    data-pin=""
                    aria-label={`Note ${pin.n}, ${clockText(pin.t)}. Open it`}
                    onClick={() => editor.jumpNote(pin.id)}
                    style={{ top: rulerH - 9 }}
                    className={`absolute grid size-[18px] -translate-x-1/2 place-items-center rounded-full bg-note text-[11px] font-semibold text-stone-950 tabular-nums ring-2 outline-none after:absolute after:-inset-3 focus-visible:ring-ink ${editor.selectedNote === pin.id ? "ring-ink" : "ring-panel"}`}
                  >{pin.n}</button>
                </div>
              ))}
              <Playhead editor={editor} pps={pps} pad={pad} phone={phone} height={trackH} />
            </div>
            <Follow editor={editor} apply={follow} />
          </div>
          {phone && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 z-30 w-0.5 -translate-x-1/2 bg-ink" />}
        </div>
      </div>
      {phone && (commenting || pins.length > 0 || fresh || target || !hasSfx) && (
        <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-0.5 pr-1 pl-3 text-[12px] leading-4 text-muted">
          <TimelineLegend editor={editor} />
          {commenting && (
            <span className="ml-auto inline-flex items-center gap-1">
              {markFrom !== null && <button id="timeline-mark-cancel" type="button" onClick={() => setMarkFrom(null)} className="min-h-11 rounded-[8px] px-3 text-[13px] font-medium text-muted">Cancel</button>}
              <button id={markFrom === null ? "timeline-mark" : "timeline-mark-end"} type="button" onClick={markPart} className="inline-flex h-11 items-center rounded-[8px] px-3 text-[13px] font-medium text-ink underline-offset-2 hover:underline">{markFrom === null ? "Mark a part" : "End here"}</button>
            </span>
          )}
        </div>
      )}
    </section>
  );
}

// What the marks on the timeline mean, only for the ones on screen now. Laptop: in the player's control row; phone: under the lanes.
export function TimelineLegend({ editor }: { editor: ChatEditor }) {
  const { timeline, notes, fresh, applied, target } = editor;
  if (!timeline) return null;
  const hasSfx = timeline.sfx !== null && timeline.mode !== "captions";
  const waiting = notes.some((note) => timeOf(note.at) !== null);
  const changing = editor.busy && applied !== null && applied.ranges.length > 0;
  const item = "inline-flex items-center gap-1.5 whitespace-nowrap";
  return (
    <>
      {target && <span className={item}><span aria-hidden="true" className="size-2.5 rounded-[3px] border-2 border-ink" />Selected</span>}
      {waiting && <span className={item}><span aria-hidden="true" className="size-2 rounded-full bg-note" />Waiting to apply</span>}
      {changing && <span className={item}><span aria-hidden="true" className="size-2.5 rounded-[3px] border border-dashed border-lime-600" />Being changed now</span>}
      {fresh && <span className={item}><span aria-hidden="true" className="size-2.5 rounded-[3px] border-2 border-lime-600" />New in this version</span>}
      {!hasSfx && <span className={item}>Sound effects aren’t listed for this version</span>}
    </>
  );
}
