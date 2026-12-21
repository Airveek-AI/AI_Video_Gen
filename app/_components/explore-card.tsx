import { Ellipsis, Flag, Heart, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { styles } from "../_lib/editor-data";
import { canUseStyle, exploreVideoHref, likesText, styleHref, usesText, type ExploreItem } from "../_lib/explore";
import { Menu } from "./menu";

const libraryIds: ReadonlySet<string> = new Set(styles.map((item) => item.id));
export const styleUsable = (styleId: string | null) => canUseStyle(styleId, libraryIds);
export const styleLabel = (styleId: string | null) => styles.find((item) => item.id === styleId)?.label ?? "Custom look";

type LikeButtonProps = { item: ExploreItem; onLike: (item: ExploreItem) => void; size?: "small" | "large" };

// A real toggle: pressed when the viewer likes it. A count of 0 shows the heart alone.
export function LikeButton({ item, onLike, size = "small" }: LikeButtonProps) {
  const count = likesText(item.likes);
  const label = `${item.liked ? "Unlike" : "Like"}${item.likes > 0 ? `, ${item.likes} ${item.likes === 1 ? "like" : "likes"}` : ""}`;
  const shape = size === "large"
    ? "h-10 gap-1.5 rounded-full border border-line bg-white px-4 text-[13px] font-medium hover:bg-surface"
    : "-mr-1.5 h-8 gap-1 rounded-full px-1.5 text-xs text-muted hover:bg-surface hover:text-ink";
  return (
    <button id={`explore-like-${item.id}`} type="button" aria-pressed={item.liked} aria-label={label} title={item.liked ? "Unlike" : "Like"}
      onClick={() => onLike(item)}
      className={`inline-flex shrink-0 items-center justify-center tabular-nums transition-transform active:scale-95 motion-reduce:transition-none ${shape} ${item.liked ? "text-rose-600 hover:text-rose-700" : ""}`}>
      <Heart aria-hidden="true" size={size === "large" ? 16 : 15} className={item.liked ? "fill-current" : ""} />
      {count && <span aria-hidden="true">{count}</span>}
    </button>
  );
}

// The style's poster stands in until the video has its own picture.
export function ExplorePoster({ item, className = "" }: { item: ExploreItem; className?: string }) {
  if (!item.posterUrl) {
    return <span className={`grid place-items-center bg-surface text-muted ${className}`}><Sparkles aria-hidden="true" size={22} /></span>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={item.posterUrl} alt="" width={360} height={640} draggable={false} loading="lazy" className={`object-cover ${className}`} />;
}

type ExploreCardProps = { item: ExploreItem; onLike: (item: ExploreItem) => void; onReport: (item: ExploreItem) => void };

export function ExploreCard({ item, onLike, onReport }: ExploreCardProps) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  // The video covers the poster once it has a frame to show; an expired or broken link leaves the poster.
  const [shown, setShown] = useState<"waiting" | "ready" | "failed">("waiting");
  const href = exploreVideoHref(item.id);
  const src = item.previewUrl ?? item.videoUrl;

  // The muted video plays while it is on screen on phones, and on hover with a mouse.
  useEffect(() => {
    const element = box.current;
    if (!src || !element || !window.matchMedia("(pointer: coarse)").matches
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => setPlaying(Boolean(entry?.isIntersecting)), { threshold: 0.6 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [src]);

  useEffect(() => {
    const video = player.current;
    if (!video) return;
    if (playing) video.play().catch(() => {});
    else video.pause();
  }, [playing]);

  return (
    <article id={`explore-card-${item.id}`} aria-label={item.title} className="group/card flex min-w-0 flex-col gap-2.5">
      <div ref={box} className="relative aspect-[9/16] overflow-hidden rounded-2xl bg-surface"
        onPointerEnter={(event) => { if (src && event.pointerType === "mouse" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(true); }}
        onPointerLeave={(event) => { if (event.pointerType === "mouse") setPlaying(false); }}>
        {/* The title below is the link people read; this one only widens the click target. */}
        <Link href={href} tabIndex={-1} aria-hidden="true" className="absolute inset-0 block">
          <ExplorePoster item={item} className="size-full transition-transform duration-300 group-hover/card:scale-[1.02] motion-reduce:transition-none" />
          {src && shown !== "failed" && (
            <video ref={player} aria-hidden="true" tabIndex={-1} src={src} muted loop playsInline preload="metadata"
              onLoadedData={() => setShown("ready")} onError={() => setShown("failed")}
              className={`absolute inset-0 size-full object-cover transition-opacity duration-200 motion-reduce:transition-none ${shown === "ready" ? "opacity-100" : "opacity-0"}`} />
          )}
        </Link>
        <span className="pointer-events-none absolute top-2 left-2 max-w-[calc(100%-3.5rem)] truncate rounded-full bg-white/90 px-2.5 py-1 text-[11px] leading-4 font-medium text-ink shadow-[0_1px_2px_#0000001a]">
          {styleLabel(item.styleId)}
        </span>
        <div className="absolute top-1.5 right-1.5">
          <Menu id={`explore-card-menu-${item.id}`} label="More options" align="end"
            triggerClass="grid size-8 place-items-center rounded-full bg-black/40 text-white opacity-0 transition-opacity hover:bg-black/60 focus-visible:opacity-100 group-hover/card:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
            trigger={<Ellipsis aria-hidden="true" size={16} />}
            items={[{ id: `explore-report-${item.id}`, label: "Report", icon: Flag, onSelect: () => onReport(item) }]}
          />
        </div>
        {styleUsable(item.styleId) && <Link id={`explore-use-${item.id}`} href={styleHref(item)}
          className="absolute inset-x-2 bottom-2 flex h-9 translate-y-1 items-center justify-center rounded-full bg-brand px-3 text-[13px] font-medium whitespace-nowrap text-brand-ink opacity-0 shadow-[0_2px_8px_#0000001f] transition-[opacity,translate] duration-150 hover:bg-brand-hover focus-visible:translate-y-0 focus-visible:opacity-100 group-hover/card:translate-y-0 group-hover/card:opacity-100 pointer-coarse:translate-y-0 pointer-coarse:opacity-100 motion-reduce:transition-none">
          Use this style
        </Link>}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5 px-0.5">
        <h3 className="line-clamp-2 text-sm leading-5 font-medium break-words"><Link href={href} className="hover:underline">{item.title}</Link></h3>
        <div className="flex min-w-0 items-center gap-1">
          <p className="flex min-w-0 flex-1 flex-col text-xs leading-[18px] text-muted md:flex-row md:gap-1">
            <span className="truncate">{item.creator}</span><span aria-hidden="true" className="max-md:hidden">·</span><span className="sr-only md:hidden">, </span><span className="shrink-0">{usesText(item.uses)}</span>
          </p>
          <LikeButton item={item} onLike={onLike} />
        </div>
      </div>
    </article>
  );
}

export function ExploreCardSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-2.5">
      <div className="aspect-[9/16] rounded-2xl bg-surface motion-safe:animate-pulse" />
      <div className="flex flex-col gap-1.5 px-0.5 py-0.5">
        <div className="h-3.5 w-4/5 rounded-full bg-surface motion-safe:animate-pulse" />
        <div className="h-3 w-1/2 rounded-full bg-surface motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
