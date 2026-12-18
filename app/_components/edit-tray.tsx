"use client";

import { ChevronUp, Undo2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { timeHint } from "../_lib/edit-tray";
import type { ChatEditor } from "./use-chat-editor";

type Props = {
  editor: ChatEditor;
  // The element inside the composer dock that holds this row, so the tray stays pinned beside the chat box.
  host: HTMLElement | null;
  // Sends the tray (and the draft, if any) as one change. Shared with the composer's send button.
  onApply: () => void;
  applying: boolean;
};

// The quick edits waiting to be applied: one row ("3 edits · about 30 s  Undo  Apply") that opens into the list.
export function EditTray({ editor, host, onApply, applying }: Props) {
  const [open, setOpen] = useState(false);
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
  const expanded = open && count > 0;
  const disabled = editor.readOnly || applying;

  // The open list overlays the player and the tabs (the host sits in the editor's first row), never the timeline or the chat box.
  const listHost = expanded ? document.getElementById("edit-tray-list-host") : null;
  const list = (
    <div id="edit-tray-list" className="pointer-events-auto max-h-[35vh] w-full max-w-[800px] overflow-y-auto rounded-2xl border border-line bg-white px-2 py-1.5 shadow-[0_4px_24px_-6px_#0000001a]">
      <ul className="flex flex-col">
        {tray.map((item, index) => (
          <li key={`${index}:${item.line}`} id={`edit-tray-item-${index + 1}`} className="flex min-h-11 items-center gap-2 pl-3 text-[13px] md:min-h-9">
            <span className="min-w-0 flex-1 break-words">{item.line}</span>
            <button id={`edit-tray-remove-${index + 1}`} type="button" aria-label={`Remove: ${item.line}`} onClick={() => editor.remove(index)} disabled={disabled} className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:text-ink disabled:opacity-50 md:size-9">
              <X aria-hidden="true" size={14} />
            </button>
          </li>
        ))}
      </ul>
      <button id="edit-tray-clear" type="button" onClick={editor.clear} disabled={disabled} className="mt-1 h-11 rounded-full px-3 text-[13px] text-muted hover:bg-surface hover:text-ink disabled:opacity-50 md:h-9">Clear all</button>
    </div>
  );

  return (
    <>
      {createPortal(
        <section id="edit-tray" aria-label="Quick edits" className="mb-2 rounded-2xl border border-line bg-white px-2 py-1 shadow-[0_4px_24px_-6px_#0000001a]">
          <div className="flex min-w-0 items-center gap-1">
            <button
              id="edit-tray-toggle" type="button" aria-expanded={expanded} aria-controls="edit-tray-list" onClick={() => setOpen(!expanded)}
              className="flex h-11 min-w-0 flex-1 items-center gap-1.5 rounded-full px-3 text-left text-[13px] hover:bg-surface md:h-9"
            >
              <span className="truncate font-medium">{count} {count === 1 ? "edit" : "edits"}<span className="font-normal text-muted"> · {timeHint(tray)}</span></span>
              <ChevronUp aria-hidden="true" size={14} className={`shrink-0 text-muted motion-safe:transition-transform ${expanded ? "" : "rotate-180"}`} />
            </button>
            <button id="edit-tray-undo" type="button" onClick={editor.undo} disabled={disabled} className="inline-flex h-11 items-center gap-1 rounded-full px-3 text-[13px] hover:bg-surface disabled:opacity-50 md:h-9">
              <Undo2 aria-hidden="true" size={14} />Undo
            </button>
            <button id="apply-edits" type="button" onClick={onApply} disabled={disabled} className="h-11 rounded-full bg-brand px-4 text-[13px] font-medium text-brand-ink enabled:hover:bg-brand-hover disabled:opacity-50 md:h-9">
              Apply<span className="max-md:sr-only"> {count} {count === 1 ? "edit" : "edits"}</span>
            </button>
          </div>
          {expanded && !listHost && <div className="mt-1 border-t border-line pt-1">{list}</div>}
        </section>,
        host,
      )}
      {expanded && listHost && createPortal(list, listHost)}
    </>
  );
}
