// The first questions the creator answers while the file uploads, and the questions the worker asks about the video itself.
export type FirstKey = "goal" | "look" | "length" | "captions" | "music";
// Answers to these save the chat's edit settings, not the video's answers.
export type SettingQuestionKey = "captions" | "music";
export const isSettingQuestion = (key: string): key is SettingQuestionKey => key === "captions" || key === "music";
// feel: the answer to the feel question (app/_lib/video-feel.ts), saved with the video's answers.
export type QuestionKey = FirstKey | "q1" | "q2" | "q3" | "feel";
export type ServerQuestion = { id: "q1" | "q2" | "q3"; kind: "name" | "choice"; text: string; options: string[]; heard?: string };
export type AnswerEntry = { value: string; state: "sending" | "saved" | "failed" };
// Answers the creator gave in this session, per turn. A value of '' means "You decide".
export type AnswerStore = Record<string, Partial<Record<QuestionKey, AnswerEntry>>>;

export const FIRST_QUESTIONS: Record<FirstKey, { text: string; options: string[] }> = {
  goal: { text: "What is this video for?", options: ["Get customers", "Invite people to an event", "Teach something", "Grow my brand"] },
  look: { text: "How should it look?", options: ["Clean and professional", "Bold and energetic", "Simple captions only"] },
  length: { text: "How long should it be?", options: ["Keep the best parts", "About 30 seconds", "About 15 seconds"] },
  captions: { text: "Add captions?", options: ["Yes", "No"] },
  music: { text: "Add music?", options: ["Yes", "No"] },
};

// The same rules as requestWishes in the worker: a target length ("the best 45 seconds"), and subtitles only.
const LENGTH_IN_PROMPT = /\b(?:it|at|an?|best|to|under|about|around|within|max(?:imum)?|less than|below)\s+(?:the\s+)?(?:best\s+)?(?:\d{2,}\s*(?:seconds?|secs?|s)|\d+\s*(?:minutes?|mins?))\b/i;
const CAPTIONS_ONLY = /\b(?:only|just)\b[^.]{0,30}\b(?:captions?|subtitles?)\b|\b(?:captions?|subtitles?)\s+only\b|^add\b[^.]{0,40}\b(?:captions?|subtitles?)\b[^.]*\.?$/i;
const SHORT_FOOTAGE_SECONDS = 20;

// Look is skipped when a style is chosen or only captions are wanted. Length is skipped when the prompt names one or the footage is short.
// Captions and music are asked only for a creator with no saved settings yet (askSettings).
export function firstQuestions({ prompt, style, seconds, askSettings = false }: { prompt: string; style: string | null; seconds?: number; askSettings?: boolean }): FirstKey[] {
  const keys: FirstKey[] = ["goal"];
  if (!style && !CAPTIONS_ONLY.test(prompt.trim())) keys.push("look");
  if (!LENGTH_IN_PROMPT.test(prompt) && !(seconds !== undefined && seconds <= SHORT_FOOTAGE_SECONDS)) keys.push("length");
  if (askSettings) keys.push("captions", "music");
  return keys;
}

// "Yes" and "You decide" turn a switch on; a plain no turns it off.
export function answerIsOn(answer: string): boolean {
  return !/^\s*(no|nope|off|none|skip)\b|\b(don'?t|do not|without|no need)\b/i.test(answer);
}

export function setAnswer(store: AnswerStore, turnKey: string, key: QuestionKey, entry: AnswerEntry): AnswerStore {
  return { ...store, [turnKey]: { ...store[turnKey], [key]: entry } };
}

// A save finished. It counts only if the creator has not chosen another answer since.
export function settleAnswer(store: AnswerStore, turnKey: string, key: QuestionKey, value: string, state: "saved" | "failed"): AnswerStore {
  const entry = store[turnKey]?.[key];
  if (!entry || entry.value !== value) return store;
  return setAnswer(store, turnKey, key, { value, state });
}

export type PlanInput = {
  status: "uploading" | "queued" | "processing" | "done" | "failed";
  // The step is "AI is planning your edit" or later: answers no longer count.
  planned: boolean;
  // The step is one where the worker asks about the video.
  asking: boolean;
  // The step is "Waiting for your answers".
  waiting: boolean;
  firstKeys: FirstKey[];
  questions: ServerQuestion[] | null;
  // Saved answers from the server, then the answers this session has not confirmed yet.
  answers: Record<string, string>;
  local: Partial<Record<QuestionKey, AnswerEntry>>;
  // The answer the creator chose to change, if any.
  editing: QuestionKey | null;
};

export type QuestionRow = {
  key: QuestionKey;
  text: string;
  options: string[];
  group: "first" | "server";
  answer: string | null;
  failed: boolean;
};

export type PlanItem =
  | { kind: "answered"; row: QuestionRow; changeable: boolean; intro: boolean }
  | { kind: "open"; row: QuestionRow; position: string; intro: boolean; lead: string | null; guess: boolean };

// The answered questions in order, then at most one open question.
export function planQuestions(input: PlanInput): PlanItem[] {
  const candidates = [
    ...input.firstKeys.map((key) => ({ key, text: FIRST_QUESTIONS[key].text, options: FIRST_QUESTIONS[key].options, group: "first" as const })),
    ...(input.questions ?? []).map((question) => ({ key: question.id, text: question.text, options: question.options, group: "server" as const })),
  ];
  const rows: QuestionRow[] = candidates.map((candidate) => {
    const entry = input.local[candidate.key];
    const answer = entry ? entry.value : (input.answers[candidate.key] ?? null);
    return { ...candidate, answer, failed: entry?.state === "failed" };
  });
  const settled = input.status === "done" || input.status === "failed";
  const changeable = !settled && !input.planned;
  const serverCount = input.questions?.length ?? 0;
  const reopened = changeable ? rows.find((row) => row.key === input.editing && row.answer !== null) : undefined;
  const items: PlanItem[] = rows
    .filter((row) => row.answer !== null && row !== reopened)
    .map((row) => ({ kind: "answered", row, changeable, intro: false }));

  // The worker waits only a short time for its own questions, so they go before the rest of the first ones.
  const unanswered = rows.filter((row) => row.answer === null && !settled && (row.group === "first" ? !input.planned : input.asking));
  const next = reopened ?? unanswered.find((row) => row.group === "server") ?? unanswered[0];
  if (next) {
    items.push({
      kind: "open",
      row: next,
      position: `${items.length + 1} of ${rows.length}`,
      intro: false,
      lead: next.group === "server" ? (serverCount > 1 ? "I watched your video. A few quick checks:" : "I watched your video. One quick check:") : null,
      guess: next.group === "server" && input.waiting,
    });
  }

  // The intro sits above the first of the first questions, while they are still part of this video's story.
  const firstItem = items.findIndex((item) => item.row.group === "first");
  if (firstItem >= 0 && !settled) items[firstItem] = { ...items[firstItem]!, intro: true };
  return items;
}
