import { Volume2, VolumeX } from "lucide-react";
import { useRef, useState } from "react";
import type { VideoStyle } from "../_lib/editor-data";
import { StyleMedia } from "./style-media";

type StyleCardProps = { id: string; item: VideoStyle; selected: boolean; onChoose: () => void };

export function StyleCard({ id, item, selected, onChoose }: StyleCardProps) {
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const video = useRef<HTMLVideoElement>(null);

  function playPreview(event: React.PointerEvent) {
    if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setPlaying(true);
  }

  function stopPreview() {
    setPlaying(false);
    setMuted(true);
  }

  function toggleSound() {
    if (video.current) video.current.muted = !muted;
    setMuted((value) => !value);
  }

  return (
    <div className="group/style relative" onPointerEnter={playPreview} onPointerLeave={stopPreview}>
      <button
        id={id}
        type="button"
        aria-label={item.label}
        aria-pressed={selected}
        onClick={onChoose}
        className="relative block h-[230px] md:h-70 w-full rounded-2xl bg-surface ring-brand ring-offset-2 ring-offset-canvas transition-transform enabled:active:scale-[0.97] aria-pressed:ring-2 motion-reduce:transition-none"
      >
        <span className="absolute inset-0 overflow-hidden rounded-2xl">
          <StyleMedia label={item.label} poster={item.poster} clip={item.clip} playing={playing} muted={muted} video={video} />
        </span>
        {!selected && <span className="pointer-events-none absolute inset-x-2 bottom-2 flex h-8 translate-y-1 items-center justify-center whitespace-nowrap rounded-full bg-brand px-3 py-2 text-[13px] leading-4 font-medium text-brand-ink opacity-0 transition-[opacity,translate] duration-150 group-hover/style:translate-y-0 group-hover/style:opacity-100 group-active/style:bg-brand-hover group-has-[:focus-visible]/style:translate-y-0 group-has-[:focus-visible]/style:opacity-100 md:pointer-coarse:translate-y-0 md:pointer-coarse:opacity-100 motion-reduce:transition-none">
          Use Style
        </span>}
      </button>
      {playing && item.clip && <button id={`${id}-sound`} type="button" onClick={toggleSound} className="absolute top-3 right-3 grid size-8 place-items-center rounded-full bg-black/55 text-white hover:bg-black/80" aria-label={muted ? "Unmute preview" : "Mute preview"}>{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}</button>}
    </div>
  );
}
