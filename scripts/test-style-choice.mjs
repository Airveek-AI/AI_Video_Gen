import assert from "node:assert/strict";
import { test } from "node:test";
import { bringsDraftStyleBack, chatStyle, DRAFT_STYLE_KEY, draftStyleToKeep, isOwnSlug, keepDraftStyle, keptDraftStyle, NEW_STYLE_NOTE, styleLinkIn, styleNeedsNewVideo, styleNow, styleSendProblem, withoutLink } from "../app/_lib/style-choice.ts";
import { keepLinks, ownFailure, ownNeedsFile, ownStateOf, startedOwnStyle } from "../app/_lib/own-styles.ts";
import { progressOf, WAITING_FOR_STYLE } from "../app/_lib/video-progress.ts";

const SLUG = "t-u-0123456789";
const builtIn = [{ id: "quick-class", label: "Quick Class", poster: "/q.webp", clip: "/q.mp4" }];
const template = { id: "t-bold", label: "Bold", poster: "", clip: "", version: 3 };
const mine = (extra = {}) => ({ ...startedOwnStyle({ id: "i1", slug: SLUG }, "My style 1", true), ...extra });
const lists = (extra = {}) => ({ templates: [], templatesReady: false, own: [], ownFresh: false, uploadingId: null, ...extra });

test("a style started from a link is being made at once, and the message keeps it", () => {
  const picked = { id: SLUG, label: "My style 1", poster: "", clip: "", own: true };
  assert.equal(styleNow(picked, lists({ own: [mine()] })).state, "making");
  const ready = styleNow(picked, lists({ own: [mine({ ready: true, poster: "https://r/p.jpg" })], ownFresh: true }));
  assert.equal(ready.state, "ready");
  assert.equal(ready.style.poster, "https://r/p.jpg");
  assert.equal(styleNow(undefined, lists()), undefined);
});

test("a file is uploading on this page; the same style without a run is a failed upload anywhere else", () => {
  const file = startedOwnStyle({ id: "i1", slug: SLUG }, "My style 1", false);
  const picked = chatStyle(SLUG, builtIn);
  assert.equal(styleNow(picked, lists({ own: [file], uploadingId: "i1" })).state, "uploading");
  assert.equal(styleNow(picked, lists({ own: [file] })).state, "failed");
  assert.equal(ownStateOf(file), "failed");
  assert.match(ownFailure(file), /upload didn’t finish/);
  assert.equal(ownNeedsFile(file), true);
});

test("a chat keeps its own style, before the list is here and after", () => {
  assert.equal(isOwnSlug(SLUG), true);
  assert.equal(isOwnSlug("t-u-turn"), false);
  assert.equal(chatStyle(null, builtIn), undefined);
  assert.equal(chatStyle("quick-class", builtIn), builtIn[0]);
  const kept = chatStyle(SLUG, builtIn);
  const early = styleNow(kept, lists());
  assert.deepEqual([early.state, early.style.id, early.style.label], ["loading", SLUG, "Your style"]);
  const known = styleNow(kept, lists({ own: [mine({ ready: true })], ownFresh: true }));
  assert.deepEqual([known.state, known.style.id, known.style.label], ["ready", SLUG, "My style 1"]);
});

test("a removed style is said to be gone, only once the list was really read", () => {
  const kept = chatStyle(SLUG, builtIn);
  assert.equal(styleNow(kept, lists({ own: [], ownFresh: false })).state, "loading");
  const gone = styleNow(kept, lists({ own: [], ownFresh: true }));
  assert.deepEqual([gone.state, gone.style.id, gone.style.label], ["gone", SLUG, "Removed style"]);
  const team = chatStyle("t-bold", builtIn);
  assert.equal(styleNow(team, lists()).state, "loading");
  assert.deepEqual(styleNow(team, lists({ templates: [template], templatesReady: true })), { style: template });
  assert.equal(styleNow(team, lists({ templatesReady: true })).state, "gone");
});

test("a video waits for a style being made; a failed, removed or uploading one is said, never dropped", () => {
  for (const state of [undefined, "loading", "making", "ready"]) assert.equal(styleSendProblem(state), null);
  assert.match(styleSendProblem("failed"), /couldn’t be made/);
  assert.match(styleSendProblem("gone"), /was removed/);
  assert.match(styleSendProblem("uploading"), /still uploading/);
  assert.equal(progressOf("queued", WAITING_FOR_STYLE, null).detail, WAITING_FOR_STYLE);
});

test("another style on a finished video needs a new video", () => {
  assert.equal(styleNeedsNewVideo({ id: SLUG }, null), true);
  assert.equal(styleNeedsNewVideo({ id: SLUG }, "quick-class"), true);
  assert.equal(styleNeedsNewVideo({ id: SLUG }, SLUG), false);
  assert.equal(styleNeedsNewVideo(undefined, SLUG), false);
  assert.match(NEW_STYLE_NOTE, /new videos/);
});

const memory = (value) => {
  const data = new Map(value === undefined ? [] : [[DRAFT_STYLE_KEY, value]]);
  return { data, store: () => ({ getItem: (key) => data.get(key) ?? null, setItem: (key, next) => data.set(key, next), removeItem: (key) => data.delete(key) }) };
};

