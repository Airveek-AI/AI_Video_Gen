import { ArrowRight, FileVideo, ImageIcon, Plus, Sparkles, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { mobileSuggestions, suggestions, type VideoStyle } from "../_lib/editor-data";
import { fileKey, readDuration } from "../_lib/media";
import { mediaType, totalLengthError } from "../_lib/video-rules";

type ComposerProps = {
  prompt: string;
  setPrompt: (value: string) => void;
  style?: VideoStyle;
  files: File[];
  fileError: string;
  input: RefObject<HTMLTextAreaElement | null>;
  onChooseFiles: () => void;
  onAddMedia: () => void;
  onDropFiles: (files: FileList) => void;
  onRemoveStyle: () => void;
  onRemoveFile: (file: File) => void;
  onSend: () => void;
  conversation: boolean;
  reuseFootage: boolean;
  submissionFiles: File[];
  onChooseStyle: () => void;
  uploadProgress: number | null;
  onCancelUpload: () => void;
};

function resizePrompt(field: HTMLTextAreaElement) {
  field.style.height = "0";
  field.style.height = `${Math.min(192, Math.max(59, field.scrollHeight))}px`;
}

export function Composer({
  prompt, setPrompt, style, files, fileError, input, onChooseFiles, onAddMedia,
  onDropFiles, onRemoveStyle, onRemoveFile, onSend, uploadProgress, onCancelUpload,
  conversation, reuseFootage, submissionFiles, onChooseStyle,
}: ComposerProps) {
  const [suggestion, setSuggestion] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [mobile, setMobile] = useState(false);
  const examples = mobile ? mobileSuggestions : suggestions;
  const hasContent = Boolean(prompt.trim() || style || files.length);
  const [checking, setChecking] = useState(false);
  // Nothing in the draft may change while it is being checked or uploaded.
  const locked = uploadProgress !== null || checking;
  const [lengthError, setLengthError] = useState<{ files: File[]; text: string } | null>(null);
  const sending = useRef(false);
  const placeholder = conversation ? "Ask for another edit…" : style ? "Describe your video, or just hit send" : examples[suggestion % examples.length];

  useEffect(() => {
    const phone = window.matchMedia("(width < 48rem)");
    const sync = () => setMobile(phone.matches);
    sync();
    if (!phone.matches) input.current?.focus({ preventScroll: true });
    phone.addEventListener("change", sync);
    return () => phone.removeEventListener("change", sync);
  }, [input]);

  useEffect(() => {
    if (conversation || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => setSuggestion((index) => (index + 1) % examples.length), mobile ? 9500 : 5200);
    return () => window.clearInterval(timer);
  }, [conversation, examples.length, mobile]);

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
      const videos = submissionFiles.filter((file) => mediaType(file)?.startsWith("video/"));
      const durations = await Promise.all(videos.map((file) => readDuration(file)));
      const problem = totalLengthError(durations);
      if (problem) setLengthError({ files, text: problem });
      else onSend();
    } finally {
      sending.current = false;
      setChecking(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendDraft();
  }

  return (
    <div id="composer" className="relative isolate mx-auto w-full max-w-[540px]">
      <div aria-hidden="true" className="pointer-events-none absolute -inset-x-1 -top-1 bottom-1 -z-10 rounded-3xl bg-[linear-gradient(105deg,#ffa75f,transparent_22%,transparent_60%,#f0c7ed_78%,#a5ee4b)] opacity-45 blur-xl" />
      <form
        id="prompt-form"
        aria-label="Video prompt"
        className={`relative flex w-full flex-col overflow-clip rounded-3xl border border-transparent bg-[linear-gradient(white,white),conic-gradient(from_20deg,#e5e3df_0deg_144deg,#bbed6d_170deg_188deg,#f3a9e5_225deg,#ff8a3b_274deg,#e5e3df_322deg)] md:bg-[linear-gradient(white,white),linear-gradient(107deg,#f6a368,#e4dfdc_22%,#e6e4e0_61%,#dfcfdc_78%,#c1ec71)] [background-clip:padding-box,border-box] bg-origin-border pb-3 shadow-[0_8px_40px_-4px_#00000014,0_2px_10px_#0000000f] ${dragging ? "outline-2 outline-offset-2 outline-dashed outline-brand-ink" : ""}`}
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
            if (event.nativeEvent.isComposing || event.key !== "Enter" || event.shiftKey || !hasContent) return;
            if (window.matchMedia("(pointer: coarse)").matches && !event.metaKey && !event.ctrlKey) return;
            event.preventDefault();
            void sendDraft();
          }}
          className="field-sizing-content block max-h-48 min-h-[59px] w-full resize-none overflow-y-auto overscroll-contain border-none bg-transparent px-[18px] pt-[13px] pb-[22px] text-base leading-6 break-words md:text-sm whitespace-pre-wrap caret-brand-ink outline-none [scrollbar-color:#c7c5bf_transparent] [scrollbar-width:thin] placeholder:truncate placeholder:text-muted max-md:placeholder:text-clip pointer-coarse:text-base"
        />
        {files.length > 0 && (
          <div role="group" className="flex flex-wrap gap-2 px-4 pb-2" aria-label="Attached media">
            {files.map((file, index) => (
              <button id={`editor-remove-attachment-${index + 1}`} type="button" disabled={locked} className="flex max-w-52 items-center gap-1.5 rounded-full bg-surface px-2 py-1 text-xs hover:bg-line" key={fileKey(file)} title={file.name} aria-label={`Remove attachment ${file.name}`} onClick={() => onRemoveFile(file)}>
                <FileVideo size={13} className="shrink-0" /><span className="truncate">{file.name}</span><X size={12} className="shrink-0" />
              </button>
            ))}
          </div>
        )}
        {reuseFootage && uploadProgress === null && (
          <p className="px-4 pb-2 text-xs text-muted">Uses the previous footage unless you attach new media.</p>
        )}
        {uploadProgress !== null && (
          <div className="flex items-center gap-3 px-4 pb-2 text-xs">
            <label htmlFor="upload-progress" className="shrink-0 tabular-nums">{uploadProgress === 1 ? "Finalizing upload…" : `Uploading ${Math.round(uploadProgress * 100)}%`}</label>
            <progress id="upload-progress" value={uploadProgress} max={1} className="h-1.5 min-w-0 flex-1 accent-brand-ink" />
            {uploadProgress < 1 && <button id="cancel-upload" type="button" className="shrink-0 rounded-full px-2.5 py-1 font-medium hover:bg-surface" onClick={onCancelUpload}>Cancel</button>}
          </div>
        )}
        {fileError && <p className="px-4 pb-1 text-xs text-red-700" role="alert">{fileError}</p>}
        {lengthError?.files === files && <p className="px-4 pb-1 text-xs text-red-700" role="alert">{lengthError.text}</p>}
        <div role="group" aria-label="Prompt actions" className="flex min-w-0 items-center gap-2 pr-3 pl-2 max-[370px]:gap-1 max-[370px]:pr-2 max-[370px]:pl-1">
          <button id="attach-files" type="button" className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-surface disabled:pointer-events-none disabled:opacity-50 md:size-8" disabled={locked} aria-label="Attach files" onClick={onChooseFiles}><Plus size={17} /></button>
          {style && (
            <span id="applied-style" className="flex h-10 min-w-0 max-w-44 items-center gap-1.5 rounded-full bg-surface py-1 pr-2 pl-1 text-[13px] leading-4 md:h-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={style.poster} alt="" width={24} height={24} className="size-6 shrink-0 rounded-full object-cover" />
              <span className="sr-only">Style: </span>
              <span className="min-w-0 truncate">{style.label}</span>
              <button id="remove-style" type="button" disabled={locked} className="relative grid size-3.5 shrink-0 place-items-center rounded-full text-muted after:absolute after:-inset-1 hover:text-ink" aria-label={`Remove the ${style.label} style`} onClick={onRemoveStyle}><X size={12} /></button>
            </span>
          )}
          <button id="open-media" type="button" disabled={locked} className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#f2f2f0] px-4 text-[13px] md:px-3 whitespace-nowrap hover:bg-surface disabled:pointer-events-none disabled:opacity-50 md:h-8" onClick={onAddMedia}><ImageIcon size={14} /> <span className={style ? "max-[370px]:sr-only" : undefined}>Add media</span></button>
          {conversation && !style && (
            <button id="chat-choose-style" type="button" disabled={locked} aria-label="Choose style" title="Choose style" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface disabled:opacity-50" onClick={onChooseStyle}><Sparkles aria-hidden="true" size={16} /></button>
          )}
          <button id="send-prompt" type="submit" className="ml-auto grid size-10 shrink-0 place-items-center rounded-full bg-brand text-brand-ink enabled:hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-surface disabled:text-[#a1a09b] md:size-8" disabled={!hasContent || locked} aria-label="Send"><ArrowRight size={17} /></button>
        </div>
      </form>
    </div>
  );
}
