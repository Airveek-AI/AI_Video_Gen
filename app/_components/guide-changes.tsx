"use client";

import { Plus, X } from "lucide-react";
import { trayLine } from "../_lib/edit-guide";
import { Badge, quietButton, Step, type GuideTools } from "./guide-parts";

// "Your changes": every waiting change with the number of its pin on the timeline. Tap one to jump there.
export function GuideChanges({ editor }: GuideTools) {
  const { timeline, tray } = editor;
  if (!timeline) return null;
  const disabled = editor.readOnly;
  return (
    <Step id="guide-changes" title={`Your changes (${tray.length})`} lead="Nothing changes until you press Apply. The numbers match the pins on the timeline. Tap one to jump there.">
      <ul className="flex flex-col gap-2">
        {tray.map((item, index) => {
          const line = trayLine(item, timeline, index + 1);
          return (
            <li key={`${index}:${item.line}`} id={`edit-tray-item-${line.n}`} className="flex min-h-12 items-center rounded-xl border border-line bg-white pr-1 focus-within:border-ink hover:border-stone-400">
              <button type="button" onClick={() => editor.jump(index)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl py-2 pl-3 text-left text-[14px] leading-5">
                <Badge n={line.n} />
                <span className="w-9 shrink-0 text-[13px] text-muted tabular-nums">{line.at}</span>
                <span className="min-w-0 flex-1 break-words">{line.text}</span>
              </button>
              <button id={`edit-tray-remove-${line.n}`} type="button" aria-label={`Remove change ${line.n}: ${line.text}`} onClick={() => editor.remove(index)} disabled={disabled} className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:text-ink disabled:opacity-50">
                <X aria-hidden="true" size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <button id="guide-more" type="button" onClick={() => editor.go("home")} className={quietButton}><Plus aria-hidden="true" size={14} />Change something else</button>
        <button id="edit-tray-clear" type="button" onClick={editor.clear} disabled={disabled} className="h-11 rounded-full px-3 text-[13px] text-muted hover:bg-surface hover:text-ink disabled:opacity-50 md:h-10">Clear all</button>
      </div>
    </Step>
  );
}
