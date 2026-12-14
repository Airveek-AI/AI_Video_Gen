import { useEffect, useRef, useState, type MouseEvent } from "react";
import { styles } from "../_lib/editor-data";
import { statusText, timeText, videoErrorText } from "../_lib/video-rules";
import { deleteVideo, getResult, type Video } from "../_lib/videos";

const statusMessage: Record<Video["status"], (video: Video) => string> = {
  queued: () => "Your video is in line. You can close this page and come back later.",
  processing: () => "We’re editing your video. This usually takes a few minutes. You can close this page.",
  failed: (video) => video.error ?? "Something went wrong. Try again.",
  uploading: () => "This upload didn’t finish. Delete it and send your video again.",
  done: () => "Your video is ready.",
};

// Download links are valid for one hour; ask for new ones a little before that.
const LINK_LIFETIME_MS = 50 * 60 * 1000;
const playerClass = "mx-auto mt-6 block aspect-[9/16] max-h-[70vh] w-full max-w-[calc(70vh*9/16)] rounded-2xl object-contain";

type Links = { watch: string; download: string; loadedAt: number };
// The result belongs to one video id; a result for another video is never shown.
type Result = { id: string; links: Links | null; failed: boolean };

function ResultPlayer({ video, userId }: { video: Video; userId: string }) {
  const [result, setResult] = useState<Result>({ id: video.id, links: null, failed: false });
  const [round, setRound] = useState(0);
  const videoReloads = useRef(0);
  const waitingDownload = useRef(false);
  const downloadLink = useRef<HTMLAnchorElement>(null);
  const current = result.id === video.id ? result : null;
  const links = current?.links ?? null;

  useEffect(() => {
    let alive = true;
    getResult(userId, video.id).then((found) => {
      if (!alive) return;
      setResult({ id: video.id, links: { ...found, loadedAt: Date.now() }, failed: false });
    }, () => {
      if (!alive) return;
      waitingDownload.current = false;
      setResult({ id: video.id, links: null, failed: true });
    });
    return () => {
      alive = false;
    };
  }, [userId, video.id, round]);

  // A stale Download click fetched fresh links first; start the download once they are here.
  useEffect(() => {
    if (!links || !waitingDownload.current) return;
    waitingDownload.current = false;
    downloadLink.current?.click();
  }, [links]);

  function reload() {
    setResult({ id: video.id, links: null, failed: false });
    setRound((value) => value + 1);
  }

  function onVideoError() {
    if (videoReloads.current >= 1) {
      setResult({ id: video.id, links: null, failed: true });
      return;
    }
    videoReloads.current += 1;
    reload();
  }

  function onDownload(event: MouseEvent<HTMLAnchorElement>) {
    if (!links || Date.now() - links.loadedAt < LINK_LIFETIME_MS) return;
    event.preventDefault();
    waitingDownload.current = true;
    reload();
  }

  return (
    <>
      {current?.failed ? (
        <div className="mt-6 flex flex-col items-start gap-3">
          <p role="alert" className="text-sm text-red-700">Couldn’t load your video. Try again.</p>
          <button id="retry-result" type="button" className="rounded-full bg-surface px-4 py-2 text-[13px] font-medium hover:bg-line" onClick={() => { videoReloads.current = 0; reload(); }}>Try again</button>
        </div>
      ) : links ? (
        <>
          <video
            id="result-video"
            key={links.watch}
            src={links.watch}
            controls
            playsInline
            preload="metadata"
            aria-label={video.title}
            className={`${playerClass} bg-black`}
            onError={onVideoError}
          />
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a id="download-video" ref={downloadLink} href={links.download} download rel="noreferrer" onClick={onDownload} className="rounded-full bg-brand px-5 py-2.5 text-[13px] font-medium text-brand-ink hover:bg-brand-hover">Download</a>
            {video.resultSeconds !== null && <span className="text-sm text-muted">Length {timeText(video.resultSeconds)}</span>}
          </div>
        </>
      ) : (
        <div aria-hidden="true" className={`${playerClass} bg-surface`} />
      )}

      {video.notes && (
        <section aria-labelledby="result-notes-heading" className="mt-6 flex flex-col gap-2 rounded-2xl bg-surface p-5 text-sm">
          <h2 id="result-notes-heading" className="font-medium">What we changed</h2>
          <p className="break-words whitespace-pre-wrap text-muted">{video.notes}</p>
        </section>
      )}
    </>
  );
}

type VideoViewProps = { video: Video; userId: string; onDeleted: (id: string) => void };

export function VideoView({ video, userId, onDeleted }: VideoViewProps) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const styleLabel = styles.find((item) => item.id === video.style)?.label;

  async function remove() {
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteVideo(userId, video.id);
      onDeleted(video.id);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : videoErrorText(""));
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[672px] flex-col">
      <h1 id="video-heading" className="text-[32px] leading-tight font-medium tracking-[-0.03em] break-words md:text-[40px] md:leading-[1.05] md:tracking-[-0.047em]">{video.title}</h1>
      <p id="video-status" role="status" className="mt-3 text-sm text-muted">
        {statusText(video.status)}{video.step && ` · ${video.step}`}
      </p>
      <p className="mt-4 text-[15px] leading-6 break-words">{statusMessage[video.status](video)}</p>
      {(video.status === "done" || video.status === "failed") && (
        <p className="mt-2 text-sm text-muted">{video.originalsRemoved ? "Original files were removed." : "Your original files are removed one day after editing."}</p>
      )}

      {video.status === "done" && <ResultPlayer video={video} userId={userId} />}

      <div className="mt-6 flex flex-col gap-3 rounded-2xl bg-surface p-5 text-sm">
        {video.prompt && video.prompt !== video.title && <p className="break-words whitespace-pre-wrap">{video.prompt}</p>}
        {styleLabel && <p>Style: <strong className="font-medium">{styleLabel}</strong></p>}
        {video.files.length > 0 && (
          <ul className="list-inside list-disc break-words text-muted" aria-label="Files">
            {video.files.map((file, index) => <li key={index}>{file.name}</li>)}
          </ul>
        )}
      </div>

      {video.status !== "processing" && (
        <div className="mt-6 flex flex-col items-start gap-3">
          {!confirming ? (
            <button id="delete-video" type="button" className="rounded-full px-4 py-2 text-[13px] font-medium text-red-700 hover:bg-red-50" onClick={() => setConfirming(true)}>Delete video</button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>Delete this video and its files?</span>
              <button id="confirm-delete-video" type="button" disabled={deleting} className="rounded-full bg-red-700 px-4 py-2 text-[13px] font-medium text-white hover:bg-red-800 disabled:opacity-60" onClick={() => void remove()}>Delete</button>
              <button id="keep-video" type="button" disabled={deleting} className="rounded-full bg-surface px-4 py-2 text-[13px] font-medium hover:bg-line disabled:opacity-60" onClick={() => setConfirming(false)}>Keep</button>
            </div>
          )}
          {deleteError && <p role="alert" className="text-sm text-red-700">{deleteError}</p>}
        </div>
      )}
    </div>
  );
}
