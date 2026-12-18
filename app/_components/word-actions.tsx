"use client";

import { Highlighter, MessageSquare, SpellCheck, TextSelect } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MAX_FIX } from "../_lib/edit-tray";
import { clock } from "../_lib/timeline";
import { highlightOp, rangeText, shortRangeProblem, textOfRange } from "../_lib/transcript";
import type { ChatEditor } from "./use-chat-editor";

const button = "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-[13px] font-medium hover:bg-surface disabled:pointer-events-none disabled:text-muted disabled:opacity-60 md:h-9";
const BAD_CHAR = /[\u0000-\u001f\u007f<>]/;

type Props = {
  editor: ChatEditor;
  // Phone only: the next tap on a word sets the end of the range.
  extending: boolean;
  onExtend: () => void;
  phone: boolean;
};

// What the last action said; it belongs to one selection and is forgotten when the selection changes.
type Message = { key: string; error: string; done: string };

// The actions for the selected words: fix a spelling, highlight, ask the AI. Cut and zoom come with Phase 1b.
export function WordActions({ editor, extending, onExtend, phone }: Props) {
  const { selection, timeline, tray, readOnly } = editor;
  const [fixKey, setFixKey] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const fixButton = useRef<HTMLButtonElement>(null);

  const key = selection ? rangeText(selection.a, selection.b) : null;
  const fixing = key !== null && fixKey === key;
  const limit = selection ? shortRangeProblem(selection.a, selection.b) : null;
  const picked = selection && timeline ? textOfRange(timeline, selection.a, selection.b) : "";
  const off = readOnly || !selection || !timeline;
  const highlight = selection && timeline ? highlightOp(timeline, tray, selection.a, selection.b) : null;
  const error = message && message.key === key ? message.error : "";
  const done = message && message.key === key ? message.done : "";
  const say = (error: string, done = "") => key && setMessage({ key, error, done });

  // The box opens with its text selected; when it closes the focus goes back to the Fix button.
  const refocus = useRef(false);
  useEffect(() => {
    if (fixing) input.current?.select();
    else if (refocus.current) {
      refocus.current = false;
      fixButton.current?.focus();
    }
  }, [fixing]);

  function openFix() {
    if (off || limit || !key) return;
    setValue(picked);
    setMessage(null);
    setFixKey(key);
  }

  function closeFix() {
    setFixKey(null);
    setMessage(null);
    refocus.current = true;
  }

  function saveFix() {
    if (!key) return;
    const text = value.trim();
    if (!text) return say("Type the right spelling.");
    if (BAD_CHAR.test(text)) return say("Use letters, numbers and punctuation only.");
    const problem = editor.add({ op: "fix", words: key, text });
    if (problem) return say(problem);
    setFixKey(null);
    say("", text === picked ? "No change." : "Spelling added to your edits.");
    refocus.current = true;
  }

  function toggleHighlight() {
    if (!highlight || off || limit) return;
    const problem = editor.add(highlight);
    say(problem ?? "", problem ? "" : highlight.op === "highlight" && highlight.on ? "Highlight added to your edits." : "Highlight removed.");
  }

  const first = selection && timeline ? timeline.words.find((word) => word.i <= selection.b && (word.to ?? word.i) >= selection.a) : undefined;
  const removing = highlight?.op === "highlight" && !highlight.on;

  return (
    <div id="word-actions" role="toolbar" aria-label="Word actions" className="flex flex-col gap-2 border-t border-line bg-white pt-2 max-md:sticky max-md:bottom-0 max-md:pb-2">
      <p className="min-h-5 truncate text-[13px] text-muted">
        {selection ? <>Words <span className="text-ink">“{picked}”</span>{first ? ` · ${clock(first.t0)}` : ""}</> : phone ? "Tap a word to select it." : "Click a word to select it. Shift-click or drag for more."}
      </p>
      {fixing ? (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); saveFix(); }}>
          <label htmlFor="word-fix-input" className="sr-only">Correct spelling for the selected words</label>
          <input
            id="word-fix-input"
            ref={input}
            value={value}
            maxLength={MAX_FIX}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeFix(); } }}
            aria-describedby={error ? "word-error" : undefined}
            aria-invalid={error ? true : undefined}
            className="h-11 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-[15px] md:h-9 md:text-[13px]"
          />
          <button id="word-fix-save" type="submit" className="h-11 rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:opacity-90 md:h-9">Save</button>
          <button id="word-fix-cancel" type="button" onClick={closeFix} className={button}>Cancel</button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button id="word-fix" ref={fixButton} type="button" disabled={off || limit !== null} onClick={openFix} className={button}>
            <SpellCheck aria-hidden="true" size={15} />Fix spelling
          </button>
          <button id="word-highlight" type="button" disabled={off || limit !== null} onClick={toggleHighlight} className={button}>
            <Highlighter aria-hidden="true" size={15} />{removing ? "Remove highlight" : "Highlight"}
          </button>
          <button id="word-ask" type="button" disabled={off} onClick={() => document.getElementById("prompt-input")?.focus()} className={button}>
            <MessageSquare aria-hidden="true" size={15} />Ask AI
          </button>
          {phone && (
            <button id="word-extend" type="button" disabled={off} aria-pressed={extending} onClick={onExtend} className={`${button} ${extending ? "bg-brand/40" : ""}`}>
              <TextSelect aria-hidden="true" size={15} />{extending ? "Tap the last word" : "Select more"}
            </button>
          )}
        </div>
      )}
      {selection && limit && <p id="word-hint" className="text-[13px] text-muted">{limit} to fix or highlight.</p>}
      {error && <p id="word-error" role="alert" className="text-[13px] text-red-700">{error}</p>}
      <p id="word-status" role="status" className="text-[13px] text-muted empty:hidden">{done}</p>
    </div>
  );
}
