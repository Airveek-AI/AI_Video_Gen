import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decideAddress, hrefOf, knownOf, parseAddress, sameAddress } from "../app/_lib/chat-address.ts";

const START = { at: "start" };
const chat = (id) => ({ at: "chat", id });
const edit = (id) => ({ at: "edit", id });
const editing = (id, of) => ({ at: "edit", id, chat: of });
const video = (id, root = null, status = "done") => ({ id, root, status });
// Chat a has versions a, a2 and a failed a3; chat b has one video.
const VIDEOS = [video("a"), video("a2", "a"), video("a3", "a", "failed"), video("b")];
const known = (videos = VIDEOS, kept = [], early = null) => knownOf(videos, new Set(kept), early);
const decide = (input) => decideAddress({
  here: START, seen: START, screen: START, acted: false, switched: false, ready: true, uploading: false, active: null, from: null, ...known(), ...input,
});
const write = (how, to) => ({ write: { how, to } });

test("addresses are read and written: chat, editor, style from Explore, other pages", () => {
  const read = (path, search = "") => parseAddress(path, search, "/profile/settings");
  assert.deepEqual(read("/"), START);
  assert.deepEqual(read("/", "?utm_source=x"), START);
  assert.deepEqual(read("/", "?chat="), START);
  assert.deepEqual(read("/", "?chat=a"), chat("a"));
  assert.deepEqual(read("/", "?edit=a2"), edit("a2"));
  assert.deepEqual(read("/", "?chat=a&edit=a2"), edit("a2"), "the editor is the more exact one");
  assert.deepEqual(read("/", "?style_source=s&style=neon"), { at: "style", source: "s", style: "neon" });
  assert.deepEqual(read("/explore/"), { at: "away", over: false });
  assert.deepEqual(read("/profile/settings/"), { at: "away", over: true });
  assert.equal(hrefOf(START), "/");
  assert.equal(hrefOf(chat("a b")), "/?chat=a%20b");
  assert.equal(hrefOf(edit("a2")), "/?edit=a2");
  assert.equal(sameAddress(chat("a"), edit("a")), false);
});

test("1. closing the editor lands on its chat: a step back when it was opened from there, a replace after a direct load", () => {
  const closed = { here: edit("a2"), seen: edit("a2"), screen: chat("a") };
  assert.deepEqual(decide({ ...closed, from: "/?chat=a" }), write("back", chat("a")));
  assert.deepEqual(decide(closed), write("replace", chat("a")));
  assert.deepEqual(decide({ ...closed, from: "/?chat=b" }), write("replace", chat("a")));
  // The step back has been made: nothing is left to do.
  assert.deepEqual(decide({ here: chat("a"), seen: edit("a2"), screen: chat("a") }), {});
});

test("1. opening the editor is a step; landing on the new version replaces it; old ?edit= links open chat and editor", () => {
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), screen: editing("a", "a"), acted: true }), write("push", edit("a")));
  assert.deepEqual(decide({ here: edit("a"), seen: edit("a"), screen: editing("a2", "a") }), write("replace", edit("a2")));
  assert.deepEqual(decide({ here: edit("a2"), seen: null }), { show: editing("a2", "a") });
});

test("2. a new video: the address waits for the id, then is replaced; a change keeps the chat's address", () => {
  assert.deepEqual(decide({ uploading: true }), {}, "no id yet");
  assert.deepEqual(decide({ uploading: true, screen: chat("new"), ...known(VIDEOS, ["new"]) }), write("replace", chat("new")));
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), screen: chat("a"), ...known([...VIDEOS, video("a4", "a", "queued")]) }), {});
  // The upload failed or was cancelled: its chat is gone from the screen.
  assert.deepEqual(decide({ here: chat("new"), seen: chat("new"), screen: START }), write("replace", START));
});

test("3. a sidebar pick and New Video are steps, also from Explore; picking the open chat is not", () => {
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), screen: chat("b"), acted: true }), write("push", chat("b")));
  assert.deepEqual(decide({ here: { at: "away", over: false }, seen: { at: "away", over: false }, screen: chat("b"), acted: true }), write("push", chat("b")));
  assert.deepEqual(decide({ here: { at: "away", over: false }, seen: { at: "away", over: false }, acted: true }), write("push", START));
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), acted: true }), write("push", START));
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), screen: chat("a"), acted: true }), {});
  assert.deepEqual(decide({ acted: true }), {}, "New Video on the start screen");
  // A pick wins over an address that is still waiting for the list.
  assert.deepEqual(decide({ here: chat("x"), seen: null, ready: false, acted: true }), write("push", START));
});

