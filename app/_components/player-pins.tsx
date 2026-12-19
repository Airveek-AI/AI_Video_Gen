"use client";

import { useState } from "react";
import { isPin } from "../_lib/notes";
import { useEditorTime, type ChatEditor } from "./use-chat-editor";
import { HoverOutline, useHover } from "./player-hover";
import { usePhone } from "./timeline-strip";

// The engine lays every frame out on 1080 by 1920, so a point becomes a percentage of the 9:16 player.
const W = 1080;
const H = 1920;
const NEAR = 0.25;

const dot = "absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-note text-[12px] font-semibold text-stone-950 tabular-nums shadow-[0_2px_8px_rgb(0_0_0/0.35)] ring-2 ring-white";

// Other notes' pins show only while the playhead is within a quarter of a second of their time (a selected note's pin stays).
function Pins({ editor }: { editor: ChatEditor }) {
  const time = useEditorTime(editor);
  const { notes, selectedNote, draft } = editor;
  return (
    <>
      {notes.map((note, index) => {
        const at = note.at;
        if (!isPin(at) || draft?.editing === note.id) return null;
        if (Math.abs(at.t - time) > NEAR && !(selectedNote === note.id && Math.abs(at.t - time) < 1)) return null;
        return (
          <button
            key={note.id}
            id={`player-pin-${index + 1}`}
            type="button"
            aria-label={`Note ${index + 1}: ${note.text}`}
            onClick={() => editor.jumpNote(note.id)}
            className={`${dot} z-[7] outline-none after:absolute after:-inset-2.5 focus-visible:ring-ink ${selectedNote === note.id ? "scale-110 ring-ink" : ""}`}
            style={{ left: `${(at.x / W) * 100}%`, top: `${(at.y / H) * 100}%` }}
          >{index + 1}</button>
        );
      })}
    </>
  );
}

// The layer over the video. In Comment mode a click (or tap) drops a note where it landed; in Select mode there is no layer
// and the video plays and pauses as before. Nothing here is a canvas: pins are plain positioned elements.
// `next` is the label of the version being made ("v2"), for the line shown while it is.
export function PlayerPins({ editor, next }: { editor: ChatEditor; next: string }) {
  const phone = usePhone();
  const { tool, canNote, draft, notes, status } = editor;
  // The hint goes for good after the first pin.
  const [seen, setSeen] = useState(false);
  if (draft && !seen) setSeen(true);
  const hovering = useHover(editor, tool === "comment" && canNote && !draft && status === "ready");
  if (status !== "ready") return null;
  const commenting = tool === "comment";
  const draftPin = draft && isPin(draft.at) ? draft.at : null;
  const draftNumber = draft?.editing ? notes.findIndex((note) => note.id === draft.editing) + 1 : notes.length + 1;
  const hint = !commenting ? null : !canNote ? `You can add notes when ${next} is ready.` : !seen && notes.length === 0 ? (phone ? "Tap the video to add a note" : "Click on the video to add a note") : null;

  return (
    <>
      {commenting && canNote && (
        <div
          id="player-comment-layer"
          aria-hidden="true"
          className="absolute inset-0 z-[6] cursor-crosshair touch-manipulation"
          onPointerMove={hovering.onMove}
          onPointerLeave={hovering.onLeave}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) return;
            editor.pinVideo(((event.clientX - rect.left) / rect.width) * W, ((event.clientY - rect.top) / rect.height) * H);
          }}
        />
      )}
      <HoverOutline hover={hovering.hover} />
      <Pins editor={editor} />
      {draftPin && draftNumber > 0 && (
        <span aria-hidden="true" className={`${dot} z-[8] pointer-events-none ring-2 ring-white`} style={{ left: `${(draftPin.x / W) * 100}%`, top: `${(draftPin.y / H) * 100}%` }}>
          <span className="absolute inset-0 rounded-full bg-note/60 motion-safe:animate-ping" />
          <span className="relative">{draftNumber}</span>
        </span>
      )}
      {hint && (
        <p id="player-comment-hint" role="status" className="pointer-events-none absolute inset-x-2 bottom-2 z-[9] mx-auto w-fit max-w-[calc(100%-1rem)] rounded-[8px] bg-black/75 px-2.5 py-1.5 text-center text-[12px] leading-4 font-medium text-white backdrop-blur-sm">{hint}</p>
      )}
    </>
  );
}
