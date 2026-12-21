"use client";

import { Check, ChevronDown, ChevronRight, CircleDashed, Clock, Ellipsis, LoaderCircle, Pencil, RotateCcw, Trash2, Undo2, X, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { playFrom } from "../_lib/edit-guide";
import { clock } from "../_lib/timeline";
import { failureView, isPin, noteThumb, progressLine, stateOfNote, statusOf, timeOf, type Note, type NoteStatus } from "../_lib/notes";
import { primaryButton, quietButton, Title } from "./guide-parts";
import { Menu } from "./menu";
import { NumberDot, TagChip, timeText } from "./note-editor";
import { usePhone } from "./timeline-strip";
import type { ChatEditor } from "./use-chat-editor";

const W = 1080;
const H = 1920;
const THUMB = 72;

// The picture on a card: the strip tile at the note's time (or the graphic's own picture), the pin dot where it was dropped.
function Thumb({ editor, note }: { editor: ChatEditor; note: Note }) {
  const { timeline, strip, frames } = editor;
  const width = Math.round(THUMB * 0.5625);
  if (!timeline || !note.at) return <span aria-hidden="true" className="grid shrink-0 place-items-center rounded-[6px] bg-stage text-[11px] font-medium text-muted" style={{ width, height: THUMB }}>All</span>;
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
    <span aria-hidden="true" className="relative shrink-0 overflow-hidden rounded-[6px] bg-stone-200 bg-no-repeat ring-1 ring-black/5 ring-inset" style={style}>
      {isPin(note.at) && <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-note ring-2 ring-white" style={{ left: `${(note.at.x / W) * 100}%`, top: `${(note.at.y / H) * 100}%` }} />}
    </span>
  );
}

const statusStyle: Record<NoteStatus | "done", string> = {
  applied: "bg-lime-100 text-lime-800", partly: "bg-amber-100 text-amber-800", skipped: "bg-stage text-stone-700", done: "bg-stage text-muted",
};
const statusIcon: Record<NoteStatus | "done", typeof Check> = { applied: Check, partly: CircleDashed, skipped: X, done: Check };

// The honest result of one note: Applied, Partly, Couldn't do (or Done when the engine said nothing), as a tinted tag.
function StatusTag({ status, id }: { status: NoteStatus | "done"; id?: string }) {
  const Icon = statusIcon[status];
  return (
    <span id={id} className={`inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-[4px] px-1.5 text-[11px] font-medium ${statusStyle[status]}`}>
      <Icon aria-hidden="true" size={11} strokeWidth={2.75} />{status === "done" ? "Done" : statusOf(status)}
    </span>
  );
}

// The rows of a list of notes: no box around them, a quiet hover, the open one on the stage tint.
const rows = "-mx-2 flex flex-col gap-0.5";

export type Outcome = { status: NoteStatus | "done"; why: string };

// One line for a note of the version being made: waiting, being worked on, or its result as soon as it is over.
function Live({ editor, id, n, quick = false }: { editor: ChatEditor; id: string; n: number | "ask"; quick?: boolean }) {
  const state = editor.progress ? stateOfNote(editor.progress, id) : "working";
  if (state === "waiting") return <span className="inline-flex items-center gap-1.5 text-[12px] text-muted"><Clock aria-hidden="true" size={12} />{quick ? "Quick edit · next" : "Waiting"}</span>;
  if (state === "working") return <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink"><LoaderCircle aria-hidden="true" size={12} className="motion-safe:animate-spin" />Working on it…</span>;
  return <StatusTag id={`note-live-${n}`} status={state} />;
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
    <li id={`${idPrefix}note-${n}`} className={`group relative flex min-w-0 flex-wrap gap-1 rounded-[8px] px-2 py-2.5 ${selected ? "bg-stage shadow-[inset_2px_0_0_var(--color-ink)]" : "hover:bg-stage/60"}`}>
      <button type="button" onClick={click} aria-label={`Note ${n}: ${note.text}`} className="flex min-w-0 flex-1 gap-3 rounded-[6px] p-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ink">
        <Thumb editor={editor} note={note} />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5 py-px">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <NumberDot n={n} />
            <span className="inline-flex items-center gap-1 pr-0.5 text-[12px] font-medium text-muted tabular-nums"><Clock aria-hidden="true" size={11} />{timeText(note.at)}</span>
            <TagChip kind={note.kind} by={note.kindBy} />
            {outcome && <StatusTag id={`${idPrefix}note-status-${n}`} status={outcome.status} />}
          </span>
          <span className="line-clamp-3 text-[14px] leading-5 break-words">{note.text}</span>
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
          triggerClass="grid size-11 shrink-0 place-items-center self-start rounded-[6px] text-muted outline-none hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-ink aria-expanded:bg-panel aria-expanded:text-ink md:size-7 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:aria-expanded:opacity-100"
          trigger={<Ellipsis aria-hidden="true" size={16} />}
          items={[
            { id: `${idPrefix}note-edit-${n}`, label: "Edit", icon: Pencil, onSelect: () => editor.editNote(note.id), disabled: editor.readOnly },
            { id: `${idPrefix}note-delete-${n}`, label: "Delete", icon: Trash2, onSelect: () => editor.removeNote(note.id), danger: true, disabled: editor.readOnly },
          ]}
        />
      )}
      {again && <div className="-mt-1 basis-full pl-[51px]">{again}</div>}
    </li>
  );
}

