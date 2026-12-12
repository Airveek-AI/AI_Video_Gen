import { ArrowLeft, ArrowRight } from "lucide-react";
import { Children, useEffect, useRef, useState, type ReactNode } from "react";

type CarouselProps = { id: string; kind: "templates" | "styles"; children: ReactNode };
const arrowClass = "absolute top-1/2 z-10 hidden size-7 md:grid -translate-y-1/2 place-items-center rounded-full bg-white shadow-[0_4px_15px_#00000013] transition-opacity hover:bg-surface focus-visible:opacity-100 motion-reduce:transition-none";

export function Carousel({ id, kind, children }: CarouselProps) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: true });

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const readEdges = () => {
      const left = element.scrollLeft > 3;
      const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 3;
      setEdges((current) => current.left === left && current.right === right ? current : { left, right });
    };
    const resize = new ResizeObserver(readEdges);
    resize.observe(element);
    element.addEventListener("scroll", readEdges, { passive: true });
    readEdges();
    return () => { resize.disconnect(); element.removeEventListener("scroll", readEdges); };
  }, []);

  function move(direction: number) {
    const element = track.current;
    if (!element) return;
    const item = element.firstElementChild?.getBoundingClientRect().width;
    if (!item) return;
    const count = Math.max(1, Math.floor(element.clientWidth / item));
    element.scrollBy({
      left: direction * count * item,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  const trackSpacing = kind === "styles" ? "gap-3" : "gap-2";
  const mobileItemWidth = kind === "styles" ? "basis-36" : "basis-40";

  return (
    <div className="@container/rail relative">
      <div id={`${id}-track`} ref={track} role="group" aria-label={kind === "styles" ? "Video styles" : "Start from a template"} className={`flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain pt-1 pr-4 pb-2 pl-[18px] scroll-pl-[18px] [scrollbar-width:none] md:-mx-1.5 md:gap-0 md:px-0 md:scroll-px-0 [&::-webkit-scrollbar]:hidden ${trackSpacing}`}>
        {Children.map(children, (child) => (
          <div className={`min-w-0 shrink-0 snap-start md:basis-1/3 md:px-1.5 md:@min-[42rem]/rail:basis-1/4 md:@min-[54rem]/rail:basis-1/5 ${mobileItemWidth}`}>{child}</div>
        ))}
      </div>
      {edges.left && <button id={`${id}-previous`} aria-controls={`${id}-track`} type="button" className={`${arrowClass} -left-2 md:-left-3.5`} onClick={() => move(-1)} aria-label={`Previous ${kind}`}><ArrowLeft size={16} /></button>}
      {edges.right && <button id={`${id}-next`} aria-controls={`${id}-track`} type="button" className={`${arrowClass} -right-2 md:-right-3.5`} onClick={() => move(1)} aria-label={`More ${kind}`}><ArrowRight size={16} /></button>}
    </div>
  );
}
