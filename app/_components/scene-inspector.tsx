"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { clock, labelOf, type Scene } from "../_lib/timeline";
import { ModalSurface } from "./dialog";
import { usePhone } from "./timeline-strip";
import type { ChatEditor } from "./use-chat-editor";

const LAYOUTS = ["full", "split", "takeover"] as const;
const idOf = (field: string) => field.replaceAll(".", "-");

// One text field. Its draft is kept here; the edit goes to the tray on blur or Enter, never per keystroke.
function Field({ editor, scene, field, text, min, max }: { editor: ChatEditor; scene: Scene; field: string; text: string; min: number; max: number }) {
  const pending = editor.tray.find((item) => item.op.op === "text" && item.op.at === scene.words && item.op.field === field)?.op;
  const shown = pending && pending.op === "text" ? pending.value : text;
  const [draft, setDraft] = useState(shown);
  const [error, setError] = useState("");
  const length = Array.from(draft).length;
  const id = `scene-field-${idOf(field)}`;

  function commit() {
    if (draft === shown) return;
    const problem = editor.add({ op: "text", at: scene.words, field, value: draft });
    setError(problem ?? "");
    // A refused edit keeps what the creator typed, so they can fix it.
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium capitalize">{field.replaceAll(".", " ")}</label>
      <input
        id={id} type="text" value={draft} maxLength={max} disabled={editor.readOnly} aria-describedby={`${id}-note`} aria-invalid={error ? true : undefined}
        onChange={(event) => { setDraft(event.target.value); setError(""); }}
        onBlur={commit}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); } }}
        className="h-11 w-full rounded-xl border border-line bg-white px-3 text-base outline-none focus:border-stone-400 disabled:opacity-60 md:h-10 md:text-[15px]"
      />
      <p id={`${id}-note`} className="flex justify-between gap-3 text-xs text-muted">
        <span role={error || length >= max ? "alert" : undefined} className={error ? "text-red-700" : ""}>{error || (length >= max ? `Keep it to ${max} characters` : min === 0 && length === 0 ? "Optional" : "")}</span>
        <span>{length}/{max}</span>
      </p>
    </div>
  );
}

