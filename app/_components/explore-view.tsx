import { ArrowLeft, Flag } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { styles } from "../_lib/editor-data";
import {
  EXPLORE_PATH, getExplore, likeVideo, listExplore, MAX_REPORT_NOTE, reportReasons, reportVideo, unlikeVideo, styleHref, usesText,
  watchLinks, type ExploreItem, type ExplorePage, type ReportReason,
} from "../_lib/explore";
import { Dialog } from "./dialog";
import { ExploreCard, ExploreCardSkeleton, ExplorePoster, LikeButton, styleLabel, styleUsable } from "./explore-card";

type Load<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };
type ExploreViewProps = {
  view: "list" | "video";
  // The signed-in user's id, or null when signed out.
  viewer: string | null;
  active: boolean;
  // A like needs a login; the like is saved once the visitor is signed in.
  onNeedLogin: () => void;
};

// One of each is on screen at a time: the list, the video, or a message in their place.
const headingId = "explore-heading";
const retryId = "explore-retry";
const gridClass = "grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-4 md:gap-x-4 md:gap-y-8";
const pill = "inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-medium whitespace-nowrap";
const dateText = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });

// Likes change on screen at once and go back if saving fails. A signed-out like waits for the login.
function useLikes(viewer: string | null, onNeedLogin: () => void, update: (id: string, change: (item: ExploreItem) => ExploreItem) => void) {
  const pending = useRef<ExploreItem | null>(null);
  const flip = (item: ExploreItem, liked: boolean): ExploreItem => ({ ...item, liked, likes: Math.max(0, item.likes + (liked ? 1 : -1)) });

  const toggle = useCallback((item: ExploreItem, user: string) => {
    const liked = !item.liked;
    update(item.id, (current) => flip(current, liked));
    (liked ? likeVideo : unlikeVideo)(user, item.id).catch(() => update(item.id, (current) => flip(current, !liked)));
  }, [update]);

  const takePending = useCallback(() => {
    const item = pending.current;
    pending.current = null;
    return item;
  }, []);

  return {
    takePending,
    onLike: (item: ExploreItem) => {
      if (viewer) {
        toggle(item, viewer);
        return;
      }
      pending.current = item;
      onNeedLogin();
    },
  };
}

export function ExploreView({ view, viewer, active, onNeedLogin }: ExploreViewProps) {
  const [reporting, setReporting] = useState<ExploreItem>();
  return (
    <div id="explore-page" role={active ? "main" : undefined} aria-labelledby={headingId}
      className="mx-auto flex w-full max-w-[968px] shrink-0 flex-col px-4 pt-4 pb-16 md:pt-8 motion-safe:animate-[chat-enter_220ms_ease-out_both]">
      {view === "list"
        ? <ExploreList viewer={viewer} onNeedLogin={onNeedLogin} onReport={setReporting} />
        : <Suspense fallback={<VideoSkeleton />}><ExploreVideo viewer={viewer} onNeedLogin={onNeedLogin} onReport={setReporting} /></Suspense>}
      {reporting && <ReportDialog item={reporting} viewer={viewer} onClose={() => setReporting(undefined)} />}
    </div>
  );
}

type PartProps = { viewer: string | null; onNeedLogin: () => void; onReport: (item: ExploreItem) => void };

