"use client";

import { ArrowLeft, Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import type { ChatEditor } from "./use-chat-editor";

// What every step gets from the editor around it.
export type GuideTools = {
  editor: ChatEditor;
  // Puts the cursor in the chat box; with text, fills it with that first.
  ask: (text?: string) => void;
  // Opens Edit settings (the sidebar, or the sheet on a phone), the only place captions and music are switched on or off.
  onOpenSettings: () => void;
};

// The small pieces every step of the guide is made of, so the steps look and read the same.

// Sizes: 44px on a phone; 36px for the one primary action and 32px for the rest on a laptop. Radius 10 for every control.
export const primaryButton = "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-ink px-4 text-[13px] font-medium text-white outline-none enabled:hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-panel disabled:opacity-40 md:h-9";
export const quietButton = "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-line bg-panel px-3 text-[13px] font-medium outline-none enabled:hover:bg-stage focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-50 md:h-8";
export const choiceButton = "flex min-h-11 flex-1 items-center justify-center rounded-[10px] border px-3 py-2 text-center text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-50 md:min-h-9";

// A step: its heading (the first thing a screen reader hears), a back button, and the parent's name above it.
export function Step({ id, title, crumb, onBack, lead, children, label }: {
  id: string; title: string; crumb?: string; onBack?: () => void; lead?: ReactNode; children: ReactNode; label?: string;
}) {
  return (
    <section id={id} aria-label={label ?? title} className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        {onBack && (
          <button id="guide-back" type="button" onClick={onBack} aria-label={crumb ? `Back to ${crumb}` : "Back"} className="-ml-1.5 grid size-11 shrink-0 place-items-center rounded-[10px] text-muted outline-none hover:bg-stage hover:text-ink focus-visible:ring-2 focus-visible:ring-ink md:size-8">
            <ArrowLeft aria-hidden="true" size={16} />
          </button>
        )}
        <div className="min-w-0">
          {crumb && <p className="truncate text-[12px] leading-4 font-medium text-muted">{crumb}</p>}
          <Title>{title}</Title>
        </div>
      </div>
      {lead && <p className="text-[14px] leading-5 text-muted">{lead}</p>}
      {children}
    </section>
  );
}

// The heading of a step. It takes the focus when the step opens. `plain` is for a copy that is only shown, never a step of its own.
export function Title({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
  const style = "text-[17px] leading-6 font-semibold tracking-[-0.015em] outline-none";
  return plain ? <h2 className={style}>{children}</h2> : <h2 id="guide-title" tabIndex={-1} className={style}>{children}</h2>;
}

// The one button that puts the step's change into "Your changes".
export function AddButton({ children, icon, disabled, onClick, type = "button" }: { children: ReactNode; icon?: ReactNode; disabled?: boolean; onClick?: () => void; type?: "button" | "submit" }) {
  return <button id="guide-add" type={type} disabled={disabled} onClick={onClick} className={primaryButton}>{icon}{children}</button>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-[13px] leading-5 text-muted">{children}</p>;
}

// A refused edit, in the plain sentence the tray gave.
export function Problem({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-[13px] leading-5 text-red-700">{children}</p> : null;
}

// One row of a menu: a title with a line under it. Used for the options inside a card.
export function Option({ id, title, line, onClick, disabled }: { id?: string; title: string; line?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button id={id} type="button" disabled={disabled} onClick={onClick} className="group flex min-h-14 w-full items-center justify-between gap-3 rounded-[10px] border border-line bg-panel px-3.5 py-2.5 text-left outline-none hover:bg-stage focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-50 md:min-h-12">
      <span className="min-w-0">
        <span className="block text-[14px] leading-5 font-medium">{title}</span>
        {line && <span className="block text-[13px] leading-5 text-muted">{line}</span>}
      </span>
      <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-muted group-hover:text-ink" />
    </button>
  );
}

// The primary control at the bottom of a step; on a phone it stays in reach above the keyboard.
// `inline` keeps it in the flow on a phone, for a step whose fields must stay in sight above it.
export function Controls({ children, inline = false }: { children: ReactNode; inline?: boolean }) {
  return <div className={`${inline ? "md:sticky" : "sticky"} bottom-0 z-10 -mx-1 flex flex-col gap-2 bg-canvas px-1 pt-2 pb-1 max-md:border-t max-md:border-line md:bg-panel`}>{children}</div>;
}

// A tag on a graphic or a change: Animated, Changed, New.
export function Tag({ tone, children }: { tone: "grey" | "orange" | "lime"; children: ReactNode }) {
  const color = tone === "orange" ? "bg-amber-100 text-amber-800" : tone === "lime" ? "bg-lime-100 text-lime-800" : "bg-stage text-muted";
  return <span className={`inline-flex h-5 shrink-0 items-center rounded-[5px] px-1.5 text-[11px] font-medium ${color}`}>{children}</span>;
}

// A round number, matching the pin on the timeline.
export function Badge({ n, tone = "orange" }: { n: number; tone?: "orange" | "lime" }) {
  return <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums ${tone === "orange" ? "bg-note text-stone-950" : "bg-lime-700 text-white"}`}>{n}</span>;
}

export function Done({ children }: { children: ReactNode }) {
  return <p role="status" className="inline-flex items-center gap-1.5 text-[13px] leading-5 text-brand-ink"><Check aria-hidden="true" size={14} />{children}</p>;
}

// The small picture of one graphic, cut from the one-picture-per-graphic image; a plain block when there is none.
export function GraphicThumb({ editor, index, height }: { editor: ChatEditor; index: number; height: number }) {
  const frames = editor.frames && editor.timeline?.frames ? editor.timeline.frames : null;
  const strip = editor.strip && editor.timeline?.strip ? editor.timeline.strip : null;
  const scene = editor.timeline?.scenes[index];
  if (frames && editor.frames) {
    const count = frames.at.length;
    return (
      <span aria-hidden="true" className="shrink-0 rounded-[6px] bg-stone-200 bg-no-repeat" style={{ width: Math.round(height * (frames.w / frames.h)), height, backgroundImage: `url(${editor.frames})`, backgroundSize: `${count * 100}% 100%`, backgroundPosition: `${count > 1 ? (index / (count - 1)) * 100 : 0}% 0` }} />
    );
  }
  if (strip && editor.strip && scene) {
    const tile = Math.min(strip.tiles - 1, Math.floor(scene.t0 / strip.every));
    const width = Math.round(height * (strip.w / strip.h));
    return (
      <span aria-hidden="true" className="shrink-0 rounded-[6px] bg-stone-200 bg-no-repeat" style={{ width, height, backgroundImage: `url(${editor.strip})`, backgroundSize: `${width * strip.tiles}px ${height}px`, backgroundPosition: `${-tile * width}px 0` }} />
    );
  }
  return <span aria-hidden="true" className="shrink-0 rounded-[6px] bg-stone-200" style={{ width: Math.round(height * 0.5625), height }} />;
}
