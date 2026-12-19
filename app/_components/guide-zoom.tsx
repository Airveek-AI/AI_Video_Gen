"use client";

import { useState } from "react";
import { choiceButton, Controls, Hint, Problem, Step, type GuideTools } from "./guide-parts";
import { WordPicker } from "./word-picker";

const CHOICES = [["punch", "Quick zoom"], ["push", "Slow zoom"], ["none", "No zoom"]] as const;

// "Zoom in on a moment": pick the word, then how the camera moves.
export function GuideZoom({ editor }: Pick<GuideTools, "editor">) {
  const { selection, timeline, tray } = editor;
  const [problem, setProblem] = useState("");
  const word = selection ? selection.a : null;
  const pending = word === null ? undefined : tray.find((item) => item.op.op === "zoom" && item.op.word === word)?.op;
  const has = word !== null && (pending && pending.op === "zoom" ? pending.type !== null : timeline?.zooms.some((zoom) => zoom.word === word) === true);
  const current = pending && pending.op === "zoom" ? pending.type ?? "none" : timeline?.zooms.find((zoom) => zoom.word === word)?.type ?? null;
  return (
    <Step id="guide-zoom" title="Zoom in on a moment" crumb="What do you want to change?" onBack={editor.back}>
      <WordPicker editor={editor} mode="word" marks="zoom" hint="Tap the word where the camera should zoom in." />
      {word !== null && (
        <Controls>
          <div data-guide-controls="" role="radiogroup" aria-label="How the camera moves" className="grid grid-cols-3 gap-2">
            {CHOICES.filter(([value]) => value !== "none" || has).map(([value, title]) => (
              <button
                key={value}
                id={`zoom-${value}`}
                type="button"
                role="radio"
                aria-checked={current === value}
                disabled={editor.readOnly}
                onClick={() => setProblem(editor.add({ op: "zoom", word, type: value === "none" ? null : value }) ?? "")}
                className={`${choiceButton} bg-white ${current === value ? "border-ink" : "border-line hover:border-stone-400"}`}
              >{title}</button>
            ))}
          </div>
          <Problem>{problem}</Problem>
        </Controls>
      )}
      <Hint>Takes about a minute after Apply.</Hint>
    </Step>
  );
}
