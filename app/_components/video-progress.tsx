import { Check, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CHANGE_LABELS, CHANGE_TIME_LEFT, CHANGE_TITLES, changeProgressOf, isWaitingForAnswers, progressOf, STAGE_LABELS, STAGE_TITLES, timeLeft, WAITING_FOR_STYLE } from "../_lib/video-progress";
import { loadPreview, type Video } from "../_lib/videos";

// The server's draft picture. It is read only when its time changed; the last one stays until a new one arrives.
function useDraftPicture(userId: string, id: string, previewAt: string | null, enabled: boolean) {
  const [picture, setPicture] = useState<{ src: string; wide: boolean } | null>(null);
  useEffect(() => {
    if (!enabled || !previewAt) return;
    const controller = new AbortController();
    loadPreview(userId, id, controller.signal).then(async (src) => {
      if (!src) return;
      const image = new Image();
      image.src = src;
      await image.decode();
      if (!controller.signal.aborted) setPicture({ src, wide: image.naturalWidth > image.naturalHeight });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [userId, id, previewAt, enabled]);
  return picture;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return reduced;
}

type VideoProgressProps = {
  video: Pick<Video, "id" | "status" | "step" | "previewAt" | "parent">;
  userId: string;
  file?: File;
  uploadProgress: number | null;
};

// One card per video while it uploads and is edited. It keeps the highest percent it showed, so the bar never goes back.
export function VideoProgress({ video, userId, file, uploadProgress }: VideoProgressProps) {
  // A change has no upload and its own steps.
  const change = video.parent !== null;
  const { stage, percent: current, detail } = change ? changeProgressOf(video.status, video.step) : progressOf(video.status, video.step, uploadProgress);
  const labels = change ? CHANGE_LABELS : STAGE_LABELS;
  const titles = change ? CHANGE_TITLES : STAGE_TITLES;
  const [highest, setHighest] = useState(0);
  const percent = Math.max(highest, current);
  if (percent !== highest) setHighest(percent);

  // The creator's own first video from this session plays from a local object URL, revoked when it goes away.
  const clip = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = clip.current;
    if (!file || !element) return;
    const url = URL.createObjectURL(file);
    element.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const reduced = useReducedMotion();
  const uploading = video.status === "uploading";
  const picture = useDraftPicture(userId, video.id, video.previewAt, video.status === "processing");
  // In line, but not for a free editor: the creator's own style is still being made.
  const waitsForStyle = video.status === "queued" && video.step === WAITING_FOR_STYLE;
  const estimate = uploading || waitsForStyle || isWaitingForAnswers(video.step) ? null : change ? CHANGE_TIME_LEFT : timeLeft(percent);

  return (
    <section id={`video-progress-${video.id}`} aria-label="Your video progress" className="flex flex-col gap-4 rounded-3xl border border-line bg-white p-4 md:p-5">
      <div className="flex gap-4">
        {/* A change has no clip of its own, and its last version is just above. */}
        {(!change || picture) && (
          <div className="aspect-[9/16] w-28 shrink-0 overflow-hidden rounded-2xl bg-surface md:w-36">
            {file ? (
              <video ref={clip} muted loop playsInline autoPlay={!reduced} aria-hidden="true" className="size-full object-cover" />
            ) : picture && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={picture.src} alt="" className="size-full object-cover object-left" />
            )}
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p role="status" className="text-[15px] font-medium">{waitsForStyle ? "Your video starts when your style is ready" : video.status === "queued" ? "Your video is in line" : titles[stage]}</p>
          <ol aria-label="Steps" className="flex flex-col gap-2.5">
            {labels.map((label, index) => (
              <li key={label} className={`flex items-start gap-2 text-[14px] leading-5 ${index > stage ? "text-muted" : ""}`}>
                <span className="grid h-5 w-4 shrink-0 place-items-center">
                  {index < stage && <Check aria-hidden="true" size={16} className="text-brand-ink" />}
                  {index === stage && <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />}
                  {index > stage && <span aria-hidden="true" className="size-1.5 rounded-full bg-line" />}
                </span>
                <span className="min-w-0">
                  {label}
                  {index === stage && detail && <span className="block text-xs text-muted tabular-nums">{detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <progress value={percent} max={100} aria-label="Overall progress" className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-line [&::-moz-progress-bar]:bg-brand-ink [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-brand-ink motion-safe:[&::-webkit-progress-value]:transition-[width] motion-safe:[&::-webkit-progress-value]:duration-700" />
        {estimate && <p className="text-xs text-muted">{estimate}</p>}
      </div>

      {picture?.wide && (
        <figure className="flex flex-col gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture.src} alt="Draft of three scenes from your video" className="w-full rounded-2xl" />
          <figcaption className="text-xs text-muted">Draft of your scenes</figcaption>
        </figure>
      )}

      <p className="text-xs text-muted">{uploading ? "Keep this page open until the upload is done." : "You can close this page. Your video keeps going."}</p>
    </section>
  );
}
