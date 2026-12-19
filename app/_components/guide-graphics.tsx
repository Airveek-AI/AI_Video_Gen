"use client";

import { Check, ChevronDown, Play, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { fieldName, graphicText, isAnimated, layoutName, spanText } from "../_lib/edit-guide";
import { MAX_VALUE } from "../_lib/edit-tray";
import { wordsIn, parseRange, type Scene } from "../_lib/timeline";
import { AddButton, Controls, Done, GraphicThumb, Hint, Problem, primaryButton, quietButton, Step, Tag, type GuideTools } from "./guide-parts";
import type { ChatEditor } from "./use-chat-editor";

const LAYOUTS = ["split", "takeover", "full"] as const;
export const STARTERS = ["Make it shorter", "Change the picture", "Different colours"];

const touches = (editor: ChatEditor, scene: Scene) => editor.tray.some((item) => "at" in item.op && item.op.at === scene.words);
const isNew = (editor: ChatEditor, scene: Scene) => editor.fresh !== null && editor.fresh.ranges.some((range) => scene.t0 < range.t1 && scene.t1 > range.t0);

// The words spoken while a graphic shows, cut short: “The Indo-Africa B2B Expo 2026…”.
function spokenOf(editor: ChatEditor, scene: Scene): string {
  const range = parseRange(scene.words);
  if (!range || !editor.timeline) return "";
  const words = wordsIn(editor.timeline, range.a, range.b).map((word) => word.text);
  const head = words.slice(0, 6).join(" ");
  return words.length > 6 ? `${head}…` : head;
}

// One row per graphic: its picture, its own text, its time and what is going on with it.
export function GraphicList({ editor, selected, onPick }: { editor: ChatEditor; selected?: string | null; onPick: (scene: Scene) => void }) {
  const { timeline } = editor;
  if (!timeline) return null;
  if (timeline.scenes.length === 0) return <p className="rounded-[12px] bg-stage p-4 text-[14px] leading-5">This video has captions only. There’s no text on screen to change.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {timeline.scenes.map((scene, index) => {
        const { main, second } = graphicText(scene);
        const on = selected === scene.id;
        return (
          <li key={scene.id}>
            <button
              id={`graphic-${scene.id}`}
              type="button"
              aria-pressed={selected === undefined ? undefined : on}
              disabled={editor.readOnly}
              onClick={() => onPick(scene)}
              className={`flex min-h-16 w-full items-center gap-3 rounded-[10px] border bg-panel p-2 text-left disabled:opacity-60 ${on ? "border-ink" : "border-line hover:border-stone-400"}`}
            >
              <GraphicThumb editor={editor} index={index} height={52} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] leading-5 font-semibold">{main}</span>
                {second && <span className="block truncate text-[13px] leading-5 text-muted">{second}</span>}
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[12px] leading-5 text-muted tabular-nums">{spanText(scene.t0, scene.t1)}</span>
                  {isAnimated(scene) && <Tag tone="grey">Animated</Tag>}
                  {touches(editor, scene) && <Tag tone="orange">Changed</Tag>}
                  {isNew(editor, scene) && <Tag tone="lime">New</Tag>}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// "Remove this graphic": in the graphic's own panel and under Cut something out.
export function RemoveGraphic({ primary = false, disabled, onClick }: { primary?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button id="graphic-remove" type="button" disabled={disabled} onClick={onClick} className={primary ? primaryButton : quietButton}>
      <Trash2 aria-hidden="true" size={primary ? 15 : 14} />Remove this graphic
    </button>
  );
}

// Where the graphic sits, drawn as a tiny phone: half screen, a big card, or over the speaker.
function Pictogram({ layout }: { layout: (typeof LAYOUTS)[number] }) {
  const card = layout === "split" ? "inset-x-0.5 bottom-0.5 h-[45%]" : layout === "takeover" ? "inset-0.5" : "inset-x-0.5 top-[30%] h-[25%] opacity-70";
  return (
    <span aria-hidden="true" className="relative block h-9 w-5 shrink-0 rounded-[4px] border border-stone-400 bg-stone-100">
      <span className={`absolute rounded-[2px] bg-stone-500 ${card}`} />
    </span>
  );
}

function Fields({ editor, scene, onAdded }: { editor: ChatEditor; scene: Scene; onAdded: () => void }) {
  const pendingOf = (field: string) => {
    const found = editor.tray.find((item) => item.op.op === "text" && item.op.at === scene.words && item.op.field === field)?.op;
    return found && found.op === "text" ? found.value : null;
  };
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(scene.texts.map((item) => [item.field, pendingOf(item.field) ?? item.text])));
  const [problem, setProblem] = useState("");
  const changed = scene.texts.filter((item) => (drafts[item.field] ?? item.text) !== (pendingOf(item.field) ?? item.text));

  function submit(fields: typeof changed) {
    if (fields.length === 0) return;
    const error = editor.addAll(fields.map((item) => ({ op: "text" as const, at: scene.words, field: item.field, value: drafts[item.field] ?? "" })));
    setProblem(error ?? "");
    if (error === null) onAdded();
  }

  return (
    <>
      {scene.texts.map((item) => {
        const draft = drafts[item.field] ?? item.text;
        const id = `graphic-field-${item.field.replaceAll(".", "-")}`;
        const length = Array.from(draft).length;
        const edited = draft !== item.text;
        return (
          <div key={item.field} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={id} className="text-[13px] font-medium">{fieldName(item.field)}</label>
              <span className="text-[12px] text-muted tabular-nums">{length}/{item.max}</span>
            </div>
            <div className="flex min-h-11 items-center gap-2 rounded-[10px] border border-line bg-panel px-3 focus-within:border-ink md:min-h-10">
              {edited && item.text && <s className="max-w-[40%] shrink-0 truncate text-[14px] text-muted">{item.text}</s>}
              <input
                id={id}
                type="text"
                value={draft}
                maxLength={Math.min(item.max, MAX_VALUE)}
                disabled={editor.readOnly}
                autoComplete="off"
                enterKeyHint="done"
                aria-describedby={`${id}-note`}
                data-graphic-field=""
                onBlur={(event) => {
                  // A change typed but not added is added when the focus leaves the fields, so Apply never misses it.
                  const next = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
                  if (next && (next.hasAttribute("data-graphic-field") || next.closest("[data-guide-controls]"))) return;
                  submit(changed);
                }}
                onChange={(event) => { setDrafts({ ...drafts, [item.field]: event.target.value }); setProblem(""); }}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); submit(changed); } }}
                className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none md:text-[15px]"
              />
            </div>
            <p id={`${id}-note`} className="min-h-4 text-[12px] leading-4 text-muted">{length >= item.max ? `Keep it to ${item.max} characters` : item.min === 0 && length === 0 ? "Optional" : ""}</p>
          </div>
        );
      })}
      <Problem>{problem}</Problem>
      <Controls inline>
        <div data-guide-controls="" className="flex flex-wrap items-center gap-2">
          <AddButton disabled={changed.length === 0 || editor.readOnly} onClick={() => submit(changed)} icon={<Check aria-hidden="true" size={15} />}>Add this change</AddButton>
        </div>
      </Controls>
    </>
  );
}

