"use client";

import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clock as clockText } from "../_lib/timeline";
import { useEditorTime, type ChatEditor } from "./use-chat-editor";

const roundButton = "grid size-10 max-md:size-9 shrink-0 place-items-center rounded-full text-ink hover:bg-surface disabled:text-muted";
// Laptop: as wide as the editor's first row allows at 9:16 (its height minus the 3rem controls row), never more than 42% of its width.
// Phone: pinned, 30dvh tall.
const frame = "relative aspect-[9/16] shrink-0 overflow-hidden rounded-2xl bg-surface max-md:h-[30dvh] md:w-[min(calc((100cqh_-_3rem)_*_0.5625),42cqw)]";

function Time({ editor }: { editor: ChatEditor }) {
  const time = useEditorTime(editor);
  const total = editor.timeline?.duration ?? editor.base?.resultSeconds ?? 0;
  return (
    <p id="editor-time" role="timer" aria-label="Playback time" className="min-w-[5.5rem] shrink-0 text-center text-[13px] tabular-nums text-muted">
      {clockText(time)} / {clockText(total)}
    </p>
  );
}

// The editor's own player: the signed link, no native controls, and a playhead the timeline can follow.
export function EditorPlayer({ editor }: { editor: ChatEditor }) {
  const { player, watch, base, videoRef } = editor;
  const [failedLink, setFailedLink] = useState<string | null>(null);
  const reloads = useRef(0);

  // The playhead follows each painted frame when the browser can say so, else the media clock.
  useEffect(() => {
    const element = videoRef.current;
    if (!element || !watch) return;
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
  }, [videoRef, player, watch]);

  function onError() {
    if (!watch) return;
    if (reloads.current >= 1) {
      setFailedLink(watch);
      return;
    }
    reloads.current += 1;
    player.renewLink();
  }

  const unavailable = failedLink !== null && failedLink === watch;
  const ready = Boolean(watch) && !unavailable;
  const step = (seconds: number) => editor.seek(Math.max(0, editor.clock.get() + seconds));

  return (
    <div id="editor-player" className="flex min-w-0 flex-col items-center gap-2 max-md:gap-0.5">
      <div className={frame}>
        {ready ? (
          <video
            id="editor-video"
            ref={videoRef}
            key={watch}
            src={watch ?? undefined}
            preload="auto"
            playsInline
            aria-label={base?.title ?? "Video"}
            className="size-full cursor-pointer bg-black object-contain"
            onClick={editor.toggle}
            onError={onError}
            onLoadedMetadata={(event) => {
              // A renewed link starts over; return to where the creator was.
              const at = editor.clock.get();
              if (at > 0) event.currentTarget.currentTime = at;
            }}
          />
        ) : (
          <div className="grid size-full place-items-center p-4 text-center">
            {unavailable ? (
              <div className="flex flex-col items-center gap-3">
                <p role="alert" className="text-sm text-red-700">Couldn’t load your video.</p>
                <button type="button" className="h-10 rounded-full bg-white px-4 text-[13px] font-medium hover:bg-line" onClick={() => { reloads.current = 0; setFailedLink(null); player.renewLink(); }}>Try again</button>
              </div>
            ) : <span className="sr-only" role="status">Loading the video</span>}
          </div>
        )}
      </div>
      <div className="flex h-10 shrink-0 items-center max-md:h-9 justify-center gap-1">
        <button id="editor-step-back" type="button" aria-label="Back 1 second" title="Back 1 second" className={roundButton} disabled={!ready} onClick={() => step(-1)}><RotateCcw aria-hidden="true" size={18} /></button>
        <button id="editor-play" type="button" aria-label={editor.playing ? "Pause" : "Play"} title={editor.playing ? "Pause" : "Play"} className={`${roundButton} bg-brand text-brand-ink hover:bg-brand-hover`} disabled={!ready} onClick={editor.toggle}>
          {editor.playing ? <Pause aria-hidden="true" size={20} /> : <Play aria-hidden="true" size={20} />}
        </button>
        <button id="editor-step-forward" type="button" aria-label="Forward 1 second" title="Forward 1 second" className={roundButton} disabled={!ready} onClick={() => step(1)}><RotateCw aria-hidden="true" size={18} /></button>
        <Time editor={editor} />
      </div>
    </div>
  );
}
