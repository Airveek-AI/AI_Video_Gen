"use client";

import { Music2, Subtitles, Type } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { editTime, graphicText, mergeRanges, pathOfScene, spanText, type Lane, type Range } from "../_lib/edit-guide";
import { clock as clockText, wordAt, wordsIn, type Scene, type Timeline } from "../_lib/timeline";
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
            disabled={editor.readOnly}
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

  const { tray, applied, fresh, glow } = editor;
  const busyRanges = useMemo<Range[]>(() => (editor.busy && applied ? mergeRanges(applied.ranges) : []), [editor.busy, applied]);
  const musicBusy = editor.busy && applied !== null && applied.ops.some((op) => op.op === "music");
  const musicNew = fresh !== null && applied !== null && applied.ops.some((op) => op.op === "music");
  const pins = useMemo(() => {
    if (!timeline) return [];
    return tray.flatMap((item, index) => {
      const time = editTime(item.op, timeline);
      return time ? [{ n: index + 1, t: time.t0 }] : [];
    });
  }, [tray, timeline]);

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
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (phone || event.button !== 0 || (event.target as Element).closest("[data-block],[data-pin]")) return;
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

  // Compact on purpose: about 150px on a laptop and 120px on a phone, with the lane names beside the lanes.
  const sceneH = phone ? 36 : 44;
  const rulerH = phone ? 16 : 20;
  const laneGap = phone ? 3 : 4;
  const captionsH = phone ? 20 : 24;
  const soundH = phone ? 8 : 16;
  const trackH = rulerH + laneGap + sceneH + laneGap + captionsH + laneGap + soundH;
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
          <div className="flex items-center gap-1.5 text-[11px] leading-3 font-medium" style={{ height: soundH, marginTop: laneGap }}>
            <Music2 aria-hidden="true" size={phone ? 13 : 12} className="shrink-0 text-muted" />
            {!phone && <span>Music</span>}
          </div>
        </div>
        <div className="relative min-w-0 flex-1">
          <div ref={scroller} onScroll={onScroll} className="overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]">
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
              <div
                id="timeline-sound"
                data-glow={glows("music") || undefined}
                className={`relative overflow-hidden rounded-full border ${musicBusy ? `${stripes} border-lime-400` : musicNew ? "border-lime-500 bg-lime-100" : musicPending ? "border-amber-500 bg-amber-100" : "border-transparent bg-surface"} ${glowClass}`}
                style={{ height: soundH, marginTop: laneGap }}
                title={musicLabel}
              >
                <p className={phone ? "sr-only" : "truncate px-2 text-[10px] leading-[14px] text-stone-700"}>{musicLabel}</p>
              </div>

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
                    aria-label={`Change ${pin.n}, ${clockText(pin.t)}. Open it`}
                    onClick={() => editor.jump(pin.n - 1)}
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
            <span className="inline-flex items-center gap-1"><Music2 aria-hidden="true" size={11} />Music</span>
          </>
        ) : <span>Tap any block to change it</span>}
        {target && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] border-2 border-lime-600" />Selected</span>}
        {pins.length > 0 && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-amber-500" />Waiting to apply</span>}
        {busyRanges.length > 0 && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-lime-400" />Being changed now</span>}
        {fresh && <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-brand" />New in this version</span>}
      </p>
    </section>
  );
}
