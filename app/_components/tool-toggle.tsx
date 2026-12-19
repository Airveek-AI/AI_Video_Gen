"use client";

import { MessageSquare, MousePointer2 } from "lucide-react";
import type { ChatEditor } from "./use-chat-editor";

// Laptop: two icon segments (the name and the key are in the tooltip). Phone: the names show, each segment 44px tall.
const button = "inline-flex h-7 min-w-8 items-center justify-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ink aria-pressed:bg-panel aria-pressed:text-ink aria-pressed:shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_1px_var(--color-line)] max-md:h-10 max-md:px-3";

// Select (the editor as before) or Comment (drop a note on the video or the timeline). Two buttons, one pressed.
export function ToolToggle({ editor }: { editor: ChatEditor }) {
  const { tool, setTool } = editor;
  return (
    <div id="tool-toggle" role="group" aria-label="Tool" className="flex shrink-0 gap-0.5 rounded-[10px] bg-ink/[0.06] p-0.5">
      <button id="tool-select" type="button" aria-pressed={tool === "select"} aria-keyshortcuts="V" title="Select (V)" onClick={() => setTool("select")} className={button}>
        <MousePointer2 aria-hidden="true" size={15} /><span className="md:sr-only">Select</span>
      </button>
      <button id="tool-comment" type="button" aria-pressed={tool === "comment"} aria-keyshortcuts="C" title="Comment (C)" onClick={() => setTool("comment")} className={button}>
        <MessageSquare aria-hidden="true" size={15} /><span className="md:sr-only">Comment</span>
      </button>
    </div>
  );
}
