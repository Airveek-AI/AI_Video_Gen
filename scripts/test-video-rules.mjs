import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHANGE_RUNNING_TEXT, checkDraft, isActive, mediaType, MAX_FILE_BYTES, parseSeconds, sendWhileBusyText, statusText, timeText, totalLengthError, videoErrorText,
} from "../app/_lib/video-rules.ts";

const file = (name, type = "", size = 1024) => ({ name, type, size });
const video = file("clip.mp4", "video/mp4");

test("mediaType keeps browser types that the backend accepts", () => {
  assert.equal(mediaType(file("a.txt", "video/mp4")), "video/mp4");
  assert.equal(mediaType(file("a.txt", " VIDEO/QuickTime ")), "video/quicktime");
  assert.equal(mediaType(file("a.wav", "audio/wav")), "audio/wav");
});

test("mediaType maps known aliases to the backend type", () => {
  assert.equal(mediaType(file("a", "audio/x-wav")), "audio/wav");
  assert.equal(mediaType(file("a", "audio/wave")), "audio/wav");
  assert.equal(mediaType(file("a", "audio/x-m4a")), "audio/mp4");
  assert.equal(mediaType(file("a", "audio/mp3")), "audio/mpeg");
  assert.equal(mediaType(file("a", "image/jpg")), "image/jpeg");
});

test("mediaType falls back to the extension when the browser type is empty or unknown", () => {
  assert.equal(mediaType(file("clip.MOV", "application/octet-stream")), "video/quicktime");
  assert.equal(mediaType(file("photo.jpeg", "")), "image/jpeg");
  assert.equal(mediaType(file("photo.jpg", "")), "image/jpeg");
  assert.equal(mediaType(file("voice.m4a", "")), "audio/mp4");
  assert.equal(mediaType(file("clip.m4v", "")), "video/x-m4v");
  assert.equal(mediaType(file("frame.avif", "")), "image/avif");
});

test("mediaType rejects unknown types, missing extensions and prototype keys", () => {
  assert.equal(mediaType(file("notes.txt", "")), null);
  assert.equal(mediaType(file("mp4", "")), null);
  assert.equal(mediaType(file("clip.", "")), null);
  assert.equal(mediaType(file("file.constructor", "")), null);
  assert.equal(mediaType(file("clip.avi", "video/x-msvideo")), null);
});

test("checkDraft requires a video", () => {
  assert.equal(checkDraft({ prompt: "x", files: [] }), "Add a video to start.");
  assert.equal(checkDraft({ prompt: "x", files: [file("photo.png", "image/png")] }), "Add a video to start.");
});

test("checkDraft limits the number of files", () => {
  const files = [video, ...Array.from({ length: 10 }, (_, index) => file(`p${index}.png`, "image/png"))];
  assert.equal(checkDraft({ prompt: "", files }), "Add up to 10 files.");
  assert.equal(checkDraft({ prompt: "", files: files.slice(0, 10) }), null);
});

test("checkDraft rejects empty and oversized files", () => {
  assert.equal(checkDraft({ prompt: "", files: [video, file("empty.png", "image/png", 0)] }), "One of these files is empty.");
  assert.equal(checkDraft({ prompt: "", files: [file("big.mp4", "video/mp4", MAX_FILE_BYTES + 1)] }), "Files can be up to 500 MB each.");
  assert.equal(checkDraft({ prompt: "", files: [file("max.mp4", "video/mp4", MAX_FILE_BYTES)] }), null);
});

test("checkDraft rejects files that are not media", () => {
  assert.equal(checkDraft({ prompt: "", files: [video, file("doc.pdf", "application/pdf")] }), "Choose a video, image, or audio file.");
});

test("checkDraft limits the prompt by trimmed characters", () => {
  assert.equal(checkDraft({ prompt: "a".repeat(4001), files: [video] }), "Keep your prompt under 4,000 characters.");
  assert.equal(checkDraft({ prompt: `  ${"a".repeat(4000)}  `, files: [video] }), null);
  assert.equal(checkDraft({ prompt: "😀".repeat(4000), files: [video] }), null);
  assert.equal(checkDraft({ prompt: "😀".repeat(4001), files: [video] }), "Keep your prompt under 4,000 characters.");
});

test("checkDraft accepts a valid draft", () => {
  assert.equal(checkDraft({ prompt: "Make it short", files: [video, file("logo.png", "image/png")] }), null);
});

