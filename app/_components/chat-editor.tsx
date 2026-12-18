"use client";

import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { clock as clockText } from "../_lib/timeline";
import { EditorPlayer } from "./editor-player";
import { TimelineStrip, usePhone } from "./timeline-strip";
import type { ChatEditor as ChatEditorState } from "./use-chat-editor";

export type EditorTab = "scenes" | "words" | "sound";
const allTabs: { id: EditorTab; label: string }[] = [
  { id: "scenes", label: "Scenes" },
  { id: "words", label: "Words" },
  { id: "sound", label: "Sound" },
];

// What the next builders mount. Each is rendered inside its own tab panel / region; leave a slot undefined to show nothing.
//   scenes: CW6  scene-list + scene-inspector (the panel scrolls by itself)
//   words:  CW5  transcript-panel + word-actions
//   sound:  CW6  sound-panel
//   tray:   CW6  edit-tray, right under the timeline
export type EditorSlots = { scenes?: ReactNode; words?: ReactNode; sound?: ReactNode; tray?: ReactNode };

type Props = {
  editor: ChatEditorState;
  slots?: EditorSlots;
  // The worker's step while a change is being made, e.g. "Making v4 · Rendering your change".
  progress?: string;
  // A plain banner: a change failed, or the selection went stale.
  notice?: string;
  // Said once to screen readers, e.g. "v4 is ready".
  announce?: string;
};

function Skeleton() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 3000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div id="editor-loading" role="status" aria-label="Loading the timeline" className="flex flex-col gap-1.5 rounded-2xl border border-line bg-white p-2">
      <div className="h-6 rounded bg-surface motion-safe:animate-pulse" />
      <div className="h-14 rounded-lg bg-surface motion-safe:animate-pulse" />
      <div className="h-7 rounded-md bg-surface motion-safe:animate-pulse" />
      <div className="h-5 rounded-md bg-surface motion-safe:animate-pulse" />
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
  return target instanceof Element && target.closest("input,textarea,select,[contenteditable='true'],[role='slider'],[role='tab']") !== null;
}

