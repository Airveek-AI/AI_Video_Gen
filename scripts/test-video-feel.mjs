import assert from "node:assert/strict";
import { test } from "node:test";
import { feelAnswerText, feelOpen, feelRow, parseFeelQuestion } from "../app/_lib/video-feel.ts";
import { changeProgressOf } from "../app/_lib/video-progress.ts";

const question = { text: 'What should "premium" feel like here?', options: [{ label: "Calm luxury", hint: "slower cards, soft sound" }, { label: "Sharp and bold", hint: "" }] };
const row = (overrides = {}) => feelRow({ status: "processing", step: "Listening to what you said", change: false, question, answers: {}, local: undefined, editing: false, ...overrides });

test("parseFeelQuestion takes the database shape and refuses anything else", () => {
  assert.deepEqual(parseFeelQuestion(question), question);
  assert.deepEqual(parseFeelQuestion({ ...question, lean: "Calm luxury" }).lean, "Calm luxury");
  assert.deepEqual(parseFeelQuestion({ text: question.text, options: [{ label: "A" }, { label: "B" }] }).options, [{ label: "A", hint: "" }, { label: "B", hint: "" }]);
  for (const bad of [null, "x", [], {}, { ...question, text: "Hm?" }, { ...question, options: [question.options[0]] },
    { ...question, options: [...question.options, { label: "C" }, { label: "D" }] }, { ...question, options: [{ label: "" }, { label: "B" }] },
    { ...question, options: [{ label: "A", hint: "x".repeat(91) }, { label: "B" }] }, { ...question, lean: "" }, { ...question, options: [{ label: 5 }, { label: "B" }] }]) {
    assert.equal(parseFeelQuestion(bad), null, JSON.stringify(bad));
  }
});

test("the feel answer counts until planning starts (first video) or until the change is planned", () => {
  assert.equal(feelOpen({ status: "queued", step: null, change: false }), true);
  assert.equal(feelOpen({ status: "processing", step: "Waiting for your answers", change: false }), true);
  assert.equal(feelOpen({ status: "processing", step: "AI is planning your edit", change: false }), false);
  assert.equal(feelOpen({ status: "processing", step: "Waiting for your answer", change: true }), true);
  assert.equal(feelOpen({ status: "processing", step: "AI is planning your change", change: true }), false);
  assert.equal(feelOpen({ status: "done", step: null, change: false }), false);
  assert.deepEqual(changeProgressOf("processing", "Waiting for your answer"), { stage: 0, percent: 35, detail: "Waiting for your answer" });
});

test("feelRow: open, answered with Change, the earlier choice with Change, and nothing once it no longer counts", () => {
  assert.equal(row({ question: null }), null);
  assert.equal(row().kind, "open");
  assert.equal(row({ step: "AI is planning your edit" }), null);
  const answered = row({ answers: { feel: "Calm luxury" } });
  assert.deepEqual([answered.kind, answered.answer, answered.changeable], ["answered", "Calm luxury", true]);
  assert.equal(row({ answers: { feel: "Calm luxury" }, status: "done" }).changeable, false);
  assert.equal(row({ answers: { feel: "Calm luxury" }, editing: true }).kind, "open");
  const local = row({ answers: { feel: "Calm luxury" }, local: { value: "", state: "failed" } });
  assert.deepEqual([local.answer, local.failed, local.changeable], ["", true, false]);
  const lean = row({ question: { ...question, lean: "Calm luxury" } });
  assert.deepEqual([lean.kind, lean.label, lean.changeable], ["lean", "Calm luxury", true]);
  assert.equal(row({ question: { ...question, lean: "Calm luxury" }, editing: true }).kind, "open");
  assert.equal(row({ question: { ...question, lean: "Calm luxury" }, status: "done" }).changeable, false);
  assert.equal(feelAnswerText(""), "You decide");
  assert.equal(feelAnswerText("like an Apple ad"), "like an Apple ad");
});
