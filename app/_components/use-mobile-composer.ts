import { useEffect, type RefObject } from "react";

type ElementRef = RefObject<HTMLDivElement | null>;

// Keep enough room to scroll past the dock, including when the prompt grows.
export function useMobileComposer(shellRef: ElementRef, dockRef: ElementRef) {
  useEffect(() => {
    const shell = shellRef.current;
    const dock = dockRef.current;
    if (!shell || !dock) return;

    const phone = window.matchMedia("(width < 48rem)");
    const viewport = window.visualViewport;
    const sync = () => {
      const obscured = viewport && viewport.scale === 1
        ? Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop)
        : 0;
      shell.style.setProperty("--composer-height", `${dock.offsetHeight}px`);
      shell.style.setProperty("--keyboard-inset", `${phone.matches && obscured > 100 ? Math.round(obscured) : 0}px`);
    };

    const observer = new ResizeObserver(sync);
    observer.observe(dock);
    phone.addEventListener("change", sync);
    viewport?.addEventListener("resize", sync);
    viewport?.addEventListener("scroll", sync);
    sync();

    return () => {
      observer.disconnect();
      phone.removeEventListener("change", sync);
      viewport?.removeEventListener("resize", sync);
      viewport?.removeEventListener("scroll", sync);
    };
  }, [shellRef, dockRef]);
}
