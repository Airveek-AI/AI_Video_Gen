import assert from "node:assert/strict";
import { test } from "node:test";
import { changeProgressOf, isAskingQuestions, isPlanned, isWaitingForAnswers, progressOf, timeLeft } from "../app/_lib/video-progress.ts";

// Every step text of SPEC section 2, with the stage it belongs to.
const steps = [
  ["Getting your files", 1], ["Joining your videos", 1], ["Preparing your video", 1], ["Listening to what you said", 1],
  ["Checking names and details", 1], ["Waiting for your answers", 1], ["Reading your brand", 1],
  ["AI is planning your edit", 2], ["AI is choosing what to cut", 2], ["Cutting mistakes, repeats and long pauses", 2],
  ["Polishing picture and sound", 3], ["Making it vertical", 3], ["Designing your short", 3], ["AI is reviewing your short", 3],
  ["Applying the review fixes", 3], ["Rendering your short", 4], ["Mixing sound", 4], ["Saving your video", 4],
];

test("every worker step text maps to its stage and shows its own text", () => {
  for (const [text, stage] of steps) {
    const progress = progressOf("processing", text, null);
    assert.equal(progress.stage, stage, text);
    assert.equal(progress.detail, text);
  }
});

test("percent rises with the stages and never exceeds 100", () => {
  let last = 0;
  for (const [text] of steps) {
    const { percent } = progressOf("processing", text, null);
    assert.ok(percent >= last, text);
    assert.ok(percent <= 100, text);
    last = percent;
  }
});

test("an unknown or missing step keeps stage 1 and shows its text", () => {
  assert.deepEqual(progressOf("processing", "Something new", null), { stage: 1, percent: 15, detail: "Something new" });
  assert.deepEqual(progressOf("processing", null, null), { stage: 1, percent: 15, detail: null });
  assert.deepEqual(progressOf("processing", "   ", null), { stage: 1, percent: 15, detail: null });
});

test("uploading is stage 0 and shows the upload percent, which is at most 15 of the bar", () => {
  assert.deepEqual(progressOf("uploading", null, 0.42), { stage: 0, percent: 6, detail: "42%" });
  assert.deepEqual(progressOf("uploading", null, 1), { stage: 0, percent: 15, detail: "100%" });
  assert.deepEqual(progressOf("uploading", null, null), { stage: 0, percent: 0, detail: "0%" });
  assert.deepEqual(progressOf("uploading", null, 7), { stage: 0, percent: 15, detail: "100%" });
  assert.deepEqual(progressOf("uploading", null, Number.NaN), { stage: 0, percent: 0, detail: "0%" });
});

test("queued waits in line at stage 1, and done is the last stage at 100", () => {
  assert.deepEqual(progressOf("queued", null, null), { stage: 1, percent: 15, detail: "In line" });
  assert.deepEqual(progressOf("done", "Saving your video", null), { stage: 4, percent: 100, detail: null });
});

test("the estimate text follows the thresholds 45 and 75", () => {
  assert.equal(timeLeft(0), "About 3 minutes left");
  assert.equal(timeLeft(44), "About 3 minutes left");
  assert.equal(timeLeft(45), "About 2 minutes left");
  assert.equal(timeLeft(74), "About 2 minutes left");
  assert.equal(timeLeft(75), "Less than a minute left");
  assert.equal(timeLeft(100), "Less than a minute left");
});

test("planning, waiting and asking helpers read the step text", () => {
  assert.equal(isPlanned("AI is planning your edit"), true);
  assert.equal(isPlanned("Reading your brand"), false);
  assert.equal(isPlanned("AI is choosing what to cut"), true);
  assert.equal(isPlanned("Saving your video"), true);
  assert.equal(isPlanned("Something new"), false);
  assert.equal(isPlanned(null), false);
  assert.equal(isWaitingForAnswers("Waiting for your answers"), true);
  assert.equal(isWaitingForAnswers("Checking names and details"), false);
  assert.equal(isAskingQuestions("Checking names and details"), true);
  assert.equal(isAskingQuestions("Waiting for your answers"), true);
  assert.equal(isAskingQuestions("Reading your brand"), true);
  assert.equal(isAskingQuestions("AI is planning your edit"), false);
  assert.equal(isAskingQuestions(null), false);
});

test("a change shows its own steps, and normal videos keep theirs", () => {
  assert.deepEqual(changeProgressOf("queued", null), { stage: 0, percent: 8, detail: "In line" });
  assert.deepEqual(changeProgressOf("processing", "Getting your last version", null), { stage: 0, percent: 15, detail: "Getting your last version" });
  assert.deepEqual(changeProgressOf("processing", "Changing your video", null), { stage: 1, percent: 55, detail: "Changing your video" });
  assert.deepEqual(changeProgressOf("processing", "Saving your video", null), { stage: 2, percent: 96, detail: "Saving your video" });
  assert.deepEqual(changeProgressOf("done", null, null), { stage: 2, percent: 100, detail: null });
  assert.deepEqual(changeProgressOf("processing", "Something new", null), { stage: 0, percent: 8, detail: "Something new" });
  assert.deepEqual(progressOf("processing", "Reading your brand", null), { stage: 1, percent: 32, detail: "Reading your brand" });
});
