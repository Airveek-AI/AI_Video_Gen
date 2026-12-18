"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { clock as clockText, labelOf, wordsIn, type Scene, type Timeline } from "../_lib/timeline";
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

function SceneBlock({ scene, editor, left, width, strip, selected, lane }: { scene: Scene; editor: ChatEditor; left: number; width: number; strip: { tiles: number; every: number; w: number; h: number } | null; selected: boolean; lane: number }) {
  const label = labelOf(scene);
  const wide = width >= 64;
  const scale = strip ? lane / strip.h : 1;
  const tile = strip ? Math.min(strip.tiles - 1, Math.floor(scene.t0 / strip.every)) : 0;
  return (
    <button
      id={`scene-block-${scene.id}`}
      type="button"
      data-block=""
      aria-pressed={selected}
      aria-label={`Scene ${scene.n}, ${label || scene.type}, ${clockText(scene.t0)} to ${clockText(scene.t1)}`}
      disabled={editor.readOnly}
      onClick={() => editor.selectScene(scene.id)}
      className={`absolute top-0 flex h-full min-w-0 items-center gap-1.5 overflow-hidden rounded-lg border text-left text-[12px] leading-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-ink disabled:cursor-default ${sceneColorOf(scene.type)} ${selected ? "ring-2 ring-ink" : ""}`}
      style={{ left, width, minWidth: MIN_BLOCK }}
    >
      {editor.strip && strip && wide && (
        <span aria-hidden="true" className="h-full shrink-0 bg-no-repeat" style={{ width: strip.w * scale, backgroundImage: `url(${editor.strip})`, backgroundSize: `${strip.w * strip.tiles * scale}px ${lane}px`, backgroundPosition: `${-tile * strip.w * scale}px 0` }} />
      )}
      <span className={`min-w-0 px-1.5 ${wide ? "" : "sr-only"}`}>
        <span className="block truncate font-medium">{scene.n}{label ? ` · ${label}` : ""}</span>
      </span>
    </button>
  );
}

function CaptionLane({ editor, timeline, x }: { editor: ChatEditor; timeline: Timeline; x: (t: number) => number }) {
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
        const selected = editor.selection?.kind === "words" && editor.selection.a === block.a && editor.selection.b === block.b;
        return (
          <button
            key={block.a}
            id={`caption-block-${block.a}`}
            type="button"
            data-block=""
            aria-pressed={selected}
            aria-label={`Caption ${block.text}, ${clockText(block.t0)}`}
            disabled={editor.readOnly}
            onClick={() => editor.selectWords(block.a, block.b)}
            className={`absolute top-0 h-full min-w-0 overflow-visible rounded-md border border-line bg-white px-1.5 text-left text-[11px] leading-[26px] outline-none after:absolute after:inset-x-0 after:-inset-y-2 focus-visible:ring-2 focus-visible:ring-brand-ink disabled:cursor-default ${selected ? "ring-2 ring-ink" : ""}`}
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

export function TimelineStrip({ editor }: { editor: ChatEditor }) {
  const timeline = editor.timeline;
  const phone = usePhone();
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // The scrollLeft this component last set itself; a different value means the creator is scrolling.
  const ownScroll = useRef(0);
  const seekFrame = useRef(0);
  const drag = useRef<{ id: number; x: number; moved: boolean } | null>(null);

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

  if (!timeline) return null;
  const strip = timeline.strip;
  const selected = editor.selection;
  const target = editor.target;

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
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (phone || event.button !== 0 || (event.target as Element).closest("[data-block]")) return;
    drag.current = { id: event.pointerId, x: event.clientX, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    editor.pause();
    editor.seek(timeAt(event));
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    if (!state.moved && Math.abs(event.clientX - state.x) < DRAG_PX) return;
    state.moved = true;
    seekSoon(timeAt(event), true);
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(seekFrame.current);
    editor.seek(timeAt(event));
  }

  // Compact on purpose: the ruler and the two lanes take about 120px on a laptop and 90px on a phone, and the sound is a thin line.
  const sceneH = phone ? 32 : 40;
  const rulerH = phone ? 14 : 20;
  const laneGap = phone ? 3 : 4;
  const captionsH = phone ? 18 : 24;
  const soundH = phone ? 6 : 12;
  const trackH = rulerH + laneGap + sceneH + laneGap + captionsH + laneGap + soundH;
  const ticks = Array.from({ length: Math.floor(duration) + 1 }, (_, second) => second);
  const sound = timeline.sound;
  const musicOff = timeline.settings?.music === false || sound === null;

  return (
    <section id="editor-timeline" aria-label="Timeline" aria-busy={editor.busy || undefined} className={`relative min-w-0 rounded-2xl border border-line bg-white ${editor.busy ? "opacity-60" : ""}`}>
      <div ref={scroller} onScroll={onScroll} className="overflow-x-auto overflow-y-hidden overscroll-x-contain py-1.5 [scrollbar-width:thin]">
        <div
          className="relative touch-pan-x select-none"
          style={{ width: trackWidth + 2 * pad, height: trackH, paddingInline: pad }}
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
          <div id="timeline-scenes" role="group" aria-label="Scenes" className="relative" style={{ height: sceneH, marginTop: laneGap }}>
            {timeline.scenes.map((scene) => (
              <SceneBlock
                key={scene.id}
                scene={scene}
                editor={editor}
                left={scene.t0 * pps}
                width={Math.max(MIN_BLOCK, (scene.t1 - scene.t0) * pps - 2)}
                strip={strip}
                selected={selected?.scene === scene.id}
                lane={sceneH}
              />
            ))}
          </div>
          <div id="timeline-captions" role="group" aria-label="Captions" className="relative" style={{ height: captionsH, marginTop: laneGap }}>
            <CaptionLane editor={editor} timeline={timeline} x={(t) => t * pps} />
          </div>
          <div id="timeline-sound" className="relative overflow-hidden rounded-full bg-surface" style={{ height: soundH, marginTop: laneGap }} title={musicOff ? "No music" : `Music: ${sound?.auto ? "auto · " : ""}${sound?.music ?? ""}`}>
            <p className="sr-only">{musicOff ? "No music" : `Music: ${sound?.auto ? "auto · " : ""}${sound?.music ?? ""}`}</p>
          </div>
          {target && (
            <div aria-hidden="true" className="pointer-events-none absolute rounded-md bg-brand/25" style={{ top: rulerH + 4, left: target.t0 * pps + pad, width: Math.max(2, (target.t1 - target.t0) * pps), height: trackH - rulerH - 4 }} />
          )}
          <Playhead editor={editor} x={(t) => t * pps + pad} phone={phone} height={trackH} />
        </div>
        <Follow editor={editor} apply={follow} />
      </div>
      {phone && <div aria-hidden="true" className="pointer-events-none absolute inset-y-1.5 left-1/2 z-10 w-0.5 -translate-x-1/2 bg-ink" />}
    </section>
  );
}
