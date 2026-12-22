import { Check, FileVideo, LoaderCircle, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { VideoStyle } from "../_lib/editor-data";
import { fileKey, readDuration } from "../_lib/media";
import type { StyleState } from "../_lib/style-choice";
import { mediaType } from "../_lib/video-rules";

type StartTilesProps = {
  files: File[];
  style?: VideoStyle;
  // How the style on the tile is doing, when it is the creator's own (being made, ready, failed) or was removed.
  styleState?: StyleState;
  // The words on the tile while it is being made: the step, or how far its upload is.
  styleStep?: string;
  locked: boolean;
  // The raw video was refused (too long, wrong type): the tile's border turns red.
  rawError: boolean;
  onChooseFiles: () => void;
  onClearFiles: () => void;
  onChooseStyle: () => void;
  onClearStyle: () => void;
};

const tile = "relative h-[100px] w-[76px] shrink-0 overflow-hidden rounded-xl md:h-[112px] md:w-[84px]";
const emptyTile = `${tile} flex flex-col items-center justify-center gap-0.5 border border-dashed border-stone-300 bg-white px-1 text-center disabled:cursor-not-allowed disabled:opacity-60`;
const corner = "absolute top-1 right-1 z-10 grid size-5 place-items-center rounded-full bg-black/60 text-white after:absolute after:-inset-2 hover:bg-black/80";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

// A muted frame at half a second from the file itself: no canvas, and the address is released when the tile goes.
function RawFrame({ file }: { file: File }) {
  const video = useRef<HTMLVideoElement>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const url = URL.createObjectURL(file);
    element.src = `${url}#t=0.5`;
    return () => {
      element.removeAttribute("src");
      element.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);
  useEffect(() => {
    let current = true;
    void readDuration(file).then((value) => { if (current) setSeconds(value); });
    return () => { current = false; };
  }, [file]);
  return (
    <>
      <video ref={video} aria-hidden="true" muted playsInline preload="metadata" className="absolute inset-0 size-full object-cover" />
      {seconds !== null && <span className="absolute top-1 left-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[11px] leading-none text-white tabular-nums">{clock(seconds)}</span>}
    </>
  );
}

function Label({ children, tone = "light" }: { children: ReactNode; tone?: "light" | "dark" }) {
  return (
    <span className={`pointer-events-none absolute inset-x-0 bottom-0 truncate px-1.5 pt-4 pb-1.5 text-center text-xs font-medium ${tone === "light" ? "bg-linear-to-t from-black/65 to-transparent text-white" : "text-ink"}`}>{children}</span>
  );
}

export function StartTiles({ files, style, styleState, styleStep, locked, rawError, onChooseFiles, onClearFiles, onChooseStyle, onClearStyle }: StartTilesProps) {
  const first = files.find((file) => mediaType(file)?.startsWith("video/")) ?? files[0];
  const more = files.length - 1;
  const making = styleState === "making" || styleState === "uploading";
  const failed = styleState === "failed" || styleState === "gone";
  const stateLabel = making ? "Making…" : styleState === "failed" ? "Failed" : style?.label;
  return (
    <div id="start-tiles" role="group" aria-label="Your video, style and assets" className="flex gap-2.5 px-4 pt-4 md:px-5">
      <div className={`${tile} ${first ? `bg-stone-900 ${rawError ? "ring-2 ring-red-600" : "border border-line"}` : `border border-dashed bg-white ${rawError ? "border-red-600" : "border-stone-300"}`}`}>
        <button id="start-tile-raw" type="button" disabled={locked}
          aria-label={first ? `Raw video: ${first.name}. Add or change files` : undefined} title={first?.name} onClick={onChooseFiles}
          className={`absolute inset-0 text-left disabled:cursor-default ${first ? "" : "flex flex-col items-center justify-center gap-0.5 px-1 text-center hover:bg-surface"}`}>
          {first ? (
            <>
              {mediaType(first)?.startsWith("video/") ? <RawFrame key={fileKey(first)} file={first} /> : <span className="grid size-full place-items-center text-white"><FileVideo aria-hidden="true" size={20} /></span>}
              {more > 0 && <span className="absolute right-1 bottom-6 rounded-full bg-black/60 px-1.5 py-0.5 text-[11px] leading-none text-white">+{more}</span>}
              <Label>Raw</Label>
            </>
          ) : (
            <>
              <Plus aria-hidden="true" size={20} />
              <span className="text-xs leading-4 font-medium">Raw video</span>
              <span className="text-[10px] leading-3 whitespace-nowrap text-muted">Required</span>
            </>
          )}
        </button>
        {first && <button id="start-raw-remove" type="button" disabled={locked} aria-label={files.length > 1 ? "Remove all files" : "Remove the raw video"} onClick={onClearFiles} className={corner}><X aria-hidden="true" size={12} /></button>}
      </div>

      <div className={`${tile} ${style ? `bg-surface ${failed ? "ring-2 ring-red-600" : "border border-line"}` : "border border-dashed border-stone-300 bg-white"}`}>
        <button id="start-tile-style" type="button" disabled={locked}
          aria-label={style ? `Style: ${style.label}${making ? ", being made" : styleState === "failed" ? ", couldn’t be made" : styleState === "ready" ? ", ready" : ""}. Change it` : undefined} title={style?.label} onClick={onChooseStyle}
          className={`absolute inset-0 text-left disabled:cursor-default ${style ? "" : "flex flex-col items-center justify-center gap-0.5 px-1 text-center hover:bg-surface"}`}>
          {style ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {style.poster ? <img src={style.poster} alt="" width={84} height={112} draggable={false} className="absolute inset-0 size-full object-cover" /> : <span aria-hidden="true" className="absolute inset-0 bg-linear-to-br from-surface to-line" />}
              {making && (
                <span className="absolute inset-0 flex flex-col items-center gap-1 bg-black/60 px-1 pt-5 text-center text-white">
                  <LoaderCircle aria-hidden="true" size={18} className="shrink-0 animate-spin motion-reduce:animate-none" />
                  {styleStep && <span className="line-clamp-2 text-[10px] leading-3">{styleStep}</span>}
                </span>
              )}
              {styleState === "ready" && <span aria-hidden="true" className="absolute top-1 left-1 grid size-4 place-items-center rounded-full bg-brand text-brand-ink"><Check size={11} strokeWidth={3} /></span>}
              {failed && <span aria-hidden="true" className="absolute top-1.5 left-1.5 size-2.5 rounded-full bg-red-600 ring-2 ring-white" />}
              <Label>{stateLabel}</Label>
            </>
          ) : (
            <>
              <Plus aria-hidden="true" size={20} />
              <span className="text-xs leading-4 font-medium">Style</span>
              <span className="text-[10px] leading-3 whitespace-nowrap text-muted">Chosen for you</span>
            </>
          )}
        </button>
        {style && <button id="start-style-clear" type="button" disabled={locked} aria-label={`Remove the ${style.label} style`} onClick={onClearStyle} className={corner}><X aria-hidden="true" size={12} /></button>}
      </div>

      {/* Assets arrive with the next release: the tile is here so the layout is final, and it says so. */}
      <button id="start-tile-assets" type="button" disabled title="Your logo, pictures and brand are coming soon" className={emptyTile}>
        <Plus aria-hidden="true" size={20} />
        <span className="text-xs leading-4 font-medium">Assets</span>
        <span className="text-[10px] leading-3 whitespace-nowrap text-muted">Coming soon</span>
      </button>
    </div>
  );
}
