"use client";

import { MessageSquare, Sparkles } from "lucide-react";
import { Hint, Option, Step, type GuideTools } from "./guide-parts";
import { useState } from "react";

const WHOLE = ["Make it shorter", "A different style", "Change the colours"];

// "Something else": tell the AI, about one part of the video or the whole of it.
export function GuideAsk({ editor, ask }: Pick<GuideTools, "editor" | "ask">) {
  const [mode, setMode] = useState<"part" | "whole" | null>(null);
  return (
    <Step id="guide-ask" title="Something else" crumb="What do you want to change?" onBack={editor.back}>
      <div className="flex flex-col gap-2">
        <Option id="guide-ask-part" title="One part of the video" onClick={() => { setMode("part"); ask(); }} />
        <Option id="guide-ask-whole" title="The whole video" onClick={() => { setMode("whole"); editor.clearSelection(); ask(); }} />
      </div>
      {mode === "part" && (
        <p className="flex items-start gap-2 rounded-[10px] bg-stage p-3 text-[14px] leading-5"><MessageSquare aria-hidden="true" size={15} className="mt-0.5 shrink-0" />Tap a block on the timeline, then tell the AI what to change.</p>
      )}
      {mode === "whole" && (
        <div className="flex flex-wrap gap-2">
          {WHOLE.map((text) => (
            <button key={text} type="button" onClick={() => ask(text)} className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-line bg-panel px-3.5 text-[13px] hover:bg-stage md:min-h-9"><Sparkles aria-hidden="true" size={13} />{text}</button>
          ))}
        </div>
      )}
      <Hint>The AI changes only the part you picked.</Hint>
    </Step>
  );
}
