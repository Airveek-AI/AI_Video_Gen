"use client";

import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { MAX_FIX } from "../_lib/edit-tray";
import { highlightOp, pendingOf, rangeText, textOfRange } from "../_lib/transcript";
import { AddButton, choiceButton, Controls, Done, Hint, Option, Problem, quietButton, Step, type GuideTools } from "./guide-parts";
import { WordPicker } from "./word-picker";

const BAD_CHAR = /[\u0000-\u001f\u007f<>]/;

// "Change “Oswald” to [____]": the control of the fix step. Remounts for each new pick, so it always starts from that pick.
function FixControl({ tools, a, b }: { tools: GuideTools; a: number; b: number }) {
  const { editor } = tools;
  const timeline = editor.timeline!;
  const words = rangeText(a, b);
  const picked = textOfRange(timeline, a, b);
  const earlier = pendingOf(timeline, editor.tray).fix.get(a);
  const [value, setValue] = useState(earlier?.first ? earlier.text : picked);
  const [problem, setProblem] = useState("");
  const [added, setAdded] = useState(false);
  const many = Math.abs(b - a) + 1;

  function submit() {
    const text = value.trim();
    if (!text) return setProblem("Type the right spelling.");
    if (BAD_CHAR.test(text)) return setProblem("Use letters, numbers and punctuation only.");
    const error = editor.add({ op: "fix", words, text });
    setProblem(error ?? "");
    setAdded(error === null && text !== picked);
  }

  return (
    <Controls>
      <form data-guide-controls="" className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <label htmlFor="word-fix-input" className="text-[14px] leading-5">Change <b className="font-semibold">“{picked}”</b> to</label>
        <input
          id="word-fix-input"
          value={value}
          maxLength={MAX_FIX}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          autoFocus={false}
          onChange={(event) => { setValue(event.target.value); setProblem(""); setAdded(false); }}
          aria-describedby={problem ? "word-error" : undefined}
          aria-invalid={problem ? true : undefined}
          className="h-11 min-w-0 rounded-[10px] border border-line bg-panel px-3 text-base outline-none focus:border-ink md:h-10 md:text-[15px]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <AddButton type="submit" disabled={editor.readOnly} icon={<Check aria-hidden="true" size={15} />}>Add this change</AddButton>
          <button id="word-extend" type="button" disabled={editor.readOnly || many >= 3} onClick={() => editor.selectWords(a, b + 1)} className={quietButton}><Plus aria-hidden="true" size={14} />Next word</button>
          {added && <Done>Added to your changes</Done>}
        </div>
        <span id="word-error"><Problem>{problem}</Problem></span>
      </form>
    </Controls>
  );
}

function Fix({ tools }: { tools: GuideTools }) {
  const { editor } = tools;
  const { selection } = editor;
  return (
    <Step id="guide-fix" title="Fix a wrong word" crumb="Words I say" onBack={editor.back}>
      <WordPicker editor={editor} mode="fix" hint="Tap the wrong word. You can pick up to 3 words in a row." />
      {selection && editor.timeline && <FixControl key={`${selection.a}-${selection.b}`} tools={tools} a={selection.a} b={selection.b} />}
    </Step>
  );
}

function Highlight({ tools }: { tools: GuideTools }) {
  const { editor } = tools;
  const { selection, timeline, tray } = editor;
  const [problem, setProblem] = useState("");
  const op = selection && timeline ? highlightOp(timeline, tray, selection.a, selection.b) : null;
  const removing = op?.op === "highlight" && !op.on;
  return (
    <Step id="guide-highlight" title="Highlight a word" crumb="Words I say" onBack={editor.back}>
      <WordPicker editor={editor} mode="word" hint="Tap the word to make it stand out in the captions." />
      {op && (
        <Controls>
          <div data-guide-controls="" className="flex flex-col gap-2">
            <div><AddButton disabled={editor.readOnly} onClick={() => setProblem(editor.add(op) ?? "")}>{removing ? "Remove highlight" : "Highlight it"}</AddButton></div>
            <Problem>{problem}</Problem>
          </div>
        </Controls>
      )}
    </Step>
  );
}

const POSITIONS = [["low", "Lower"], ["middle", "Middle"], ["default", "As the style sets it"]] as const;

function Position({ tools }: { tools: GuideTools }) {
  const { editor } = tools;
  const [problem, setProblem] = useState("");
  const pending = editor.tray.find((item) => item.op.op === "captions")?.op;
  const now = editor.timeline?.captions?.position;
  const current = pending && pending.op === "captions" ? pending.position ?? "default" : now === "low" || now === "middle" ? now : "default";
  return (
    <Step id="guide-position" title="Move the captions" crumb="Words I say" onBack={editor.back}>
      <div role="radiogroup" aria-label="Where the captions sit" className="grid grid-cols-3 gap-2">
        {POSITIONS.map(([value, title]) => (
          <button
            key={value}
            id={`captions-pos-${value}`}
            type="button"
            role="radio"
            aria-checked={current === value}
            disabled={editor.readOnly}
            onClick={() => setProblem(editor.add({ op: "captions", position: value === "default" ? null : value }) ?? "")}
            className={`${choiceButton} bg-panel ${current === value ? "border-ink" : "border-line hover:border-stone-400"}`}
          >{title}</button>
        ))}
      </div>
      <Problem>{problem}</Problem>
      <Hint>Takes about a minute after Apply.</Hint>
    </Step>
  );
}

// "Words I say": what can be done with the captions, one door each.
export function GuideCaptions({ tools, path }: { tools: GuideTools; path: string }) {
  const { editor } = tools;
  if (path === "captions.fix") return <Fix tools={tools} />;
  if (path === "captions.highlight") return <Highlight tools={tools} />;
  if (path === "captions.position") return <Position tools={tools} />;
  return (
    <Step id="guide-captions" title="Words I say" crumb="What do you want to change?" onBack={editor.back} lead="These are the words you speak. They show as captions at the bottom of your video.">
      <div className="flex flex-col gap-2">
        <Option id="guide-pick-fix" title="Fix a wrong word" onClick={() => editor.go("captions.fix")} />
        <Option id="guide-pick-highlight" title="Highlight a word" onClick={() => editor.go("captions.highlight")} />
        <Option id="guide-pick-position" title="Move the captions" onClick={() => editor.go("captions.position")} />
        <Option id="guide-settings-link" title="Hide or show captions" line="Captions are switched on and off in Edit settings." onClick={tools.onOpenSettings} />
      </div>
    </Step>
  );
}
