"use client";

import { Scissors } from "lucide-react";
import { useState } from "react";
import { clock } from "../_lib/timeline";
import { MAX_CUT_WORDS } from "../_lib/edit-tray";
import { rangeText, textOfRange } from "../_lib/transcript";
import { AddButton, Controls, Hint, Option, Problem, quietButton, Step, type GuideTools } from "./guide-parts";
import { GraphicList, RemoveGraphic } from "./guide-graphics";
import { WordPicker } from "./word-picker";

// "Cuts 2.4 s: “…the seventh edition”": how much goes, and the end of what goes.
function cutLine(seconds: number, text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const tail = words.length > 4 ? `…${words.slice(-3).join(" ")}` : words.join(" ");
  return `Cuts ${seconds.toFixed(1)} s: “${tail}”`;
}

function CutWords({ tools }: { tools: GuideTools }) {
  const { editor } = tools;
  const { selection, timeline } = editor;
  const [problem, setProblem] = useState("");
  const words = selection && timeline ? timeline.words.filter((word) => word.i <= selection.b && (word.to ?? word.i) >= selection.a) : [];
  const first = words[0];
  const end = words[words.length - 1];
  return (
    <Step id="guide-cut-words" title="A part where I talk" crumb="Cut something out" onBack={editor.back}>
      <WordPicker editor={editor} mode="range" marks="cut" hint="Tap the first word to cut, then the last word." />
      {selection && timeline && first && end && (
        <Controls>
          <div data-guide-controls="" className="flex flex-col gap-2">
            <p id="cut-summary" role="status" className="text-[14px] leading-5">{cutLine(end.t1 - first.t0, textOfRange(timeline, selection.a, selection.b))}</p>
            <div><AddButton disabled={editor.readOnly || words.length > MAX_CUT_WORDS} onClick={() => setProblem(editor.add({ op: "cut", words: rangeText(selection.a, selection.b) }) ?? "")} icon={<Scissors aria-hidden="true" size={15} />}>Cut this part</AddButton></div>
            <Problem>{problem}</Problem>
          </div>
        </Controls>
      )}
      <Hint>The video gets shorter. Takes about a minute after Apply.</Hint>
    </Step>
  );
}

function CutGraphic({ tools }: { tools: GuideTools }) {
  const { editor } = tools;
  const [problem, setProblem] = useState("");
  const scene = editor.selectedScene;
  const removing = scene !== null && editor.tray.some((item) => item.op.op === "remove_scene" && item.op.at === scene.words);
  return (
    <Step id="guide-cut-graphic" title="A graphic" crumb="Cut something out" onBack={editor.back} lead="These pop up on screen while you talk. Pick the one to remove.">
      <GraphicList editor={editor} selected={editor.selection?.kind === "scene" ? editor.selection.scene : null} onPick={(item) => editor.selectScene(item.id)} />
      {scene && scene.can.includes("remove") && (
        <Controls>
          <div data-guide-controls="" className="flex flex-col gap-2">
            <div><RemoveGraphic primary disabled={editor.readOnly || removing} onClick={() => setProblem(editor.add({ op: "remove_scene", at: scene.words }) ?? "")} /></div>
            <Hint>Your words stay. Only the graphic goes.</Hint>
            <Problem>{problem}</Problem>
          </div>
        </Controls>
      )}
    </Step>
  );
}

function Restore({ tools }: { tools: GuideTools }) {
  const { editor } = tools;
  const [problem, setProblem] = useState("");
  const cuts = editor.timeline?.cuts ?? [];
  return (
    <Step id="guide-cut-restore" title="Bring back a part I cut" crumb="Cut something out" onBack={editor.back}>
      <ul className="flex flex-col gap-2">
        {cuts.map((cut) => (
          <li key={cut.id} className="flex min-h-14 items-center gap-3 rounded-[10px] border border-line bg-panel p-3">
            <span className="w-9 shrink-0 text-[13px] text-muted tabular-nums">{clock(cut.at)}</span>
            <span className="min-w-0 flex-1 break-words text-[14px] leading-5">“{cut.text}”</span>
            <button id={`cut-restore-${cut.id}`} type="button" disabled={editor.readOnly} onClick={() => setProblem(editor.add({ op: "restore", words: cut.words }) ?? "")} className={quietButton}>Bring back</button>
          </li>
        ))}
      </ul>
      <Problem>{problem}</Problem>
    </Step>
  );
}

// "Cut something out": a part where I talk, a graphic, or a cut to bring back.
export function GuideCut({ tools, path }: { tools: GuideTools; path: string }) {
  const { editor } = tools;
  const { timeline } = editor;
  if (!timeline) return null;
  if (path === "cut.words") return <CutWords tools={tools} />;
  if (path === "cut.graphic") return <CutGraphic tools={tools} />;
  if (path === "cut.restore") return <Restore tools={tools} />;
  return (
    <Step id="guide-cut" title="Cut something out" crumb="What do you want to change?" onBack={editor.back}>
      <div className="flex flex-col gap-2">
        {timeline.words.length > 0 && <Option id="guide-pick-cut-words" title="A part where I talk" onClick={() => editor.go("cut.words")} />}
        {timeline.scenes.length > 0 && <Option id="guide-pick-cut-graphic" title="A graphic" onClick={() => editor.go("cut.graphic")} />}
        {timeline.cuts.length > 0 && <Option id="guide-pick-cut-restore" title="Bring back a part I cut" onClick={() => editor.go("cut.restore")} />}
      </div>
    </Step>
  );
}
