"use client";

import { Pencil, Play } from "lucide-react";
import { useState } from "react";
import type { Video } from "../_lib/videos";
import { versionName, versionTitle } from "../_lib/notes";
import { Title } from "./guide-parts";

export type VersionEntry = { video: Video; number: number };

const action = "inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-[13px] font-medium hover:bg-surface md:h-9";

// "2 min ago", "3 h ago", "Dec 18".
export function ago(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// The line under a version's name: how its notes went, or where it came from.
export function versionLine(video: Video, time: string): string {
  if (video.parent === null) return `Original · ${time}`;
  const report = video.report;
  if (!report) return `From the chat · ${time}`;
  const total = report.notes.length;
  if (total === 0) return `From the chat · ${time}`;
  const done = report.notes.filter((note) => note.status === "applied").length;
  return `${total === 1 ? "1 note" : `${total} notes`} · ${done === total ? "all done" : `${done} of ${total} done`} · ${time}`;
}

// Every finished version of this chat, newest first. Play and Edit this one open that version in the editor.
export function VersionsPanel({ versions, baseId, onOpenVersion, onPlayBase }: {
  versions: VersionEntry[]; baseId: string; onOpenVersion: (id: string) => void; onPlayBase: () => void;
}) {
  // Read once when the tab opens; "2 min ago" does not tick while it is open.
  const [now] = useState(() => Date.now());
  return (
    <section id="versions-panel" aria-label="Versions" className="flex min-w-0 flex-col gap-3">
      <Title>Versions ({versions.length})</Title>
      <ol className="flex flex-col gap-2">
        {versions.map(({ video, number }) => {
          const current = video.id === baseId;
          return (
            <li key={video.id} id={`version-row-${number}`} className={`flex min-w-0 flex-col gap-2 rounded-xl border bg-white p-2.5 ${current ? "border-ink" : "border-line"}`}>
              <div className="flex min-w-0 items-center gap-3">
                <span aria-hidden="true" className="grid h-[72px] w-[41px] shrink-0 place-items-center rounded-lg bg-stone-200 text-[12px] font-medium text-stone-600">v{number}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2 text-[15px] leading-5 font-medium">
                    <span className="min-w-0 break-words">{versionTitle(`v${number}`, video)}</span>
                    {current && <span className="inline-flex h-5 items-center rounded-full bg-brand/40 px-2 text-[11px] font-medium text-brand-ink">Now editing</span>}
                  </span>
                  <span className="text-[13px] leading-5 text-muted">{versionLine(video, ago(video.createdAt, now))}</span>
                  <span className="sr-only">{versionName(video)}</span>
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button id={`version-play-${number}`} type="button" className={action} onClick={() => (current ? onPlayBase() : onOpenVersion(video.id))}><Play aria-hidden="true" size={13} />Play</button>
                {!current && video.changeable && (
                  <button id={`version-edit-${number}`} type="button" className={action} onClick={() => onOpenVersion(video.id)}><Pencil aria-hidden="true" size={13} />Edit this one</button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
