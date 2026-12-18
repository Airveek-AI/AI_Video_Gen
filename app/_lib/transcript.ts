// Pure helpers for the transcript panel: phrases, the words as they will look once the tray is applied, and word steps.
import type { DirectOp, TrayItem } from "./edit-tray.ts";
import { parseRange, wordsIn, type Timeline, type Word } from "./timeline.ts";

export const MAX_SHORT = 3;
const FALLBACK_PHRASE = 12;

const last = (word: Word) => word.to ?? word.i;

// The kept words in phrases. Uses `timeline.phrases` (transcript ranges); words outside every phrase, or all words when
// the list is empty, are grouped by pause-free chunks of 12 so nothing is ever hidden.
export function phrasesOf(timeline: Pick<Timeline, "words" | "phrases">): Word[][] {
  const groups: Word[][] = [];
  const phrases = [...timeline.phrases].sort((x, y) => x[0] - y[0]);
  let used = 0;
  for (const [first, end] of phrases) {
    const group = timeline.words.filter((word) => word.i >= first && word.i <= end);
    if (group.length > 0) { groups.push(group); used += group.length; }
  }
  if (used === timeline.words.length) return groups;
  const seen = new Set(groups.flat().map((word) => word.i));
  const loose = timeline.words.filter((word) => !seen.has(word.i));
  for (let at = 0; at < loose.length; at += FALLBACK_PHRASE) groups.push(loose.slice(at, at + FALLBACK_PHRASE));
  return groups.sort((x, y) => x[0]!.i - y[0]!.i);
}

// The transcript range of the phrase that holds word `i`, or null.
export function phraseRange(timeline: Pick<Timeline, "words" | "phrases">, i: number): { a: number; b: number } | null {
  const group = phrasesOf(timeline).find((words) => words.some((word) => word.i <= i && last(word) >= i));
  return group ? { a: group[0]!.i, b: last(group[group.length - 1]!) } : null;
}

// "5" or "5-9".
export const rangeText = (a: number, b: number) => (a === b ? String(a) : `${Math.min(a, b)}-${Math.max(a, b)}`);

// The words shown for a selection, joined by spaces.
export const textOfRange = (timeline: Pick<Timeline, "words">, a: number, b: number) =>
  wordsIn(timeline, a, b).map((word) => word.text).join(" ");

// Fix and highlight take 1-3 words. Null when the range is fine, else the short reason shown under the buttons.
export function shortRangeProblem(a: number, b: number): string | null {
  return Math.abs(b - a) + 1 > MAX_SHORT ? "Pick 1 to 3 words" : null;
}

// What the creator will see once the tray is applied: highlight on/off per word, and the fixed text per word.
export type Pending = { highlight: Map<number, boolean>; fix: Map<number, { text: string; first: boolean }> };

export function pendingOf(timeline: Pick<Timeline, "words">, tray: readonly Pick<TrayItem, "op">[]): Pending {
  const highlight = new Map<number, boolean>();
  const fix = new Map<number, { text: string; first: boolean }>();
  for (const { op } of tray) {
    if (op.op !== "highlight" && op.op !== "fix") continue;
    const range = parseRange(op.words);
    if (!range) continue;
    const covered = wordsIn(timeline, range.a, range.b);
    covered.forEach((word, at) => {
      if (op.op === "highlight") highlight.set(word.i, op.on);
      else fix.set(word.i, { text: at === 0 ? op.text : "", first: at === 0 });
    });
  }
  return { highlight, fix };
}

export const isHighlighted = (word: Word, pending: Pending) => pending.highlight.get(word.i) ?? word.hl === true;

// The op the Highlight button adds: it turns the highlight off only when every selected word is already highlighted.
export function highlightOp(timeline: Pick<Timeline, "words">, tray: readonly Pick<TrayItem, "op">[], a: number, b: number): DirectOp {
  const pending = pendingOf(timeline, tray);
  const words = wordsIn(timeline, a, b);
  const allOn = words.length > 0 && words.every((word) => isHighlighted(word, pending));
  return { op: "highlight", words: rangeText(a, b), on: !allOn };
}

// The word one step before or after transcript index `from` (null `from` starts at the first or last word).
export function stepWord(timeline: Pick<Timeline, "words">, from: number | null, direction: 1 | -1): Word | null {
  const words = timeline.words;
  if (words.length === 0) return null;
  if (from === null) return direction === 1 ? words[0]! : words[words.length - 1]!;
  if (direction === 1) return words.find((word) => word.i > from) ?? words[words.length - 1]!;
  for (let at = words.length - 1; at >= 0; at -= 1) if (words[at]!.i < from) return words[at]!;
  return words[0]!;
}

// The new selection when a range is extended from `anchor` to `to` (either order); a merged word counts whole.
export function extendRange(timeline: Pick<Timeline, "words">, anchor: number, to: number): { a: number; b: number } {
  const low = Math.min(anchor, to);
  const high = Math.max(anchor, to);
  const words = wordsIn(timeline, low, high);
  if (words.length === 0) return { a: low, b: high };
  return { a: Math.min(low, words[0]!.i), b: Math.max(high, last(words[words.length - 1]!)) };
}