function ExploreList({ viewer, onNeedLogin, onReport }: PartProps) {
  const [load, setLoad] = useState<Load<ExplorePage>>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  const update = useCallback((id: string, change: (item: ExploreItem) => ExploreItem) => setLoad((current) =>
    current.status === "ready" ? { ...current, data: { ...current.data, items: current.data.items.map((item) => item.id === id ? change(item) : item) } } : current), []);
  const { takePending, onLike } = useLikes(viewer, onNeedLogin, update);

  useEffect(() => {
    let alive = true;
    const liking = viewer ? takePending() : null;
    // A like made before signing in is saved first, so the list shows it.
    (viewer && liking && !liking.liked ? likeVideo(viewer, liking.id).catch(() => {}) : Promise.resolve())
      .then(() => listExplore(viewer))
      .then((data) => { if (alive) setLoad({ status: "ready", data }); }, () => { if (alive) setLoad({ status: "error" }); });
    return () => { alive = false; };
  }, [viewer, round, takePending]);

  async function showMore() {
    if (load.status !== "ready" || !load.data.next || more === "loading") return;
    setMore("loading");
    try {
      const page = await listExplore(viewer, load.data.next);
      setLoad((current) => {
        if (current.status !== "ready") return current;
        const known = new Set(current.data.items.map((item) => item.id));
        return { status: "ready", data: { items: [...current.data.items, ...page.items.filter((item) => !known.has(item.id))], next: page.next } };
      });
      setMore("idle");
    } catch {
      setMore("error");
    }
  }

  return (
    <>
      <header className="mb-6 flex flex-col gap-1.5 md:mb-8">
        <h1 id={headingId} className="text-[28px] leading-tight font-medium tracking-[-0.03em] md:text-[32px]">Explore</h1>
        <p className="text-[15px] leading-6 text-muted">Videos made with Airveek. Find a look you like and use it for your own video.</p>
      </header>
      {load.status === "loading" && (
        <div role="status" aria-label="Loading videos" className={gridClass}>
          {Array.from({ length: 8 }, (_, index) => <ExploreCardSkeleton key={index} />)}
        </div>
      )}
      {load.status === "error" && (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-16 text-center">
          <p role="alert" className="text-sm">Couldn’t load Explore.</p>
          <button id={retryId} type="button" className={`${pill} bg-white hover:bg-line`} onClick={() => { setLoad({ status: "loading" }); setRound((value) => value + 1); }}>Retry</button>
        </div>
      )}
      {load.status === "ready" && load.data.items.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-16 text-center">
          <p className="text-sm">No videos yet. Share yours and be first.</p>
          <Link id="explore-empty-new" href="/" className={`${pill} bg-brand text-brand-ink hover:bg-brand-hover`}>Make a video</Link>
        </div>
      )}
      {load.status === "ready" && load.data.items.length > 0 && (
        <div id="explore-grid" className={gridClass}>
          {load.data.items.map((item) => <ExploreCard key={item.id} item={item} onLike={onLike} onReport={onReport} />)}
        </div>
      )}
      {load.status === "ready" && load.data.next && (
        <div className="mt-8 flex flex-col items-center gap-2">
          {more === "error" && <p role="alert" className="text-sm text-red-700">Couldn’t load more videos.</p>}
          <button id="explore-show-more" type="button" disabled={more === "loading"} onClick={() => void showMore()}
            className={`${pill} bg-surface hover:bg-line disabled:opacity-60`}>
            {more === "loading" ? "Loading…" : more === "error" ? "Try again" : "Show more"}
          </button>
        </div>
      )}
    </>
  );
}

type VideoData = { item: ExploreItem | null; more: ExploreItem[] };

// The video itself. Its link lasts 15 minutes, so a failed load fetches a fresh one once.
function ExplorePlayer({ item }: { item: ExploreItem }) {
  const [link, setLink] = useState<{ id: string; url: string | null; failed: boolean; retried: boolean }>();
  const current = link?.id === item.id ? link : undefined;

  useEffect(() => {
    let alive = true;
    watchLinks([item.id]).then(
      (links) => { if (alive) setLink({ id: item.id, url: links[item.id] ?? null, failed: !links[item.id], retried: false }); },
      () => { if (alive) setLink({ id: item.id, url: null, failed: true, retried: false }); },
    );
    return () => { alive = false; };
  }, [item.id]);

  function onError() {
    if (!current || current.retried) {
      setLink({ id: item.id, url: null, failed: true, retried: true });
      return;
    }
    watchLinks([item.id]).then(
      (links) => setLink({ id: item.id, url: links[item.id] ?? null, failed: !links[item.id], retried: true }),
      () => setLink({ id: item.id, url: null, failed: true, retried: true }),
    );
  }

  return (
    <div className="relative mx-auto aspect-[9/16] w-full max-w-[min(100%,calc(60dvh*9/16))] overflow-hidden rounded-2xl bg-ink md:max-w-none">
      {current?.url ? (
        <video id="explore-player" key={current.url} src={current.url} controls playsInline preload="metadata" aria-label={item.title}
          poster={item.posterUrl ?? undefined} onError={onError} className="size-full bg-black object-contain" />
      ) : (
        <>
          <ExplorePoster item={item} className="size-full opacity-90" />
          {current?.failed && (
            <p role="status" className="absolute inset-x-4 bottom-4 rounded-full bg-black/60 px-3 py-1.5 text-center text-xs text-white backdrop-blur-sm">Couldn’t load this video. Try again later.</p>
          )}
        </>
      )}
    </div>
  );
}