// The whole-video ask from the chat box, shown as a card of its own.
function AskCard({ text, outcome, editor, idPrefix = "" }: { text: string; outcome?: Outcome; editor?: ChatEditor; idPrefix?: string }) {
  return (
    <li id={`${idPrefix}note-ask`} className="flex min-w-0 flex-col gap-1 rounded-[8px] px-2.5 py-2.5">
      <span className="flex flex-wrap items-center gap-1.5 text-[12px]"><span className="font-medium">Whole video</span><TagChip kind="other" />
        {outcome && <StatusTag status={outcome.status} />}
      </span>
      <span className="line-clamp-3 text-[14px] leading-5 break-words">{text}</span>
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
      <section id="notes-result" aria-label={title} className="flex min-w-0 flex-col gap-2 rounded-[8px] bg-stage/70 p-3">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-brand text-brand-ink"><Check size={12} strokeWidth={3} /></span>
          <Title>{title}</Title>
        </div>
        <p className="text-[14px] leading-5 text-muted">
          {report ? `${done} of ${total} ${total === 1 ? "note" : "notes"} done. ` : ""}
          {fresh.plain ? "Here is what was done for each note." : fresh.whole && fresh.ranges.length === 0 ? "Playing from the start. The change is to the whole video." : `Playing from ${clock(start)}, just before your first change.`}
        </p>
        {report?.extra && <p className="text-[13px] leading-5 text-muted">{report.extra}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {fresh.ranges.length > 0 && <button id="guide-next-change" type="button" onClick={nextChange} className={quietButton}>Next change<ChevronRight aria-hidden="true" size={14} /></button>}
          <button id="guide-from-start" type="button" onClick={() => editor.playRange(0, timeline.duration)} className={quietButton}><RotateCcw aria-hidden="true" size={14} />Play from the start</button>
          <button id="guide-back-to-old" type="button" onClick={() => onOpenVersion(applied.from)} className="inline-flex h-11 items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] font-medium text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:h-8"><Undo2 aria-hidden="true" size={14} />Go back to {fromLabel}</button>
        </div>
      </section>
      {error && <p role="alert" className="text-[13px] text-red-700">{error}</p>}
      <ul className={rows}>
        {applied.notes.map((note, index) => {
          const outcome = outcomeOf(editor, note.id);
          const again = outcome && (outcome.status === "partly" || outcome.status === "skipped") ? (
            <button id={`note-retry-${index + 1}`} type="button" onClick={() => setError(editor.retryNote(note.id))} className="inline-flex h-11 items-center rounded-[8px] px-2 text-[12px] font-medium underline underline-offset-2 outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ink md:h-7">Try again in {next}</button>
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
      <button id="notes-past" type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-ml-2 inline-flex h-11 items-center gap-1.5 self-start rounded-[8px] px-2 text-[13px] font-medium text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:h-8">
        {editor.label} results ({total})<ChevronDown aria-hidden="true" size={14} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <ul className={rows}>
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
      {(count > 0 || afterResults) && (
        <div>
          <Title>{count === 0 ? `No notes for ${next} yet` : `${count} ${count === 1 ? "note" : "notes"} for ${next}`}</Title>
          {count > 0 && <p className="mt-0.5 text-[12px] leading-4 text-muted max-md:hidden">{`${editor.live.shown.size > 0 ? "Nothing is saved until you Apply." : "Nothing changes until you Apply."} Click a note to see its spot.`}</p>}
        </div>
      )}
      {count === 0 && !draft && (
        <div id="notes-empty" className="flex flex-col gap-1">
          <Title plain={afterResults}>Point at what to change</Title>
          <p className="max-w-[32rem] text-[14px] leading-5 text-muted">
            {phone ? "Tap anything on the video, then write what you want. To mark a part, tap Mark a part under the timeline."
              : "Pause the video and click on anything: a title, a caption, your face. Then write what you want. To mark a part, drag along the timeline."}
          </p>
        </div>
      )}
      {count > 0 && (
        <ul className={rows}>
          {notes.map((note, index) => <NoteCard key={note.id} editor={editor} note={note} n={index + 1} mode="list" />)}
        </ul>
      )}
      <button id="notes-helper-open" type="button" onClick={onOpenHelper} className="group -ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-[8px] px-2 text-[13px] leading-5 font-medium text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:min-h-8">
        Not sure what you can change? Pick from a list<ChevronRight aria-hidden="true" size={14} className="transition-transform group-hover:translate-x-0.5" />
      </button>
    </section>
  );
}

export { Results as NotesResults };

// A change that failed: one calm sentence, the notes that were sent (kept), Try again (sends them once more) and Edit notes (puts
// them back in the list). What the engine said is only under Details.
function Failed({ editor, next, failure, onRetry, retrying }: { editor: ChatEditor; next: string; failure: string; onRetry: () => void; retrying: boolean }) {
  const back = editor.sentBack;
  const notes = back?.notes ?? [];
  const ask = back?.ask ?? null;
  const view = failureView(failure, next);
  return (
    <section id="guide-failed" aria-label={`We couldn’t make ${next}`} className="flex min-w-0 flex-col gap-3">
      <Title>{`We couldn’t make ${next}`}</Title>
      <p role="alert" className="rounded-[8px] bg-stage px-3.5 py-2.5 text-[14px] leading-5">
        {view.text} {back ? "Your notes are kept: try again, or change them first." : `${editor.label} is unchanged.`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {back && <button id="guide-retry" type="button" onClick={onRetry} disabled={retrying || editor.readOnly} className={primaryButton}>{retrying ? <><LoaderCircle aria-hidden="true" size={14} className="motion-safe:animate-spin" />Sending…</> : "Try again"}</button>}
        <button id="guide-edit-notes" type="button" onClick={() => { if (!editor.restoreApplied()) editor.go("notes"); }} disabled={retrying} className={quietButton}><Pencil aria-hidden="true" size={14} />{back ? "Edit notes" : "Back to notes"}</button>
      </div>
      {(notes.length > 0 || ask) && (
        <ul className={rows}>
          {notes.map((note, index) => {
            const play = () => { const t = timeOf(note.at); if (t !== null) { editor.pause(); editor.seek(t); } };
            return <NoteCard key={note.id} editor={editor} note={note} n={index + 1} mode="result" onPlay={play} />;
          })}
          {ask && <AskCard text={ask.text} />}
        </ul>
      )}
      {view.details && (
        <details id="guide-failure-details" className="group text-[12px] leading-4 text-muted">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-[6px] outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:min-h-7 [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" size={13} className="group-open:rotate-90" />Details</summary>
          <p className="mt-1 break-words select-text">{view.details}</p>
        </details>
      )}
    </section>
  );
}

// While the version is made: the steps, and the notes with a spinner each. v1 keeps playing.
export function NotesMaking({ editor, next, percent, failure, onRetry, retrying = false }: { editor: ChatEditor; next: string; percent: number; failure?: string; onRetry?: () => void; retrying?: boolean }) {
  if (failure !== undefined) return <Failed editor={editor} next={next} failure={failure} onRetry={onRetry ?? (() => undefined)} retrying={retrying} />;
  const applied = editor.applied;
  const notes = applied?.notes ?? [];
  const ask = applied?.ask && applied.ask.text.trim() ? applied.ask : null;
  // After a reload (or the editor opened again) the sent notes are not in memory: the worker's count, else no number.
  const total = applied ? notes.length + (ask ? 1 : 0) : editor.progress?.total ?? 0;
  const quick = notes.filter((note) => note.ops.length > 0).length;
  const ai = applied ? total - quick : 0;
  const lines = [total === 0 ? "Got your notes" : total === 1 ? "Got your note" : `Got your ${total} notes`];
  if (quick > 0) lines.push(quick === 1 ? "Doing 1 quick edit" : `Doing ${quick} quick edits`);
  if (ai > 0) lines.push(ai === 1 ? "Asking the AI about 1 note" : `Asking the AI about ${ai} notes`);
  lines.push("Rendering the changed parts", `Saving ${next}`);
  const active = percent >= 92 ? lines.length - 1 : percent >= 75 ? lines.length - 2 : Math.min(lines.length - 3, Math.floor((percent / 75) * (lines.length - 2))) + 1;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <section id="guide-making" aria-label={`Making ${next}`} className="flex min-w-0 flex-col gap-3">
        <Title>{`Making ${next}`}</Title>
        {editor.progress && (
          <p id="notes-making-line" role="status" className="text-[13px] leading-5 text-muted tabular-nums">
            {progressLine(editor.progress, notes.find((note) => note.id === editor.progress?.current)?.kind ?? null)}
          </p>
        )}
        <div role="progressbar" aria-label={`Making ${next}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="h-1 overflow-hidden rounded-full bg-stage">
          <div className="h-full rounded-full bg-ink motion-safe:transition-[width] motion-safe:duration-700" style={{ width: `${Math.max(4, percent)}%` }} />
        </div>
        <ol className="flex flex-col gap-2.5 py-1">
          {lines.map((line, at) => {
            const state = at < active ? "done" : at === active ? "now" : "next";
            return (
              <li key={line} aria-current={state === "now" ? "step" : undefined} className={`flex items-center gap-2.5 text-[14px] leading-5 ${state === "next" ? "text-muted" : state === "now" ? "font-medium" : ""}`}>
                <span aria-hidden="true" className={`grid size-[18px] shrink-0 place-items-center rounded-full border ${state === "done" ? "border-ink bg-ink text-white" : state === "now" ? "border-ink" : "border-line"}`}>
                  {state === "done" ? <Check size={11} strokeWidth={3} /> : state === "now" ? <LoaderCircle size={12} className="motion-safe:animate-spin" /> : null}
                </span>
                {line}
              </li>
            );
          })}
        </ol>
        {(notes.length > 0 || ask) && (
          <ul className={rows}>
            {notes.map((note, index) => <NoteCard key={note.id} editor={editor} note={note} n={index + 1} mode="making" />)}
            {ask && <AskCard text={ask.text.trim()} editor={editor} />}
          </ul>
        )}
        <p className="text-[13px] leading-5 text-muted">You can add notes again when {next} is ready. Keep watching {editor.label} meanwhile.</p>
      </section>
    </div>
  );
}
