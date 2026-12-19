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

const sceneColor: Record<string, string> = {
  title: "bg-lime-100 border-lime-300",
  stat: "bg-sky-100 border-sky-300",
  end: "bg-violet-100 border-violet-300",
  part: "bg-amber-100 border-amber-300",
};
const sceneColorOf = (type: string) => sceneColor[type] ?? "bg-stone-100 border-stone-300";
const glowClass = "data-[glow]:bg-lime-100 data-[glow]:ring-2 data-[glow]:ring-brand";

function Playhead({ editor, x, phone, height }: { editor: ChatEditor; x: (t: number) => number; phone: boolean; height: number }) {
  const time = useEditorTime(editor);
  const duration = editor.timeline?.duration ?? 0;
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    editor.pause();
    editor.seek(editor.clock.get() + step * (event.shiftKey ? 5 : 1));
  }
  return (
    <div id="timeline-playhead" className={`pointer-events-none absolute top-0 z-10 w-0.5 -translate-x-1/2 bg-ink ${phone ? "hidden" : ""}`} style={{ left: x(time), height }}>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Playhead"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        aria-valuetext={clockText(time)}
        onKeyDown={onKey}
        data-scrub=""
        className="pointer-events-auto absolute -top-2.5 left-1/2 grid size-11 -translate-x-1/2 cursor-ew-resize place-items-center outline-none focus-visible:*:ring-2 focus-visible:*:ring-brand-ink"
      >
        <span className="size-3.5 rounded-full bg-ink ring-offset-2" />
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
  scene: Scene; index: number; editor: ChatEditor; left: number; width: number; lane: number;
  selected: boolean; touched: boolean; fresh: boolean; glow: boolean;
};