function ExploreVideo({ viewer, onNeedLogin, onReport }: PartProps) {
  const id = useSearchParams().get("id") ?? "";
  const [load, setLoad] = useState<Load<VideoData> & { id?: string }>({ status: "loading" });
  const [round, setRound] = useState(0);
  const update = useCallback((target: string, change: (item: ExploreItem) => ExploreItem) => setLoad((current) => {
    if (current.status !== "ready") return current;
    const { item, more } = current.data;
    return { ...current, data: { item: item?.id === target ? change(item) : item, more: more.map((entry) => entry.id === target ? change(entry) : entry) } };
  }), []);
  const { takePending, onLike } = useLikes(viewer, onNeedLogin, update);
  const shown = load.id === id ? load : { status: "loading" as const };

  useEffect(() => {
    let alive = true;
    const liking = viewer ? takePending() : null;
    (viewer && liking && !liking.liked ? likeVideo(viewer, liking.id).catch(() => {}) : Promise.resolve())
      .then(() => Promise.all([getExplore(id, viewer), listExplore(viewer)]))
      .then(([item, page]) => {
        if (!alive) return;
        // More of the same style first, then the newest others.
        const others = page.items.filter((entry) => entry.id !== id);
        const more = [...others.filter((entry) => item && entry.styleId === item.styleId), ...others.filter((entry) => !item || entry.styleId !== item.styleId)].slice(0, 4);
        setLoad({ status: "ready", id, data: { item, more } });
      }, () => { if (alive) setLoad({ status: "error", id }); });
    return () => { alive = false; };
  }, [id, viewer, round, takePending]);

  const back = (
    <Link id="explore-back" href={EXPLORE_PATH} className="-ml-2 inline-flex h-9 items-center gap-1.5 self-start rounded-full px-2 text-[13px] text-muted hover:bg-surface hover:text-ink">
      <ArrowLeft aria-hidden="true" size={16} />Explore
    </Link>
  );

  if (shown.status === "loading") return <>{back}<VideoSkeleton /></>;
  if (shown.status === "error") {
    return <>{back}
      <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-16 text-center">
        <h1 id={headingId} role="alert" className="text-sm font-normal">Couldn’t load Explore.</h1>
        <button id={retryId} type="button" className={`${pill} bg-white hover:bg-line`} onClick={() => { setLoad({ status: "loading" }); setRound((value) => value + 1); }}>Retry</button>
      </div>
    </>;
  }
  const { item, more } = shown.data;
  if (!item) {
    return <>{back}
      <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-16 text-center">
        <h1 id={headingId} className="text-sm font-normal">This video isn’t on Explore anymore.</h1>
        <Link id="explore-missing-back" href={EXPLORE_PATH} className={`${pill} bg-white hover:bg-line`}>See other videos</Link>
      </div>
    </>;
  }
  const style = styles.find((entry) => entry.id === item.styleId);

  return (
    <>
      {back}
      <article aria-labelledby={headingId} className="mt-3 grid gap-6 md:mt-4 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)] md:gap-10">
        <ExplorePlayer item={item} />
        <div className="flex min-w-0 flex-col gap-5 md:pt-2">
          <div className="flex flex-col gap-3">
            <span className="flex h-8 items-center gap-2 self-start rounded-full bg-surface py-1 pr-3 pl-1 text-[13px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {style ? <img src={style.poster} alt="" width={24} height={24} className="size-6 rounded-full object-cover" /> : <span className="size-6 rounded-full bg-line" />}
              <span className="sr-only">Style: </span>{styleLabel(item.styleId)}
            </span>
            <h1 id={headingId} className="text-2xl leading-tight font-medium tracking-[-0.02em] text-balance break-words md:text-[28px]">{item.title}</h1>
            <p className="text-sm text-muted">{item.creator} · {usesText(item.uses)} · Shared {dateText.format(new Date(item.sharedAt))}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {styleUsable(item.styleId) && <Link id={`explore-use-${item.id}`} href={styleHref(item)} className={`${pill} bg-brand px-5 text-brand-ink hover:bg-brand-hover`}>Use this style</Link>}
            <LikeButton item={item} onLike={onLike} size="large" />
            <button id={`explore-report-${item.id}`} type="button" onClick={() => onReport(item)} className={`${pill} text-muted hover:bg-surface hover:text-ink`}>
              <Flag aria-hidden="true" size={15} />Report
            </button>
          </div>
          {styleUsable(item.styleId) && <p className="max-w-md text-[13px] leading-5 text-muted">Use this style copies the look of this video: its captions, colours and motion. Your footage, voice and words stay your own.</p>}
        </div>
      </article>
      {more.length > 0 && (
        <section aria-labelledby="explore-more-heading" className="mt-12 md:mt-16">
          <h2 id="explore-more-heading" className="mb-4 text-sm font-medium text-muted">More on Explore</h2>
          <div className={gridClass}>{more.map((entry) => <ExploreCard key={entry.id} item={entry} onLike={onLike} onReport={onReport} />)}</div>
        </section>
      )}
    </>
  );
}

