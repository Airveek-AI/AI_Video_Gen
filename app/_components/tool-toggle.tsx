"use client";

import { MessageSquarePlus, MousePointer2 } from "lucide-react";
import type { ChatEditor } from "./use-chat-editor";

// Two labelled segments on a track; the pressed one is lifted. The key is shown beside the name on a laptop; 44px tall on a phone.
const button = "inline-flex h-7 items-center justify-center gap-1.5 rounded-[6px] px-2.5 text-[13px] font-medium text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ink aria-pressed:bg-raised aria-pressed:text-ink aria-pressed:shadow-[0_1px_2px_rgb(0_0_0/0.14),0_0_0_1px_var(--color-line)] max-md:h-10 max-md:px-3";
const key = "rounded-[4px] px-1 text-[11px] leading-4 font-medium text-muted ring-1 ring-line ring-inset max-md:hidden";

// Select (the editor as before) or Comment (drop a note on the video or the timeline). Two buttons, one pressed.
export function ToolToggle({ editor }: { editor: ChatEditor }) {
  const { tool, setTool } = editor;
  return (
    <div id="tool-toggle" role="group" aria-label="Tool" className="flex shrink-0 gap-0.5 rounded-[8px] bg-stage p-0.5">
      <button id="tool-select" type="button" aria-pressed={tool === "select"} aria-keyshortcuts="V" title="Select (V)" onClick={() => setTool("select")} className={button}>
        <MousePointer2 aria-hidden="true" size={14} />Select<kbd aria-hidden="true" className={key}>V</kbd>
      </button>
      <button id="tool-comment" type="button" aria-pressed={tool === "comment"} aria-keyshortcuts="C" title="Comment (C)" onClick={() => setTool("comment")} className={button}>
        <MessageSquarePlus aria-hidden="true" size={14} />Comment<kbd aria-hidden="true" className={key}>C</kbd>
      </button>
    </div>
  );
}
