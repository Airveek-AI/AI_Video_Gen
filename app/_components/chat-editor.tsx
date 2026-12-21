"use client";

import { ArrowLeft, Check, CircleAlert, Eye, LoaderCircle, Moon, Sun, type LucideIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { pathOfScene } from "../_lib/edit-guide";
import { setEditorDark, useEditorDark } from "../_lib/editor-look";
import { clock as clockText } from "../_lib/timeline";
import { versionTitle } from "../_lib/notes";
import { TIMELINE_RELOAD_TEXT } from "../_lib/video-rules";
import type { VersionEntry } from "./versions-panel";
import { EditGuide } from "./edit-guide";
import { EditSettingsButton } from "./edit-settings";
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
  // Whether the phone's Edit settings sheet is open (for its button in the bar).
  settingsOpen?: boolean;
  // A newer version finished while this one is on screen: the editor stays here and offers it.
  newVersion?: { label: string; onOpen: () => void };
  onOpenVersion: (id: string) => void;
  fromLabel: string;
  // Where the changes bar sits (in the dock beside the chat box), and the Apply the bar and the chat box share.
  trayHost: HTMLElement | null;
  onApply: () => void;
  applying: boolean;
  // Try again after a failed change: sends the same notes once more.
  onRetry: () => void;
  // Every finished version of this chat, newest first (the Versions tab).
  versions: VersionEntry[];
};

function Skeleton() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 3000);
    return () => window.clearTimeout(timer);
  }, []);
  const bar = "rounded-md bg-stage motion-safe:animate-pulse";
  return (
    <div id="editor-loading" role="status" aria-label="Loading the timeline" className="flex flex-col gap-4 p-1 md:p-4">
      <div className="flex gap-2"><div className={`h-8 w-24 ${bar}`} /><div className={`h-8 w-24 ${bar}`} /></div>
      <div className={`h-4 w-40 ${bar}`} />
      {Array.from({ length: 4 }, (_, at) => (
        <div key={at} className="flex items-center gap-3">
          <div className={`h-16 w-9 shrink-0 ${bar}`} />
          <div className="flex flex-1 flex-col gap-2"><div className={`h-3 w-24 ${bar}`} /><div className={`h-3.5 w-3/4 ${bar}`} /></div>
        </div>
      ))}
      {slow && <p className="text-[13px] text-muted">Still loading…</p>}
    </div>
  );
}