function Inspector({ editor, scene, onAsk }: { editor: ChatEditor; scene: Scene; onAsk: () => void }) {
  const layoutNow = editor.tray.find((item) => item.op.op === "layout" && item.op.at === scene.words)?.op;
  const layout = layoutNow && layoutNow.op === "layout" ? layoutNow.value : scene.layout;
  const removing = editor.tray.some((item) => item.op.op === "remove_scene" && item.op.at === scene.words);
  const [error, setError] = useState("");
  const editable = scene.can.includes("text") && scene.texts.length > 0;
  const note = (problem: string | null) => setError(problem ?? "");

  return (
    <div id="scene-inspector" className="flex flex-col gap-4">
      <h3 className="text-[15px] font-medium">Scene {scene.n}{labelOf(scene) ? ` · ${labelOf(scene)}` : ""} · {clock(scene.t0)}–{clock(scene.t1)}</h3>
      {removing && <p role="status" className="rounded-xl bg-surface px-3 py-2 text-[13px]">This scene will be removed when you apply. Undo it in the tray.</p>}
      {!removing && editable && scene.texts.map((item) => (
        <Field key={`${scene.id}:${item.field}:${editor.tray.find((entry) => entry.op.op === "text" && entry.op.at === scene.words && entry.op.field === item.field)?.line ?? ""}`}
          editor={editor} scene={scene} field={item.field} text={item.text} min={item.min} max={item.max} />
      ))}
      {!removing && !editable && <p className="text-[13px] leading-5 text-muted">This animated graphic can be removed or changed by asking AI</p>}
      {!removing && scene.can.includes("layout") && (
        <div className="flex flex-col gap-1">
          <span id="scene-layout-label" className="text-[13px] font-medium">Layout</span>
          <div role="radiogroup" aria-labelledby="scene-layout-label" className="flex gap-1 rounded-full bg-surface p-1 self-start">
            {LAYOUTS.map((value) => (
              <button
                key={value} id={`scene-layout-${value}`} type="button" role="radio" aria-checked={layout === value} disabled={editor.readOnly}
                onClick={() => note(editor.add({ op: "layout", at: scene.words, value }))}
                className={`h-11 rounded-full px-4 text-[13px] font-medium capitalize disabled:opacity-60 md:h-9 ${layout === value ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}
              >{value}</button>
            ))}
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {scene.can.includes("ask") && (
          <button id="scene-ask" type="button" onClick={onAsk} className="h-11 rounded-full border border-line bg-white px-4 text-[13px] font-medium hover:bg-surface md:h-9">Ask AI about this scene</button>
        )}
        {!removing && scene.can.includes("remove") && (
          <button id="scene-remove" type="button" disabled={editor.readOnly} onClick={() => note(editor.add({ op: "remove_scene", at: scene.words }))} className="h-11 rounded-full border border-line bg-white px-4 text-[13px] font-medium hover:bg-surface disabled:opacity-60 md:h-9">Remove scene</button>
        )}
      </div>
      {!removing && scene.can.includes("remove") && <p className="-mt-2 text-xs text-muted">Removes the graphic. Your words stay.</p>}
    </div>
  );
}

// The Scenes tab: the list of scenes, and the selected scene's fields (beside the list, or in a sheet on a phone).
export function SceneInspector({ editor }: { editor: ChatEditor }) {
  const phone = usePhone();
  const [sheet, setSheet] = useState(false);
  const { timeline, selection, selectedScene } = editor;
  if (!timeline) return null;
  const picked = selection?.kind === "scene" ? selectedScene : null;
  const askAbout = () => {
    setSheet(false);
    requestAnimationFrame(() => document.getElementById("prompt-input")?.focus());
  };

  return (
    <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-start">
      <ul id="scene-list" aria-label="Scenes" className="flex min-w-0 flex-col gap-1 md:w-64 md:shrink-0">
        {timeline.scenes.map((scene) => {
          const on = picked?.id === scene.id;
          return (
            <li key={scene.id}>
              <button
                id={`scene-row-${scene.id}`} type="button" aria-pressed={on} disabled={editor.readOnly && !on}
                onClick={() => { if (on && phone) setSheet(true); else editor.selectScene(scene.id); }}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-[13px] ${on ? "border-ink bg-white" : "border-line bg-white hover:bg-surface"}`}
              >
                <span className="min-w-0 truncate">{scene.n} · {labelOf(scene) || scene.type}</span>
                <span className="shrink-0 text-muted">{clock(scene.t0)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {picked && !phone && <div className="min-w-0 flex-1"><Inspector editor={editor} scene={picked} onAsk={askAbout} /></div>}
      {picked && phone && (
        <button id="scene-edit-open" type="button" onClick={() => setSheet(true)} className="h-11 self-start rounded-full bg-white px-4 text-[13px] font-medium shadow-sm ring-1 ring-line">Edit scene {picked.n}</button>
      )}
      {picked && phone && sheet && (
        <ModalSurface id="scene-sheet" labelledBy="scene-sheet-title" onClose={() => setSheet(false)}
          className="fixed inset-x-0 top-auto bottom-0 m-0! max-h-[85dvh] w-full rounded-b-none! rounded-t-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl md:hidden">
          <div className="mb-2 flex items-center justify-between gap-4">
            <h2 id="scene-sheet-title" className="text-sm font-medium">Edit scene {picked.n}</h2>
            <button id="scene-sheet-close" type="button" aria-label="Close" autoFocus onClick={() => setSheet(false)} className="-mr-2 grid size-11 place-items-center rounded-full text-stone-500 hover:bg-stone-200"><X aria-hidden="true" size={16} /></button>
          </div>
          <Inspector editor={editor} scene={picked} onAsk={askAbout} />
        </ModalSurface>
      )}
    </div>
  );
}
