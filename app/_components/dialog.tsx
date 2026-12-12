import { X } from "lucide-react";
import { useEffect, useRef, type AnimationEventHandler, type ReactNode } from "react";

type ModalSurfaceProps = {
  id: string;
  labelledBy: string;
  className: string;
  children: ReactNode;
  onClose: () => void;
  onMotionEnd?: AnimationEventHandler<HTMLDialogElement>;
};

export function ModalSurface({ id, labelledBy, className, children, onClose, onMotionEnd }: ModalSurfaceProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const trigger = document.activeElement;
    if (!element.open) element.showModal();

    return () => {
      element.close();
      // An unmounted dialog may lose the browser’s native focus restoration.
      if (trigger instanceof HTMLElement && trigger.isConnected) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      id={id}
      onAnimationEnd={onMotionEnd}
      aria-labelledby={labelledBy}
      className={`m-auto max-w-none overflow-y-auto overscroll-contain rounded-2xl bg-white text-ink backdrop:bg-black/30 ${className}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

type DialogProps = Omit<ModalSurfaceProps, "labelledBy" | "className"> & {
  title: string;
  wide?: boolean;
};

export function Dialog({ id, title, children, onClose, wide }: DialogProps) {
  const titleId = `${id}-title`;
  return (
    <ModalSurface id={id} labelledBy={titleId} onClose={onClose} className={`max-h-[90dvh] p-6 shadow-[0_16px_70px_#0002] ${wide ? "w-[min(calc(100%-2rem),1000px)]" : "w-[min(calc(100%-2rem),440px)]"}`}>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 id={titleId} className="text-sm font-medium">{title}</h2>
        <button id={`${id}-close`} type="button" className="-m-1 grid size-7 place-items-center rounded-full hover:bg-surface" aria-label="Close dialog" onClick={onClose}><X size={16} /></button>
      </div>
      {children}
    </ModalSurface>
  );
}
