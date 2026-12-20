"use client";

import { Undo2 } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { MAX_NOTES } from "../_lib/edit-tray";
import { timeHintNotes } from "../_lib/notes";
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
  const { notes } = editor;
  const count = notes.length;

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
  // The version is still being made (shown from its live preview): notes queue here and are applied once its final file is there.
  const waiting = editor.finalPending;
  const full = count >= MAX_NOTES;
  // Every note is a quick edit the live player already shows: Apply only saves it and makes the final file.
  const allShown = editor.live.mode === "ready" && notes.every((note) => editor.live.shown.has(note.id));
  const word = count === 1 ? "note" : "notes";

  return createPortal(
    <section id="edit-tray" aria-label="Your notes" className="mb-2 rounded-[12px] border border-line bg-panel p-1">
      <div className="flex min-w-0 items-center gap-1">
        <button id="edit-tray-summary" type="button" onClick={() => { editor.setTab("notes"); editor.go("notes"); }} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 truncate rounded-[8px] px-2 text-left text-[13px] outline-none hover:bg-stage focus-visible:ring-2 focus-visible:ring-ink md:min-h-9">
          <span aria-hidden="true" className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-note px-1 text-[11px] font-semibold text-stone-950 tabular-nums">{count}</span>
          <span className="font-medium"><span className="sr-only">{count} </span>{word}</span>
          <span className="truncate text-muted"> · {waiting ? <>queued<span className="max-md:hidden">, Apply when the final file is ready</span></> : allShown ? <>showing now<span className="max-md:hidden">, final file in about 40 s</span></> : <><span className="max-md:hidden">makes {next} in </span>{timeHintNotes(notes)}</>}</span>
        </button>
        <button id="edit-tray-undo" type="button" onClick={editor.undo} disabled={disabled} title="Undo (⌘Z)" className="inline-flex h-11 items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] font-medium text-muted outline-none enabled:hover:bg-stage enabled:hover:text-ink focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-50 md:h-9 md:px-2 max-md:hidden">
          <Undo2 aria-hidden="true" size={15} />Undo
        </button>
        <button id="apply-edits" type="button" onClick={onApply} disabled={disabled || waiting} title={waiting ? "Apply when the final file is ready" : "Apply (⌘↵)"} className="inline-flex h-11 shrink-0 items-center gap-1 rounded-[8px] bg-brand px-3.5 text-[13px] font-semibold text-brand-ink outline-none enabled:hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-panel disabled:opacity-50 md:h-9">
          Apply<span className="max-md:sr-only"> {count} {word}</span>
        </button>
      </div>
      {full && <p role="status" className="px-3 pt-0.5 pb-1.5 text-[12px] text-muted">You can add up to 20 notes. Apply these first.</p>}
    </section>,
    host,
  );
}
