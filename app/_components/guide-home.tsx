"use client";

import { ChevronRight, Music2, Scissors, Sparkles, Subtitles, Type, ZoomIn } from "lucide-react";
import type { ReactNode } from "react";
import { cardsFor, type CardId, type GuidePath } from "../_lib/edit-guide";
import { Title } from "./guide-parts";
import { usePhone } from "./timeline-strip";
import type { ChatEditor } from "./use-chat-editor";

const icons: Record<CardId, ReactNode> = {
  captions: <Subtitles aria-hidden="true" size={16} />,
  text: <Type aria-hidden="true" size={16} />,
  cut: <Scissors aria-hidden="true" size={16} />,
  music: <Music2 aria-hidden="true" size={16} />,
  zoom: <ZoomIn aria-hidden="true" size={16} />,
  ask: <Sparkles aria-hidden="true" size={16} />,
};
const paths: Record<CardId, GuidePath> = { captions: "captions", text: "text", cut: "cut", music: "music", zoom: "zoom", ask: "ask" };

// The first question: six plain cards, each one opening only its own next step. Pointing at one lights its lane on the timeline.
// `waitingFor` (e.g. "v2") dims the cards while that version is being made.
export function GuideHome({ editor, waitingFor }: { editor: ChatEditor; waitingFor?: string }) {
  const dimmed = waitingFor !== undefined;
  const phone = usePhone();
  const { timeline } = editor;
  if (!timeline) return null;
  const cards = cardsFor(timeline);
  return (
    <section id="edit-guide-home" aria-label="What do you want to change?" className={`flex min-w-0 flex-col gap-3 ${dimmed ? "opacity-45" : ""}`}>
      <div>
        <Title plain={dimmed}>What do you want to change?</Title>
        {dimmed ? (
          <p className="mt-1 text-[13px] leading-5 text-muted">You can make more changes when {waitingFor} is ready.</p>
        ) : (
          <p className="mt-1 text-[13px] leading-5 text-muted max-md:hidden">Pick one. We’ll show you only what you need.</p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {cards.map((card) => (
          <button
            key={card.id}
            id={`guide-card-${card.id}`}
            type="button"
            disabled={dimmed}
            onClick={() => { editor.setGlow([]); editor.go(paths[card.id]); }}
            onPointerEnter={() => editor.setGlow(card.lanes)}
            onPointerLeave={() => editor.setGlow([])}
            onFocus={() => editor.setGlow(card.lanes)}
            onBlur={() => editor.setGlow([])}
            className="group flex min-h-14 min-w-0 items-center gap-3 rounded-[8px] border border-line bg-panel px-3 py-2.5 text-left outline-none enabled:hover:border-stone-300 enabled:hover:bg-stage/50 focus-visible:ring-2 focus-visible:ring-ink"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-stage text-ink">{icons[card.id]}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] leading-5 font-medium">{card.title}</span>
              <span className="block truncate text-[12px] leading-4 text-muted">{card.line}</span>
            </span>
            <ChevronRight aria-hidden="true" size={15} className="shrink-0 text-muted group-hover:text-ink" />
          </button>
        ))}
      </div>
      {!dimmed && (
        <p className="flex items-center gap-1 text-[12px] leading-4 text-muted">
          <ChevronRight aria-hidden="true" size={13} className="shrink-0" />
          {phone ? "Or tap a block on the timeline above." : "Or click any block on the timeline below."}
        </p>
      )}
    </section>
  );
}
