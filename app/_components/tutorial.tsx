import { Play, X } from "lucide-react";

export function Tutorial({ onOpen, onDismiss }: { onOpen: () => void; onDismiss: () => void }) {
  return (
    <aside id="editor-tutorial-card" aria-label="Video editing tutorial" className="absolute right-6 bottom-6 z-20 hidden w-[238px] overflow-hidden rounded-2xl bg-white shadow-[0_10px_26px_#10101020] md:block">
      <button id="editor-open-tutorial" type="button" className="group/tutorial block w-full text-left focus-visible:-outline-offset-2" onClick={onOpen} aria-label="Watch the editing tutorial, 2 min tutorial">
        <span className="grid h-[146px] w-full place-items-center bg-[#343632] bg-[linear-gradient(#0003,#0003),url('/tutorial.webp')] bg-cover bg-center">
          <span className="grid size-10 translate-y-6 place-items-center rounded-full bg-black/60 pl-0.5 text-white group-hover/tutorial:bg-black/90"><Play className="size-[18px] fill-current" /></span>
        </span>
        <span className="block py-2.5 pr-8 pl-3 text-xs leading-[17px] text-muted">
          <strong className="block text-[13px] font-medium text-ink">Watch the editing tutorial</strong>
          <span className="block">2 min tutorial</span>
        </span>
      </button>
      <button id="editor-dismiss-tutorial" type="button" className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/65 text-white hover:bg-black" onClick={onDismiss} aria-label="Dismiss the tutorial"><X size={14} /></button>
    </aside>
  );
}