function More({ editor, scene, tools }: { editor: ChatEditor; scene: Scene; tools: GuideTools }) {
  const pending = editor.tray.find((item) => item.op.op === "layout" && item.op.at === scene.words)?.op;
  const layout = pending && pending.op === "layout" ? pending.value : scene.layout;
  const removing = editor.tray.some((item) => item.op.op === "remove_scene" && item.op.at === scene.words);
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState(false);
  const note = (error: string | null) => setProblem(error ?? "");
  const span = spanText(scene.t0, scene.t1);
  return (
    <div id="graphic-more-panel" className="flex flex-col gap-4 rounded-[10px] bg-stage p-3">
      {scene.can.includes("layout") && (
        <div className="flex flex-col gap-1.5">
          <span id="graphic-layout-label" className="text-[13px] font-medium">Where it sits</span>
          <div role="radiogroup" aria-labelledby="graphic-layout-label" className="grid grid-cols-3 gap-2">
            {LAYOUTS.map((value) => (
              <button
                key={value}
                id={`graphic-layout-${value}`}
                type="button"
                role="radio"
                aria-checked={layout === value}
                disabled={editor.readOnly}
                onClick={() => note(editor.add({ op: "layout", at: scene.words, value }))}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-[10px] border bg-panel px-1 py-2 text-[12px] leading-4 font-medium disabled:opacity-50 ${layout === value ? "border-ink" : "border-line hover:border-stone-400"}`}
              >
                <Pictogram layout={value} />
                {layoutName(value)}
              </button>
            ))}
          </div>
        </div>
      )}
      {scene.can.includes("remove") && (
        <div className="flex flex-col gap-1">
          <div><RemoveGraphic disabled={editor.readOnly || removing} onClick={() => note(editor.add({ op: "remove_scene", at: scene.words }))} /></div>
          <Hint>Your words stay. Only the graphic goes.</Hint>
        </div>
      )}
      {scene.can.includes("ask") && (
        <div className="flex flex-col gap-2">
          <div><button id="graphic-ask" type="button" onClick={() => { setAsking(true); tools.ask(); }} className={quietButton}><Sparkles aria-hidden="true" size={14} />Ask AI to change it…</button></div>
          {asking && (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] leading-5 text-muted">Text at {span} is picked. Tell the AI what to change in the chat box below, or start with one of these.</p>
              <div className="flex flex-wrap gap-2">
                {STARTERS.map((text) => <button key={text} type="button" onClick={() => tools.ask(text)} className="min-h-11 rounded-[10px] border border-line bg-panel px-3.5 text-[13px] hover:bg-stage md:min-h-9">{text}</button>)}
              </div>
            </div>
          )}
        </div>
      )}
      <Problem>{problem}</Problem>
    </div>
  );
}

// One graphic: its picture, what it says and the fields to change.
function GraphicDetail({ tools, scene }: { tools: GuideTools; scene: Scene }) {
  const { editor } = tools;
  const [more, setMore] = useState(false);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(false), 2500);
    return () => window.clearTimeout(timer);
  }, [added]);
  // The fields start again from what is waiting, so an Undo in the changes bar shows up here.
  const pendingKey = editor.tray.filter((item) => item.op.op === "text" && item.op.at === scene.words).map((item) => JSON.stringify(item.op)).join("|");
  const index = editor.timeline?.scenes.indexOf(scene) ?? 0;
  const span = spanText(scene.t0, scene.t1);
  const animated = isAnimated(scene);
  const spoken = spokenOf(editor, scene);
  return (
    <Step id="graphic-detail" title={`Text at ${span}`} crumb="Text on screen" onBack={editor.back} label={`Text at ${span}`}>
      <div className="flex min-w-0 flex-col gap-4 rounded-[12px] border border-line bg-panel p-3.5">
        <div className="flex items-end gap-3">
          <span className="hidden shrink-0 md:flex"><GraphicThumb editor={editor} index={index} height={112} /></span>
          <span className="flex shrink-0 md:hidden"><GraphicThumb editor={editor} index={index} height={64} /></span>
          <div className="flex min-w-0 flex-col items-start gap-2">
            <p className="text-[13px] leading-5 text-muted max-md:sr-only">{spoken ? `This graphic shows while you say “${spoken}”. It is outlined on the video.` : "It is outlined on the video."}</p>
            <button id="graphic-play" type="button" onClick={() => editor.playRange(scene.t0, scene.t1)} className={quietButton}><Play aria-hidden="true" size={13} />Play this part</button>
          </div>
        </div>
        {animated || !scene.can.includes("text") ? (
          <p className="text-[14px] leading-5">This is an animated graphic. You can remove it, move it, or ask the AI to change it.</p>
        ) : (
          <Fields key={pendingKey} editor={editor} scene={scene} onAdded={() => setAdded(true)} />
        )}
        <div className="flex flex-col items-start gap-2">
          <button id="graphic-more" type="button" aria-expanded={more} aria-controls="graphic-more-panel" onClick={() => setMore(!more)} className={quietButton}>
            More for this graphic<ChevronDown aria-hidden="true" size={14} className={more ? "rotate-180" : ""} />
          </button>
          {more && <div className="w-full"><More editor={editor} scene={scene} tools={tools} /></div>}
        </div>
        {added && <Done>Added to your changes</Done>}
        <Hint>You’ll see it in the video after you press Apply.</Hint>
      </div>
    </Step>
  );
}

// "Text on screen": the list of graphics, then the one picked.
export function GuideGraphics({ tools, id }: { tools: GuideTools; id: string | null }) {
  const { editor } = tools;
  const scene = id ? editor.timeline?.scenes.find((item) => item.id === id) ?? null : null;
  if (scene) return <GraphicDetail tools={tools} scene={scene} />;
  return (
    <Step id="guide-graphics" title="Text on screen" crumb="What do you want to change?" onBack={editor.back} lead="These pop up on screen while you talk. Pick the one to change.">
      <GraphicList editor={editor} onPick={(item) => { editor.go(`text.${item.id}`); editor.selectScene(item.id); }} />
    </Step>
  );
}
