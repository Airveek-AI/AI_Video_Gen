"use client";

import { LEVEL_CHOICES, MOOD_CHOICES } from "../_lib/edit-guide";
import { LEVELS, type Level, type Mood } from "../_lib/edit-tray";
import { Hint, Problem, Step, type GuideTools } from "./guide-parts";
import { useState } from "react";

const choice = "flex min-h-14 flex-col items-start justify-center rounded-[10px] border bg-panel px-3.5 py-2 text-left disabled:opacity-50";

// The level closest to the number the engine wrote.
function nearest(level: number): Level {
  return (Object.entries(LEVELS) as [Level, number][]).reduce((best, entry) => (Math.abs(entry[1] - level) < Math.abs(best[1] - level) ? entry : best))[0];
}

// "Music": the mood and the volume. Each tap is one change; it merges with the music change already waiting.
export function GuideMusic({ editor, onOpenSettings }: Pick<GuideTools, "editor" | "onOpenSettings">) {
  const { timeline } = editor;
  const [problem, setProblem] = useState("");
  if (!timeline) return null;
  const off = timeline.settings?.music === false;
  const waiting = editor.tray.find((item) => item.op.op === "music")?.op;
  const pending = waiting && waiting.op === "music" ? waiting : null;
  const sound = timeline.sound;
  const mood = pending && pending.mood ? pending.mood : sound?.auto ? "auto" : sound?.music ?? "auto";
  const level = pending?.level ?? (sound ? nearest(sound.level) : null);
  const set = (next: { mood?: Mood | null; level?: Level | null }) => {
    const op = { op: "music" as const, mood: next.mood === undefined ? pending?.mood ?? null : next.mood, level: next.level === undefined ? pending?.level ?? null : next.level };
    setProblem(editor.add(op) ?? "");
  };
  return (
    <Step id="guide-music" title="Music" crumb="What do you want to change?" onBack={editor.back}>
      {off ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-[14px] leading-5">Music is off for this video.</p>
          <button id="guide-music-settings" type="button" onClick={onOpenSettings} className="inline-flex min-h-11 items-center rounded-[10px] border border-line bg-panel px-4 text-[13px] font-medium hover:bg-stage">Open Edit settings</button>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <span id="music-mood-label" className="text-[13px] font-medium">Mood</span>
            <div role="radiogroup" aria-labelledby="music-mood-label" className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {MOOD_CHOICES.map((item) => (
                <button key={item.id} id={`music-mood-${item.id}`} type="button" role="radio" aria-checked={mood === item.id} disabled={editor.readOnly}
                  onClick={() => set({ mood: item.id })}
                  className={`${choice} ${mood === item.id ? "border-ink" : "border-line hover:border-stone-400"}`}>
                  <span className="text-[15px] leading-5 font-medium">{item.title}</span>
                  {item.line && <span className="text-[13px] leading-5 text-muted">{item.line}</span>}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span id="music-level-label" className="text-[13px] font-medium">Volume</span>
            <div role="radiogroup" aria-labelledby="music-level-label" className="grid grid-cols-3 gap-2">
              {LEVEL_CHOICES.map((item) => (
                <button key={item.id} id={`music-level-${item.id}`} type="button" role="radio" aria-checked={level === item.id} disabled={editor.readOnly}
                  onClick={() => set({ level: item.id })}
                  className={`flex min-h-11 items-center justify-center rounded-[10px] border bg-panel px-2 text-[13px] font-medium disabled:opacity-50 ${level === item.id ? "border-ink" : "border-line hover:border-stone-400"}`}>{item.title}</button>
              ))}
            </div>
          </div>
          <Problem>{problem}</Problem>
          <Hint>You’ll hear it after Apply. Only the sound is remixed, so it’s quick.</Hint>
        </>
      )}
    </Step>
  );
}
