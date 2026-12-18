import assert from "node:assert/strict";
import { test } from "node:test";
import { answerIsOn, firstQuestions, planQuestions, setAnswer, settleAnswer } from "../app/_lib/video-questions.ts";

const all = ["goal", "look", "length"];
const named = [{ id: "q1", kind: "name", text: "How do you spell your company name?", options: ["Lumora", "Lumorra"], heard: "Lumorra" }];
const checks = [
  { id: "q1", kind: "name", text: "How do you spell your company name?", options: ["Lumora", "Lumorra"], heard: "Lumorra" },
  { id: "q2", kind: "choice", text: "Which product do you show?", options: ["Shoes", "Bags"] },
];

function plan(overrides = {}) {
  return planQuestions({
    status: "processing", planned: false, asking: false, waiting: false,
    firstKeys: all, questions: null, answers: {}, local: {}, editing: null, ...overrides,
  });
}

test("the first questions skip look for a style or captions only, and length when named or short", () => {
  assert.deepEqual(firstQuestions({ prompt: "Make a sunset", style: null }), all);
  assert.deepEqual(firstQuestions({ prompt: "Make a sunset", style: "cinematic" }), ["goal", "length"]);
  assert.deepEqual(firstQuestions({ prompt: "Only add captions to this clip", style: null }), ["goal", "length"]);
  assert.deepEqual(firstQuestions({ prompt: "Just subtitles please", style: null }), ["goal", "length"]);
  assert.deepEqual(firstQuestions({ prompt: "Make it bold with captions", style: null }), all);
  assert.deepEqual(firstQuestions({ prompt: "Make it 30 seconds", style: null }), ["goal", "look"]);
  assert.deepEqual(firstQuestions({ prompt: "A 2 minute recap", style: null }), ["goal", "look"]);
  assert.deepEqual(firstQuestions({ prompt: "Keep it at 45s", style: null }), ["goal", "look"]);
  assert.deepEqual(firstQuestions({ prompt: "Make the second part", style: null }), all);
  assert.deepEqual(firstQuestions({ prompt: "Make it", style: null, seconds: 20 }), ["goal", "look"]);
  assert.deepEqual(firstQuestions({ prompt: "Make it", style: null, seconds: 20.5 }), all);
});

test("the first open question is the first unanswered one, with its position and intro", () => {
  const [item] = plan();
  assert.equal(item.kind, "open");
  assert.equal(item.row.key, "goal");
  assert.equal(item.position, "1 of 3");
  assert.equal(item.intro, true);
  assert.equal(item.lead, null);
  assert.equal(item.guess, false);
  assert.equal(plan().length, 1, "only one question is open at a time");
});

test("answered questions collapse, a saved 'You decide' counts as answered, and the next one opens", () => {
  const items = plan({ answers: { goal: "Get customers", look: "" } });
  assert.deepEqual(items.map((item) => [item.kind, item.row.key]), [["answered", "goal"], ["answered", "look"], ["open", "length"]]);
  assert.equal(items[0].intro, true, "the intro sits above the first first question");
  assert.equal(items[1].intro, false);
  assert.equal(items[1].row.answer, "");
  assert.equal(items[2].position, "3 of 3");
  assert.equal(items[0].changeable, true);
});

test("when all first questions are answered nothing is open", () => {
  const items = plan({ answers: { goal: "Teach something", look: "Clean and professional", length: "About 15 seconds" } });
  assert.deepEqual(items.map((item) => item.kind), ["answered", "answered", "answered"]);
});

test("after planning, unanswered first questions disappear and answered ones cannot change", () => {
  const items = plan({ planned: true, answers: { goal: "Grow my brand" } });
  assert.deepEqual(items.map((item) => [item.kind, item.row.key, item.changeable]), [["answered", "goal", false]]);
  assert.deepEqual(plan({ planned: true }), []);
});

test("a finished or failed video shows only its answers, with no intro and no change", () => {
  for (const status of ["done", "failed"]) {
    const items = plan({ status, answers: { goal: "Get customers" } });
    assert.deepEqual(items.map((item) => [item.kind, item.changeable, item.intro]), [["answered", false, false]]);
  }
});

test("Change reopens an answered question while the video is not past planning", () => {
  const items = plan({ answers: { goal: "Get customers", look: "Bold and energetic", length: "About 30 seconds" }, editing: "goal" });
  assert.deepEqual(items.map((item) => [item.kind, item.row.key]), [["answered", "look"], ["answered", "length"], ["open", "goal"]]);
  const late = plan({ planned: true, answers: { goal: "Get customers" }, editing: "goal" });
  assert.equal(late[0].kind, "answered");
  assert.equal(late[0].changeable, false);
});

