"use client";

import { ChevronDown, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { MAX_NOTE_TEXT, NOTE_KINDS, type NoteKind } from "../_lib/edit-tray";
import { clock } from "../_lib/timeline";
import { describeAt, isPin, KIND_DOTS, KIND_NAMES, quickPlan, tagOf, targetOf, type Note, type NoteAt } from "../_lib/notes";
import { Menu } from "./menu";
import { usePhone } from "./timeline-strip";
import type { ChatEditor } from "./use-chat-editor";

export const timeText = (at: NoteAt | null) => (at === null ? "Whole video" : isPin(at) ? clock(at.t) : `${clock(at.t0)}–${clock(at.t1)}`);

export function placeholderFor(at: NoteAt | null, kind: NoteKind | null): string {
  const example = (text: string) => `What should change? For example: ${text}`;
  if (kind === "sfx") return example("remove it, or a softer sound");
  if (kind === "music") return example("calmer music from here");
  if (at && !isPin(at)) {
    if (at.lane === "sfx") return example("remove it, or a softer sound");
    if (at.lane === "music") return example("calmer music from here");
    return "What should happen in this part? For example: cut this pause, or add upbeat music";
  }
  if (at && isPin(at)) {
    if (at.element === "card" || at.element === "topic") return example("make it smaller, or say “3–5 Dec”");
    if (at.element === "captions") return example("“seventh” should be “7th”");
    if (at.element === "logo") return example("hide the logo here");
  }
  return example("zoom in closer here");
}

// The dot that matches the note's pin on the video.
export function NumberDot({ n }: { n: number }) {
  return <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-note text-[11px] font-semibold text-stone-950 tabular-nums">{n}</span>;
}

// The note's type as a small tag in the hue of its timeline lane (Captions is sky on the tag and on the lane).
export function TagChip({ kind, by }: { kind: NoteKind; by?: "rules" | "user" }) {
  return (
    <span className="kind-tag inline-flex h-5 shrink-0 items-center rounded-[4px] px-1.5 text-[11px] font-medium" style={{ "--hue": KIND_DOTS[kind] } as CSSProperties} title={by === "user" ? "You chose this type" : undefined}>
      {KIND_NAMES[kind]}
    </span>
  );
}

// The note being written: a card on top of the list on a laptop, a bottom sheet on a phone. The note is saved on Add note (Enter)
// and the draft is dropped on Cancel (Esc). The tag follows the words as they are typed, unless the creator picked one.
export function NoteEditor({ editor }: { editor: ChatEditor }) {
  const { draft, timeline } = editor;
  if (!draft || !timeline) return null;
  // Keyed by the note and its place only: deleting or adding another note while this one is written keeps what was typed.
  return <Draft key={`${draft.editing ?? "new"}:${draft.at && "t" in draft.at ? draft.at.t : draft.at && "t0" in draft.at ? draft.at.t0 : 0}`} editor={editor} />;
}

function Draft({ editor }: { editor: ChatEditor }) {
  const { draft, timeline, notes } = editor;
  const phone = usePhone();
  const old: Note | undefined = draft?.editing ? notes.find((note) => note.id === draft.editing) : undefined;
  const [text, setText] = useState(old?.text ?? "");
  const [picked, setPicked] = useState<NoteKind | null>(old?.kindBy === "user" ? old.kind : draft?.preset ?? null);
  const [quickOff, setQuickOff] = useState(old?.quickOff ?? false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const at = draft?.at ?? null;
  const number = old ? notes.indexOf(old) + 1 : notes.length + 1;

  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);

  const kind = useMemo(() => tagOf(text, at, picked), [text, at, picked]);
  const target = useMemo(() => (timeline && at ? targetOf(timeline, at) : null), [timeline, at]);
  const quick = useMemo(() => (timeline && at ? quickPlan({ text, at, kind, asset: null, quickOff, target }, timeline) : null), [timeline, at, text, kind, quickOff, target]);
  if (!draft || !timeline) return null;

  const trimmed = Array.from(text.trim()).length;
  const submit = () => {
    if (trimmed < 1) { setError("Write what you want to change."); return; }
    const reason = editor.saveDraft({ text: text.trim(), kind, kindBy: picked ? "user" : "rules", asset: null, ops: quick?.ops ?? [], quickOff });
    setError(reason);
  };
  const cancel = () => editor.cancelDraft();
  const header = `Note ${number} · ${timeText(at)}`;
  const onLine = at ? describeAt(timeline, at) : null;
  const items = NOTE_KINDS.map((item) => ({ id: `note-tag-${item}`, label: KIND_NAMES[item], checked: kind === item, onSelect: () => setPicked(item) }));

  return (
    <section
      id={phone ? "note-sheet" : "note-draft"}
      aria-label={header}
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); cancel(); } }}
      className={phone
        ? "fixed inset-x-0 bottom-0 z-40 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto rounded-t-[20px] border-t border-line bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_32px_-12px_rgb(0_0_0/0.25)]"
        : "flex min-w-0 flex-col gap-2.5 rounded-[8px] border border-note bg-panel p-3 shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-note)_18%,transparent),0_8px_24px_-12px_rgb(0_0_0/0.25)]"}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <NumberDot n={number} />
        <h2 id="note-title" tabIndex={-1} className="text-[13px] leading-5 font-semibold tabular-nums outline-none">{header}</h2>
        <Menu
          id="note-tag" triggerId="note-tag" label="Change the type of this note" title="This note is about" align="start"
          triggerClass="ml-auto inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line px-2 text-[12px] font-medium outline-none hover:bg-stage focus-visible:ring-2 focus-visible:ring-ink max-md:h-11 max-md:px-3"
          trigger={<><span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: KIND_DOTS[kind] }} />{KIND_NAMES[kind]}<ChevronDown aria-hidden="true" size={12} className="text-muted" /></>}
          items={items}
        />
      </div>
      {onLine && <p className="-mt-1 truncate text-[12px] leading-4 text-muted">On {onLine}</p>}
      <label className="flex flex-col gap-1">
        <span className="sr-only">What should change?</span>
        <textarea
          ref={field} id="note-text" value={text} rows={phone ? 2 : 3} maxLength={MAX_NOTE_TEXT}
          placeholder={placeholderFor(at, picked)}
          onChange={(event) => { setText(event.target.value); setError(null); setQuickOff(false); }}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }}
          className="w-full resize-none rounded-[8px] border border-line bg-panel px-3 py-2 text-base leading-6 outline-none placeholder:text-muted focus:border-ink md:text-[14px] md:leading-5"
        />
        {Array.from(text).length >= 240 && <span className="self-end text-[12px] text-muted tabular-nums">{Array.from(text).length}/{MAX_NOTE_TEXT}</span>}
      </label>
      {quick?.ops && (
        <p id="note-quick" className="text-[13px] leading-5 text-brand-ink">
          <Zap aria-hidden="true" size={14} className="mr-1.5 inline -translate-y-px" />
          Quick edit, no AI: {quick.line}{" "}
          <button id="note-quick-off" type="button" onClick={() => setQuickOff(true)} className="min-h-11 underline md:min-h-0">Let the AI do it instead</button>
        </p>
      )}
      {quick && !quick.ops && quick.reason && <p className="text-[13px] leading-5 text-muted">{quick.reason}</p>}
      {error && <p role="alert" className="text-[13px] leading-5 text-red-700">{error}</p>}
      <div className="flex items-center gap-2">
        <button id="note-add" type="button" onClick={submit} className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-ink px-4 text-[13px] font-medium text-white outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-panel md:h-8">{old ? "Save note" : "Add note"}<kbd aria-hidden="true" className="font-sans text-[11px] opacity-60 max-md:hidden">↵</kbd></button>
        <button id="note-cancel" type="button" onClick={cancel} className="inline-flex h-11 items-center rounded-[8px] px-3 text-[13px] font-medium text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:h-8">Cancel</button>
      </div>
    </section>
  );
}