test("4. Back and Forward: the screen follows the address, and / never opens a video by itself again", () => {
  assert.deepEqual(decide({ here: chat("a"), seen: chat("b"), screen: chat("b") }), { show: chat("a") });
  assert.deepEqual(decide({ here: START, seen: chat("a"), screen: chat("a") }), { show: START });
  assert.deepEqual(decide({ here: edit("a2"), seen: chat("a"), screen: chat("a") }), { show: editing("a2", "a") });
  assert.deepEqual(decide({ here: chat("a"), seen: edit("a2"), screen: editing("a2", "a") }), { show: chat("a") });
  assert.deepEqual(decide({ here: START, seen: chat("a"), screen: START }), {}, "settled, with no active video given");
  // Other pages leave the address alone, and the way back shows what the address says.
  assert.deepEqual(decide({ here: { at: "away", over: false }, seen: chat("a"), screen: chat("a") }), {});
  assert.deepEqual(decide({ here: chat("a"), seen: { at: "away", over: false }, screen: chat("a") }), {});
  assert.deepEqual(decide({ here: START, seen: { at: "away", over: false }, screen: chat("a") }), { show: START });
});

test("closing the profile page, which lies over the editor, brings back what was open", () => {
  const over = { at: "away", over: true };
  assert.deepEqual(decide({ here: START, seen: over, screen: chat("a") }), write("replace", chat("a")));
  assert.deepEqual(decide({ here: START, seen: over, screen: editing("a2", "a") }), write("replace", edit("a2")));
  assert.deepEqual(decide({ here: START, seen: over }), {});
});

test("5. a fresh visit to / opens the video being made and replaces the address; ?chat= and ?edit= win over it", () => {
  assert.deepEqual(decide({ active: "b" }), { show: chat("b"), ...write("replace", chat("b")) });
  assert.deepEqual(decide({ seen: null, active: "b" }), { show: chat("b"), ...write("replace", chat("b")) });
  assert.deepEqual(decide({ here: chat("a"), seen: null, active: "b" }), { show: chat("a") });
  assert.deepEqual(decide({ here: edit("a2"), seen: null, active: "b" }), { show: editing("a2", "a") });
  assert.deepEqual(decide({ here: chat("gone"), seen: null, active: "b" }), { show: START, ...write("replace", START) });
  assert.deepEqual(decide({ here: { at: "away", over: false }, seen: null, active: "b" }), {}, "not from Explore");
});

test("6. signed out or still loading: the address waits, then opens; signing out or another account ends on /", () => {
  assert.deepEqual(decide({ here: chat("a"), seen: null, ready: false }), { hold: true });
  assert.deepEqual(decide({ here: edit("a2"), seen: null, ready: false }), { hold: true });
  assert.deepEqual(decide({ here: chat("a"), seen: null }), { show: chat("a") });
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), ready: false, switched: true }), { show: START, ...write("replace", START) });
  assert.deepEqual(decide({ here: edit("a2"), seen: edit("a2"), screen: editing("a2", "a"), switched: true }), { show: START, ...write("replace", START) });
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), ready: false, switched: true, uploading: true }), { show: START, ...write("replace", START) });
  assert.deepEqual(decide({ here: { at: "away", over: false }, seen: { at: "away", over: false }, switched: true }), { show: START }, "Explore stays open");
});

test("7. an unknown, deleted or foreign id goes to / once the list is here; a chat made here never does", () => {
  const gone = { show: START, ...write("replace", START) };
  assert.deepEqual(decide({ here: chat("x"), seen: null }), gone);
  assert.deepEqual(decide({ here: edit("x"), seen: null }), gone);
  assert.deepEqual(decide({ here: chat("x"), seen: chat("x"), screen: chat("x") }), gone, "deleted on another device while open");
  const behind = known(VIDEOS, ["new"]);
  assert.deepEqual(decide({ here: chat("new"), seen: chat("new"), screen: chat("new"), ...behind }), {});
  assert.deepEqual(decide({ here: chat("new"), seen: START, ...behind }), { show: chat("new") }, "Forward to it");
  // A version's own id finds its chat, and a version the editor cannot open shows the chat.
  assert.deepEqual(decide({ here: chat("a2"), seen: null }), { show: chat("a"), ...write("replace", chat("a")) });
  assert.deepEqual(decide({ here: edit("a3"), seen: null }), { show: chat("a"), ...write("replace", chat("a")) });
  assert.deepEqual(decide({ here: edit("a2"), seen: edit("a2"), screen: editing("a2", "a"), ...known([video("a")]) }), { show: chat("a"), ...write("replace", chat("a")) });
});

