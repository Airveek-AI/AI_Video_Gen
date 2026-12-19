"use client";

import { Check, ChevronDown, ChevronRight, Clock, Ellipsis, LoaderCircle, Pencil, RotateCcw, Trash2, Undo2, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { playFrom } from "../_lib/edit-guide";
import { clock } from "../_lib/timeline";
import { failureText, isPin, noteThumb, progressLine, stateOfNote, statusOf, type Note, type NoteStatus } from "../_lib/notes";
import { quietButton, Title } from "./guide-parts";
import { Menu } from "./menu";
import { NumberDot, TagChip, timeText } from "./note-editor";
import { usePhone } from "./timeline-strip";
import type { ChatEditor } from "./use-chat-editor";

const W = 1080;
const H = 1920;
const THUMB = 96;

// The picture on a card: the strip tile at the note's time (or the graphic's own picture), the pin dot where it was dropped.
function Thumb({ editor, note }: { editor: ChatEditor; note: Note }) {
  const { timeline, strip, frames } = editor;
  const width = Math.round(THUMB * 0.5625);
  if (!timeline || !note.at) return <span aria-hidden="true" className="grid shrink-0 place-items-center rounded-lg bg-stone-200 text-[10px] text-muted" style={{ width, height: THUMB }}>All</span>;
  const thumb = noteThumb(timeline, note.at);
  let style: React.CSSProperties = { width, height: THUMB };
  if (thumb.from === "frames" && frames && timeline.frames) {
    const count = timeline.frames.at.length;
    style = { ...style, backgroundImage: `url(${frames})`, backgroundSize: `${count * 100}% 100%`, backgroundPosition: `${count > 1 ? (thumb.tile / (count - 1)) * 100 : 0}% 0` };
  } else if (strip && timeline.strip) {
    const tileWidth = Math.round(THUMB * (timeline.strip.w / timeline.strip.h));
    style = { ...style, backgroundImage: `url(${strip})`, backgroundSize: `${tileWidth * timeline.strip.tiles}px ${THUMB}px`, backgroundPosition: `${-thumb.tile * tileWidth + (tileWidth - width) / 2}px 0` };
  }
  return (
    <span aria-hidden="true" className="relative shrink-0 overflow-hidden rounded-lg bg-stone-200 bg-no-repeat" style={style}>
      {isPin(note.at) ? <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500 ring-2 ring-white" style={{ left: `${(note.at.x / W) * 100}%`, top: `${(note.at.y / H) * 100}%` }} /> : (
        <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1 py-0.5 text-center text-[10px] leading-3 font-medium text-white">{timeText(note.at)}</span>
      )}
    </span>
  );
}

const statusStyle: Record<NoteStatus | "done", string> = {
  applied: "bg-lime-100 text-lime-800", partly: "bg-amber-100 text-amber-800", skipped: "bg-stone-200 text-stone-700", done: "bg-surface text-muted",
};

export type Outcome = { status: NoteStatus | "done"; why: string };

// One line for a note of the version being made: waiting, being worked on, or its result as soon as it is over.
function Live({ editor, id, n, quick = false }: { editor: ChatEditor; id: string; n: number | "ask"; quick?: boolean }) {
  const state = editor.progress ? stateOfNote(editor.progress, id) : "working";
  if (state === "waiting") return <span className="inline-flex items-center gap-1.5 text-[13px] text-muted"><Clock aria-hidden="true" size={13} />{quick ? "Quick edit · next" : "Waiting"}</span>;
  if (state === "working") return <span className="inline-flex items-center gap-1.5 text-[13px] text-muted"><LoaderCircle aria-hidden="true" size={13} className="motion-safe:animate-spin" />Working on it…</span>;
  return <span id={`note-live-${n}`} className={`inline-flex h-6 w-fit items-center rounded-full px-2 text-[12px] font-medium ${statusStyle[state]}`}>{statusOf(state)}</span>;
}

type CardProps = {
  editor: ChatEditor; note: Note; n: number;
  // "list": waiting notes; "making": the version is being made; "result": settled, with the engine's say.
  mode: "list" | "making" | "result"; outcome?: Outcome; again?: ReactNode; onPlay?: () => void; compact?: boolean;
  // Put before every id of the card when the same notes are on screen twice (the older results).
  idPrefix?: string;
};

