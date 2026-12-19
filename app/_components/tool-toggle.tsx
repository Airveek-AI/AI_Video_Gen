"use client";

import { MessageSquare, MousePointer2 } from "lucide-react";
import type { ChatEditor } from "./use-chat-editor";

const button = "inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-brand-ink aria-pressed:bg-ink aria-pressed:text-white max-md:size-11 max-md:px-0 [&:not([aria-pressed=true])]:text-muted [&:not([aria-pressed=true])]:hover:text-ink";

// Select (the editor as before) or Comment (drop a note on the video or the timeline). Two buttons, one pressed.
export function ToolToggle({ editor }: { editor: ChatEditor }) {
  const { tool, setTool } = editor;
  return (
    <div id="tool-toggle" role="group" aria-label="Tool" className="flex shrink-0 rounded-full bg-surface p-0.5 max-md:flex-col">
      <button id="tool-select" type="button" aria-pressed={tool === "select"} aria-keyshortcuts="V" title="Select (V)" onClick={() => setTool("select")} className={button}>
        <MousePointer2 aria-hidden="true" size={16} /><span className="max-md:sr-only">Select</span>
      </button>
      <button id="tool-comment" type="button" aria-pressed={tool === "comment"} aria-keyshortcuts="C" title="Comment (C)" onClick={() => setTool("comment")} className={button}>
        <MessageSquare aria-hidden="true" size={16} /><span className="max-md:sr-only">Comment</span>
      </button>
    </div>
  );
}