function SceneBlock({ scene, index, editor, left, width, lane, selected, touched, fresh, glow }: SceneBlockProps) {
  const timeline = editor.timeline as Timeline;
  const { main } = graphicText(scene);
  const wide = width >= 64;
  const strip = timeline.strip;
  const frames = editor.frames && timeline.frames ? timeline.frames : null;
  const tileWidth = frames ? Math.round(lane * (frames.w / frames.h)) : strip ? Math.round(lane * (strip.w / strip.h)) : 0;
  const stripTile = strip ? Math.min(strip.tiles - 1, Math.floor(scene.t0 / strip.every)) : 0;
  const border = touched ? "border-amber-500 ring-1 ring-amber-500" : "";
  return (
    <button
      id={`scene-block-${scene.id}`}
      type="button"
      data-block=""
      data-glow={glow || undefined}
      aria-pressed={selected}
      aria-label={`Text on screen, ${main || scene.type}, ${clockText(scene.t0)} to ${clockText(scene.t1)}`}
      disabled={editor.readOnly}
      onClick={() => {
        if (editor.tool === "comment" && editor.canNote) { editor.startDraft({ t0: scene.t0, t1: scene.t1, lane: "text" }); return; }
        // In "Something else" the tap only picks the part to ask about; it stays on that step.
        if (editor.guide !== "ask") editor.go(pathOfScene(scene));
        editor.selectScene(scene.id);
      }}
      className={`absolute top-0 flex h-full min-w-0 items-center gap-1.5 overflow-hidden rounded-lg border text-left text-[12px] leading-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-ink disabled:cursor-default ${glowClass} ${sceneColorOf(scene.type)} ${border} ${selected ? "ring-2 ring-lime-600" : ""}`}
      style={{ left, width, minWidth: MIN_BLOCK }}
    >
      {wide && frames && editor.frames && <Frame url={editor.frames} count={frames.at.length} index={index} width={tileWidth} />}
      {wide && !frames && strip && editor.strip && (
        <span aria-hidden="true" className="h-full shrink-0 bg-no-repeat" style={{ width: tileWidth, backgroundImage: `url(${editor.strip})`, backgroundSize: `${tileWidth * strip.tiles}px ${lane}px`, backgroundPosition: `${-stripTile * tileWidth}px 0` }} />
      )}
      <span className={`min-w-0 px-1.5 ${wide ? "" : "sr-only"}`}>
        <span className="block truncate font-medium">{main}</span>
      </span>
      {fresh && <span aria-hidden="true" className="absolute top-0 right-0 rounded-bl-md bg-brand px-1 text-[9px] leading-3 font-semibold text-brand-ink">New</span>}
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
  if (off) return <p className="grid h-full place-items-center rounded-md bg-surface text-[11px] text-muted">Captions are off</p>;
  return (
    <>
      {blocks.map((block) => {
        const left = x(block.t0);
        const width = Math.max(MIN_BLOCK, x(block.t1) - left - 2);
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
            aria-pressed={selected}
            aria-label={`Caption, ${block.text}, ${clockText(block.t0)}`}
            disabled={editor.readOnly && !editor.canNote}
            onClick={onClick}
            className={`absolute top-0 h-full min-w-0 overflow-visible rounded-md border bg-stone-100 px-1.5 text-left text-[11px] leading-[22px] text-stone-700 outline-none after:absolute after:inset-x-0 after:-inset-y-2 focus-visible:ring-2 focus-visible:ring-brand-ink disabled:cursor-default ${glowClass} ${pending ? "border-amber-500 ring-1 ring-amber-500" : "border-stone-200"} ${selected ? "ring-2 ring-lime-600" : ""}`}
            style={{ left, width }}
          >
            <span className={`block truncate ${width >= 64 ? "" : "sr-only"}`}>{block.text}</span>
            {block.marks.map((word) => (
              <span key={word.i} aria-hidden="true" className="absolute bottom-0.5 size-1.5 -translate-x-1/2 rounded-full bg-brand-ink" style={{ left: x(word.t0) - left + (x(word.t1) - x(word.t0)) / 2 }} />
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
  if (off) return <p className="grid h-full place-items-center truncate rounded-md bg-surface px-2 text-[11px] text-muted">Sound effects are off. Turn them on in Edit settings.</p>;
  if (cues.length === 0) return <p className="grid h-full place-items-center truncate rounded-md bg-surface px-2 text-[11px] text-muted">{phone ? "No sound effects" : "No sound effects in this video. Add one: tap Comment, then tap this lane."}</p>;
  const min = phone ? 28 : 44;
  return (
    <>
      {cues.map((cue) => {
        const left = x(cue.t);
        const width = Math.max(min, x(cue.t + cue.dur) - left);
        const pending = editor.tray.some((item) => item.op.op === "sfx" && item.op.at === cue.id);
        const open = editor.sfxPanel?.id === cue.id;
        return (
          <button
            key={cue.id} id={`timeline-sfx-${cue.id}`} type="button" data-block="" aria-label={`Sound effect, ${cue.name}, ${clockText(cue.t)}`} aria-pressed={open}
            onClick={() => {
              if (editor.tool === "comment" && editor.canNote) editor.startDraft({ t0: cue.t, t1: cue.t + cue.dur, lane: "sfx" }, "sfx");
              else editor.openSfx(cue.id);
            }}
            className={`absolute top-0 flex min-w-0 items-center overflow-hidden rounded-md border bg-yellow-100 px-1.5 text-left text-[10px] leading-none font-medium text-stone-800 outline-none after:absolute ${phone ? "after:-inset-y-[9px]" : "after:-inset-y-2"} after:inset-x-0 focus-visible:ring-2 focus-visible:ring-brand-ink ${pending ? "border-amber-500 ring-1 ring-amber-500" : "border-yellow-300"} ${open ? "ring-2 ring-lime-600" : ""}`}
            style={{ left, width, height }}
          >
            <span className={`truncate ${width >= 64 ? "" : "sr-only"}`}>{cue.name}</span>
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
  const tiled = editor.frames && frames ? { url: editor.frames, w: frames.w, h: frames.h } : editor.strip && strip ? { url: editor.strip, w: strip.w, h: strip.h } : null;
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
          return <Frame key={at} url={tiled.url} count={frames.at.length} index={index} width={tile} />;
        }
        const tiles = strip?.tiles ?? 1;
        const index = Math.min(tiles - 1, Math.floor(t / (strip?.every ?? 1)));
        return <span key={at} aria-hidden="true" className="h-full shrink-0 bg-no-repeat" style={{ width: tile, backgroundImage: `url(${tiled.url})`, backgroundSize: `${tile * tiles}px ${height}px`, backgroundPosition: `${-index * tile}px 0` }} />;
      })}
    </>
  );
}

// The thin sound picture: one filled shape from the peaks the server worked out, mirrored around the middle.
function WaveLane({ wave }: { wave: number[] }) {
  const top = wave.map((peak, at) => `${at},${50 - Math.max(2, peak) / 2}`).join(" L");
  const bottom = wave.map((peak, at) => `${at},${50 + Math.max(2, peak) / 2}`).reverse().join(" L");
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${wave.length - 1} 100`} preserveAspectRatio="none" className="size-full text-stone-400">
      <path d={`M${top} L${bottom}Z`} fill="currentColor" />
    </svg>
  );
}

// The band the creator is drawing in Comment mode, or the part marked on a phone, up to the playhead.
function MarkBand({ editor, from, x, top, height }: { editor: ChatEditor; from: number; x: (t: number) => number; top: number; height: number }) {
  const time = useEditorTime(editor);
  const a = Math.min(from, time);
  const b = Math.max(from, time);
  return <div aria-hidden="true" className="pointer-events-none absolute border-x-2 border-lime-600 bg-brand/30" style={{ top, left: x(a), width: Math.max(3, x(b) - x(a)), height }} />;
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

const stripes = "bg-[repeating-linear-gradient(135deg,#d9f99d_0_6px,#ecfccb_6px_12px)] motion-safe:animate-[stripes_1.2s_linear_infinite]";

export function TimelineStrip({ editor }: { editor: ChatEditor }) {
  const timeline = editor.timeline;
  const phone = usePhone();
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // The scrollLeft this component last set itself; a different value means the creator is scrolling.
  const ownScroll = useRef(0);
  const seekFrame = useRef(0);
  const drag = useRef<{ id: number; x: number; moved: boolean; from: number; lane: "text" | "captions" | "sfx" | "music" | null; mark: boolean; block: HTMLElement | null } | null>(null);
  const [band, setBand] = useState<{ a: number; b: number } | null>(null);
  // Phone: "Mark a part" sets the start; "End here" sets the end.
  const [markFrom, setMarkFrom] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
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
      return [{ n: index + 1, id: note.id, t, span, text: note.text }];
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
    drag.current = { id: event.pointerId, x: event.clientX, moved: false, from: at, lane: laneAt(event), mark: commenting && !scrub, block };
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
    if (state.mark) setBand({ a: Math.min(state.from, at), b: Math.max(state.from, at) });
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
    // A drag of under 0.3 s is a click: a note at that moment (the next second).
    const a = Math.min(state.from, at);
    const b = Math.max(state.from, at);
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

  // Compact on purpose: about 150px on a laptop and 120px on a phone, with the lane names beside the lanes.
  const sceneH = phone ? 36 : 44;
  const rulerH = phone ? 16 : 20;
  const laneGap = phone ? 3 : 4;
  const captionsH = phone ? 20 : 24;
  const soundH = phone ? 18 : 16;
  const hasSfx = timeline.sfx !== null && timeline.mode !== "captions";
  const sfxH = hasSfx ? (phone ? 26 : 24) : 0;
  // On a phone the music lane's 44 px touch area reaches below the lane, so the track keeps room for it.
  function markMusic() {
    if (!commenting) return;
    editor.startDraft({ t0: editor.clock.get(), t1: duration, lane: "music" }, "music");
  }
  const film = Boolean(timeline.frames && editor.frames) || Boolean(timeline.strip && editor.strip);
  const filmH = film ? (phone ? 24 : 30) : 0;
  const wave = timeline.wave;
  const waveH = wave ? (phone ? 16 : 20) : 0;
  const lanesEnd = rulerH + laneGap + sceneH + laneGap + captionsH + (hasSfx ? laneGap + sfxH : 0) + laneGap + soundH;
  const trackH = lanesEnd + (film ? laneGap + filmH : 0) + (wave ? laneGap + waveH : 0);
  const touchPad = phone ? 13 : 0;
  const lanesTop = rulerH + laneGap;
  const ticks = Array.from({ length: Math.floor(duration) + 1 }, (_, second) => second);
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

  return (
    <section id="editor-timeline" aria-label="Timeline" aria-busy={editor.busy || undefined} className="relative min-w-0 rounded-2xl border border-line bg-white">
      <div className="flex min-w-0 py-1.5">
        <div id="timeline-lane-labels" className={`shrink-0 text-ink ${phone ? "w-[26px] pl-1.5" : "w-28 pl-3"}`} style={{ paddingTop: lanesTop }}>
          <div className="flex items-center gap-1.5 text-[11px] leading-3 font-medium" style={{ height: sceneH }}>
            <Type aria-hidden="true" size={phone ? 14 : 13} className="shrink-0 text-muted" />
            {!phone && <span className="min-w-0"><span className="block truncate">On-screen text</span><span className="block text-[10px] font-normal text-muted">graphics</span></span>}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] leading-3 font-medium" style={{ height: captionsH, marginTop: laneGap }}>
            <Subtitles aria-hidden="true" size={phone ? 14 : 13} className="shrink-0 text-muted" />
            {!phone && <span className="min-w-0"><span className="block truncate">Captions</span><span className="block text-[10px] font-normal text-muted">what you say</span></span>}
          </div>
          {hasSfx && (
            <div id="timeline-lane-sfx" className="flex items-center gap-1.5 text-[11px] leading-3 font-medium" style={{ height: sfxH, marginTop: laneGap }}>
              <Sparkles aria-hidden="true" size={phone ? 13 : 12} className="shrink-0 text-muted" />
              {!phone && <span className="min-w-0"><span className="block truncate">Sound effects</span><span className="block truncate text-[10px] font-normal text-muted">pops and swooshes</span></span>}
            </div>
          )}
          <div className="flex items-center gap-1.5 text-[11px] leading-3 font-medium" style={{ height: soundH, marginTop: laneGap }}>
            <Music2 aria-hidden="true" size={phone ? 13 : 12} className="shrink-0 text-muted" />
            {!phone && <span>Music</span>}
          </div>
          {film && (
            <div className="flex items-center gap-1.5 text-[11px] leading-3 font-medium" style={{ height: filmH, marginTop: laneGap }}>
              <Film aria-hidden="true" size={phone ? 13 : 12} className="shrink-0 text-muted" />
              {!phone && <span>Video</span>}
            </div>
          )}
          {wave && (
            <div className="flex items-center gap-1.5 text-[11px] leading-3 font-medium" style={{ height: waveH, marginTop: laneGap }}>
              <AudioLines aria-hidden="true" size={phone ? 13 : 12} className="shrink-0 text-muted" />
              {!phone && <span>Audio</span>}
            </div>
          )}
        </div>
        <div className="relative min-w-0 flex-1">
          <div ref={scroller} onScroll={onScroll} className="overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]">
            <div
              className="relative touch-pan-x select-none"
              style={{ width: trackWidth + 2 * pad, height: trackH + touchPad, paddingInline: pad }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              <div id="timeline-ruler" aria-hidden="true" className="relative cursor-ew-resize" style={{ height: rulerH }}>
                {ticks.map((second) => (
                  <span key={second} className="absolute bottom-0 border-l border-line" style={{ left: second * pps, height: second % 5 === 0 ? rulerH - 2 : 5 }}>
                    {second % 5 === 0 && <span className="absolute top-0 left-1 text-[10px] leading-none text-muted tabular-nums">{clockText(second)}</span>}
                  </span>
                ))}
              </div>
              {phone && commenting && <span id="timeline-music-touch" aria-hidden="true" className="absolute inset-x-0" style={{ top: trackH - soundH - 13, height: 44 }} onClick={markMusic} />}
              <div id="timeline-scenes" role="group" aria-label="Text on screen" data-glow={glows("text") || undefined} className="relative rounded-lg data-[glow]:bg-lime-50" style={{ height: sceneH, marginTop: laneGap }}>
                {timeline.scenes.map((scene, index) => (
                  <SceneBlock
                    key={scene.id}
                    scene={scene}
                    index={index}
                    editor={editor}
                    left={scene.t0 * pps}
                    width={Math.max(MIN_BLOCK, (scene.t1 - scene.t0) * pps - 2)}
                    lane={sceneH}
                    selected={selected?.scene === scene.id}
                    touched={touchedScene(scene)}
                    fresh={freshScene(scene)}
                    glow={glows("text")}
                  />
                ))}
              </div>
              <div id="timeline-captions" role="group" aria-label="Captions, what you say" data-glow={glows("captions") || undefined} className="relative rounded-md data-[glow]:bg-lime-50" style={{ height: captionsH, marginTop: laneGap }}>
                <CaptionLane editor={editor} timeline={timeline} x={(t) => t * pps} pps={pps} touched={touchedWords} glow={glows("captions")} />
              </div>
              {hasSfx && (
                <div id="timeline-sfx" role="group" aria-label="Sound effects" className="relative rounded-md" style={{ height: sfxH, marginTop: laneGap }}>
                  <SfxLane editor={editor} timeline={timeline} x={(t) => t * pps} phone={phone} height={sfxH} />
                </div>
              )}
              <div
                id="timeline-sound"
                data-glow={glows("music") || undefined}
                className={`relative overflow-hidden rounded-full border ${musicBusy ? `${stripes} border-lime-400` : musicNew ? "border-lime-500 bg-lime-100" : musicPending ? "border-amber-500 bg-amber-100" : "border-transparent bg-surface"} ${glowClass}`}
                style={{ height: soundH, marginTop: laneGap }}
                title={musicLabel}
                onClick={markMusic}
              >
                <p className={phone ? "sr-only" : "truncate px-2 text-[10px] leading-[14px] text-stone-700"}>{musicLabel}</p>
              </div>
              {film && (
                <div id="timeline-film" aria-hidden="true" className="flex overflow-hidden rounded-md bg-surface" style={{ height: filmH, marginTop: laneGap }}>
                  <FilmLane editor={editor} timeline={timeline} pps={pps} height={filmH} />
                </div>
              )}
              {wave && <div id="timeline-wave" aria-hidden="true" className="rounded-md bg-surface" style={{ height: waveH, marginTop: laneGap }}><WaveLane wave={wave} /></div>}

              {pins.map((pin) => pin.span && (
                <div key={`band-${pin.n}`} id={`timeline-note-band-${pin.n}`} aria-hidden="true" className={`pointer-events-none absolute border-x-2 border-amber-500/70 bg-amber-300/10 ${editor.selectedNote === pin.id ? "bg-amber-300/20" : ""}`} style={{ top: lanesTop, left: pin.span.t0 * pps + pad, width: Math.max(4, (pin.span.t1 - pin.span.t0) * pps), height: trackH - lanesTop }} />
              ))}
              {draftAt && (
                <div id="timeline-draft-band" aria-hidden="true" className={`pointer-events-none absolute border-x-2 border-lime-600 ${stripes} opacity-80`} style={{ top: lanesTop, left: draftAt.t0 * pps + pad, width: Math.max(4, (draftAt.t1 - draftAt.t0) * pps), height: trackH - lanesTop }} />
              )}
              {band && (
                <div id="timeline-drag-band" aria-hidden="true" className="pointer-events-none absolute border-x-2 border-lime-600 bg-brand/30" style={{ top: lanesTop, left: band.a * pps + pad, width: Math.max(3, (band.b - band.a) * pps), height: trackH - lanesTop }}>
                  <span className="absolute bottom-full left-0 mb-px rounded-md bg-lime-600 px-1.5 text-[10px] leading-4 font-medium whitespace-nowrap text-white">{clockText(band.a)}–{clockText(band.b)}</span>
                </div>
              )}
              {markFrom !== null && <MarkBand editor={editor} from={markFrom} x={(t) => t * pps + pad} top={lanesTop} height={trackH - lanesTop} />}
              {showSelection && target && (
                <div id="timeline-selection" aria-hidden="true" className="pointer-events-none absolute border-x-2 border-lime-600 bg-brand/25" style={{ top: lanesTop, left: target.t0 * pps + pad, width: Math.max(3, (target.t1 - target.t0) * pps), height: trackH - lanesTop }}>
                  {!phone && <span className="absolute bottom-full left-0 mb-px rounded-md bg-lime-600 px-1.5 text-[10px] leading-4 font-medium whitespace-nowrap text-white">Selected {spanText(target.t0, target.t1)}</span>}
                </div>
              )}
              {busyRanges.map((range, index) => (
                <div key={`${range.t0}-${range.t1}`} id={`timeline-busy-${index + 1}`} aria-hidden="true" className={`pointer-events-none absolute border-x border-dashed border-lime-600 ${stripes}`} style={{ top: lanesTop, left: range.t0 * pps + pad, width: Math.max(4, (range.t1 - range.t0) * pps), height: trackH - lanesTop, opacity: 0.85 }}>
                  {index === 0 && <span className="absolute bottom-full left-0 mb-px rounded-md bg-lime-600 px-1.5 text-[10px] leading-4 font-medium whitespace-nowrap text-white">Changing…</span>}
                </div>
              ))}
              {fresh?.ranges.map((range, index) => (
                <Fragment key={`${range.t0}-${range.t1}`}>
                  <div id={`timeline-new-${index + 1}`} aria-hidden="true" className="pointer-events-none absolute rounded-md border-2 border-lime-600 bg-brand/15" style={{ top: lanesTop, left: range.t0 * pps + pad, width: Math.max(6, (range.t1 - range.t0) * pps), height: trackH - lanesTop }}>
                    <span className="absolute bottom-full left-0 mb-px rounded-md bg-brand px-1.5 text-[10px] leading-4 font-semibold text-brand-ink">New</span>
                  </div>
                  <span id={`timeline-pin-new-${index + 1}`} aria-hidden="true" className="pointer-events-none absolute z-20 grid -translate-x-1/2 place-items-center rounded-full bg-lime-700 text-[10px] font-semibold text-white" style={{ top: 0, left: range.t0 * pps + pad, width: rulerH, height: rulerH }}>{index + 1}</span>
                </Fragment>
              ))}
              {pins.map((pin) => (
                <div key={pin.n} className="absolute inset-y-0 z-20" style={{ left: pin.t * pps + pad }}>
                  <span aria-hidden="true" className="pointer-events-none absolute w-px -translate-x-1/2 bg-amber-500/80" style={{ top: rulerH, height: trackH - rulerH }} />
                  <button
                    id={`timeline-pin-${pin.n}`}
                    type="button"
                    data-pin=""
                    aria-label={`Note ${pin.n}, ${clockText(pin.t)}. Open it`}
                    onClick={() => editor.jumpNote(pin.id)}
                    className="absolute top-0 grid -translate-x-1/2 place-items-center rounded-full bg-amber-500 text-[10px] font-semibold text-white outline-none after:absolute after:-inset-3 focus-visible:ring-2 focus-visible:ring-ink"
                    style={{ width: rulerH, height: rulerH }}
                  >{pin.n}</button>
                </div>
              ))}
              <Playhead editor={editor} x={(t) => t * pps + pad} phone={phone} height={trackH} />
            </div>
            <Follow editor={editor} apply={follow} />
          </div>
          {phone && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-0.5 -translate-x-1/2 bg-ink" />}
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 pb-2 text-[11px] leading-4 text-muted">
        {phone ? (
          <>
            <span className="inline-flex items-center gap-1"><Type aria-hidden="true" size={11} />Text on screen</span>
            <span className="inline-flex items-center gap-1"><Subtitles aria-hidden="true" size={11} />Captions (what you say)</span>
            {hasSfx && <span className="inline-flex items-center gap-1"><Sparkles aria-hidden="true" size={11} />Sounds</span>}
            <span className="inline-flex items-center gap-1"><Music2 aria-hidden="true" size={11} />Music</span>
          </>
        ) : <span>{commenting ? "Drag on the timeline to mark a part" : "Tap any block to change it"}</span>}
        {!hasSfx && <span>Sound effects · not listed for this version</span>}
        {target && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] border-2 border-lime-600" />Selected</span>}
        {pins.length > 0 && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-amber-500" />Waiting to apply</span>}
        {phone && commenting && (
          <span className="ml-auto inline-flex items-center gap-2">
            {markFrom !== null && <button id="timeline-mark-cancel" type="button" onClick={() => setMarkFrom(null)} className="min-h-11 px-2 text-[13px] font-medium text-muted underline">Cancel</button>}
            <button id={markFrom === null ? "timeline-mark" : "timeline-mark-end"} type="button" onClick={markPart} className="inline-flex h-11 items-center rounded-full bg-ink px-4 text-[13px] font-medium text-white">{markFrom === null ? "Mark a part" : "End here"}</button>
          </span>
        )}
        {busyRanges.length > 0 && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-lime-400" />Being changed now</span>}
        {fresh && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-brand" />New in this version</span>}
      </p>
    </section>
  );
}