export function NoteCard({ editor, note, n, mode, outcome, again, onPlay, idPrefix = "" }: CardProps) {
  const selected = editor.selectedNote === note.id;
  const quick = note.ops.length > 0;
  const click = () => (mode === "result" && onPlay ? onPlay() : editor.jumpNote(note.id));
  const why = outcome?.why;
  return (
    <li id={`${idPrefix}note-${n}`} className={`relative flex min-w-0 gap-3 rounded-xl border bg-white p-2.5 ${selected ? "border-ink" : "border-line hover:border-stone-400"}`}>
      <button type="button" onClick={click} aria-label={`Note ${n}: ${note.text}`} className="flex min-w-0 flex-1 gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-brand-ink">
        <Thumb editor={editor} note={note} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <NumberDot n={n} />
            <span className="text-[13px] text-muted tabular-nums">{timeText(note.at)}</span>
            <TagChip kind={note.kind} by={note.kindBy} />
            {outcome && <span id={`${idPrefix}note-status-${n}`} className={`inline-flex h-6 items-center rounded-full px-2 text-[12px] font-medium ${statusStyle[outcome.status]}`}>{outcome.status === "done" ? "Done" : statusOf(outcome.status)}</span>}
          </span>
          <span className="line-clamp-3 text-[15px] leading-5 break-words">{note.text}</span>
          {mode === "making" && <Live editor={editor} id={note.id} n={n} quick={quick} />}
          {mode === "list" && editor.live.shown.has(note.id)
            ? <span id={`${idPrefix}note-showing-${n}`} className="inline-flex items-center gap-1 text-[12px] font-medium text-brand-ink"><Zap aria-hidden="true" size={12} />Showing now · not saved yet</span>
            : mode !== "making" && quick && !outcome && <span className="inline-flex items-center gap-1 text-[12px] text-muted"><Zap aria-hidden="true" size={12} />Quick edit · no AI</span>}
          {why && <span className={`text-[13px] leading-5 ${outcome?.status === "partly" ? "text-amber-800" : "text-muted"}`}>{why}</span>}
        </span>
      </button>
      {mode === "list" && (
        <Menu
          id={`${idPrefix}note-actions-${n}`} triggerId={`${idPrefix}note-menu-${n}`} label={`Note ${n} menu`} align="end"
          triggerClass="grid size-11 shrink-0 place-items-center self-start rounded-full text-muted outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-ink md:size-9"
          trigger={<Ellipsis aria-hidden="true" size={16} />}
          items={[
            { id: `${idPrefix}note-edit-${n}`, label: "Edit", icon: Pencil, onSelect: () => editor.editNote(note.id), disabled: editor.readOnly },
            { id: `${idPrefix}note-delete-${n}`, label: "Delete", icon: Trash2, onSelect: () => editor.removeNote(note.id), danger: true, disabled: editor.readOnly },
          ]}
        />
      )}
      {again && <div className="absolute right-2.5 bottom-2 max-md:static">{again}</div>}
    </li>
  );
}

// The whole-video ask from the chat box, shown as a card of its own.
function AskCard({ text, outcome, editor, idPrefix = "" }: { text: string; outcome?: Outcome; editor?: ChatEditor; idPrefix?: string }) {
  return (
    <li id={`${idPrefix}note-ask`} className="flex min-w-0 flex-col gap-1 rounded-xl border border-line bg-white p-2.5">
      <span className="flex flex-wrap items-center gap-2 text-[13px]"><span className="font-medium">Whole video</span><TagChip kind="other" />
        {outcome && <span className={`inline-flex h-6 items-center rounded-full px-2 text-[12px] font-medium ${statusStyle[outcome.status]}`}>{outcome.status === "done" ? "Done" : statusOf(outcome.status)}</span>}
      </span>
      <span className="line-clamp-3 text-[15px] leading-5 break-words">{text}</span>
      {editor && <Live editor={editor} id="n0" n="ask" />}
      {outcome?.why && <span className={`text-[13px] leading-5 ${outcome.status === "partly" ? "text-amber-800" : "text-muted"}`}>{outcome.why}</span>}
    </li>
  );
}

function outcomeOf(editor: ChatEditor, id: string): Outcome | undefined {
  const report = editor.base?.report ?? null;
  if (!report) return { status: "done", why: "" };
  const found = report.notes.find((item) => item.id === id);
  return found ? { status: found.status, why: found.why } : { status: "done", why: "" };
}