test("after a refresh the unsent message has its style again, in every state", () => {
  const { data, store } = memory();
  keepDraftStyle(store, "u1", draftStyleToKeep({ account: "u1", onStart: true, style: { id: SLUG, label: "My style 1", poster: "https://r/p.jpg", clip: "", own: true } }));
  assert.deepEqual(JSON.parse(data.get(DRAFT_STYLE_KEY)), { account: "u1", style: SLUG });
  const back = keptDraftStyle(store, "u1", builtIn);
  assert.equal(styleNow(back, lists()).state, "loading");
  assert.equal(styleNow(back, lists({ own: [mine()], ownFresh: true })).state, "making");
  assert.equal(styleNow(back, lists({ own: [mine({ ready: true })], ownFresh: true })).state, "ready");
  assert.equal(styleNow(back, lists({ own: [mine({ run: { status: "failed", step: null, failCode: "link_failed", site: "TikTok" } })], ownFresh: true })).state, "failed");
  assert.equal(styleNow(back, lists({ own: [], ownFresh: true })).state, "gone");
  keepDraftStyle(store, "u1", "quick-class");
  assert.equal(keptDraftStyle(store, "u1", builtIn), builtIn[0]);
});

test("the remembered style goes when it is cleared or replaced, New video starts, the message is sent, or the account changes", () => {
  const cases = {
    "removed, or New video": { account: "u1", onStart: true, style: undefined },
    "sent, or a chat was opened": { account: "u1", onStart: false, style: { id: SLUG } },
    "signed out": { account: undefined, onStart: true, style: { id: SLUG } },
  };
  for (const [name, now] of Object.entries(cases)) {
    const { data, store } = memory(JSON.stringify({ account: "u1", style: SLUG }));
    keepDraftStyle(store, now.account, draftStyleToKeep(now));
    assert.equal(data.size, 0, name);
  }
  const { data, store } = memory(JSON.stringify({ account: "u1", style: SLUG }));
  assert.equal(keptDraftStyle(store, "u2", builtIn), undefined);
  keepDraftStyle(store, "u1", draftStyleToKeep({ account: "u1", onStart: true, style: builtIn[0] }));
  assert.deepEqual([data.size, keptDraftStyle(store, "u1", builtIn)], [1, builtIn[0]]);
});

test("a pick, a chat and a style from Explore win over the remembered style", () => {
  assert.equal(bringsDraftStyleBack({ picked: false, at: "start" }), true);
  assert.equal(bringsDraftStyleBack({ picked: false, at: "away" }), true);
  assert.equal(bringsDraftStyleBack({ picked: true, at: "start" }), false);
  for (const at of ["chat", "edit", "style"]) assert.equal(bringsDraftStyleBack({ picked: false, at }), false, at);
});

test("blocked storage or rubbish in it remembers nothing and throws nothing", () => {
  const blocked = () => { throw new Error("SecurityError"); };
  assert.doesNotThrow(() => { keepDraftStyle(blocked, "u1", SLUG); keepDraftStyle(blocked, "u1", null); });
  assert.equal(keptDraftStyle(blocked, "u1", builtIn), undefined);
  for (const value of ["", "{", "null", "5", "[]", '"x"', '{"account":"u1"}', '{"account":"u1","style":7}', '{"account":"u1","style":"nope"}', '{"account":"u1","style":"t-<b>"}', `{"style":"${SLUG}"}`]) {
    assert.equal(keptDraftStyle(memory(value).store, "u1", builtIn), undefined, value);
  }
});

test("one link to a video site is found, alone or inside text", () => {
  const url = "https://www.instagram.com/reel/AbC_1-x/?igsh=1";
  assert.deepEqual(styleLinkIn(url), { raw: url, url, site: "Instagram" });
  assert.deepEqual(styleLinkIn(`make it like (${url}), please`), { raw: url, url, site: "Instagram" });
  assert.deepEqual(styleLinkIn("like youtube.com/shorts/abc."), { raw: "youtube.com/shorts/abc", url: "https://youtube.com/shorts/abc", site: "YouTube" });
  assert.equal(styleLinkIn(`${url} ${url}`).url, url);
  assert.equal(styleLinkIn(`see https://airveek.com/a and ${url}`).url, url);
  for (const none of ["", "no link", "https://example.com/video", "https://www.tiktok.com/", "me@x.com/a", "notyoutube.com/a", `${url} https://youtu.be/b`, "http://youtu.be/a"]) assert.equal(styleLinkIn(none), null, none);
});

test("the link leaves the message, the words stay", () => {
  const raw = "https://youtu.be/a";
  assert.equal(withoutLink(raw, raw), "");
  assert.equal(withoutLink(`make it like ${raw} but faster`, raw), "make it like but faster");
  assert.equal(withoutLink(`first line\n${raw}\nlast`, raw), "first line\nlast");
  assert.equal(withoutLink("no link here", raw), "no link here");
});

test("a new answer with the same files keeps the links on screen", () => {
  const before = [mine({ poster: "https://r/p.jpg?sig=1", loop: null })];
  const after = keepLinks(before, [mine({ poster: "https://r/p.jpg?sig=2", loop: "https://r/l.mp4?sig=2" }), mine({ id: "i2", poster: "https://r/2.jpg" })]);
  assert.deepEqual(after.map((item) => [item.poster, item.loop]), [["https://r/p.jpg?sig=1", "https://r/l.mp4?sig=2"], ["https://r/2.jpg", null]]);
  assert.equal(keepLinks(before, [mine({ poster: "https://r/new.jpg?sig=2" })])[0].poster, "https://r/new.jpg?sig=2");
});
