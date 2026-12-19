"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { hitTest, hoverName } from "../_lib/notes";
import type { Box } from "../_lib/timeline";
import type { ChatEditor } from "./use-chat-editor";

// The engine lays every frame out on 1080 by 1920, so a box becomes percentages of the 9:16 player.
const W = 1080;
const H = 1920;

type Hover = { key: string; box: Box; name: string };

// What the pointer is over, found with the same hit test the pin uses. Mouse only (a touch has no hover), looked up at most
// once a frame, and the state changes only when the thing under the pointer changes, so moving inside one box costs nothing.
export function useHover(editor: ChatEditor, enabled: boolean) {
  const { timeline, clock } = editor;
  const [hover, setHover] = useState<Hover | null>(null);
  const spot = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef(0);

  const look = useCallback(() => {
    frame.current = 0;
    const at = spot.current;
    let next: Hover | null = null;
    if (at && timeline) {
      const hit = hitTest(timeline, clock.get(), at.x, at.y);
      const name = hoverName(hit);
      if (name && hit.box) next = { key: `${hit.element}:${hit.scene?.id ?? ""}:${Math.round(hit.box.y)}`, box: hit.box, name };
    }
    setHover((now) => (now?.key === next?.key ? now : next));
  }, [timeline, clock]);
  const soon = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(look);
  }, [look]);

  // While the video plays under a resting pointer, what it points at moves on.
  useEffect(() => (enabled ? clock.subscribe(() => { if (spot.current) soon(); }) : undefined), [enabled, clock, soon]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const onMove = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    spot.current = { x: ((event.clientX - rect.left) / rect.width) * W, y: ((event.clientY - rect.top) / rect.height) * H };
    soon();
  }, [soon]);
  const onLeave = useCallback(() => {
    spot.current = null;
    soon();
  }, [soon]);
  return { hover: enabled ? hover : null, onMove, onLeave };
}

// A thin outline and a small name over what the pointer is on. It takes no pointer events and sits in the same place as the
// pin's outline, so nothing moves; the name goes inside the box when the box touches the top of the video.
export function HoverOutline({ hover }: { hover: Hover | null }) {
  if (!hover) return null;
  const { box } = hover;
  return (
    <div
      id="player-hover"
      aria-hidden="true"
      className="pointer-events-none absolute z-[7] rounded-lg border border-white/90 shadow-[0_0_0_1px_rgb(0_0_0/0.35)]"
      style={{ left: `${(box.x / W) * 100}%`, top: `${(box.y / H) * 100}%`, width: `${(box.w / W) * 100}%`, height: `${(box.h / H) * 100}%` }}
    >
      <span className={`absolute left-0 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap text-white ${box.y < 60 ? "top-0.5 left-0.5" : "bottom-full mb-0.5"}`}>{hover.name}</span>
    </div>
  );
}