// The results of the version that was just made, one card per note, with the header that says how it went.
function Results({ editor, next, onOpenVersion, fromLabel }: { editor: ChatEditor; next: string; onOpenVersion: (id: string) => void; fromLabel: string }) {
  const { fresh, applied, timeline } = editor;
  const [error, setError] = useState<string | null>(null);
  if (!fresh || !applied || !timeline) return null;
  const report = editor.base?.report ?? null;
  const start = playFrom(fresh.whole ? "whole" : fresh.ranges);
  const total = applied.notes.length + (applied.ask ? 1 : 0);
  const done = report ? report.notes.filter((item) => item.status === "applied").length : total;
  const title = report?.name ? `${editor.label} is ready · ${report.name}` : `${editor.label} is ready`;
  const play = (index: number) => {
    const range = fresh.rows[index];
    if (range) editor.playRange(range.t0, Math.min(timeline.duration, range.t1 + 1));
  };
  const nextChange = () => {
    const now = editor.clock.get();
    const range = fresh.ranges.find((item) => item.t0 > now + 0.6) ?? fresh.ranges[0];
    if (range) editor.playRange(Math.max(0, range.t0 - 0.5), timeline.duration);
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <section id="notes-result" aria-label={title} className="flex min-w-0 flex-col gap-2.5 rounded-2xl border border-lime-300 bg-lime-50 p-4">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-brand-ink"><Check size={14} /></span>
          <Title>{title}</Title>
        </div>
        <p className="text-[15px] leading-6 text-stone-700">
          {report ? `${done} of ${total} ${total === 1 ? "note" : "notes"} done. ` : ""}
          {fresh.whole && fresh.ranges.length === 0 ? "Playing from the start. The change is to the whole video." : `Playing from ${clock(start)}, just before your first change.`}
        </p>
        {report?.extra && <p className="text-[13px] leading-5 text-stone-700">{report.extra}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {fresh.ranges.length > 0 && <button id="guide-next-change" type="button" onClick={nextChange} className={quietButton}>Next change<ChevronRight aria-hidden="true" size={14} /></button>}
          <button id="guide-from-start" type="button" onClick={() => editor.playRange(0, timeline.duration)} className={quietButton}><RotateCcw aria-hidden="true" size={14} />Play from the start</button>
          <button id="guide-back-to-old" type="button" onClick={() => onOpenVersion(applied.from)} className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium hover:bg-white md:h-10"><Undo2 aria-hidden="true" size={14} />Go back to {fromLabel}</button>
        </div>
      </section>
      {error && <p role="alert" className="text-[13px] text-red-700">{error}</p>}
      <ul className="flex flex-col gap-2">
        {applied.notes.map((note, index) => {
          const outcome = outcomeOf(editor, note.id);
          const again = outcome && (outcome.status === "partly" || outcome.status === "skipped") ? (
            <button id={`note-retry-${index + 1}`} type="button" onClick={() => setError(editor.retryNote(note.id))} className="inline-flex h-11 items-center rounded-full px-3 text-[13px] font-medium underline md:h-9">Try again in {next}</button>
          ) : undefined;
          return <NoteCard key={note.id} editor={editor} note={note} n={index + 1} mode="result" outcome={outcome} again={again} onPlay={() => play(index)} />;
        })}
        {applied.ask && <AskCard text={applied.ask.text.trim()} outcome={outcomeOf(editor, "n0")} />}
      </ul>
    </div>
  );
}

// After the first new note, the settled notes fold into one row that opens again.
function Past({ editor }: { editor: ChatEditor }) {
  const [open, setOpen] = useState(false);
  const { applied, fresh } = editor;
  if (!applied || !fresh) return null;
  const total = applied.notes.length + (applied.ask ? 1 : 0);
  return (
    <section className="flex flex-col gap-2">
      <button id="notes-past" type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex h-11 items-center gap-1.5 self-start rounded-full border border-line bg-white px-3.5 text-[13px] font-medium hover:bg-surface">
        {editor.label} results ({total})<ChevronDown aria-hidden="true" size={14} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <ul className="flex flex-col gap-2">
          {applied.notes.map((note, index) => <NoteCard key={note.id} editor={editor} note={note} n={index + 1} mode="result" outcome={outcomeOf(editor, note.id)} idPrefix="past-" />)}
          {applied.ask && <AskCard text={applied.ask.text.trim()} outcome={outcomeOf(editor, "n0")} idPrefix="past-" />}
        </ul>
      )}
    </section>
  );
}

