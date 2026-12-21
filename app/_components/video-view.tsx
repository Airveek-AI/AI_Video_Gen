import { Check, CircleAlert, Copy, Download, Globe, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { exploreVideoHref } from "../_lib/explore";
import { failureView, versionTitle } from "../_lib/notes";
import { timeText } from "../_lib/video-rules";
import { getResult, type Video } from "../_lib/videos";

// Download links are valid for one hour; ask for new ones a little before that.
const LINK_LIFETIME_MS = 50 * 60 * 1000;
const box = "mt-4 aspect-[9/16] h-[min(52vh,560px)] self-start max-w-full rounded-2xl";
const ghost = "grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink";

// The one-time hint beside the first finished video. It goes for good once the creator has opened the editor.
const CALLOUT_KEY = "airveek-edit-callout";
const calloutListeners = new Set<() => void>();
const watchCallout = (notify: () => void) => {
  calloutListeners.add(notify);
  return () => { calloutListeners.delete(notify); };
};
const calloutSeen = () => {
  try { return localStorage.getItem(CALLOUT_KEY) !== null; } catch { return true; }
};
function dismissCallout() {
  try { localStorage.setItem(CALLOUT_KEY, "1"); } catch { /* the hint just comes back next time */ }
  calloutListeners.forEach((notify) => notify());
}

function EditCallout() {
  const seen = useSyncExternalStore(watchCallout, calloutSeen, () => true);
  if (seen) return null;
  return (
    <aside id="edit-callout" aria-label="Tip" className="mt-1 max-w-72 rounded-xl border border-line bg-white p-3 max-md:hidden">
      <p className="text-[13px] leading-5 font-semibold">Something not right?</p>
      <p className="text-[13px] leading-5 text-muted">Fix a wrong word, change the text on screen, cut a part, or make the music calmer. You choose, we show where it is.</p>
    </aside>
  );
}

// Sharing to Explore: the share id when this version is on Explore.
export type ExploreControls = { shareId: string | null; onShare: () => void; onUnshare: () => void };

type Links = { watch: string; download: string; loadedAt: number };
// The result belongs to one video id; a result for another video is never shown.
type Result = { id: string; links: Links | null; failed: boolean };

function ShareControls({ video, explore }: { video: Video; explore: ExploreControls }) {
  if (explore.shareId) {
    return (
      <span className="mr-1 inline-flex items-center gap-1">
        <Link id={`shared-${video.id}`} href={exploreVideoHref(explore.shareId)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-brand/30 px-3.5 text-[13px] font-medium text-brand-ink hover:bg-brand/50">
          <Check aria-hidden="true" size={15} />On Explore
        </Link>
        <button id={`unshare-open-${video.id}`} type="button" onClick={explore.onUnshare} className="inline-flex h-9 items-center rounded-full px-3 text-[13px] text-muted hover:bg-surface hover:text-ink">
          Remove from Explore
        </button>
      </span>
    );
  }
  return (
    <button id={`share-open-${video.id}`} type="button" onClick={explore.onShare} className="mr-1 inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-[13px] font-medium hover:bg-surface">
      <Globe aria-hidden="true" size={15} />Share to Explore
    </button>
  );
}

function VideoActions({ video, onDelete, download, explore, onEdit, callout = false }: { video: Video; onDelete: (id: string) => void; download?: ReactNode; explore?: ExploreControls; onEdit?: (id: string) => void; callout?: boolean }) {
  const [copied, setCopied] = useState(false);
  const finished = video.status === "done" || video.status === "failed";

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (video.status === "processing") return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {download}
        {onEdit && video.status === "done" && video.changeable && (
          <button id={`edit-open-${video.id}`} type="button" onClick={() => { dismissCallout(); onEdit(video.id); }} className="mr-1 inline-flex h-9 items-center gap-1.5 rounded-full bg-brand/40 px-3.5 text-[13px] font-medium text-brand-ink hover:bg-brand/60">
            <Pencil aria-hidden="true" size={15} />Fix or change something
          </button>
        )}
        {explore && video.status === "done" && <ShareControls video={video} explore={explore} />}
        {video.prompt && (
          <button type="button" aria-label="Copy prompt" title="Copy prompt" className={ghost}
            onClick={() => navigator.clipboard?.writeText(video.prompt).then(() => setCopied(true)).catch(() => setCopied(false))}>
            {copied ? <Check aria-hidden="true" size={18} /> : <Copy aria-hidden="true" size={18} />}
          </button>
        )}
        <button type="button" aria-label="Delete video" title="Delete video" className={ghost} onClick={() => onDelete(video.id)}>
          <Trash2 aria-hidden="true" size={18} />
        </button>
      </div>
      {callout && onEdit && video.status === "done" && video.changeable && <EditCallout />}
      {finished && !video.parent && (
        <p className="text-xs text-muted">{video.originalsRemoved ? "Original files were removed." : "Your original files are removed one day after editing."}</p>
      )}
    </div>
  );
}

function ResultPlayer({ video, userId, onDelete, explore, onEdit, callout, version }: { video: Video; userId: string; onDelete: (id: string) => void; explore?: ExploreControls; onEdit?: (id: string) => void; callout: boolean; version?: number }) {
  const notesHeading = useId();
  const [result, setResult] = useState<Result>({ id: video.id, links: null, failed: false });
  const [round, setRound] = useState(0);
  const videoReloads = useRef(0);
  const waitingDownload = useRef(false);
  const downloadLink = useRef<HTMLAnchorElement>(null);
  const current = result.id === video.id ? result : null;
  const links = current?.links ?? null;

  useEffect(() => {
    let alive = true;
    getResult(userId, video.id, version).then((found) => {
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
  }, [userId, video.id, version, round]);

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
        <div className={`${box} flex flex-col items-center justify-center gap-3 bg-surface p-4 text-center`}>
          <p role="alert" className="text-sm text-red-700">Couldn’t load your video. Try again.</p>
          <button type="button" className="rounded-full bg-white px-4 py-2 text-[13px] font-medium hover:bg-line" onClick={() => { videoReloads.current = 0; reload(); }}>Try again</button>
        </div>
      ) : links ? (
        <video
          key={links.watch}
          src={links.watch}
          controls
          playsInline
          preload="metadata"
          aria-label={video.title}
          className={`${box} block bg-black object-contain`}
          onError={onVideoError}
        />
      ) : (
        <div aria-hidden="true" className={`${box} bg-surface`} />
      )}

      {video.notes && (
        <section aria-labelledby={notesHeading} className="mt-6 flex flex-col gap-2">
          <h3 id={notesHeading} className="text-[15px] font-medium">What we changed</h3>
          <p className="text-[15px] leading-7 break-words whitespace-pre-wrap">{video.notes}</p>
        </section>
      )}

      <VideoActions video={video} onDelete={onDelete} explore={explore} onEdit={onEdit} callout={callout} download={links && (
        <a ref={downloadLink} href={links.download} download rel="noreferrer" onClick={onDownload} className="mr-1 inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-[13px] font-medium text-brand-ink hover:bg-brand-hover">
          <Download aria-hidden="true" size={16} />Download
        </a>
      )} />
    </>
  );
}

