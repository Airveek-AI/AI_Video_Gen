import { isPlanned } from "./video-progress.ts";
import type { AnswerEntry } from "./video-questions";
import type { VideoStatus } from "./video-rules";

// The feel question: when a vague request ("make it more premium") can mean really different videos, the worker shows
// 2-3 meanings as buttons. lean: the chat's earlier choice was used instead of asking; the creator can change it.
export type FeelOption = { label: string; hint: string };
export type FeelQuestion = { text: string; options: FeelOption[]; lean?: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const plain = (value: unknown, min: number, max: number): value is string =>
  typeof value === "string" && Array.from(value).length >= min && Array.from(value).length <= max;

// The same shape the database checks; anything else shows no card.
export function parseFeelQuestion(value: unknown): FeelQuestion | null {
  if (!isRecord(value) || !plain(value.text, 5, 140) || !Array.isArray(value.options)) return null;
  if (value.options.length < 2 || value.options.length > 3) return null;
  const options: FeelOption[] = [];
  for (const option of value.options) {
    if (!isRecord(option) || !plain(option.label, 1, 40)) return null;
    const hint = option.hint === undefined ? "" : option.hint;
    if (!plain(hint, 0, 90)) return null;
    options.push({ label: option.label, hint });
  }
  if (value.lean !== undefined && !plain(value.lean, 1, 40)) return null;
  return { text: value.text, options, ...(typeof value.lean === "string" ? { lean: value.lean } : {}) };
}

// The steps of a change during which the feel answer still counts (the worker reads it before planning the change).
const CHANGE_OPEN = ["Getting your last version", "Reading your change", "Waiting for your answer"];

// True while an answer can still change the edit.
export function feelOpen({ status, step, change }: { status: VideoStatus; step: string | null; change: boolean }): boolean {
  if (status === "uploading" || status === "queued") return true;
  if (status !== "processing") return false;
  return change ? step === null || CHANGE_OPEN.includes(step) : !isPlanned(step);
}

export type FeelRow =
  | { kind: "open"; question: FeelQuestion }
  | { kind: "answered"; question: FeelQuestion; answer: string; changeable: boolean; failed: boolean }
  | { kind: "lean"; question: FeelQuestion; label: string; changeable: boolean };

// What the feel card shows: the question, the answer given (with Change while it still counts), or the earlier choice used.
export function feelRow(input: {
  status: VideoStatus;
  step: string | null;
  change: boolean;
  question: FeelQuestion | null;
  answers: Record<string, string>;
  local: AnswerEntry | undefined;
  editing: boolean;
}): FeelRow | null {
  const { question } = input;
  if (!question) return null;
  const open = feelOpen(input);
  const answer = input.local ? input.local.value : input.answers.feel;
  if (open && input.editing) return { kind: "open", question };
  if (answer !== undefined) return { kind: "answered", question, answer, changeable: open && input.local?.state !== "failed", failed: input.local?.state === "failed" };
  if (question.lean) return { kind: "lean", question, label: question.lean, changeable: open };
  return open ? { kind: "open", question } : null;
}

// The words shown for an answer: a meaning's label, the creator's own words, or "You decide".
export const feelAnswerText = (answer: string) => answer || "You decide";
