"use client";

import { Pause, Play, RotateCcw, RotateCw, Volume2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { videoDriver } from "../_lib/player-driver";
import { clock as clockText, sceneAt } from "../_lib/timeline";
import type { LiveStatus } from "./live-player";
import { PlayerOutline } from "./player-outline";
import { PlayerPins } from "./player-pins";
import { TimelineLegend, usePhone } from "./timeline-strip";
import { ToolToggle } from "./tool-toggle";
import { useEditorTime, type ChatEditor } from "./use-chat-editor";

// The live player (and its code) is fetched only when the editor opens on a laptop with a sandbox set up.
const LivePlayer = dynamic(() => import("./live-player").then((module) => module.LivePlayer), { ssr: false });

const transport = "grid size-8 shrink-0 place-items-center rounded-[8px] text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-40 disabled:hover:bg-transparent max-md:size-11 max-md:text-ink";
// Laptop: the picture sits in a well (the stage colour) that takes all the height the timeline leaves; it is as tall as the well
// allows at 9:16 (minus 12px around it), never wider than the well. Phone: pinned, 28dvh tall.
const frame = "relative aspect-[9/16] shrink-0 overflow-hidden rounded-[6px] bg-stone-200 shadow-[0_1px_2px_rgb(0_0_0/0.08),0_12px_32px_-12px_rgb(0_0_0/0.35)] max-md:h-[25dvh] max-md:rounded-[8px] md:h-[min(calc(100cqh-1.5rem),calc((100cqw-1.5rem)*1.7778))]";
const badge = "pointer-events-none absolute top-2 left-2 z-10 max-w-[calc(100%-1rem)] truncate rounded-[4px] bg-black/70 px-2 py-1 text-[12px] leading-4 font-medium text-white";
const SLOW_MS = 4000;

type Connection = { saveData?: boolean; effectiveType?: string };
// The light preview is about 3 MB, so it loads whole, except on a saver or a slow link, where only the start loads.
function preloadFor(light: boolean): "auto" | "metadata" {
  if (!light) return "metadata";
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  if (connection?.saveData || connection?.effectiveType === "2g" || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "3g") return "metadata";
  return "auto";
}

// The time as text, written straight to the element at most every 80 ms (and once more when it stops), so a playing video does
// not re-render the player.
function useClockText(editor: ChatEditor) {
  const ref = useRef<HTMLSpanElement>(null);
  const { clock } = editor;
  useLayoutEffect(() => {
    let timer = 0;
    let last = 0;
    const write = () => {
      timer = 0;
      last = performance.now();
      if (ref.current) ref.current.textContent = clockText(clock.get());
    };
    const schedule = () => { if (!timer) timer = window.setTimeout(write, Math.max(0, 80 - (performance.now() - last))); };
    write();
    const stop = clock.subscribe(schedule);
    return () => { stop(); window.clearTimeout(timer); };
  }, [clock]);
  return ref;
}

// Laptop: "0:02" before the transport and "0:27" after it, as in a player; phone: "0:02 / 0:27" above it.
function Time({ editor, part }: { editor: ChatEditor; part: "now" | "total" | "both" }) {
  const now = useClockText(editor);
  const total = editor.timeline?.duration ?? editor.base?.resultSeconds ?? 0;
  if (part === "total") return <p aria-hidden="true" className="w-11 shrink-0 text-[13px] leading-4 font-medium text-muted tabular-nums">{clockText(total)}</p>;
  return (
    <p id="editor-time" role="timer" aria-label="Playback time" className={`shrink-0 text-[13px] leading-4 font-medium text-muted tabular-nums ${part === "now" ? "w-11 text-right" : ""}`}>
      <span ref={now} className="text-ink" /><span className={part === "now" ? "sr-only" : ""}> / {clockText(total)}</span>
    </p>
  );
}

// "v2 · change in 1 s" until the playhead reaches the first changed part.
function ChangeBadge({ editor }: { editor: ChatEditor }) {
  const first = editor.fresh && !editor.fresh.whole ? editor.fresh.ranges[0]?.t0 : undefined;
  const left = useSyncExternalStore(
    editor.clock.subscribe,
    () => (first === undefined ? 0 : Math.max(0, Math.ceil(first - editor.clock.get()))),
    () => 0,
  );
  if (first !== undefined && left > 0) return <p className={`${badge} bg-brand text-brand-ink`}>{editor.label} · change in {left} s</p>;
  // The version is shown from its live preview while its final file is still being made.
  return editor.finalPending ? <p id="live-final-pending" className={`${badge} bg-brand text-brand-ink`}>Showing now · final file on its way</p> : null;
}

// The picture of the graphic on screen, shown until the first video frame is there.
function Placeholder({ editor }: { editor: ChatEditor }) {
  const { frames, timeline } = editor;
  const time = useEditorTime(editor);
  if (!frames || !timeline?.frames) return null;
  const scene = sceneAt(timeline, time) ?? timeline.scenes[0];
  const at = scene ? Math.max(0, timeline.scenes.indexOf(scene)) : 0;
  const count = timeline.frames.at.length;
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 bg-cover"
      style={{ backgroundImage: `url(${frames})`, backgroundSize: `${count * 100}% 100%`, backgroundPosition: `${count > 1 ? (at / (count - 1)) * 100 : 0}% 0`, backgroundRepeat: "no-repeat" }}
    />
  );
}