test("7. the version shown early, while it is still being made, may stay open", () => {
  const videos = [video("a"), video("a2", "a", "processing")];
  assert.equal(known(videos).editOf("a2"), null);
  assert.equal(known(videos, [], "a2").editOf("a2"), "a");
});

test("8. Back or Forward during an upload puts the address back and keeps the chat", () => {
  const busy = { uploading: true, screen: chat("new"), ...known(VIDEOS, ["new"]) };
  assert.deepEqual(decide({ ...busy, here: START, seen: chat("new") }), write("push", chat("new")));
  assert.deepEqual(decide({ ...busy, here: chat("a"), seen: chat("new") }), write("push", chat("new")));
  assert.deepEqual(decide({ here: chat("a"), seen: START, uploading: true }), write("push", START), "no id yet");
  assert.deepEqual(decide({ ...busy, here: { at: "style", source: "s", style: null }, seen: { at: "away", over: false } }), write("replace", chat("new")));
  assert.deepEqual(decide({ ...busy, here: chat("new"), seen: { at: "away", over: false } }), {});
});

test("9. deleting the open chat ends on /; versions whose first video is gone still resolve by their chat id", () => {
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), screen: START, ...known([video("b")]) }), write("replace", START));
  const rest = known([video("a2", "a"), video("b")]);
  assert.equal(rest.chatOf("a"), "a");
  assert.deepEqual(decide({ here: chat("a"), seen: chat("a"), screen: chat("a"), ...rest }), {});
  assert.deepEqual(decide({ here: chat("a"), seen: null, ...rest }), { show: chat("a") });
});

test("10. a style from Explore is taken once and ends on /, signed in or not", () => {
  const here = { at: "style", source: "s", style: "neon" };
  const taken = { style: { source: "s", style: "neon" }, show: START, ...write("replace", START) };
  assert.deepEqual(decide({ here, seen: null, ready: false }), taken);
  assert.deepEqual(decide({ here, seen: { at: "away", over: false }, screen: chat("a"), active: "b" }), taken);
});

// Carries decisions out as ChatAddress does and expects them to come to rest.
function settle(input) {
  let state = { here: START, seen: START, screen: START, ...input };
  const trail = [];
  for (let round = 0; round < 6; round++) {
    const made = decide(state);
    if (made.hold) return { ...state, trail };
    trail.push(...(made.write ? [`${made.write.how} ${hrefOf(made.write.to)}`] : []));
    const here = made.write ? made.write.to : state.here;
    if (!made.write && !made.show) return { ...state, trail };
    state = { ...state, here, seen: made.write ? here : state.here, screen: made.show ?? state.screen, acted: false, switched: false, active: null };
  }
  throw new Error(`does not come to rest: ${trail.join(", ")}`);
}

test("11. every address and screen comes to rest with at most one write, and then they agree", () => {
  const places = [START, chat("a"), chat("a2"), chat("b"), chat("x"), edit("a"), edit("a2"), edit("a3"), edit("x"), { at: "style", source: "s", style: null }];
  const screens = [START, chat("a"), chat("b"), chat("x"), editing("a", "a"), editing("a3", "a"), editing("x", "x")];
  let count = 0;
  for (const here of places) for (const seen of [null, ...places, { at: "away", over: false }, { at: "away", over: true }]) for (const screen of screens)
    for (const flags of [{}, { acted: true }, { switched: true }, { uploading: true }, { active: "b" }]) {
      const end = settle({ here, seen, screen, ...flags });
      assert.ok(end.trail.length <= (flags.acted || flags.uploading ? 2 : 1), `${JSON.stringify({ here, seen, screen, flags })}: ${end.trail}`);
      assert.equal(hrefOf(end.here), hrefOf(end.screen.at === "edit" ? edit(end.screen.id) : end.screen));
      count += 1;
    }
  assert.ok(count > 4000);
});

test("only ChatAddress moves the address: the editor and its state hold no router calls", () => {
  for (const file of ["editor.tsx", "use-chat-editor.ts"]) {
    const source = readFileSync(new URL(`../app/_components/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /useRouter|router\.|history\.(push|replace)State/, file);
  }
});
