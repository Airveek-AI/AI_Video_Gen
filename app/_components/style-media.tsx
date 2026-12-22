import { useState, type RefObject } from "react";

type StyleMediaProps = { label: string; poster: string; clip: string; playing: boolean; muted?: boolean; video?: RefObject<HTMLVideoElement | null> };

// The picture of a style card, and its loop while it is previewed. A style may show the creator's own reference video, in any shape:
// an upright one fills the card, a square or wide one is shown whole, over a soft copy of its picture.
export function StyleMedia({ label, poster, clip, playing, muted = true, video }: StyleMediaProps) {
  const [shape, setShape] = useState<{ of: string; whole: boolean }>();
  const measure = (of: string, width: number, height: number) => { if (width > 0 && height > 0) setShape({ of, whole: width / height > 0.8 }); };
  // The loop has the shape of its picture; it is measured itself only when there is no picture.
  const source = poster || clip;
  const whole = shape?.of === source && shape.whole;
  const fit = `absolute inset-0 size-full ${whole ? "object-contain" : "object-cover"}`;
  return (
    <>
      {poster ? (
        <>
          {/* Posters are already small, or signed links of the creator's own; no image server is needed. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {whole && <img src={poster} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 size-full scale-125 object-cover opacity-60 blur-xl" />}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={poster} alt="" width={180} height={320} loading="lazy" draggable={false} onLoad={(event) => measure(source, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} className={fit} />
        </>
      ) : <span className="absolute inset-0 grid place-items-center bg-linear-to-br from-surface to-line p-3 text-center text-sm font-medium text-muted">{label}</span>}
      {playing && clip && (
        <video aria-hidden="true" ref={video} src={clip} poster={poster || undefined} muted={muted} autoPlay loop playsInline
          onLoadedMetadata={(event) => { if (!poster) measure(source, event.currentTarget.videoWidth, event.currentTarget.videoHeight); }}
          className={`${fit} ${whole && !poster ? "bg-stone-900" : ""}`} />
      )}
    </>
  );
}
