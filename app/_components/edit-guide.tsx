"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { GuideAsk } from "./guide-ask";
import { GuideCaptions } from "./guide-captions";
import { GuideCut } from "./guide-cut";
import { GuideGraphics } from "./guide-graphics";
import { GuideHome } from "./guide-home";
import { ArrowLeft } from "lucide-react";
import { NoteEditor } from "./note-editor";
import { NotesList, NotesMaking, NotesResults } from "./notes-panel";
import { SfxDetail } from "./sfx-detail";
import { VersionsPanel, type VersionEntry } from "./versions-panel";
import { GuideMusic } from "./guide-music";
import type { GuideTools } from "./guide-parts";
import { GuideZoom } from "./guide-zoom";

type Props = {
  tools: GuideTools;
  // The label of the version being made ("v2") and how far the worker is (0-100).
  next: string;
  percent: number;
  // What the engine said when the last change from this version failed ("" when it said nothing), and the way to send it again.
  failure?: string;
  onRetry: () => void;
  retrying: boolean;
  onOpenVersion: (id: string) => void;
  fromLabel: string;
  // Every finished version of this chat, newest first, for the Versions tab.
  versions: VersionEntry[];
};

// The panel beside the video. It asks one question first ("What do you want to change?"), then shows only the step for the answer.
export function EditGuide({ tools, next, percent, failure, onRetry, retrying, onOpenVersion, fromLabel, versions }: Props) {
  const { editor } = tools;
  const path = editor.guide;
  let view: ReactNode;
  let name: string;

  const notesView = (
    <>
      <NoteEditor editor={editor} />
      <SfxDetail key={editor.sfxPanel?.id ?? "add"} editor={editor} />
      <NotesList editor={editor} next={next} onOpenHelper={() => editor.go("home")} />
    </>
  );
  const helper = (inner: ReactNode) => (
    <div id="notes-helper" className="flex min-w-0 flex-col gap-3">
      {path === "home" && (
        <button id="notes-helper-back" type="button" onClick={() => editor.go("notes")} className="-ml-2 inline-flex h-11 items-center gap-1.5 self-start rounded-[8px] px-2 text-[13px] font-medium text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:h-8">
          <ArrowLeft aria-hidden="true" size={15} />Back to notes
        </button>
      )}
      {inner}
    </div>
  );

  if (editor.tab === "versions" && !editor.busy && editor.base) {
    name = "versions";
    view = <VersionsPanel versions={versions} baseId={editor.base.id} onOpenVersion={onOpenVersion} onPlayBase={() => editor.timeline && editor.playRange(0, editor.timeline.duration)} />;
  } else if (editor.busy) {
    name = "making";
    view = <NotesMaking editor={editor} next={next} percent={percent} />;
  } else if (failure !== undefined && (path === "making" || (path === "notes" && editor.sentBack !== null && editor.notes.length === 0 && !editor.draft && !editor.sfxPanel))) {
    // Right after Apply, or later (a reload, the editor opened again) while the notes it sent are still kept on this device.
    name = "failed";
    view = <NotesMaking editor={editor} next={next} percent={percent} failure={failure} onRetry={onRetry} retrying={retrying} />;
  } else if (path === "ready" && editor.fresh) {
    name = "ready";
    view = <NotesResults editor={editor} next={next} onOpenVersion={onOpenVersion} fromLabel={fromLabel} />;
  } else if (path === "captions" || path.startsWith("captions.")) {
    name = path;
    view = helper(<GuideCaptions tools={tools} path={path} />);
  } else if (path === "text" || path.startsWith("text.")) {
    name = path;
    view = helper(<GuideGraphics tools={tools} id={path.startsWith("text.") ? path.slice(5) : null} />);
  } else if (path === "cut" || path.startsWith("cut.")) {
    name = path;
    view = helper(<GuideCut tools={tools} path={path} />);
  } else if (path === "music") {
    name = path;
    view = helper(<GuideMusic editor={editor} onOpenSettings={tools.onOpenSettings} />);
  } else if (path === "zoom") {
    name = path;
    view = helper(<GuideZoom editor={editor} />);
  } else if (path === "ask") {
    name = path;
    view = helper(<GuideAsk editor={editor} ask={tools.ask} />);
  } else if (path === "home") {
    name = "home";
    view = helper(<GuideHome editor={editor} />);
  } else {
    name = editor.draft ? "draft" : "notes";
    view = notesView;
  }

  // A new step takes the focus (its heading), so a screen reader says where it is. Not on the first one.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById("guide-title")?.focus({ preventScroll: true });
  }, [name]);

  // While a version is made, and on its results, the count is the notes that went into it (the new version has none waiting yet).
  const sentCount = editor.applied ? editor.applied.notes.length + (editor.applied.ask?.text.trim() ? 1 : 0) : 0;
  const backCount = editor.sentBack ? editor.sentBack.notes.length + (editor.sentBack.ask ? 1 : 0) : 0;
  const noteCount = name === "making" || name === "ready" ? sentCount : name === "failed" ? Math.max(sentCount, backCount) : editor.notes.length;
  const tabs = [
    { id: "notes", label: "Notes", count: noteCount },
    { id: "versions", label: "Versions", count: versions.length },
  ] as const;
  const moveTab = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const to = editor.tab === "notes" ? "versions" : "notes";
    editor.setTab(to);
    document.getElementById(`tab-${to}`)?.focus();
  };

  return (
    <div id="edit-guide" data-guide-scroll="" className="flex min-h-0 min-w-0 flex-1 flex-col scroll-pt-14 scroll-pb-28 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
      {/* A segmented control, like the tools under the player: the open tab is lifted off the track. */}
      <div className="sticky top-0 z-10 shrink-0 bg-canvas pb-1 md:bg-panel md:px-3 md:pt-3 md:pb-2">
        <div id="editor-tabs-v3" role="tablist" aria-label="Notes and versions" onKeyDown={moveTab} className="grid grid-cols-2 gap-0.5 rounded-[8px] bg-stage p-0.5">
          {tabs.map((tab) => {
            const on = editor.tab === tab.id;
            return (
              <button
                key={tab.id} id={`tab-${tab.id}`} type="button" role="tab" aria-selected={on} aria-controls="edit-guide-panel" tabIndex={on ? 0 : -1}
                onClick={() => editor.setTab(tab.id)}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-[6px] text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ink max-md:h-10 ${on ? "bg-raised text-ink shadow-[0_1px_2px_rgb(0_0_0/0.14),0_0_0_1px_var(--color-line)]" : "text-muted hover:text-ink"}`}
              >
                {tab.label}
                <span className="sr-only"> ({tab.count})</span>
                <span aria-hidden="true" className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] px-1 text-[11px] font-semibold tabular-nums ${on ? "bg-ink text-canvas" : "bg-panel text-muted ring-1 ring-line ring-inset"}`}>{tab.count}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div id="edit-guide-panel" role="tabpanel" aria-label={editor.tab === "notes" ? "Notes" : "Versions"} className="flex min-w-0 flex-col gap-3 pt-2 pb-4 md:px-4 md:pt-2">
        <p className="sr-only" aria-live="polite">{name === "home" ? "What do you want to change?" : ""}</p>
        {view}
      </div>
    </div>
  );
}
