"use client";

import { Check } from "lucide-react";
import { mergeRanges, spanText } from "../_lib/edit-guide";
import { GuideHome } from "./guide-home";
import { primaryButton, Title, type GuideTools } from "./guide-parts";

type Props = Pick<GuideTools, "editor"> & {
  // The label of the version being made ("v2") and how far the worker is (0-100).
  next: string;
  percent: number;
  // Set when the change failed: the worker's plain message.
  failure?: string;
};

// While v2 is made: what is happening, in four lines that match the striped part of the timeline. v1 keeps playing.
export function GuideMaking({ editor, next, percent, failure }: Props) {
  const applied = editor.applied;
  const ranges = applied ? mergeRanges(applied.ranges) : [];
  const count = applied ? applied.ops.length + (applied.ask ? 1 : 0) : 0;
  const music = applied?.ops.find((op) => op.op === "music");
  const first = ranges[0];
  const lines: string[] = [count === 1 ? "Got your change" : count > 1 ? `Got your ${count} changes` : "Got your changes"];
  if (first) lines.push(ranges.length === 1 ? `Changing ${spanText(first.t0, first.t1)} (the striped part)` : "Changing the striped parts");
  if (music && music.op === "music") lines.push(music.mood === "calm" ? "Mixing the calmer music" : "Mixing the music");
  else lines.push("Mixing the sound");
  lines.push(`Saving ${next}`);
  // The worker's steps: Changing (up to 75%), mixing (up to 92%), saving after that.
  const active = percent >= 92 ? lines.length - 1 : percent >= 75 ? lines.length - 2 : 1;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <section id="guide-making" aria-label={`Making ${next}`} className="flex min-w-0 flex-col gap-3">
        <Title>{failure !== undefined ? `We couldn’t make ${next}` : `Making ${next}`}</Title>
        {failure !== undefined ? (
          <>
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[15px] leading-6 text-red-700">We couldn’t make {next}: {failure}. Your changes are still here.</p>
            <div><button id="guide-retry" type="button" onClick={editor.restoreApplied} className={primaryButton}>Try again</button></div>
          </>
        ) : (<>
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
        <p className="text-[13px] leading-5 text-muted">Only the striped part is made again, so it’s quick. Keep watching {editor.label} meanwhile. When {next} is ready, it plays from your first change.</p>
        </>)}
      </section>
      {failure === undefined && <GuideHome editor={editor} waitingFor={next} />}
    </div>
  );
}
