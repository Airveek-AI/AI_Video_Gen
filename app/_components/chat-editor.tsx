"use client";

import { ArrowLeft, Check, LoaderCircle, Moon, Sun } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { pathOfScene } from "../_lib/edit-guide";
import { clock as clockText } from "../_lib/timeline";
import { versionTitle } from "../_lib/notes";
import type { VersionEntry } from "./versions-panel";
import { EditGuide } from "./edit-guide";
import { EditorPlayer } from "./editor-player";
import { EditTray } from "./edit-tray";
import { TimelineStrip, usePhone } from "./timeline-strip";
import type { ChatEditor as ChatEditorState } from "./use-chat-editor";
import "./editor-dark.css";

type Props = {
  editor: ChatEditorState;
  // The worker's step while a change is being made, e.g. "Making v4 · Rendering your change".
  progress?: string;
  // A plain banner: a change failed, or the selection went stale.
  notice?: string;
  // Said once to screen readers, e.g. "v4 is ready".
  announce?: string;
  // The label of the version a change makes ("v2"), how far the worker is (0-100), and why the last change failed.
  next: string;
  percent: number;
  failure?: string;
  // The chat box, Edit settings and the older version, which the guide's steps reach for.
  ask: (text?: string) => void;
  onOpenSettings: () => void;
  onOpenVersion: (id: string) => void;
  fromLabel: string;
  // Where the changes bar sits (in the dock beside the chat box), and the Apply the bar and the chat box share.
  trayHost: HTMLElement | null;
  onApply: () => void;
  applying: boolean;
  // Every finished version of this chat, newest first (the Versions tab).
  versions: VersionEntry[];
};

function Skeleton() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 3000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div id="editor-loading" role="status" aria-label="Loading the timeline" className="flex flex-col gap-1.5 rounded-2xl border border-line bg-white p-2">
      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 6 }, (_, at) => <div key={at} className="h-14 rounded-xl bg-surface motion-safe:animate-pulse" />)}
      </div>
      <div className="h-7 rounded-md bg-surface motion-safe:animate-pulse" />
      {slow && <p className="text-center text-[13px] text-muted">Still loading…</p>}
    </div>
  );
}

function Message({ id, children, action }: { id: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div id={id} className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-4 text-[15px] leading-6">
      <p>{children}</p>
      {action}
    </div>
  );
}

// Not while typing, and not while a dialog is open.
function typing(target: EventTarget | null) {
  return target instanceof Element && target.closest("input,textarea,select,[contenteditable='true'],[role='slider']") !== null;
}

const watchOnline = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};
const useOffline = () => useSyncExternalStore(watchOnline, () => !navigator.onLine, () => false);

// The dark look is optional and remembered per device. A blocked localStorage still remembers it until the page is closed.
const DARK_KEY = "airveek-editor-dark";
const darkListeners = new Set<() => void>();
let memoryDark: boolean | null = null;
const readDark = () => {
  if (memoryDark !== null) return memoryDark;
  try { return localStorage.getItem(DARK_KEY) === "1"; } catch { return false; }
};
function writeDark(on: boolean) {
  memoryDark = on;
  try { localStorage.setItem(DARK_KEY, on ? "1" : "0"); } catch { /* remembered until the page closes */ }
  darkListeners.forEach((notify) => notify());
}
const watchDark = (notify: () => void) => {
  darkListeners.add(notify);
  return () => { darkListeners.delete(notify); };
};
const useDark = () => useSyncExternalStore(watchDark, readDark, () => false);