function VideoSkeleton() {
  return (
    <div role="status" aria-label="Loading video" className="mt-3 grid gap-6 md:mt-4 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)] md:gap-10">
      <div className="mx-auto aspect-[9/16] w-full max-w-[min(100%,calc(60dvh*9/16))] rounded-2xl bg-surface motion-safe:animate-pulse md:max-w-none" />
      <div className="flex flex-col gap-3 md:pt-2">
        <div className="h-8 w-28 rounded-full bg-surface motion-safe:animate-pulse" />
        <div className="h-7 w-3/4 rounded-full bg-surface motion-safe:animate-pulse" />
        <div className="h-4 w-1/2 rounded-full bg-surface motion-safe:animate-pulse" />
      </div>
    </div>
  );
}

function ReportDialog({ item, viewer, onClose }: { item: ExploreItem; viewer: string | null; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason>();
  const [note, setNote] = useState("");
  const [state, setState] = useState<"form" | "sending" | "done">("form");
  const [error, setError] = useState("");
  const noteLength = Array.from(note).length;

  async function send() {
    if (!reason || state !== "form") return;
    setState("sending");
    setError("");
    try {
      await reportVideo(item.id, reason, note.trim(), viewer);
      setState("done");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t send your report. Try again.");
      setState("form");
    }
  }

  return (
    <Dialog id="report-dialog" title={state === "done" ? "Report sent" : "Report this video"} onClose={() => { if (state !== "sending") onClose(); }}>
      {state === "done" ? (
        <>
          <p role="status" className="text-sm leading-6">Thanks, we’ll take a look.</p>
          <div className="mt-6 flex justify-end">
            <button id="report-done" type="button" autoFocus className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white hover:opacity-90" onClick={onClose}>Done</button>
          </div>
        </>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <fieldset>
            <legend className="mb-3 text-sm leading-6 text-muted">What’s wrong with “{item.title}”?</legend>
            <div className="flex flex-col gap-0.5">
              {reportReasons.map((option) => (
                <label key={option.id} htmlFor={`report-reason-${option.id}`} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-2.5 text-sm hover:bg-surface has-[:checked]:bg-surface">
                  <input id={`report-reason-${option.id}`} type="radio" name="report-reason" value={option.id} checked={reason === option.id}
                    onChange={() => setReason(option.id)} className="size-4 shrink-0 accent-[#4d7c0f]" />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor="report-note" className="mt-4 mb-1.5 block text-[13px] text-muted">Add a note (optional)</label>
          <textarea id="report-note" rows={3} value={note} maxLength={MAX_REPORT_NOTE} onChange={(event) => setNote(event.target.value)}
            aria-describedby="report-note-count"
            className="block w-full resize-none rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-stone-400" />
          <p id="report-note-count" className="mt-1 text-right text-xs text-muted">{noteLength}/{MAX_REPORT_NOTE}</p>
          {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button id="report-cancel" type="button" disabled={state === "sending"} className="rounded-full bg-surface px-4 py-2 text-[13px] font-medium hover:bg-line disabled:opacity-60" onClick={onClose}>Cancel</button>
            <button id="report-send" type="submit" disabled={!reason || state === "sending"} className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
              {state === "sending" ? "Sending…" : "Send report"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
