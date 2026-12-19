"use client";

import { Play, Plus, Trash2, Volume1, Shuffle, X } from "lucide-react";
import { useRef, useState } from "react";
import type { SfxKind } from "../_lib/timeline";
import { clock } from "../_lib/timeline";
import { Title } from "./guide-parts";
import type { ChatEditor } from "./use-chat-editor";

const KINDS: { id: SfxKind; label: string }[] = [
  { id: "pop", label: "Pop" }, { id: "whoosh", label: "Whoosh" }, { id: "click", label: "Click" }, { id: "ding", label: "Ding" },
];
const action = "inline-flex h-11 items-center gap-1.5 rounded-[10px] border border-line bg-panel px-3 text-[13px] font-medium outline-none enabled:hover:bg-stage focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-50 md:h-8 md:px-2.5";

// A sound effect of this version: play it, remove it, swap it or make it quieter (each one is a quick note), or add one at the playhead.
export function SfxDetail({ editor }: { editor: ChatEditor }) {
  const { sfxPanel, timeline } = editor;
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const stop = useRef<number | null>(null);
  if (!sfxPanel || !timeline) return null;
  const cue = sfxPanel.id ? timeline.sfx?.find((item) => item.id === sfxPanel.id) ?? null : null;
  const captionsOnly = timeline.mode === "captions";
  const off = timeline.settings?.sfx === false || captionsOnly;
  const disabled = editor.readOnly;
  const note = (op: Parameters<ChatEditor["add"]>[0]) => {
    const reason = editor.add(op);
    setError(reason);
    if (reason === null) editor.closeSfx();
  };
  const play = () => {
    if (!cue) return;
    const from = Math.max(0, cue.t - 0.6);
    editor.playRange(from, Math.min(timeline.duration, cue.t + 0.9));
    if (stop.current) window.clearTimeout(stop.current);
  };
  const heading = cue ? `Sound effect · ${cue.name} · ${clock(cue.t)}` : "Add a sound here";
  const word = () => {
    const now = editor.clock.get();
    return timeline.words.find((item) => item.t1 >= now)?.i ?? timeline.words.at(-1)?.i ?? 0;
  };
  return (
    <section id="sfx-detail" aria-label={heading} className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-line bg-panel p-3">
      <div className="flex items-center gap-2">
        <Title plain>{heading}</Title>
        <button type="button" aria-label="Close" onClick={editor.closeSfx} className="ml-auto grid size-11 place-items-center rounded-[8px] text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:size-7"><X aria-hidden="true" size={16} /></button>
      </div>
      {cue && (
        <div className="flex flex-wrap gap-2">
          <button id="sfx-play" type="button" onClick={play} className={action}><Play aria-hidden="true" size={13} />Play it</button>
          <button id="sfx-remove" type="button" disabled={disabled || off} onClick={() => note({ op: "sfx", at: cue.id, do: "remove" })} className={action}><Trash2 aria-hidden="true" size={13} />Remove it</button>
          <button id="sfx-swap" type="button" disabled={disabled || off} onClick={() => note({ op: "sfx", at: cue.id, do: "swap" })} className={action}><Shuffle aria-hidden="true" size={13} />Swap for another</button>
          <button id="sfx-quieter" type="button" disabled={disabled || off} onClick={() => note({ op: "sfx", at: cue.id, do: "quieter" })} className={action}><Volume1 aria-hidden="true" size={13} />Quieter</button>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <button id="sfx-add" type="button" aria-expanded={adding || !cue} disabled={disabled || off} onClick={() => setAdding(!adding)} className={`${action} self-start`}><Plus aria-hidden="true" size={13} />Add a sound here</button>
        {(adding || !cue) && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of sound">
            {KINDS.map((kind) => (
              <button key={kind.id} id={`sfx-add-${kind.id}`} type="button" disabled={disabled || off} onClick={() => note({ op: "sfx_add", word: word(), kind: kind.id as "pop" | "whoosh" | "click" | "ding" })} className={action}>{kind.label}</button>
            ))}
          </div>
        )}
      </div>
      {captionsOnly ? <p className="text-[13px] leading-5 text-muted">This video is captions only, so it has no sound effects to change.</p> : off && <p className="text-[13px] leading-5 text-muted">Sound effects are off. Turn them on in Edit settings.</p>}
      {error && <p role="alert" className="text-[13px] leading-5 text-red-700">{error}</p>}
    </section>
  );
}
