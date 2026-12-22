import { Check, Link2, LoaderCircle, RotateCcw, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { makingLine, ownFailure, ownNeedsFile } from "../_lib/own-styles";
import { NEW_STYLE_NOTE, STYLE_GONE_TEXT, type StyleLink, type StyleNow } from "../_lib/style-choice";
import type { StyleJob, StyleProblem } from "./use-style-maker";

const action = "inline-flex h-11 items-center gap-1 px-2 font-medium underline hover:text-ink md:h-8";

export type StyleStatusProps = {
  now?: StyleNow;
  job: StyleJob | null;
  problem: StyleProblem | null;
  onRetry: () => void;
  onUpload: () => void;
  onChoose: () => void;
};

const spinner = <LoaderCircle aria-hidden="true" size={13} className="mt-px shrink-0 animate-spin motion-reduce:animate-none" />;

// One line in the message box: how the creator's own style is doing, and what to do when it could not be made.
// `newVideo`: the message makes a new video, so it is the style's message (a change keeps the style of its video).
export function StyleStatus({ now, job, problem, onRetry, onUpload, onChoose, newVideo }: StyleStatusProps & { newVideo: boolean }) {
  const uploadButton = <button id="style-status-upload" type="button" className={action} onClick={onUpload}><Upload aria-hidden="true" size={12} />Upload the file</button>;
  const state = now?.state;
  const own = now?.own;
  let bad = false;
  let line: ReactNode = null;
  if (problem) {
    bad = true;
    line = <><p>{problem.text}</p>{problem.upload && <p className="-ml-2">{uploadButton}</p>}</>;
  } else if (job?.kind === "link") line = <p className="flex gap-1.5">{spinner}Getting the video from {job.site}…</p>;
  else if (state === "gone") {
    bad = true;
    line = <><p>{STYLE_GONE_TEXT}</p><p className="-ml-2"><button id="style-status-choose" type="button" className={action} onClick={onChoose}>Pick a style</button></p></>;
  } else if (state === "failed" && own) {
    bad = true;
    line = (
      <>
        <p>{ownFailure(own)}</p>
        <p className="-ml-2 flex flex-wrap">
          {own.canRetry && <button id="style-status-retry" type="button" className={action} onClick={onRetry}><RotateCcw aria-hidden="true" size={12} />Try again</button>}
          {ownNeedsFile(own) && uploadButton}
        </p>
      </>
    );
  } else if (newVideo && state === "ready") {
    line = <p className="flex gap-1.5"><Check aria-hidden="true" size={13} className="mt-px shrink-0 text-brand-ink" />{now?.style.label} is ready.</p>;
  } else if (newVideo && state === "uploading") line = <p className="flex gap-1.5">{spinner}Uploading your file. Keep this page open.</p>;
  else if (newVideo && state === "making" && own) line = <p className="flex gap-1.5">{spinner}<span>{makingLine(own)}. You can send now, your video waits for it.</span></p>;
  if (!line) return null;
  return <div id="style-status" role="status" className={`px-5 pb-1 text-xs leading-4 ${bad ? "text-red-700" : "text-muted"}`}>{line}</div>;
}

// Text alone changes the finished video, which keeps its style: said before it is sent, with the way to use the new one.
export function NewStyleNote({ onNewVideo }: { onNewVideo: () => void }) {
  return (
    <p id="style-new-video-note" role="status" className="flex flex-wrap items-center gap-x-1 px-5 pb-1 text-xs leading-4">
      {NEW_STYLE_NOTE}
      <button id="style-new-video" type="button" className={`${action} -ml-1 md:ml-0`} onClick={onNewVideo}>Start a new video with it</button>
    </p>
  );
}

// A video link in the message can become the style of the video. Nothing starts without the click.
export function StyleLinkRow({ link, busy, inEditor, onUse, onKeep }: { link: StyleLink; busy: boolean; inEditor: boolean; onUse: () => void; onKeep: () => void }) {
  const button = "inline-flex h-11 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap disabled:opacity-50 md:h-8";
  return (
    <div id="style-link-row" role="group" aria-label={`The ${link.site} link in your message`} className={`mb-2 flex w-fit max-w-full flex-wrap items-center gap-x-1 gap-y-1 rounded-[22px] border border-line py-1 pr-1 pl-3.5 ${inEditor ? "bg-panel" : "bg-white"}`}>
      <span className="mr-1.5 inline-flex items-center gap-1.5 text-[13px] text-muted">
        <Link2 aria-hidden="true" size={14} className="shrink-0" /><span className={inEditor ? "sr-only" : "max-md:sr-only"}>{link.site} link</span>
      </span>
      <button id="style-link-use" type="button" disabled={busy} className={`${button} bg-brand text-brand-ink hover:bg-brand-hover`} onClick={onUse}>
        {busy && <LoaderCircle aria-hidden="true" size={13} className="mr-1.5 animate-spin motion-reduce:animate-none" />}Use this video’s style
      </button>
      <button id="style-link-keep" type="button" disabled={busy} className={`${button} hover:bg-surface`} onClick={onKeep}>Keep as text</button>
    </div>
  );
}