// `note` is said on the video while a change is being made, e.g. "Playing v1 · v2 on its way".
type Props = { editor: ChatEditor; note?: string; next: string };

// The editor's own player: one native video (the light preview when there is one), no native controls, and a playhead the timeline can follow.
export function EditorPlayer({ editor, note, next }: Props) {
  const { player, src, light, base, videoRef, bindDriver, startAt, consumeStart, seek } = editor;
  const phone = usePhone();
  const [failedLink, setFailedLink] = useState<string | null>(null);
  // The link of the version being left stays in the element while the next one loads, so the element is never replaced.
  const [held, setHeld] = useState<string | null>(null);
  if (src && src !== held) setHeld(src);
  const shown = src ?? (editor.linkFailed ? null : held);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [slowSrc, setSlowSrc] = useState<string | null>(null);
  // "Tap for sound" and "Play your change" belong to the version they were shown for; another version never inherits them.
  const [soundOffFor, setSoundOffFor] = useState<string | null>(null);
  const [blockedAt, setBlockedAt] = useState<{ id: string | null; at: number } | null>(null);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>({ ready: false, sounds: false });
  const liveOn = editor.live.mode === "ready";
  const reloads = useRef({ light: 0, full: 0 });
  const baseId = base?.id ?? null;
  const soundOff = soundOffFor !== null && soundOffFor === baseId;
  const blocked = blockedAt && blockedAt.id === baseId ? blockedAt.at : null;
  useEffect(() => {
    reloads.current = { light: 0, full: 0 };
  }, [baseId]);

  // The editor's seek, play and pause reach the preview video through this (the live player registers its own).
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    return bindDriver(videoDriver(element));
  }, [videoRef, bindDriver, shown, liveOn]);

  // The playhead follows each painted frame when the browser can say so, else the media clock.
  useEffect(() => {
    const element = videoRef.current;
    if (!element || !shown) return;
    let frameHandle = 0;
    let rafHandle = 0;
    const withFrames = typeof element.requestVideoFrameCallback === "function";
    const onFrame = () => {
      player.onTime(element.currentTime);
      frameHandle = element.requestVideoFrameCallback(onFrame);
    };
    const tick = () => {
      player.onTime(element.currentTime);
      if (!element.paused && !element.ended) rafHandle = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      player.onPlaying(true);
      setBlockedAt(null);
      if (!withFrames) rafHandle = requestAnimationFrame(tick);
    };
    const onPause = () => {
      player.onPlaying(false);
      player.onTime(element.currentTime);
    };
    const onSeeked = () => player.onTime(element.currentTime);
    if (withFrames) frameHandle = element.requestVideoFrameCallback(onFrame);
    element.addEventListener("play", onPlay);
    element.addEventListener("pause", onPause);
    element.addEventListener("ended", onPause);
    element.addEventListener("seeked", onSeeked);
    element.addEventListener("timeupdate", onSeeked);
    return () => {
      if (withFrames) element.cancelVideoFrameCallback(frameHandle);
      cancelAnimationFrame(rafHandle);
      element.removeEventListener("play", onPlay);
      element.removeEventListener("pause", onPause);
      element.removeEventListener("ended", onPause);
      element.removeEventListener("seeked", onSeeked);
      element.removeEventListener("timeupdate", onSeeked);
    };
  }, [videoRef, player, shown]);

  // Closing the editor (or the element being replaced) lets go of that video and its memory. The element is captured here, so a newer one is never blanked.
  const mounted = Boolean(shown) && !(failedLink !== null && failedLink === shown);
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    return () => {
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
  }, [videoRef, mounted]);

  // "Your connection is slow" only if the first frame has not come after 4 s.
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setSlowSrc(shown), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);

  // A new version that landed starts by itself, 1.5 s before its first change. Sound first; if the browser says no, muted with a button; if that is refused too, a button.
  useEffect(() => {
    const element = videoRef.current;
    if (startAt === null || !element || !src) return;
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      element.muted = false;
      setSoundOffFor(null);
      seek(startAt);
      try {
        await element.play();
      } catch {
        element.muted = true;
        try {
          await element.play();
          if (!cancelled) setSoundOffFor(baseId);
        } catch {
          element.muted = false;
          if (!cancelled) setBlockedAt({ id: baseId, at: startAt });
        }
      }
      if (!cancelled) consumeStart();
    };
    if (element.readyState >= 1 && element.currentSrc === src) void run();
    else element.addEventListener("loadedmetadata", run, { once: true });
    return () => {
      cancelled = true;
      element.removeEventListener("loadedmetadata", run);
    };
  }, [startAt, src, videoRef, seek, consumeStart, baseId]);

  function onError() {
    if (!shown) return;
    // First a fresh signed link (the old one may have expired); only then, for the light preview, the full file.
    const key = light ? "light" : "full";
    if (reloads.current[key] < 1) {
      reloads.current[key] += 1;
      player.renewLink();
      return;
    }
    if (light) {
      editor.fallBackToFull();
      return;
    }
    setFailedLink(shown);
  }

  const linksMissing = editor.linkFailed && !src;
  const unavailable = linksMissing || (failedLink !== null && failedLink === shown);
  const ready = liveOn ? liveStatus.ready && liveStatus.sounds : Boolean(shown) && !unavailable;
  const loaded = loadedSrc === shown;
  const slow = ready && !loaded && slowSrc === shown;
  const step = (seconds: number) => editor.seek(Math.max(0, editor.clock.get() + seconds));

  // What sits over the film, whichever player is under it: outline, pins, and one badge.
  const showing = liveOn && editor.live.shown.size > 0;
  const overlays = (
    <>
      <PlayerOutline editor={editor} />
      <PlayerPins editor={editor} next={next} />
      {note && <p id="player-note" className={`${badge} bg-black/70`}>{note}</p>}
      {!note && showing && <p id="live-showing" className={`${badge} bg-brand text-brand-ink`}>Showing now · not saved yet{editor.live.approx ? " · zoom is close, not exact" : ""}</p>}
      {!note && !showing && <ChangeBadge editor={editor} />}
    </>
  );
  return (
    <div id="editor-player" className="flex min-w-0 flex-col md:min-h-0 md:flex-1 max-md:flex-row max-md:items-stretch max-md:gap-3">
      <div className="relative shrink-0 md:m-2 md:mb-0 md:min-h-0 md:flex-1 md:rounded-[8px] md:bg-stage md:[container-type:size]">
      <div className="md:absolute md:inset-0 md:grid md:place-items-center">
      <div className={frame}>
        {liveOn ? (
          <>
            <LivePlayer key={baseId} editor={editor} poster={editor.live.poster} onStatus={setLiveStatus} />
            <div
              id="live-click-layer"
              aria-hidden="true"
              className="absolute inset-0 z-[1] cursor-pointer"
              onClick={editor.tool === "comment" && editor.status === "ready" ? undefined : editor.toggle}
            />
            {overlays}
          </>
        ) : Boolean(shown) && !unavailable ? (
          <>
            {!loaded && <Placeholder editor={editor} />}
            <video
              id="editor-video"
              ref={videoRef}
              src={shown ?? undefined}
              preload={preloadFor(light)}
              playsInline
              aria-label={base?.title ?? "Video"}
              className={`relative size-full cursor-pointer object-contain ${loaded ? "bg-black" : "bg-transparent"}`}
              onClick={editor.tool === "comment" && editor.status === "ready" ? undefined : editor.toggle}
              onError={onError}
              onLoadedData={() => setLoadedSrc(shown)}
              onLoadedMetadata={(event) => {
                // A renewed link starts over; return to where the creator was.
                const at = editor.clock.get();
                if (at > 0) event.currentTarget.currentTime = at;
              }}
            />
            {overlays}
            {slow && <p role="status" className="absolute inset-x-2 bottom-2 z-10 rounded-lg bg-black/70 px-2.5 py-1.5 text-center text-[12px] leading-4 text-white">Your connection is slow. The preview is still loading.</p>}
            {blocked !== null && (
              <button
                id="player-play-change"
                type="button"
                onClick={() => {
                  const element = videoRef.current;
                  if (!element) return;
                  element.currentTime = blocked;
                  void element.play().catch(() => undefined);
                  setBlockedAt(null);
                }}
                className="absolute inset-x-3 bottom-3 z-10 inline-flex h-11 items-center justify-center gap-2 rounded-[8px] bg-brand px-4 text-[14px] font-medium text-brand-ink shadow-[0_8px_24px_-8px_rgb(0_0_0/0.35)] hover:bg-brand-hover"
              >
                <Play aria-hidden="true" size={18} />Play your change ({clockText(blocked)})
              </button>
            )}
            {soundOff && (
              <button
                id="player-unmute"
                type="button"
                onClick={() => {
                  if (videoRef.current) videoRef.current.muted = false;
                  setSoundOffFor(null);
                }}
                className="absolute right-2 bottom-2 z-10 inline-flex h-11 items-center gap-1.5 rounded-[8px] bg-black/75 px-3.5 text-[13px] font-medium text-white hover:bg-black"
              >
                <Volume2 aria-hidden="true" size={15} />Tap for sound
              </button>
            )}
          </>
        ) : (
          <div className="grid size-full place-items-center p-4 text-center">
            {unavailable ? (
              <div className="flex flex-col items-center gap-3">
                <p role="alert" className="text-sm text-red-700">Couldn’t load your video.</p>
                <button type="button" className="h-11 rounded-[8px] bg-panel px-4 text-[13px] font-medium hover:bg-line md:h-9" onClick={() => { reloads.current = { light: 0, full: 0 }; setFailedLink(null); player.renewLink(); }}>Try again</button>
              </div>
            ) : <span className="sr-only" role="status">Loading the video</span>}
          </div>
        )}
      </div>
      </div>
      </div>
      {/* Laptop: tools left, "0:02 ⟲ ▶ ⟳ 0:27" centred under the picture, what the timeline marks mean right. Phone: a column beside the video. */}
      <div className="grid h-12 w-full min-w-0 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-3 max-md:flex max-md:h-auto max-md:flex-1 max-md:flex-col max-md:justify-center max-md:gap-3 max-md:px-0">
        <div className="flex min-w-0 justify-start max-md:order-last">{editor.status === "ready" && <ToolToggle editor={editor} />}</div>
        <div className="flex items-center gap-1 max-md:flex-col max-md:gap-2">
          {phone ? <Time editor={editor} part="both" /> : <Time editor={editor} part="now" />}
          <div className="flex items-center gap-1 max-md:gap-2">
            <button id="editor-step-back" type="button" aria-label="Back 1 second" title="Back 1 second (⇧←)" className={transport} disabled={!ready} onClick={() => step(-1)}><RotateCcw aria-hidden="true" size={15} /></button>
            <button id="editor-play" type="button" aria-label={editor.playing ? "Pause" : "Play"} title={editor.playing ? "Pause (Space)" : "Play (Space)"} className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-white outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-panel disabled:opacity-40 max-md:size-12" disabled={!ready} onClick={editor.toggle}>
              {editor.playing ? <Pause aria-hidden="true" size={15} className="fill-current" /> : <Play aria-hidden="true" size={15} className="translate-x-px fill-current" />}
            </button>
            <button id="editor-step-forward" type="button" aria-label="Forward 1 second" title="Forward 1 second (⇧→)" className={transport} disabled={!ready} onClick={() => step(1)}><RotateCw aria-hidden="true" size={15} /></button>
          </div>
          {!phone && <Time editor={editor} part="total" />}
        </div>
        <p className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-0.5 overflow-hidden text-[12px] leading-4 text-muted max-md:hidden"><TimelineLegend editor={editor} /></p>
      </div>
    </div>
  );
}
