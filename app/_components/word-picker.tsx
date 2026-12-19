"use client";

import { ZoomIn } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { parseRange, wordAt, wordsIn, type Word } from "../_lib/timeline";
import { extendRange, isHighlighted, MAX_SHORT, pendingOf, phrasesOf, stepWord } from "../_lib/transcript";
import type { ChatEditor } from "./use-chat-editor";

const last = (word: Word) => word.to ?? word.i;

// fix: one tap picks a word, shift or drag picks up to 3 in a row. range: tap the first word, then the last. word: one tap, one word.
export type PickerMode = "fix" | "range" | "word";
// What else the words show: a small magnifier where a zoom is (or will be), or a strike where a cut is.
export type PickerMarks = "zoom" | "cut" | null;

type Props = { editor: ChatEditor; mode: PickerMode; hint: string; marks?: PickerMarks };

// The words you say, in phrases, to pick from. The word that is playing is underlined; picking one moves the video to it.
export function WordPicker({ editor, mode, hint, marks = null }: Props) {
  const { timeline, selection, tray, readOnly } = editor;
  // Range mode: the first word of the range, once it is tapped.
  const [anchor, setAnchor] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<{ anchor: number } | null>(null);
  const skipClick = useRef(false);

  const phrases = useMemo(() => (timeline ? phrasesOf(timeline) : []), [timeline]);
  const pending = useMemo(() => (timeline ? pendingOf(timeline, tray) : null), [timeline, tray]);
  const cutWords = useMemo(() => {
    const out = new Set<number>();
    if (!timeline) return out;
    for (const item of tray) {
      if (item.op.op !== "cut") continue;
      const range = parseRange(item.op.words);
      if (range) for (const word of wordsIn(timeline, range.a, range.b)) out.add(word.i);
    }
    return out;
  }, [timeline, tray]);
  const zoomWords = useMemo(() => {
    const out = new Set<number>(timeline?.zooms.map((zoom) => zoom.word) ?? []);
    for (const item of tray) if (item.op.op === "zoom") { if (item.op.type) out.add(item.op.word); else out.delete(item.op.word); }
    return out;
  }, [timeline, tray]);

  // Only the index of the playing word is read from the clock, so playback re-renders this list once per word.
  const playingIndex = useSyncExternalStore(
    editor.clock.subscribe,
    useCallback(() => (timeline ? wordAt(timeline, editor.clock.get())?.i ?? -1 : -1), [timeline, editor.clock]),
    () => -1,
  );

  // Follow the playing word inside the guide (it scrolls, the control under the words stays), without moving the page.
  useEffect(() => {
    const box = list.current?.closest<HTMLElement>("[data-guide-scroll]");
    if (!box || !editor.playing || playingIndex < 0) return;
    const element = box.querySelector<HTMLElement>(`#word-${playingIndex}`);
    if (!element) return;
    const outer = box.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    const bar = box.querySelector<HTMLElement>("[data-guide-controls]")?.offsetHeight ?? 0;
    if (inner.top < outer.top || inner.bottom > outer.bottom - bar) box.scrollTop += inner.top - outer.top - (outer.height - bar) / 3;
  }, [playingIndex, editor.playing]);

  useEffect(() => {
    const end = () => { drag.current = null; };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);

  if (!timeline || !pending) return null;
  if (timeline.words.length === 0) {
    return <p id="transcript-empty" className="rounded-[12px] bg-stage p-4 text-[14px] leading-5">We didn’t hear any words in this video.</p>;
  }

  const inSelection = (word: Word) => selection !== null && word.i <= selection.b && last(word) >= selection.a;
  // Exactly one word is tabbable: the selected one, else the playing one, else the first.
  const stop = selection ? timeline.words.find(inSelection) : timeline.words.find((word) => word.i === playingIndex);
  const tabbable = (stop ?? timeline.words[0]!).i;
  const limit = (a: number, b: number) => (mode === "fix" ? clipShort(timeline!, a, b) : { a, b });

  const pick = (a: number, b: number) => {
    if (readOnly) return;
    const range = limit(a, b);
    editor.selectWords(range.a, range.b);
  };

  function onWordClick(word: Word, shift: boolean) {
    if (skipClick.current) { skipClick.current = false; return; }
    if (readOnly) return editor.seek(word.t0);
    if (mode === "range") {
      if (anchor === null || !selection) {
        setAnchor(word.i);
        return pick(word.i, last(word));
      }
      const range = extendRange(timeline!, anchor, word.i);
      setAnchor(null);
      return pick(range.a, range.b);
    }
    if (mode === "fix" && shift && selection) {
      const range = extendRange(timeline!, word.i < selection.a ? selection.b : selection.a, word.i);
      return pick(range.a, range.b);
    }
    pick(word.i, last(word));
  }

  function onWordDown(event: PointerEvent<HTMLButtonElement>, word: Word) {
    skipClick.current = false;
    if (readOnly || mode === "word") return;
    if (event.pointerType === "mouse" && event.button === 0 && !event.shiftKey) drag.current = { anchor: word.i };
  }

  function onWordEnter(event: PointerEvent<HTMLButtonElement>, word: Word) {
    const current = drag.current;
    if (!current || event.buttons !== 1 || word.i === current.anchor) return;
    skipClick.current = true;
    setAnchor(null);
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
    <div id="word-picker" onKeyDown={onKeyDown} className="flex min-w-0 flex-col gap-2">
      <p id="word-hint" className="text-[13px] leading-5 text-muted">{hint}</p>
      <div ref={list} className="flex min-w-0 flex-col gap-1 rounded-[12px] border border-line bg-panel p-2">
        {phrases.map((phrase) => (
          <p key={phrase[0]!.i} className="flex flex-wrap items-center gap-x-0.5">
            {phrase.map((word) => {
              const fix = pending.fix.get(word.i);
              const playing = word.i === playingIndex;
              const selected = inSelection(word);
              const struck = cutWords.has(word.i) || (mode === "range" && selected);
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
                  onPointerDown={(event) => onWordDown(event, word)}
                  onPointerEnter={(event) => onWordEnter(event, word)}
                  className={[
                    "relative inline-flex select-none items-center justify-center rounded-md px-1 text-[15px] leading-8 [-webkit-touch-callout:none] hover:bg-stage max-md:min-h-11 max-md:min-w-11 max-md:px-1.5",
                    selected ? "bg-brand/50 hover:bg-brand/60" : "",
                    isHighlighted(word, pending) ? "font-semibold" : "",
                    playing ? "underline decoration-brand-ink decoration-2 underline-offset-4" : "",
                    fix?.first && !playing ? "underline decoration-dotted decoration-ink underline-offset-4" : "",
                    (fix && !fix.first) || struck ? "text-muted line-through" : "",
                  ].join(" ")}
                >
                  {fix?.first ? fix.text : word.text}
                  {marks === "zoom" && zoomWords.has(word.i) && <ZoomIn aria-label="Has a zoom" size={11} className="ml-0.5 shrink-0 text-brand-ink" />}
                </button>
              );
            })}
          </p>
        ))}
      </div>
    </div>
  );
}

// At most 3 kept words in a row: a longer pick keeps the first 3.
function clipShort(timeline: { words: Word[] }, a: number, b: number): { a: number; b: number } {
  const found = wordsIn(timeline, a, b);
  if (found.length <= MAX_SHORT) return { a, b };
  const kept = found.slice(0, MAX_SHORT);
  return { a: kept[0]!.i, b: last(kept[kept.length - 1]!) };
}
