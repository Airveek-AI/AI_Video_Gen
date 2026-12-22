import { ArrowUp, ChevronDown, FileVideo, Film, ImagePlus, LoaderCircle, Plus, Sparkles, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { fileKey, readDuration } from "../_lib/media";
import { styleLinkIn, styleNeedsNewVideo, type StyleLink } from "../_lib/style-choice";
import { mediaType, qualities, totalLengthError, type VideoQuality } from "../_lib/video-rules";
import { Menu } from "./menu";
import { StartTiles } from "./start-tiles";
import { NewStyleNote, StyleLinkRow, StyleStatus, type StyleStatusProps } from "./style-status";

type ComposerProps = {
  prompt: string;
  setPrompt: (value: string) => void;
  // How the style of the message is doing, and a style being started. The style itself is `styleStatus.now.style`.
  styleStatus: StyleStatusProps;
  // The style of the finished video that text alone changes.
  madeWith: string | null;
  onNewWithStyle: () => void;
  // A video link in the message becomes the style.
  onUseLink: (link: StyleLink) => void;
  // The style came from a video on Explore: its title, or null while it loads or once it was removed.
  styleSource?: { title: string | null; removed: boolean };
  quality: VideoQuality;
  onQuality: (value: VideoQuality) => void;
  files: File[];
  fileError: string;
  input: RefObject<HTMLTextAreaElement | null>;
  onChooseFiles: () => void;
  onDropFiles: (files: FileList) => void;
  onRemoveStyle: () => void;
  onRemoveFile: (file: File) => void;
  onSend: (seconds?: number) => void;
  conversation: boolean;
  // The open chat has a version that text alone can change; what is being made in it now.
  canChange: boolean;
  busy: "change" | "video" | null;
  // The version the next change starts from, when it is not the newest.
  changeTarget?: { label: string; onClear: () => void };
  // The chat editor: what the creator selected (the chip). In the editor the box is compact and has no starters:
  // the word and scene actions in the panels are the one place for them.
  inEditor?: boolean;
  selection?: { label: string; kind?: "scene" | "words" | "moment" | "element"; onClear: () => void };
  onChooseStyle: () => void;
  uploadProgress: number | null;
  onCancelUpload: () => void;
};

// The sentence starts. The "…" is selected so the creator types over it.
const changeStarters = [
  { label: "Fix a name", text: "Fix the name: it should be " },
  { label: "Change some text", text: "Change the text “…” to " },
  { label: "Change the colours", text: "Make the colours " },
  { label: "Remove a scene", text: "Remove the part where " },
  { label: "Make it shorter", text: "Make it about 20 seconds long" },
];

function resizePrompt(field: HTMLTextAreaElement) {
  field.style.height = "0";
  field.style.height = `${Math.min(192, Math.max(56, field.scrollHeight))}px`;
}

export function Composer({
  prompt, setPrompt, styleStatus, madeWith, onNewWithStyle, onUseLink, styleSource, quality, onQuality, files, fileError, input, onChooseFiles,
  onDropFiles, onRemoveStyle, onRemoveFile, onSend, uploadProgress, onCancelUpload,
  conversation, canChange, busy, onChooseStyle, changeTarget, inEditor = false, selection,
}: ComposerProps) {
  const [dragging, setDragging] = useState(false);
  const { now, job } = styleStatus;
  const style = now?.style;
  // A new video starts with the three tiles (raw video, style, assets): only the raw video is required.
  const startMode = !conversation;
  const hasVideo = files.some((file) => mediaType(file)?.startsWith("video/"));
  const hasDraft = Boolean(prompt.trim() || style || files.length);
  // Apply lives in the notes bar; this button only sends what is typed.
  const hasContent = startMode ? hasVideo : hasDraft;
  const [checking, setChecking] = useState(false);
  // Nothing in the draft may change while it is being checked or uploaded.
  const locked = uploadProgress !== null || checking;
  const [lengthError, setLengthError] = useState<{ files: File[]; text: string } | null>(null);
  const sending = useRef(false);
  // Text alone asks for a change; attaching a clip makes a new video.
  const changeMode = canChange && files.length === 0;
  // A failed or removed style says so itself.
  const styleNote = changeMode && now?.state !== "failed" && now?.state !== "gone" && styleNeedsNewVideo(style, madeWith);
  // "Keep as text" holds for that link, also while more of it is typed, until it leaves the message.
  const [keptLink, setKeptLink] = useState<string | null>(null);
  const link = styleLinkIn(prompt);
  if (keptLink !== null && !prompt.includes(keptLink)) setKeptLink(null);
  const offeredLink = link && !locked && (keptLink === null || !link.raw.startsWith(keptLink)) ? link : null;
  const editorPlaceholder = !inEditor || !changeMode ? null
    : busy ? "You can type your next change now…"
    : selection && !selection.kind ? "Add to this note, or ask AI…"
    : selection ? `Or ask AI to change this ${selection.kind === "words" ? "caption" : selection.kind === "scene" ? "text on screen" : "part"}…`
    : "Or ask AI for any change to the whole video…";
  const placeholder = uploadProgress !== null ? "Uploading your video…" : editorPlaceholder ? editorPlaceholder : startMode ? (files.length > 0 ? "How do you want to edit your video?" : "Add your raw video, then tell us how to edit it") : conversation
    ? busy && files.length === 0 ? (busy === "change" ? "Making your change…" : "Making your video…") : changeMode ? (selection ? "Ask AI to change this part…" : "Ask for a change…") : files.length > 0 ? "Describe your new video, or just hit send" : "Attach a clip to make a new video"
    : "Attach a clip to make a new video";
  const stopping = uploadProgress !== null && uploadProgress < 1;
  const selectedQuality = qualities.find((item) => item.id === quality);

  useEffect(() => {
    if (!window.matchMedia("(width < 48rem)").matches) input.current?.focus({ preventScroll: true });
  }, [input]);

  // Keep the fallback for browsers without native textarea field sizing.
  useLayoutEffect(() => {
    const field = input.current;
    if (field && !CSS.supports("field-sizing", "content")) resizePrompt(field);
  }, [input, prompt]);

  useEffect(() => {
    const field = input.current;
    if (!field || CSS.supports("field-sizing", "content")) return;
    const resize = () => resizePrompt(field);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [input]);

  // Button and Enter share this path. The guard stops a second click while the lengths are being read.
  async function sendDraft() {
    if (!hasContent || locked || sending.current) return;
    sending.current = true;
    setChecking(true);
    setLengthError(null);
    try {
      const videos = files.filter((file) => mediaType(file)?.startsWith("video/"));
      const durations = await Promise.all(videos.map((file) => readDuration(file)));
      const problem = totalLengthError(durations);
      // The length of all the footage, when every file's length is known.
      const seconds = durations.length > 0 && durations.every((duration) => duration !== null)
        ? durations.reduce<number>((sum, duration) => sum + (duration ?? 0), 0)
        : undefined;
      if (problem) setLengthError({ files, text: problem });
      else onSend(seconds);
    } finally {
      sending.current = false;
      setChecking(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendDraft();
  }

  function startWith(text: string) {
    setPrompt(text);
    requestAnimationFrame(() => {
      const field = input.current;
      if (!field) return;
      field.focus();
      const at = text.indexOf("…");
      if (at >= 0) field.setSelectionRange(at, at + 1);
      else field.setSelectionRange(text.length, text.length);
    });
  }

  // The editor's chat box is one row (add, text, send) while it only asks for a change; anything more uses the full box.
  const compact = inEditor && changeMode && !style && !job && !styleStatus.problem;
  const field = (
    <textarea
      id="prompt-input"
      ref={input}
      aria-label="Prompt"
      rows={1}
      placeholder={placeholder}
      value={prompt}
      disabled={locked}
      onChange={(event) => setPrompt(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && selection && !event.nativeEvent.isComposing) {
          event.preventDefault();
          selection.onClear();
          return;
        }
        if (event.nativeEvent.isComposing || event.key !== "Enter" || event.shiftKey || !hasDraft) return;
        if (window.matchMedia("(pointer: coarse)").matches && !event.metaKey && !event.ctrlKey) return;
        event.preventDefault();
        void sendDraft();
      }}
      className={`field-sizing-content block max-h-48 ${compact ? "min-h-10 px-2 pt-2 md:text-[14px] md:leading-6" : inEditor ? "min-h-11 px-5 pt-2.5" : startMode ? "min-h-14 px-5 pt-3" : "min-h-14 px-5 pt-4"} w-full resize-none overflow-y-auto overscroll-contain border-none bg-transparent pb-2 text-base leading-6 break-words whitespace-pre-wrap caret-brand-ink outline-none [scrollbar-color:#c7c5bf_transparent] [scrollbar-width:thin] placeholder:truncate placeholder:text-muted max-md:placeholder:text-clip`}
    />
  );
  const addMenu = (
    <Menu
      id="composer-add" label="Add files or a style" triggerClass={inEditor ? "grid size-11 shrink-0 place-items-center rounded-[8px] text-muted hover:bg-stage hover:text-ink aria-expanded:bg-stage disabled:pointer-events-none disabled:opacity-50 md:size-9" : "grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface aria-expanded:bg-surface disabled:pointer-events-none disabled:opacity-50"} disabled={locked}
      trigger={<Plus aria-hidden="true" size={18} />}
      items={[
        { id: "attach-files", label: "Add files", icon: Film, onSelect: onChooseFiles },
        { id: "composer-add-style", label: "Style", icon: Sparkles, onSelect: onChooseStyle },
        { id: "composer-add-assets", label: "Assets", hint: "Coming soon", icon: ImagePlus, disabled: true, onSelect: () => undefined },
      ]}
    />
  );
  const sendButton = (
    stopping ? (
      <button id="cancel-upload" type="button" aria-label="Stop upload" className={`${changeMode ? "ml-auto " : ""}grid size-9 shrink-0 place-items-center rounded-full bg-ink text-white hover:opacity-90`} onClick={onCancelUpload}>
        <Square aria-hidden="true" size={12} className="fill-white text-white" />
      </button>
    ) : (
      <button id="send-prompt" type="submit" title={inEditor ? "Ask AI (↵)" : undefined} className={`${changeMode ? "ml-auto " : ""}${inEditor ? "grid size-11 shrink-0 place-items-center rounded-[8px] bg-ink text-white enabled:hover:opacity-90 disabled:cursor-not-allowed disabled:bg-stage disabled:text-muted md:size-9" : "grid h-9 size-9 shrink-0 place-items-center rounded-full bg-brand text-brand-ink enabled:hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-surface disabled:text-[#a1a09b]"}`} disabled={!hasContent || locked || (busy !== null && files.length === 0)} aria-label="Send"><ArrowUp aria-hidden="true" size={18} /></button>
    )
  );

  return (
    <div id="composer" className={`relative mx-auto w-full ${inEditor ? "" : "max-w-[768px]"}`}>
      {changeMode && selection && (
        <p id="selection-chip" className={`${inEditor ? "mb-1.5 h-8 rounded-[8px] bg-stage pl-2.5 font-medium" : "mb-2 h-9 rounded-full bg-surface pl-3.5"} flex w-fit max-w-full items-center gap-1.5 py-1 pr-2 text-[13px]`}>
          <span className="sr-only">Selected: </span>
          <span className="truncate">{selection.label}</span>
          <button id="selection-chip-clear" type="button" aria-label="Clear the selection" className="relative grid size-5 shrink-0 place-items-center rounded-full text-muted after:absolute after:-inset-3 hover:text-ink" onClick={selection.onClear}><X aria-hidden="true" size={12} /></button>
        </p>
      )}
      {changeMode && !inEditor && !selection && !prompt.trim() && (
        <div id="change-starters" role="group" aria-label="Change ideas" className="mb-3 flex min-w-0 gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {changeStarters.map((starter) => (
            <button key={starter.label} type="button" className="h-9 shrink-0 rounded-full border border-line bg-white px-4 text-[13px] whitespace-nowrap hover:bg-surface" onClick={() => startWith(starter.text)}>{starter.label}</button>
          ))}
        </div>
      )}
      {changeMode && changeTarget && (
        <p id="change-target-chip" className="mb-2 flex h-9 w-fit max-w-full items-center gap-1.5 rounded-full bg-surface py-1 pr-2 pl-3.5 text-[13px]">
          <span className="truncate">Changing {changeTarget.label}</span>
          <button id="change-target-clear" type="button" aria-label="Change the newest version instead" className="relative grid size-5 shrink-0 place-items-center rounded-full text-muted after:absolute after:-inset-1 hover:text-ink" onClick={changeTarget.onClear}><X aria-hidden="true" size={12} /></button>
        </p>
      )}
      {offeredLink && <StyleLinkRow link={offeredLink} busy={job !== null} inEditor={inEditor} onUse={() => onUseLink(offeredLink)} onKeep={() => { setKeptLink(offeredLink.raw); input.current?.focus(); }} />}
      <form
        id="prompt-form"
        aria-label="Video prompt"
        className={`relative flex w-full flex-col overflow-clip border border-line ${inEditor ? "rounded-[12px] bg-panel focus-within:border-stone-400" : "rounded-[28px] bg-white shadow-[0_4px_24px_-6px_#0000001a] focus-within:border-stone-300"} ${dragging ? "outline-2 outline-offset-2 outline-dashed outline-brand-ink" : ""}`}
        onSubmit={submit}
        onDragOver={(event) => {
          if (locked || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!locked) onDropFiles(event.dataTransfer.files);
        }}
      >
        {startMode && (
          <StartTiles files={files} style={style} styleState={now?.state} styleStep={job?.kind === "upload" ? `Uploading ${Math.round(job.fraction * 100)}%` : now?.own?.run?.step?.trim() || "Waiting to start"} locked={locked} rawError={Boolean(fileError || lengthError?.files === files)}
            onChooseFiles={onChooseFiles} onClearFiles={() => files.forEach(onRemoveFile)} onChooseStyle={onChooseStyle} onClearStyle={onRemoveStyle} />
        )}
        {(startMode ? files.length > 1 : files.length > 0) && (
          <div role="group" className="flex flex-wrap gap-2 px-5 pt-4" aria-label="Attached media">
            {files.map((file, index) => (
              <button id={`editor-remove-attachment-${index + 1}`} type="button" disabled={locked} className="flex max-w-52 items-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 py-1.5 text-[13px] hover:bg-surface disabled:opacity-50" key={fileKey(file)} title={file.name} aria-label={`Remove attachment ${file.name}`} onClick={() => onRemoveFile(file)}>
                <FileVideo aria-hidden="true" size={14} className="shrink-0" /><span className="truncate">{file.name}</span><X aria-hidden="true" size={12} className="shrink-0" />
              </button>
            ))}
          </div>
        )}
        {!compact && field}
        {startMode && style && styleSource?.title && <p id="style-source-note" className="px-5 pb-1 text-xs text-muted">Style from Explore: {styleSource.title}</p>}
        {style && styleSource?.removed && <p id="style-source-removed" role="status" className="px-5 pb-1 text-xs text-muted">This video was removed. We’ll use the {style.label} style.</p>}
        {!locked && <StyleStatus {...styleStatus} newVideo={!changeMode && (startMode || files.length > 0)} />}
        {styleNote && <NewStyleNote onNewVideo={onNewWithStyle} />}
        {fileError && <p className="px-5 pb-1 text-xs text-red-700" role="alert">{fileError}</p>}
        {lengthError?.files === files && <p className="px-5 pb-1 text-xs text-red-700" role="alert">{lengthError.text}</p>}
        {compact ? (
          <div role="group" aria-label="Prompt actions" className="flex min-w-0 items-end gap-1 p-1">
            {addMenu}
            <div className="min-w-0 flex-1">{field}</div>
            {sendButton}
          </div>
        ) : (
        <div role="group" aria-label="Prompt actions" className="flex min-w-0 items-center gap-2 px-3 pb-3">
          {addMenu}
          {style && !startMode && (
            <span id="applied-style" title={styleSource?.title ? `Style from Explore: ${styleSource.title}` : undefined} className={`flex h-9 min-w-0 ${styleSource?.title ? "max-w-44 md:max-w-80" : "max-w-44"} items-center gap-1.5 rounded-full bg-surface py-1 pr-2 pl-1 text-[13px] leading-4`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {style.poster ? <img src={style.poster} alt="" width={24} height={24} className="size-6 shrink-0 rounded-full object-cover" /> : <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-line">{(now?.state === "making" || now?.state === "uploading") && <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" />}</span>}
              {styleSource?.title ? <span className="min-w-0 truncate">Style from Explore: {styleSource.title}</span> : <>
                <span className="sr-only">Style: </span>
                <span className="min-w-0 truncate">{style.label}</span>
              </>}
              <button id="remove-style" type="button" disabled={locked} className="relative grid size-3.5 shrink-0 place-items-center rounded-full text-muted after:absolute after:-inset-1 hover:text-ink" aria-label={`Remove the ${style.label} style`} onClick={onRemoveStyle}><X aria-hidden="true" size={12} /></button>
            </span>
          )}
          {/* A change keeps the quality of its video, so there is no picker and the buttons are pushed right. */}
          {!changeMode && (
            <Menu
              id="composer-quality" label={`Quality: ${selectedQuality?.label ?? ""}`} title="Quality" align="end" disabled={locked}
              triggerClass="ml-auto flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-medium whitespace-nowrap hover:bg-surface aria-expanded:bg-surface disabled:pointer-events-none disabled:opacity-50"
              trigger={<>{selectedQuality?.label}<ChevronDown aria-hidden="true" size={14} /></>}
              items={qualities.map((item) => ({
                id: `quality-${item.id}`, label: item.label, hint: item.hint, checked: item.id === quality, onSelect: () => onQuality(item.id),
              }))}
            />
          )}
          {sendButton}
        </div>
        )}
      </form>
      {startMode && <p id="start-hint" className="px-4 pt-2 text-center text-xs text-muted">Only your raw video is needed. Style and assets are optional.</p>}
      {conversation && !inEditor && <p className="hidden pt-2 text-center text-xs text-muted md:block">Airveek can make mistakes. Watch your video before you post it.</p>}
    </div>
  );
}
