"use client";

import { ChevronDown, Undo2 } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { MAX_ITEMS, timeHint } from "../_lib/edit-tray";
import type { ChatEditor } from "./use-chat-editor";

type Props = {
  editor: ChatEditor;
  // The element inside the composer dock that holds this row, so the bar stays pinned beside the chat box.
  host: HTMLElement | null;
  // Sends the changes (and the draft, if any) as one change. Shared with the composer's send button.
  onApply: () => void;
  applying: boolean;
  // The label of the version that Apply makes, e.g. "v2".
  next: string;
};

// The changes waiting to be applied, in one row: "Your changes (3) · makes v2 in about 30 s  Undo  See all  Apply 3 changes".
// The list itself is the guide's "Your changes" step, never something that covers the timeline.
export function EditTray({ editor, host, onApply, applying, next }: Props) {
  const { tray } = editor;
  const count = tray.length;

  useEffect(() => {
    if (count === 0) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable='true']")) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      onApply();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count, onApply]);

  if (!host || count === 0) return null;
  const disabled = editor.readOnly || applying;
  const open = editor.guide === "changes";
  const full = count >= MAX_ITEMS;
  const word = count === 1 ? "change" : "changes";

  return createPortal(
    <section id="edit-tray" aria-label="Your changes" className="mb-2 rounded-2xl border border-line bg-white px-2 py-1 shadow-[0_4px_24px_-6px_#0000001a]">
      <div className="flex min-w-0 items-center gap-1">
        <button id="edit-tray-summary" type="button" aria-expanded={open} onClick={() => editor.go(open ? "home" : "changes")} className="min-h-11 min-w-0 flex-1 truncate px-3 text-left text-[13px] md:min-h-9">
          <span className="font-medium"><span className="max-md:hidden">Your changes ({count})</span><span className="md:hidden">{count} {word}</span></span>
          <span className="text-muted"> · <span className="max-md:hidden">makes {next} in </span>{timeHint(tray)}</span>
        </button>
        <button id="edit-tray-undo" type="button" onClick={editor.undo} disabled={disabled} className="inline-flex h-11 items-center gap-1 rounded-full px-3 text-[13px] hover:bg-surface disabled:opacity-50 md:h-9 max-md:hidden">
          <Undo2 aria-hidden="true" size={14} />Undo
        </button>
        <button id="edit-tray-see-all" type="button" aria-expanded={open} onClick={() => editor.go(open ? "home" : "changes")} className="inline-flex h-11 items-center gap-1 rounded-full px-3 text-[13px] hover:bg-surface md:h-9 max-md:hidden">
          See all<ChevronDown aria-hidden="true" size={14} className={open ? "rotate-180" : ""} />
        </button>
        <button id="apply-edits" type="button" onClick={onApply} disabled={disabled} className="h-11 rounded-full bg-brand px-4 text-[13px] font-medium text-brand-ink enabled:hover:bg-brand-hover disabled:opacity-50 md:h-9">
          Apply<span className="max-md:sr-only"> {count} {word}</span>
        </button>
      </div>
      {full && <p role="status" className="px-3 pb-1 text-[12px] text-muted">You can add up to 20 changes. Apply these first.</p>}
    </section>,
    host,
  );
}