export function ChatEditor({ editor, progress, notice, announce, next, percent, failure, ask, onOpenSettings, onOpenVersion, fromLabel, trayHost, onApply, applying, versions }: Props) {
  const { status, timeline, readOnlyReason, busy } = editor;
  const phone = usePhone();
  const offline = useOffline();
  const dark = useDark();

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (typing(event.target) || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "z" && !event.shiftKey) {
        if (editor.notes.length === 0) return;
        event.preventDefault();
        editor.undo();
      } else if (meta || event.altKey) {
        return;
      } else if (event.key === " " && !(event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement)) {
        event.preventDefault();
        editor.toggle();
      } else if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        editor.seek(editor.clock.get() + (event.key === "ArrowLeft" ? -1 : 1));
      } else if ((event.key === "[" || event.key === "]") && timeline && timeline.scenes.length > 0) {
        event.preventDefault();
        const now = editor.clock.get();
        const scenes = timeline.scenes;
        const index = scenes.findIndex((scene) => now >= scene.t0 && now < scene.t1);
        const to = event.key === "]" ? Math.min(scenes.length - 1, index + 1) : Math.max(0, index <= 0 || now - scenes[index]!.t0 > 1 ? Math.max(0, index) : index - 1);
        const scene = scenes[to];
        if (scene) {
          editor.go(pathOfScene(scene));
          editor.selectScene(scene.id);
        }
      } else if (event.key.toLowerCase() === "v" && !event.shiftKey && status === "ready") {
        editor.setTool("select");
      } else if (event.key.toLowerCase() === "c" && !event.shiftKey && status === "ready") {
        editor.setTool("comment");
      } else if (event.key === "Escape" && editor.draft) {
        editor.cancelDraft();
      } else if (event.key === "Escape" && editor.selectedNote) {
        editor.clearNote();
      } else if (event.key === "Escape" && editor.selection) {
        editor.clearSelection();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, timeline, status]);

  // The version being edited is still being made (shown from its live preview): the bar shows the worker's step beside it.
  const making = busy || editor.finalPending;
  const statusText = offline ? "You’re offline. Your notes are saved on this device." : making ? progress ?? "Making your new version" : "";
  const showTimeline = timeline !== null && (status === "ready" || status === "readonly");
  const note = busy ? `Playing ${editor.label} · ${next} on its way` : undefined;
  const finalFile = editor.final;

  const panelNode = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 md:gap-2">
      {status === "error" && (
        <Message id="editor-error" action={<button id="editor-retry" type="button" onClick={editor.retry} className="h-11 rounded-full bg-white px-4 text-[13px] font-medium hover:bg-line md:h-10">Try again</button>}>
          <span role="alert">{editor.error || "Couldn’t load the timeline."}</span>
        </Message>
      )}
      {status === "empty" && (
        <Message id="editor-empty">Editing works for versions made from now on. Ask for any change in the chat below.</Message>
      )}
      {status === "readonly" && (
        <Message id="editor-readonly">
          {readOnlyReason === "expired"
            ? "This version is too old to edit. Make a new video from the clip."
            : "Editing High-quality videos is coming. Upload again with your change in the request."}
        </Message>
      )}
      {status === "loading" && <Skeleton />}
      {timeline && status === "ready" && (
        <EditGuide tools={{ editor, ask, onOpenSettings }} next={next} percent={percent} failure={failure} onOpenVersion={onOpenVersion} fromLabel={fromLabel} versions={versions} />
      )}
    </div>
  );
  const timelineNode = status === "loading" ? null : showTimeline && <TimelineStrip editor={editor} />;

  return (
    <section id="chat-editor" aria-label="Video editor" aria-busy={making || undefined} className={`relative flex min-h-0 min-w-0 flex-1 flex-col gap-1 motion-safe:animate-[chat-enter_260ms_ease-out_both] md:gap-2 ${dark ? "editor-dark rounded-2xl p-2" : ""}`}>
      <div id="editor-bar" className="flex min-w-0 shrink-0 items-center gap-3">
        <button id="editor-close" type="button" onClick={editor.close} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[13px] font-medium hover:bg-surface max-md:w-9 max-md:justify-center max-md:px-0">
          <ArrowLeft aria-hidden="true" size={15} /><span className="max-md:sr-only">Back to chat</span>
        </button>
        <p className="min-w-0 truncate text-[15px] font-medium">
          Editing {editor.base ? versionTitle(editor.label, editor.base) : editor.label}{timeline ? ` · ${clockText(timeline.duration)}` : ""}
        </p>
        <p id="editor-status" role="status" className="ml-auto flex min-w-0 items-center gap-2 truncate text-[13px] text-muted">
          {making && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-brand-ink motion-safe:animate-pulse" />}
          <span className={`truncate ${!making && announce && !offline ? "text-brand-ink font-medium" : ""}`}>{statusText || announce || ""}</span>
        </p>
        {finalFile && (
          <p id="final-file-status" role="status" className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ${finalFile === "ready" ? "bg-lime-100 text-lime-800" : "bg-surface text-muted"}`}>
            {finalFile === "ready" ? <Check aria-hidden="true" size={12} /> : <LoaderCircle aria-hidden="true" size={12} className="motion-safe:animate-spin" />}
            {finalFile === "ready" ? "Final file ready" : "Making the final file…"}
          </p>
        )}
        <button
          id="editor-theme"
          type="button"
          aria-pressed={dark}
          aria-label="Dark look"
          title={dark ? "Switch to the light look" : "Switch to the dark look"}
          onClick={() => writeDark(!dark)}
          className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-white text-ink hover:bg-surface"
        >{dark ? <Sun aria-hidden="true" size={15} /> : <Moon aria-hidden="true" size={15} />}</button>
      </div>

      {notice && <p role="alert" className="shrink-0 rounded-xl bg-red-50 px-4 py-2 text-[13px] leading-5 text-red-700">{notice}</p>}

      {phone ? (
        <>
          <div className="flex shrink-0 justify-center"><EditorPlayer editor={editor} note={note} next={next} /></div>
          {timelineNode && <div className="shrink-0">{timelineNode}</div>}
          {panelNode}
        </>
      ) : (
        <>
          {/* Row 1: the player (as tall as the row allows, never cut) and the guide, which scrolls by itself. */}
          <div id="editor-row" className="relative min-h-0 flex-1 [container-type:size]">
            <div className="grid size-full min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-4">
              <div className="min-h-0"><EditorPlayer editor={editor} note={note} next={next} /></div>
              {panelNode}
            </div>
          </div>
          {/* Row 2: the timeline, compact. */}
          {timelineNode && <div className="shrink-0">{timelineNode}</div>}
        </>
      )}
      {status === "ready" && <EditTray editor={editor} host={trayHost} onApply={onApply} applying={applying} next={next} />}
    </section>
  );
}