// The notes waiting to be applied, or the empty state that says how to start.
export function NotesList({ editor, next, onOpenHelper }: { editor: ChatEditor; next: string; onOpenHelper: () => void }) {
  const phone = usePhone();
  const { notes, draft, fresh, applied } = editor;
  const count = notes.length;
  const afterResults = fresh !== null && applied !== null && applied.from !== editor.base?.id;
  return (
    <section id="notes-list" aria-label="Notes" className="flex min-w-0 flex-col gap-3">
      {afterResults && <Past editor={editor} />}
      <div>
        <Title>{afterResults ? `Notes for ${next} (${count})` : `Notes (${count})`}</Title>
        {count > 0 && <p className="mt-1.5 text-[15px] leading-6 text-muted">{`${editor.live.shown.size > 0 ? "Nothing is saved until you press Apply." : "Nothing changes until you press Apply."} ${phone ? "Tap a note to jump to its spot." : "Click a note to jump to its spot."}`}</p>}
      </div>
      {count === 0 && !draft && (
        <div id="notes-empty" className="flex flex-col gap-1.5 rounded-2xl border border-dashed border-line bg-white p-4">
          <p className="text-[15px] leading-6 font-medium">Point at what to change</p>
          <p className="text-[15px] leading-6 text-muted">
            {phone ? "Tap anything on the video, then write what you want. To mark a part, tap Mark a part under the timeline."
              : "Pause the video and click on anything: a title, a caption, your face. Then write what you want. To mark a part, drag along the timeline."}
          </p>
        </div>
      )}
      {count > 0 && (
        <ul className="flex flex-col gap-2">
          {notes.map((note, index) => <NoteCard key={note.id} editor={editor} note={note} n={index + 1} mode="list" />)}
        </ul>
      )}
      <button id="notes-helper-open" type="button" onClick={onOpenHelper} className="inline-flex min-h-11 items-center gap-1 self-start text-[13px] leading-5 text-muted underline hover:text-ink">
        <ChevronRight aria-hidden="true" size={13} />Not sure what you can change? Pick from a list
      </button>
    </section>
  );
}

export { Results as NotesResults };

// While the version is made: the steps, and the notes with a spinner each. v1 keeps playing.
export function NotesMaking({ editor, next, percent, failure }: { editor: ChatEditor; next: string; percent: number; failure?: string }) {
  const applied = editor.applied;
  const notes = applied?.notes ?? [];
  const ask = applied?.ask && applied.ask.text.trim() ? applied.ask : null;
  const total = notes.length + (ask ? 1 : 0);
  const quick = notes.filter((note) => note.ops.length > 0).length;
  const ai = total - quick;
  const lines = [total === 1 ? "Got your note" : `Got your ${total} notes`];
  if (quick > 0) lines.push(quick === 1 ? "Doing 1 quick edit" : `Doing ${quick} quick edits`);
  if (ai > 0) lines.push(ai === 1 ? "Asking the AI about 1 note" : `Asking the AI about ${ai} notes`);
  lines.push("Rendering the changed parts", `Saving ${next}`);
  const active = percent >= 92 ? lines.length - 1 : percent >= 75 ? lines.length - 2 : Math.min(lines.length - 3, Math.floor((percent / 75) * (lines.length - 2))) + 1;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <section id="guide-making" aria-label={`Making ${next}`} className="flex min-w-0 flex-col gap-3">
        <Title>{failure !== undefined ? `We couldn’t make ${next}` : `Making ${next}`}</Title>
        {failure !== undefined ? (
          <>
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[15px] leading-6 text-red-700">{failureText(failure, next)} Your notes are still here.</p>
            <div><button id="guide-retry" type="button" onClick={editor.restoreApplied} className="inline-flex h-11 items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:opacity-90 md:h-10">Try again</button></div>
          </>
        ) : (
          <>
            {editor.progress && (
              <p id="notes-making-line" role="status" className="text-[13px] leading-5 font-medium tabular-nums">
                {progressLine(editor.progress, notes.find((note) => note.id === editor.progress?.current)?.kind ?? null)}
              </p>
            )}
            <div role="progressbar" aria-label={`Making ${next}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="h-1.5 overflow-hidden rounded-full bg-surface">
              <div className="h-full rounded-full bg-brand motion-safe:transition-[width] motion-safe:duration-700" style={{ width: `${Math.max(4, percent)}%` }} />
            </div>
            <ul className="flex flex-col gap-2.5 rounded-2xl border border-line bg-white p-4">
              {lines.map((line, at) => {
                const state = at < active ? "done" : at === active ? "now" : "next";
                return (
                  <li key={line} aria-current={state === "now" ? "step" : undefined} className={`flex items-center gap-3 text-[15px] leading-5 ${state === "next" ? "text-muted" : ""}`}>
                    <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border ${state === "done" ? "border-brand bg-brand text-brand-ink" : state === "now" ? "border-brand-ink" : "border-line"}`}>
                      {state === "done" ? <Check size={12} /> : state === "now" ? <span className="size-2 rounded-full bg-brand-ink" /> : null}
                    </span>
                    {line}
                  </li>
                );
              })}
            </ul>
            <ul className="flex flex-col gap-2">
              {notes.map((note, index) => <NoteCard key={note.id} editor={editor} note={note} n={index + 1} mode="making" />)}
              {ask && <AskCard text={ask.text.trim()} editor={editor} />}
            </ul>
            <p className="text-[13px] leading-5 text-muted">You can add notes again when {next} is ready. Keep watching {editor.label} meanwhile.</p>
          </>
        )}
      </section>
    </div>
  );
}

