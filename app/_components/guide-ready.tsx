"use client";

import { Check, ChevronRight, Play, RotateCcw, Undo2 } from "lucide-react";
import { clock } from "../_lib/timeline";
import { playFrom } from "../_lib/edit-guide";
import { Badge, quietButton, Title, type GuideTools } from "./guide-parts";

type Props = Pick<GuideTools, "editor"> & {
  // Opens the editor on an earlier version (the one these changes were made from).
  onOpenVersion: (id: string) => void;
  // The label of that version, e.g. "v1".
  fromLabel: string;
};

// After Apply: v2 is playing from just before the first change; the changed parts are marked on the timeline.
export function GuideReady({ editor, onOpenVersion, fromLabel }: Props) {
  const { fresh, applied, timeline } = editor;
  if (!fresh || !applied || !timeline) return null;
  const start = playFrom(fresh.whole ? "whole" : fresh.ranges);
  const play = (index: number) => {
    const range = fresh.rows[index];
    if (range) editor.playRange(range.t0, Math.min(timeline.duration, range.t1 + 1));
  };
  // The next marked part after the playhead, round to the first one.
  const next = () => {
    const now = editor.clock.get();
    const range = fresh.ranges.find((item) => item.t0 > now + 0.6) ?? fresh.ranges[0];
    if (range) editor.playRange(Math.max(0, range.t0 - 0.5), timeline.duration);
  };
  return (
    <section id="guide-ready" aria-label={`${editor.label} is ready`} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-lime-300 bg-lime-50 p-4">
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-brand-ink"><Check size={14} /></span>
        <Title>{editor.label} is ready</Title>
      </div>
      <p className="text-[15px] leading-6 text-stone-700">
        {fresh.whole && fresh.ranges.length === 0
          ? "Playing from the start. The change is to the whole video."
          : `Playing from ${clock(start)}, just before your first change. New parts are marked in green on the timeline.`}
      </p>
      <ul className="flex flex-col gap-2">
        {applied.lines.map((line, index) => {
          const range = fresh.rows[index] ?? null;
          return (
            <li key={line.n} className="flex min-h-12 items-center gap-3 rounded-xl border border-lime-200 bg-white px-3 py-1.5 text-[14px] leading-5">
              <Badge n={line.n} tone="lime" />
              <span className="w-9 shrink-0 text-[13px] text-muted tabular-nums">{range ? clock(range.t0) : line.at}</span>
              <span className="min-w-0 flex-1 break-words">{line.text}</span>
              {range && (
                <button type="button" onClick={() => play(index)} aria-label={`Play change ${line.n}`} className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] text-muted hover:text-ink">
                  Play<Play aria-hidden="true" size={12} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <button id="guide-from-start" type="button" onClick={() => editor.playRange(0, timeline.duration)} className={quietButton}><RotateCcw aria-hidden="true" size={14} />Play from the start</button>
        {fresh.ranges.length > 0 && <button id="guide-next-change" type="button" onClick={next} className={quietButton}>Next change<ChevronRight aria-hidden="true" size={14} /></button>}
        <button id="guide-back-to-old" type="button" onClick={() => onOpenVersion(applied.from)} className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium hover:bg-white md:h-10"><Undo2 aria-hidden="true" size={14} />Go back to {fromLabel}</button>
      </div>
      <p className="flex flex-wrap items-center gap-1 text-[13px] leading-5 text-muted">
        Want something else? Pick again:
        <button id="guide-again" type="button" onClick={() => editor.go("home")} className="inline-flex min-h-11 items-center gap-0.5 underline md:min-h-0"><ChevronRight aria-hidden="true" size={13} />What do you want to change?</button>
      </p>
    </section>
  );
}