test("a local answer overrides the server one and a failed save is shown as an answer with its flag", () => {
  const items = plan({
    answers: { goal: "Get customers" },
    local: { goal: { value: "Teach something", state: "saved" }, look: { value: "Simple captions only", state: "failed" } },
  });
  assert.equal(items[0].row.answer, "Teach something");
  assert.equal(items[1].row.answer, "Simple captions only");
  assert.equal(items[1].row.failed, true);
  assert.equal(items[1].changeable, true);
});

test("the video's own questions show only while the worker is asking, one at a time", () => {
  assert.deepEqual(plan({ firstKeys: [], questions: checks, asking: false }), []);
  const asking = plan({ firstKeys: [], questions: checks, asking: true, waiting: true });
  assert.equal(asking.length, 1);
  assert.equal(asking[0].kind, "open");
  assert.equal(asking[0].row.key, "q1");
  assert.equal(asking[0].position, "1 of 2");
  assert.equal(asking[0].lead, "I watched your video. A few quick checks:");
  assert.equal(asking[0].guess, true);
  assert.equal(asking[0].row.options.length, 2);
  const single = plan({ firstKeys: [], questions: named, asking: true });
  assert.equal(single[0].lead, "I watched your video. One quick check:");
  assert.equal(single[0].guess, false);
});

test("an answered video question stays readable after its step has passed", () => {
  const items = plan({ firstKeys: [], questions: checks, planned: true, answers: { q1: "Lumora" } });
  assert.deepEqual(items.map((item) => [item.kind, item.row.key, item.changeable]), [["answered", "q1", false]]);
  assert.equal(items[0].row.answer, "Lumora");
});

test("the intro is not shown once the video is settled", () => {
  const items = plan({ status: "done", answers: {} });
  assert.deepEqual(items, []);
});

test("setAnswer and settleAnswer keep the store immutable and only settle the same value", () => {
  const first = setAnswer({}, "turn-1", "goal", { value: "Get customers", state: "sending" });
  assert.deepEqual(first, { "turn-1": { goal: { value: "Get customers", state: "sending" } } });
  const again = setAnswer(first, "turn-1", "look", { value: "", state: "sending" });
  assert.equal(first["turn-1"].look, undefined, "the old store is not changed");
  assert.equal(again["turn-1"].goal.value, "Get customers");

  assert.deepEqual(settleAnswer(again, "turn-1", "goal", "Get customers", "saved")["turn-1"].goal, { value: "Get customers", state: "saved" });
  assert.equal(settleAnswer(again, "turn-1", "goal", "Something else", "saved"), again, "a newer choice is not overwritten");
  assert.equal(settleAnswer(again, "turn-2", "goal", "Get customers", "failed"), again, "an unknown turn is left alone");
  assert.deepEqual(settleAnswer(again, "turn-1", "goal", "Get customers", "failed")["turn-1"].goal, { value: "Get customers", state: "failed" });
});

test("the video's own questions go before first questions that are still open, and a changed one comes last", () => {
  const items = plan({ asking: true, waiting: true, questions: checks, answers: { goal: "Get customers" } });
  assert.deepEqual(items.map((item) => [item.kind, item.row.key]), [["answered", "goal"], ["open", checks[0].id]]);
  const changing = plan({ answers: { goal: "Get customers", look: "Bold and energetic" }, editing: "goal" });
  assert.deepEqual(changing.map((item) => [item.kind, item.row.key]), [["answered", "look"], ["open", "goal"]]);
});

test("captions and music are asked only when asked for, after the other first questions", () => {
  assert.deepEqual(firstQuestions({ prompt: "Make a sunset", style: null, askSettings: true }), [...all, "captions", "music"]);
  assert.deepEqual(firstQuestions({ prompt: "Make a sunset", style: "cinematic", askSettings: true }), ["goal", "length", "captions", "music"]);
  assert.deepEqual(firstQuestions({ prompt: "Make a sunset", style: null, askSettings: false }), all);
});

test("a yes or a skip turns a setting on; a plain no turns it off", () => {
  for (const answer of ["Yes", "", "You decide", "Sure, add them"]) assert.equal(answerIsOn(answer), true, answer);
  for (const answer of ["No", "no thanks", "Nope", "Don't add music", "without music"]) assert.equal(answerIsOn(answer), false, answer);
});
