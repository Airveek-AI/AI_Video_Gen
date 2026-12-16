import { ArrowUp, FileVideo, Film, Plus, Sparkles, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { mobileSuggestions, suggestions, type VideoStyle } from "../_lib/editor-data";
import { fileKey, readDuration } from "../_lib/media";
import { mediaType, totalLengthError } from "../_lib/video-rules";
import { Menu } from "./menu";

type ComposerProps = {
  prompt: string;
  setPrompt: (value: string) => void;
  style?: VideoStyle;
  files: File[];
  fileError: string;
  input: RefObject<HTMLTextAreaElement | null>;
  onChooseFiles: () => void;
  onDropFiles: (files: FileList) => void;
  onRemoveStyle: () => void;
  onRemoveFile: (file: File) => void;
  onSend: (seconds?: number) => void;
  conversation: boolean;
  reuseFootage: boolean;
  submissionFiles: File[];
  onChooseStyle: () => void;
  uploadProgress: number | null;
  onCancelUpload: () => void;
};

function resizePrompt(field: HTMLTextAreaElement) {
  field.style.height = "0";
  field.style.height = `${Math.min(192, Math.max(56, field.scrollHeight))}px`;
}

export function Composer({
  prompt, setPrompt, style, files, fileError, input, onChooseFiles,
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
  const hasFootage = reuseFootage || files.length > 0;
  const placeholder = uploadProgress !== null ? "Uploading your video…" : conversation
    ? hasFootage ? "Ask for another edit…" : "Attach your clip to ask for another edit…"
    : style ? "Describe your video, or just hit send" : examples[suggestion % examples.length];
  const stopping = uploadProgress !== null && uploadProgress < 1;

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

  return (
    <div id="composer" className="relative mx-auto w-full max-w-[768px]">
      <form
        id="prompt-form"
        aria-label="Video prompt"
        className={`relative flex w-full flex-col overflow-clip rounded-[28px] border border-line bg-white shadow-[0_4px_24px_-6px_#0000001a] focus-within:border-stone-300 ${dragging ? "outline-2 outline-offset-2 outline-dashed outline-brand-ink" : ""}`}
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
        {files.length > 0 && (
          <div role="group" className="flex flex-wrap gap-2 px-5 pt-4" aria-label="Attached media">
            {files.map((file, index) => (
              <button id={`editor-remove-attachment-${index + 1}`} type="button" disabled={locked} className="flex max-w-52 items-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 py-1.5 text-[13px] hover:bg-surface disabled:opacity-50" key={fileKey(file)} title={file.name} aria-label={`Remove attachment ${file.name}`} onClick={() => onRemoveFile(file)}>
                <FileVideo aria-hidden="true" size={14} className="shrink-0" /><span className="truncate">{file.name}</span><X aria-hidden="true" size={12} className="shrink-0" />
              </button>
            ))}
          </div>
        )}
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
          className="field-sizing-content block max-h-48 min-h-14 w-full resize-none overflow-y-auto overscroll-contain border-none bg-transparent px-5 pt-4 pb-2 text-base leading-6 break-words whitespace-pre-wrap caret-brand-ink outline-none [scrollbar-color:#c7c5bf_transparent] [scrollbar-width:thin] placeholder:truncate placeholder:text-muted max-md:placeholder:text-clip"
        />
        {reuseFootage && uploadProgress === null && (
          <p className="px-5 pb-2 text-xs text-muted">Uses the previous footage unless you attach new media.</p>
        )}
        {fileError && <p className="px-5 pb-1 text-xs text-red-700" role="alert">{fileError}</p>}
        {lengthError?.files === files && <p className="px-5 pb-1 text-xs text-red-700" role="alert">{lengthError.text}</p>}
        <div role="group" aria-label="Prompt actions" className="flex min-w-0 items-center gap-2 px-3 pb-3">
          <Menu
            id="composer-add" label="Add files or a style" triggerClass="grid size-9 shrink-0 place-items-center rounded-full hover:bg-surface aria-expanded:bg-surface disabled:pointer-events-none disabled:opacity-50" disabled={locked}
            trigger={<Plus aria-hidden="true" size={18} />}
            items={[
              { id: "attach-files", label: "Add files", icon: Film, onSelect: onChooseFiles },
              { id: "choose-style", label: "Choose a style", icon: Sparkles, onSelect: onChooseStyle },
            ]}
          />
          {style && (
            <span id="applied-style" className="flex h-9 min-w-0 max-w-44 items-center gap-1.5 rounded-full bg-surface py-1 pr-2 pl-1 text-[13px] leading-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={style.poster} alt="" width={24} height={24} className="size-6 shrink-0 rounded-full object-cover" />
              <span className="sr-only">Style: </span>
              <span className="min-w-0 truncate">{style.label}</span>
              <button id="remove-style" type="button" disabled={locked} className="relative grid size-3.5 shrink-0 place-items-center rounded-full text-muted after:absolute after:-inset-1 hover:text-ink" aria-label={`Remove the ${style.label} style`} onClick={onRemoveStyle}><X aria-hidden="true" size={12} /></button>
            </span>
          )}
          {stopping ? (
            <button id="cancel-upload" type="button" aria-label="Stop upload" className="ml-auto grid size-9 shrink-0 place-items-center rounded-full bg-ink text-white hover:opacity-90" onClick={onCancelUpload}>
              <Square aria-hidden="true" size={12} className="fill-white text-white" />
            </button>
          ) : (
            <button id="send-prompt" type="submit" className="ml-auto grid size-9 shrink-0 place-items-center rounded-full bg-brand text-brand-ink enabled:hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-surface disabled:text-[#a1a09b]" disabled={!hasContent || locked} aria-label="Send"><ArrowUp aria-hidden="true" size={18} /></button>
          )}
        </div>
      </form>
      {conversation && <p className="hidden pt-2 text-center text-xs text-muted md:block">Airveek can make mistakes. Watch your video before you post it.</p>}
    </div>
  );
}