export function ChatEditor({ editor, slots, progress, notice, announce }: Props) {
  const [tab, setTab] = useState<EditorTab>("words");
  const [seenScene, setSeenScene] = useState<string | null>(null);
  const tabRefs = useRef<Record<EditorTab, HTMLButtonElement | null>>({ scenes: null, words: null, sound: null });
  const { status, timeline, readOnlyReason, busy } = editor;
  const phone = usePhone();

  // Picking a scene shows its fields, picking words shows the transcript; the creator can still switch.
  const picked = editor.selection ? `${editor.selection.kind}:${editor.selection.a}-${editor.selection.b}` : null;
  if (picked !== seenScene) {
    setSeenScene(picked);
    if (editor.selection) setTab(editor.selection.kind === "scene" ? "scenes" : "words");
  }

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (typing(event.target) || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "z" && !event.shiftKey) {
        if (editor.tray.length === 0) return;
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
        const next = event.key === "]" ? Math.min(scenes.length - 1, index + 1) : Math.max(0, index <= 0 || now - scenes[index]!.t0 > 1 ? Math.max(0, index) : index - 1);
        const scene = scenes[next];
        if (scene) editor.selectScene(scene.id);
      } else if (event.key === "Escape" && editor.selection) {
        editor.clearSelection();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, timeline]);

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, at: number) {
    const move = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const to = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : move ? (at + move + tabs.length) % tabs.length : -1;
    if (to < 0) return;
    event.preventDefault();
    const next = tabs[to]!.id;
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  // A High-quality version can only be read: the words, nothing to change.
  const tabs = status === "ready" ? allTabs : allTabs.filter((item) => item.id === "words");
  const shownTab = tabs.some((item) => item.id === tab) ? tab : "words";

  const statusText = busy ? progress ?? "Making your new version" : "";
  const dim = busy ? "opacity-60" : "";
  const showTimeline = timeline !== null && (status === "ready" || status === "readonly");

  const panelNode = (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 md:gap-2">
          {status === "error" && (
            <Message id="editor-error" action={<button id="editor-retry" type="button" onClick={editor.retry} className="h-11 rounded-full bg-white px-4 text-[13px] font-medium hover:bg-line md:h-10">Try again</button>}>
              <span role="alert">{editor.error || "Couldn’t load the timeline."}</span>
            </Message>
          )}
          {status === "empty" && (
            <Message id="editor-empty">Timeline editing works for versions made from now on. Ask for any change in the chat below; that version will be editable.</Message>
          )}
          {status === "readonly" && (
            <Message id="editor-readonly">
              {readOnlyReason === "expired"
                ? "This version is too old to edit. Make a new video from the clip."
                : "Editing High-quality videos is coming. Upload again with your change in the request."}
            </Message>
          )}
          {status === "loading" && <Skeleton />}
          {timeline && (status === "ready" || (status === "readonly" && readOnlyReason === "high")) && (
            <div className={`flex min-h-0 min-w-0 flex-1 flex-col gap-1 md:gap-2 ${dim}`}>
              <div id="editor-tabs" role="tablist" aria-label="Editor panels" className="flex shrink-0 gap-1 self-start rounded-full bg-surface p-1">
                {tabs.map((item, at) => (
                  <button
                    key={item.id}
                    id={`editor-tab-${item.id}`}
                    ref={(element) => { tabRefs.current[item.id] = element; }}
                    type="button"
                    role="tab"
                    aria-selected={shownTab === item.id}
                    aria-controls={`editor-panel-${item.id}`}
                    tabIndex={shownTab === item.id ? 0 : -1}
                    onClick={() => setTab(item.id)}
                    onKeyDown={(event) => onTabKey(event, at)}
                    className={`h-8 rounded-full px-4 text-[13px] font-medium md:h-9 ${shownTab === item.id ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {tabs.map((item) => (
                <div
                  key={item.id}
                  id={`editor-panel-${item.id}`}
                  role="tabpanel"
                  aria-labelledby={`editor-tab-${item.id}`}
                  hidden={shownTab !== item.id}
                  className="min-h-0 min-w-0 flex-1 scroll-pb-28 overflow-y-auto overscroll-contain"
                >
                  {slots?.[item.id]}
                </div>
              ))}
            </div>
          )}
        </div>
  );
  const timelineNode = status === "loading" ? null : showTimeline && <div className={dim}><TimelineStrip editor={editor} /></div>;

  // The open tray list is drawn here (first row on a laptop, the bottom of the editor on a phone), never over the timeline on a laptop.
  const trayListHost = <div id="edit-tray-list-host" className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center" />;

  return (
    <section id="chat-editor" aria-label="Video editor" aria-busy={busy || undefined} className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-1 motion-safe md:gap-2:animate-[chat-enter_260ms_ease-out_both]">
      <div id="editor-bar" className="flex min-w-0 shrink-0 items-center gap-3">
        <button id="editor-close" type="button" onClick={editor.close} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[13px] font-medium hover:bg-surface max-md:w-9 max-md:justify-center max-md:px-0">
          <ArrowLeft aria-hidden="true" size={15} /><span className="max-md:sr-only">Back to chat</span>
        </button>
        <p className="min-w-0 truncate text-[15px] font-medium">
          Editing {editor.label}{timeline ? ` · ${clockText(timeline.duration)}` : ""}
        </p>
        <p id="editor-status" role="status" className="ml-auto flex min-w-0 items-center gap-2 truncate text-[13px] text-muted">
          {busy && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-brand-ink motion-safe:animate-pulse" />}
          <span className="truncate">{statusText || announce || ""}</span>
        </p>
      </div>

      {notice && <p role="alert" className="shrink-0 rounded-xl bg-red-50 px-4 py-2 text-[13px] leading-5 text-red-700">{notice}</p>}

      {phone ? (
        <>
          <div className={`flex shrink-0 justify-center ${dim}`}><EditorPlayer editor={editor} /></div>
          {timelineNode && <div className="shrink-0">{timelineNode}</div>}
          {panelNode}
        </>
      ) : (
        <>
          {/* Row 1: the player (as tall as the row allows, never cut) and the tabs, which scroll by themselves. */}
          <div id="editor-row" className="relative min-h-0 flex-1 [container-type:size]">
            <div className="grid size-full min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-4">
              <div className={`min-h-0 ${dim}`}><EditorPlayer editor={editor} /></div>
              {panelNode}
            </div>
            {trayListHost}
          </div>
          {/* Row 2: the timeline, compact. */}
          {timelineNode && <div className="shrink-0">{timelineNode}</div>}
        </>
      )}
      {phone && trayListHost}
      {status === "ready" && slots?.tray}
    </section>
  );
}