// A whole-panel message: what happened, in one line of title and one of help, and the way forward if there is one.
function Message({ id, title, icon: Icon, children, action }: { id: string; title: string; icon: LucideIcon; children: ReactNode; action?: ReactNode }) {
  return (
    <div id={id} className="flex flex-col items-start gap-1.5 p-1 md:m-auto md:max-w-[26rem] md:items-center md:p-6 md:text-center">
      <span aria-hidden="true" className="mb-2 grid size-10 place-items-center rounded-full bg-stage text-muted max-md:hidden"><Icon size={18} /></span>
      <p className="text-[15px] leading-5 font-semibold tracking-[-0.01em]">{title}</p>
      <p className="text-[14px] leading-5 text-muted">{children}</p>
      {action && <div className="mt-2">{action}</div>}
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

export function ChatEditor({ editor, progress, notice, announce, next, percent, failure, ask, onOpenSettings, settingsOpen = false, newVersion, onOpenVersion, fromLabel, trayHost, onApply, applying, onRetry, versions }: Props) {
  const { status, timeline, readOnlyReason, busy } = editor;
  const phone = usePhone();
  const offline = useOffline();
  const dark = useEditorDark();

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
      } else if (event.key === " " && !(event.target instanceof Element && event.target.closest("button,a,summary,[role='button']"))) {
        event.preventDefault();
        editor.toggle();
      } else if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        editor.seek(editor.clock.get() + (event.key === "ArrowLeft" ? -1 : 1));
      } else if ((event.key === "[" || event.key === "]") && timeline && timeline.scenes.length > 0 && !editor.readOnly) {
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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {status === "error" && (
        // An editor older than the timeline cannot read it: loading again would fail the same way, so the button reloads the page.
        <Message id="editor-error" title="Couldn’t load the timeline" icon={CircleAlert} action={<button id="editor-retry" type="button" onClick={editor.error === TIMELINE_RELOAD_TEXT ? () => window.location.reload() : editor.retry} className="h-11 rounded-[8px] bg-ink px-4 text-[13px] font-medium text-white hover:opacity-90 md:h-9">{editor.error === TIMELINE_RELOAD_TEXT ? "Reload" : "Try again"}</button>}>
          <span role="alert">{editor.error || "Check your connection, then try again."}</span>
        </Message>
      )}
      {status === "empty" && (
        <Message id="editor-empty" title="This version can’t be edited here" icon={Eye}>Editing works for versions made from now on. Ask for any change in the chat below.</Message>
      )}
      {status === "readonly" && (
        <Message id="editor-readonly" title={readOnlyReason === "expired" ? "This version is too old to edit" : "This video can’t be edited here"} icon={Eye}>
          {readOnlyReason === "expired"
            ? "Make a new video from the clip to keep editing."
            : "Ask for any change in the chat below, or upload again with your change in the request."}
        </Message>
      )}
      {status === "loading" && <Skeleton />}
      {timeline && status === "ready" && (
        <EditGuide tools={{ editor, ask, onOpenSettings }} next={next} percent={percent} failure={failure} onRetry={onRetry} retrying={applying} onOpenVersion={onOpenVersion} fromLabel={fromLabel} versions={versions} />
      )}
    </div>
  );
  const timelineNode = status === "loading" ? null : showTimeline && <TimelineStrip editor={editor} />;

  const iconButton = "grid size-8 shrink-0 place-items-center rounded-[8px] text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink max-md:size-11";
  const title = editor.base ? versionTitle(editor.label, editor.base) : editor.label;

  return (
    <section id="chat-editor" aria-label="Video editor" aria-busy={making || undefined} className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-2 motion-safe:animate-[chat-enter_220ms_ease-out_both] md:gap-0">
      <div id="editor-bar" className="flex h-11 min-w-0 shrink-0 items-center gap-2 md:h-12 md:pr-(--editor-bar-end)">
        <button id="editor-close" type="button" onClick={editor.close} className="-ml-2 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium text-muted outline-none hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-ink max-md:-ml-3 max-md:size-11 max-md:justify-center max-md:px-0">
          <ArrowLeft aria-hidden="true" size={16} /><span className="max-md:sr-only">Back to chat</span>
        </button>
        <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line max-md:hidden" />
        <p className="flex min-w-0 items-baseline gap-2 text-[15px] leading-5 font-semibold tracking-[-0.01em] md:pl-1">
          {editor.base?.title && <span className="min-w-0 max-w-[22rem] truncate font-medium text-muted max-md:hidden">{editor.base.title}<span aria-hidden="true" className="px-2 text-stone-300">/</span></span>}
          <span className="shrink-0 truncate"><span className="sr-only">Editing </span>{title}</span>
          {timeline && <span className="shrink-0 text-[12px] font-medium text-muted tabular-nums">{clockText(timeline.duration)}</span>}
        </p>
        <p id="editor-status" role="status" className="ml-auto flex min-w-0 items-center gap-2 truncate text-[13px] text-muted">
          {making && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-lime-600 motion-safe:animate-pulse" />}
          <span className={`truncate ${!making && announce && !offline ? "font-medium text-ink" : ""}`}>{statusText || announce || ""}</span>
        </p>
        {finalFile && (
          <p id="final-file-status" role="status" className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[4px] px-2 text-[12px] font-medium ${finalFile === "ready" ? "bg-lime-100 text-lime-800" : "bg-stage text-muted"}`}>
            {finalFile === "ready" ? <Check aria-hidden="true" size={12} /> : <LoaderCircle aria-hidden="true" size={12} className="motion-safe:animate-spin" />}
            {finalFile === "ready" ? "Final file ready" : "Making the final file…"}
          </p>
        )}
        {/* Phone: the page header is hidden while editing, so Edit settings opens from here (laptop: the settings rail on the right). */}
        {phone && (
          <EditSettingsButton open={settingsOpen} onOpen={onOpenSettings} size={16} className={`${iconButton} hover:bg-panel`} />
        )}
        <button
          id="editor-theme"
          type="button"
          aria-pressed={dark}
          aria-label="Dark look"
          title={dark ? "Switch to the light look" : "Switch to the dark look"}
          onClick={() => setEditorDark(!dark)}
          className={`${iconButton} hover:bg-panel max-md:-mr-2`}
        >{dark ? <Sun aria-hidden="true" size={16} /> : <Moon aria-hidden="true" size={16} />}</button>
      </div>

      {newVersion && (
        <div id="new-version-ready" role="status" className="mb-2 flex shrink-0 items-center gap-3 rounded-[8px] border border-line bg-panel px-4 py-2 text-[13px] leading-5 md:mb-2">
          <span className="min-w-0 flex-1"><span className="font-medium">{newVersion.label} is ready.</span> You’re still on {editor.label || "this version"}.</span>
          <button id="open-new-version" type="button" onClick={newVersion.onOpen} className="inline-flex h-8 shrink-0 items-center rounded-[8px] bg-ink px-3 text-[13px] font-medium text-white outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 max-md:h-11">Open {/^v\d+$/.test(newVersion.label) ? newVersion.label : "it"}</button>
        </div>
      )}
      {notice && <p role="alert" className="mb-2 shrink-0 rounded-[8px] bg-red-50 px-4 py-2 text-[13px] leading-5 text-red-700">{notice}</p>}

      {phone ? (
        <>
          <div className="shrink-0"><EditorPlayer editor={editor} note={note} next={next} /></div>
          {timelineNode && <div className="shrink-0">{timelineNode}</div>}
          {panelNode}
        </>
      ) : (
        // The workspace: the stage card (picture, transport, timeline) and the notes panel, whose foot holds the dock (the notes bar
        // and the chat box, placed by the page over the panel's bottom padding).
        <div id="editor-row" className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_var(--editor-panel-w)] gap-3">
          <div id="editor-stage" className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[12px] border border-line bg-panel">
            <EditorPlayer editor={editor} note={note} next={next} />
            {timelineNode && <div className="shrink-0">{timelineNode}</div>}
          </div>
          <div id="editor-panel" className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[12px] border border-line bg-panel pb-(--composer-height)">{panelNode}</div>
        </div>
      )}
      {status === "ready" && <EditTray editor={editor} host={trayHost} onApply={onApply} applying={applying} next={next} />}
    </section>
  );
}