test("statusText covers every status", () => {
  assert.equal(statusText("uploading"), "Upload not finished");
  assert.equal(statusText("queued"), "In line");
  assert.equal(statusText("processing"), "Editing");
  assert.equal(statusText("done"), "Ready");
  assert.equal(statusText("failed"), "Couldn’t finish");
});

test("isActive is true only while queued or processing", () => {
  assert.equal(isActive("queued"), true);
  assert.equal(isActive("processing"), true);
  assert.equal(isActive("uploading"), false);
  assert.equal(isActive("done"), false);
  assert.equal(isActive("failed"), false);
});

test("videoErrorText maps each backend message and falls back", () => {
  assert.equal(videoErrorText("video_limit"), "You already have 3 videos in progress. Wait for one to finish, or delete one.");
  assert.equal(videoErrorText("storage_limit"), "Your storage is full. Delete a video and try again.");
  assert.equal(videoErrorText("invalid_request"), "We couldn’t accept these files. Check them and try again.");
  assert.equal(videoErrorText("upload_incomplete"), "The upload didn’t finish. Try again.");
  assert.equal(videoErrorText("video_busy"), "This video is being edited right now. Try again when it’s done.");
  assert.equal(videoErrorText("file_too_large"), "This file is too large to upload. Try a smaller one.");
  assert.equal(videoErrorText("daily_limit"), "You’ve reached today’s limit of 10 videos and changes. You can make more tomorrow.");
  assert.equal(videoErrorText("storage_full"), "Airveek is full right now. Please try again later.");
  assert.equal(videoErrorText("session"), "Your session has ended. Sign in and try again.");
  assert.equal(videoErrorText("files_remain"), "Something went wrong. Try again.");
  assert.equal(videoErrorText("constructor"), "Something went wrong. Try again.");
});

test("totalLengthError allows up to 10 minutes in total and rejects more", () => {
  assert.equal(totalLengthError([]), null);
  assert.equal(totalLengthError([300, 300]), null);
  assert.equal(totalLengthError([599.9, 0.1]), null);
  assert.equal(totalLengthError([300, 300.5]), "Your videos can be up to 10 minutes long in total.");
  assert.equal(totalLengthError([601]), "Your videos can be up to 10 minutes long in total.");
});

test("totalLengthError skips unreadable videos instead of blocking them", () => {
  assert.equal(totalLengthError([null, null]), null);
  assert.equal(totalLengthError([null, 500, null]), null);
  assert.equal(totalLengthError([null, 500, 101]), "Your videos can be up to 10 minutes long in total.");
});

test("timeText formats seconds as m:ss", () => {
  assert.equal(timeText(28), "0:28");
  assert.equal(timeText(0), "0:00");
  assert.equal(timeText(28.4), "0:28");
  assert.equal(timeText(59.6), "1:00");
  assert.equal(timeText(125), "2:05");
  assert.equal(timeText(-3), "0:00");
});

test("parseSeconds accepts numbers and numeric strings, null, and nothing else", () => {
  assert.equal(parseSeconds(null), null);
  assert.equal(parseSeconds(28), 28);
  assert.equal(parseSeconds(0), 0);
  assert.equal(parseSeconds("28.00"), 28);
  assert.equal(parseSeconds("0"), 0);
  assert.equal(parseSeconds(-1), undefined);
  assert.equal(parseSeconds(Number.NaN), undefined);
  assert.equal(parseSeconds(Number.POSITIVE_INFINITY), undefined);
  assert.equal(parseSeconds("-2"), undefined);
  assert.equal(parseSeconds("1e3"), undefined);
  assert.equal(parseSeconds(""), undefined);
  assert.equal(parseSeconds(undefined), undefined);
  assert.equal(parseSeconds({}), undefined);
});

test("Enter with no files while a change is being made says so, not \"Add a video to start.\"", () => {
  assert.equal(sendWhileBusyText({ fileCount: 0, changeRunning: true }), CHANGE_RUNNING_TEXT);
  assert.doesNotMatch(CHANGE_RUNNING_TEXT, /Add a video/);
  assert.equal(sendWhileBusyText({ fileCount: 0, changeRunning: false }), null);
  // A new upload with files goes on to the usual checks.
  assert.equal(sendWhileBusyText({ fileCount: 1, changeRunning: true }), null);
});