type VideoViewProps = { video: Video; userId: string; onDelete: (id: string) => void; version?: number; explore?: ExploreControls; onEdit?: (id: string) => void };

export function VideoView({ video, userId, onDelete, version, explore, onEdit }: VideoViewProps) {
  const titleId = useId();

  return (
    <article aria-labelledby={titleId} className="flex w-full min-w-0 flex-col">
      <h2 id={titleId} className="sr-only">{video.title}</h2>
      {video.status === "done" && (
        <p role="status" className="text-[15px] leading-7">{video.parent ? "Here is the new version." : <>Your video is ready.{video.resultSeconds !== null && ` It’s ${timeText(video.resultSeconds)} long.`}</>}</p>
      )}
      {video.status === "failed" && (
        <>
          <p role="status" className="flex items-start gap-2 text-[15px] leading-7">
            <CircleAlert aria-hidden="true" size={16} className="mt-1.5 shrink-0 text-red-600" />
            {/* A failed change never shows the engine's own words (measurements, checks): the editor keeps them under Details. */}
            {video.parent ? failureView(video.error ?? "", "this version").text : video.error ?? "Something went wrong. Try again."}
          </p>
          <p className="text-[13px] text-muted">{video.parent ? "Your last version is still here. Try saying it in another way." : "Attach a clip below to try again."}</p>
        </>
      )}
      {video.status === "uploading" && (
        <p role="status" className="text-[15px] leading-7">This upload didn’t finish. Delete it and send your video again.</p>
      )}

      {video.status === "done" && version !== undefined && <p className="mt-4 text-[13px] text-muted">{versionTitle(`v${version}`, video)}</p>}
      {video.status === "done" ? <ResultPlayer video={video} userId={userId} onDelete={onDelete} explore={explore} onEdit={onEdit} callout={version === 1} version={version} /> : <VideoActions video={video} onDelete={onDelete} />}
    </article>
  );
}
