import type { VideoStatus } from "./video-rules";

export const STAGE_LABELS = ["Upload", "Listen to your video", "Plan the edit", "Design the scenes", "Make the final video"] as const;
export const STAGE_TITLES = ["Uploading your video", "Listening to your video", "Planning your edit", "Designing your scenes", "Making your final video"] as const;

// Every step text the worker writes, in the order it writes them (SPEC section 2), with its stage and percent.
export const WAITING_FOR_STYLE = "Waiting for your style to be ready";
const STEPS: ReadonlyArray<{ text: string; stage: number; percent: number }> = [
  // A video sent with the creator's own style that is still being made waits for it, before anything else.
  { text: WAITING_FOR_STYLE, stage: 1, percent: 15 },
  { text: "Getting your files", stage: 1, percent: 16 },
  { text: "Joining your videos", stage: 1, percent: 18 },
  { text: "Preparing your video", stage: 1, percent: 20 },
  { text: "Listening to what you said", stage: 1, percent: 24 },
  { text: "Checking names and details", stage: 1, percent: 28 },
  { text: "Reading your request", stage: 1, percent: 29 },
  { text: "Waiting for your answers", stage: 1, percent: 30 },
  { text: "Reading your brand", stage: 1, percent: 32 },
  { text: "AI is planning your edit", stage: 2, percent: 36 },
  { text: "AI is choosing what to cut", stage: 2, percent: 40 },
  { text: "Cutting mistakes, repeats and long pauses", stage: 2, percent: 46 },
  { text: "Polishing picture and sound", stage: 3, percent: 54 },
  { text: "Making it vertical", stage: 3, percent: 60 },
  { text: "Designing your short", stage: 3, percent: 66 },
  { text: "AI is reviewing your short", stage: 3, percent: 72 },
  { text: "Applying the review fixes", stage: 3, percent: 78 },
  { text: "Rendering your short", stage: 4, percent: 84 },
  { text: "Mixing sound", stage: 4, percent: 92 },
  { text: "Saving your video", stage: 4, percent: 97 },
];

const PLANNING = "AI is planning your edit";
const WAITING = "Waiting for your answers";
const ASKING = ["Checking names and details", "Reading your request", "Waiting for your answers", "Reading your brand"];
// The upload is the first 15 percent of the bar.
const UPLOAD_SHARE = 15;

export type Progress = { stage: number; percent: number; detail: string | null };

const clamp = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

// Stage 0 is the upload, 1 to 4 are the worker's stages. An unknown step keeps stage 1 and shows its own text.
export function progressOf(status: VideoStatus, step: string | null, uploadProgress: number | null): Progress {
  if (status === "done") return { stage: 4, percent: 100, detail: null };
  if (status === "uploading") {
    const sent = clamp(uploadProgress ?? 0);
    return { stage: 0, percent: Math.round(sent * UPLOAD_SHARE), detail: `${Math.round(sent * 100)}%` };
  }
  if (status === "queued") return { stage: 1, percent: UPLOAD_SHARE, detail: step === WAITING_FOR_STYLE ? WAITING_FOR_STYLE : "In line" };
  const known = STEPS.find((item) => item.text === step);
  if (known) return { stage: known.stage, percent: known.percent, detail: known.text };
  return { stage: 1, percent: UPLOAD_SHARE, detail: step?.trim() || null };
}

// The worker reads the answers for the last time right before this step. Later answers would change nothing.
export function isPlanned(step: string | null): boolean {
  return STEPS.findIndex((item) => item.text === step) >= STEPS.findIndex((item) => item.text === PLANNING);
}

export function isWaitingForAnswers(step: string | null): boolean {
  return step === WAITING;
}

// Questions from the video itself can be asked during these steps only.
export function isAskingQuestions(step: string | null): boolean {
  return step !== null && ASKING.includes(step);
}

export function timeLeft(percent: number): string {
  if (percent < 45) return "About 3 minutes left";
  if (percent < 75) return "About 2 minutes left";
  return "Less than a minute left";
}

export const CHANGE_LABELS = ["Read your change", "Change the video", "Make the new version"] as const;
export const CHANGE_TITLES = ["Reading your change", "Changing your video", "Making your new version"] as const;
export const CHANGE_TIME_LEFT = "Less than a minute left";

// The steps of a change (a new version made from an earlier one), in the order the worker writes them.
const CHANGE_STEPS: ReadonlyArray<{ text: string; stage: number; percent: number }> = [
  { text: "Getting your last version", stage: 0, percent: 15 },
  { text: "Reading your change", stage: 0, percent: 30 },
  { text: "Waiting for your answer", stage: 0, percent: 35 },
  { text: "AI is planning your change", stage: 0, percent: 40 },
  { text: "Changing your video", stage: 1, percent: 55 },
  { text: "Rendering your change", stage: 2, percent: 75 },
  { text: "Mixing sound", stage: 2, percent: 88 },
  { text: "Final quality check", stage: 2, percent: 92 },
  { text: "Saving your video", stage: 2, percent: 96 },
];

// A change has no upload: it is in line at 8 percent, then follows the change steps.
export function changeProgressOf(status: VideoStatus, step: string | null): Progress {
  if (status === "done") return { stage: 2, percent: 100, detail: null };
  if (status === "queued") return { stage: 0, percent: 8, detail: "In line" };
  const known = CHANGE_STEPS.find((item) => item.text === step);
  if (known) return { stage: known.stage, percent: known.percent, detail: known.text };
  return { stage: 0, percent: 8, detail: step?.trim() || null };
}
