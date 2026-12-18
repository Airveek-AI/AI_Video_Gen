"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { wordAt, type Word } from "../_lib/timeline";
import { extendRange, isHighlighted, pendingOf, phraseRange, phrasesOf, stepWord } from "../_lib/transcript";
import { usePhone } from "./timeline-strip";
import type { ChatEditor } from "./use-chat-editor";
import { WordActions } from "./word-actions";

const HOLD_MS = 450;
const MOVE_PX = 8;
const last = (word: Word) => word.to ?? word.i;

// The transcript: the kept words in phrases, the playing word underlined, a tap or drag to select, and the word actions.
export function TranscriptPanel({ editor }: { editor: ChatEditor }) {
  const { timeline, selection, tray, readOnly, status } = editor;
  const phone = usePhone();
  // "Select more" is on for one selection only: when the selection changes it is off again.
  const [extendFrom, setExtendFrom] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<{ anchor: number } | null>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const skipClick = useRef(false);

  const phrases = useMemo(() => (timeline ? phrasesOf(timeline) : []), [timeline]);
  const pending = useMemo(() => (timeline ? pendingOf(timeline, tray) : null), [timeline, tray]);

  // Only the index of the playing word is read from the clock, so playback re-renders this panel once per word.
  const playingIndex = useSyncExternalStore(
    editor.clock.subscribe,
    useCallback(() => (timeline ? wordAt(timeline, editor.clock.get())?.i ?? -1 : -1), [timeline, editor.clock]),
    () => -1,
  );

  // Follow the playing word inside its panel (the panel scrolls, the bar under the words stays), without moving the page.
  useEffect(() => {
    const box = list.current?.closest<HTMLElement>("[role='tabpanel']");
    if (!box || !editor.playing || playingIndex < 0) return;
    const element = box.querySelector<HTMLElement>(`#word-${playingIndex}`);
    if (!element) return;
    const outer = box.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    const bar = document.getElementById("word-actions")?.offsetHeight ?? 0;
    if (inner.top < outer.top || inner.bottom > outer.bottom - bar) box.scrollTop += inner.top - outer.top - (outer.height - bar) / 3;
  }, [playingIndex, editor.playing]);

  useEffect(() => {
    const end = () => {
      drag.current = null;
      if (hold.current) window.clearTimeout(hold.current.timer);
      hold.current = null;
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);

  if (!timeline || !pending) return null;
  if (timeline.words.length === 0) {
    return <p id="transcript-empty" className="rounded-2xl bg-surface p-4 text-[15px] leading-6">There are no words to show for this version.</p>;
  }

  const canEdit = status === "ready";
  const selectedKey = selection ? `${selection.a}-${selection.b}` : "";
  const extending = selection !== null && extendFrom === selectedKey;
  const inSelection = (word: Word) => selection !== null && word.i <= selection.b && last(word) >= selection.a;
  // Exactly one word is tabbable: the selected one, else the playing one, else the first.
  const stop = selection ? timeline.words.find(inSelection) : timeline.words.find((word) => word.i === playingIndex);
  const tabbable = (stop ?? timeline.words[0]!).i;

  const pick = (a: number, b: number) => {
    if (!readOnly) editor.selectWords(a, b);
  };
  const pickPhrase = (word: Word) => {
    const range = phraseRange(timeline, word.i);
    if (range) pick(range.a, range.b);
  };

  function onWordClick(word: Word, shift: boolean) {
    if (skipClick.current) { skipClick.current = false; return; }
    if (readOnly) return editor.seek(word.t0);
    if (selection && (shift || extending)) {
      const range = extendRange(timeline!, word.i < selection.a ? selection.b : selection.a, word.i);
      return pick(range.a, range.b);
    }
    pick(word.i, last(word));
  }

  function onWordDown(event: PointerEvent<HTMLButtonElement>, word: Word) {
    skipClick.current = false;
    if (readOnly) return;
    if (event.pointerType === "mouse") {
      if (event.button === 0 && !event.shiftKey) drag.current = { anchor: word.i };
      return;
    }
    // A long press on a phone picks the whole phrase.
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = {
      x: event.clientX, y: event.clientY,
      timer: window.setTimeout(() => {
        hold.current = null;
        skipClick.current = true;
        pickPhrase(word);
      }, HOLD_MS),
    };
  }

  function onWordMove(event: PointerEvent<HTMLButtonElement>) {
    const press = hold.current;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_PX) {
      window.clearTimeout(press.timer);
      hold.current = null;
    }
  }

  function onWordEnter(event: PointerEvent<HTMLButtonElement>, word: Word) {
    const current = drag.current;
    if (!current || event.buttons !== 1 || word.i === current.anchor) return;
    skipClick.current = true;
    const range = extendRange(timeline!, current.anchor, word.i);
    pick(range.a, range.b);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest("input,textarea,select")) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const forward = event.key === "ArrowRight";
    const from = selection ? (forward ? selection.b : selection.a) : playingIndex >= 0 ? playingIndex : null;
    const word = stepWord(timeline!, from, forward ? 1 : -1);
    if (!word) return;
    if (readOnly) editor.seek(word.t0);
    else pick(word.i, last(word));
    list.current?.querySelector<HTMLElement>(`#word-${word.i}`)?.focus();
  }

  return (
    <div id="transcript-panel" onKeyDown={onKeyDown} className="flex min-h-full min-w-0 flex-col gap-2">
      <div ref={list} className="flex min-w-0 flex-1 flex-col gap-1 pr-1">
        {phrases.map((phrase) => (
          <p key={phrase[0]!.i} className="flex flex-wrap items-center gap-x-0.5">
            {phrase.map((word) => {
              const fix = pending.fix.get(word.i);
              const playing = word.i === playingIndex;
              const selected = inSelection(word);
              return (
                <button
                  key={word.i}
                  id={`word-${word.i}`}
                  type="button"
                  tabIndex={word.i === tabbable ? 0 : -1}
                  aria-pressed={selected}
                  aria-current={playing ? "true" : undefined}
                  title={fix?.first ? `Was “${word.text}”` : undefined}
                  onClick={(event) => onWordClick(word, event.shiftKey)}
                  onDoubleClick={() => pickPhrase(word)}
                  onPointerDown={(event) => onWordDown(event, word)}
                  onPointerMove={onWordMove}
                  onPointerEnter={(event) => onWordEnter(event, word)}
                  onContextMenu={(event) => { if (hold.current || skipClick.current) event.preventDefault(); }}
                  className={[
                    "inline-flex select-none items-center justify-center rounded-md px-1 text-[15px] leading-8 [-webkit-touch-callout:none] hover:bg-surface max-md:min-h-11 max-md:min-w-11 max-md:px-1.5",
                    selected ? "bg-brand/50 hover:bg-brand/60" : "",
                    isHighlighted(word, pending) ? "font-semibold" : "",
                    playing ? "underline decoration-brand-ink decoration-2 underline-offset-4" : "",
                    fix?.first && !playing ? "underline decoration-dotted decoration-ink underline-offset-4" : "",
                    fix && !fix.first ? "text-muted line-through" : "",
                  ].join(" ")}
                >
                  {fix?.first ? fix.text : word.text}
                </button>
              );
            })}
          </p>
        ))}
      </div>
      {canEdit && <WordActions editor={editor} extending={extending} onExtend={() => setExtendFrom(extending ? null : selectedKey)} phone={phone} />}
    </div>
  );
}
