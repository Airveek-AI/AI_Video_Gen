"use client";

import { useCallback, useSyncExternalStore } from "react";
import { editTime } from "../_lib/edit-guide";
import { ELEMENT_NAMES, hitTest, isPin } from "../_lib/notes";
import { sceneAt, type Box } from "../_lib/timeline";
import type { ChatEditor } from "./use-chat-editor";

// The engine lays every frame out on 1080 by 1920, so a box becomes percentages of the 9:16 player.
const W = 1080;
const H = 1920;
// Caption boxes only carry their height and top; the pill is about as wide as the safe area.
const CAPTION_X = 40;
const CAPTION_W = 1000;

type Outline = { key: string; box: Box; label: string; short: string; pending: boolean };

// What to outline at time `t`: a graphic or caption with a waiting change (orange), else the one the creator picked (lime).
function outlineAt(editor: Pick<ChatEditor, "timeline" | "tray" | "selection" | "playing" | "draft" | "notes" | "selectedNote">, t: number): Outline | null {
  const { timeline, tray, selection, draft, notes, selectedNote } = editor;
  if (!timeline) return null;

  // A pin being written, or the pin of the selected note: the thing it points at, named like the "On:" line ("Caption" for captions).
  const pinned = draft ? draft.at : notes.find((note) => note.id === selectedNote)?.at ?? null;
  if (isPin(pinned) && Math.abs(t - pinned.t) <= 0.5) {
    const hit = draft && draft.hit && isPin(draft.at) ? draft.hit : hitTest(timeline, pinned.t, pinned.x, pinned.y);
    if (hit.box) {
      const name = hit.element === "captions" ? "Caption" : ELEMENT_NAMES[hit.element];
      return { key: `pin:${hit.element}:${hit.scene?.id ?? ""}:${Math.round(hit.box.y)}`, box: hit.box, label: name, short: name, pending: false };
    }
  }

  const scene = sceneAt(timeline, t);
  if (scene?.box) {
    const index = tray.findIndex((item) => "at" in item.op && item.op.at === scene.words);
    if (index >= 0) return { key: `p${index}:${scene.id}`, box: scene.box, label: `${index + 1} · Changes after Apply`, short: `${index + 1} · after Apply`, pending: true };
    if (selection?.kind === "scene" && selection.scene === scene.id) return { key: `s:${scene.id}`, box: scene.box, label: "This text", short: "This text", pending: false };
  }

  const caption = timeline.captions?.boxes.find((box) => t >= box.t0 && t < box.t1);
  if (caption) {
    const box = { x: CAPTION_X, y: caption.y, w: CAPTION_W, h: caption.h };
    const index = tray.findIndex((item) => {
      if (item.op.op !== "fix" && item.op.op !== "highlight") return false;
      const time = editTime(item.op, timeline);
      return time !== null && t >= time.t0 && t < time.t1 + 0.3;
    });
    if (index >= 0) return { key: `pc${index}`, box, label: `${index + 1} · Changes after Apply`, short: `${index + 1} · after Apply`, pending: true };
    if (selection?.kind === "words") {
      const time = editTime({ op: "highlight", words: selection.a === selection.b ? String(selection.a) : `${selection.a}-${selection.b}`, on: true }, timeline);
      if (time && t >= time.t0 && t < time.t1 + 0.3) return { key: `sc:${selection.a}`, box, label: "Captions", short: "Captions", pending: false };
    }
  }
  return null;
}

// A box drawn over the paused video. It is only a hint, so it never takes a tap and it hides while the video plays.
export function PlayerOutline({ editor }: { editor: ChatEditor }) {
  const { timeline, tray, selection, playing, clock, draft, notes, selectedNote } = editor;
  const read = useCallback(() => (playing ? "" : outlineAt({ timeline, tray, selection, playing, draft, notes, selectedNote }, clock.get())?.key ?? ""), [timeline, tray, selection, playing, clock, draft, notes, selectedNote]);
  const key = useSyncExternalStore(clock.subscribe, read, () => "");
  if (!key) return null;
  const outline = outlineAt({ timeline, tray, selection, playing, draft, notes, selectedNote }, clock.get());
  if (!outline) return null;
  const { box } = outline;
  const tone = outline.pending ? "border-amber-500 text-white" : "border-brand text-brand-ink";
  const chip = outline.pending ? "bg-amber-500 text-white" : "bg-brand text-brand-ink";
  return (
    <div
      id="player-outline"
      aria-hidden="true"
      className={`pointer-events-none absolute rounded-lg border-2 ${tone}`}
      style={{ left: `${(box.x / W) * 100}%`, top: `${(box.y / H) * 100}%`, width: `${(box.w / W) * 100}%`, height: `${(box.h / H) * 100}%` }}
    >
      <span className={`absolute bottom-full left-0 mb-0.5 rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap ${chip}`}>
        <span className="max-md:hidden">{outline.label}</span>
        <span className="md:hidden">{outline.short}</span>
      </span>
    </div>
  );
}
