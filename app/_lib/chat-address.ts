import { chatIdOf } from "./video-chats.ts";
import type { Video } from "./videos";

// The address of the editor page and what is on its screen, kept in step. The site is a static export, so a chat's address is a query:
// `/` the start screen, `/?chat=<id of the chat's first video>` a chat, `/?edit=<version id>` the editor open on a version, and
// `/?style_source=<share id>&style=<style id>` the start screen with a style from Explore (it ends on `/`).
// `decideAddress` is the only place that says which of the two follows the other. ChatAddress (chat-address.tsx) carries it out.

// "away" is any other page. The profile page (`over`) is drawn over the editor, so closing it comes back to what was open.
export type Address = { at: "start" } | { at: "chat"; id: string } | { at: "edit"; id: string } | { at: "style"; source: string; style: string | null } | { at: "away"; over: boolean };
// What the page shows. A file on its way that has no id yet still reads as "start".
export type Screen = { at: "start" } | { at: "chat"; id: string } | { at: "edit"; id: string; chat: string };

const start = { at: "start" } as const;

export function parseAddress(path: string, search: string, overPath: string): Address {
  const page = path.replace(/\/+$/, "");
  if (page !== "") return { at: "away", over: page === overPath };
  const params = new URLSearchParams(search);
  const source = params.get("style_source");
  if (source) return { at: "style", source, style: params.get("style") };
  const edit = params.get("edit");
  if (edit) return { at: "edit", id: edit };
  const chat = params.get("chat");
  return chat ? { at: "chat", id: chat } : start;
}

export type Place = Exclude<Address, { at: "away" | "style" }>;
export const placeOf = (screen: Screen): Place => (screen.at === "edit" ? { at: "edit", id: screen.id } : screen);
export const hrefOf = (place: Place): string => (place.at === "start" ? "/" : `/?${place.at}=${encodeURIComponent(place.id)}`);

export function sameAddress(a: Address, b: Address): boolean {
  if (a.at === "away") return b.at === "away" && a.over === b.over;
  if (a.at === "style") return b.at === "style" && a.source === b.source && a.style === b.style;
  return a.at === b.at && (a.at === "start" || a.id === (b as { id: string }).id);
}

export type Known = { chatOf: (id: string) => string | null; editOf: (id: string) => string | null };

// Finds the chat an id belongs to. `kept` are chats the list may not have yet: the one being uploaded and those made on this page.
// `edit` takes a version the editor can open: a finished one, or the one it shows early (`earlyId`).
export function knownOf(videos: readonly Pick<Video, "id" | "root" | "status">[], kept: ReadonlySet<string>, earlyId: string | null): Known {
  return {
    chatOf: (id) => {
      if (kept.has(id) || videos.some((video) => chatIdOf(video) === id)) return id;
      const version = videos.find((video) => video.id === id);
      return version ? chatIdOf(version) : null;
    },
    editOf: (id) => {
      const version = videos.find((video) => video.id === id && (video.status === "done" || (video.status === "processing" && video.id === earlyId)));
      return version ? chatIdOf(version) : null;
    },
  };
}

export type AddressInput = Known & {
  here: Address;
  // The address the last decision left behind. When `here` is another one, the visitor moved: a load, a link, Back or Forward.
  seen: Address | null;
  screen: Screen;
  // The creator just opened something (a chat, the editor, New Video): it gets its own step in the history.
  acted: boolean;
  // The account signed out or changed since the last decision.
  switched: boolean;
  // Signed in, and the list of videos is here.
  ready: boolean;
  uploading: boolean;
  // The chat of a video being made, on a fresh visit that has not opened anything yet.
  active: string | null;
  // The address this history step was opened from, when this page opened it.
  from: string | null;
};

export type Decision = {
  show?: Screen;
  style?: { source: string; style: string | null };
  // "back" is a step back in the history: the step before this one already has that address.
  write?: { how: "push" | "replace" | "back"; to: Place };
  // The address cannot be judged yet (signed out, or the list is loading): it stays, and is looked at again.
  hold?: true;
};

const write = (here: Address, to: Place, how: "push" | "replace"): Pick<Decision, "write"> => (sameAddress(here, to) ? {} : { write: { how, to } });

export function decideAddress(input: AddressInput): Decision {
  const { here, seen, screen, ready, chatOf, editOf } = input;
  const target = placeOf(screen);
  // Nothing of the previous account stays on screen or in the address.
  if (input.switched) return { show: start, ...(here.at === "away" ? {} : write(here, start, "replace")) };
  if (here.at === "away") {
    if (input.acted) return { write: { how: "push", to: target } };
    return here.over && input.active && screen.at === "start" ? { show: { at: "chat", id: input.active } } : {};
  }
  if (input.acted) return write(here, target, "push");

  const moved = seen === null || !sameAddress(here, seen);
  // A file on its way keeps its chat on screen. A new step puts the address back and leaves the step the visitor went to as it was.
  if (moved && input.uploading) return write(here, target, here.at === "style" ? "replace" : "push");
  if (here.at === "style") return { style: { source: here.source, style: here.style }, show: start, write: { how: "replace", to: start } };

  const closedOver = here.at === "start" && seen?.at === "away" && seen.over;
  if (moved && !closedOver && !sameAddress(here, target)) {
    // The address leads.
    if (here.at === "start") return { show: start };
    if (!ready) return { hold: true };
    const edited = here.at === "edit" ? editOf(here.id) : null;
    if (edited !== null) return { show: { at: "edit", id: here.id, chat: edited } };
    const chat = chatOf(here.id);
    const show: Screen = chat === null ? start : { at: "chat", id: chat };
    return { show, ...write(here, show, "replace") };
  }

  // The screen leads. What it shows may be gone (deleted here or on another device).
  let next = screen;
  if (ready && screen.at !== "start" && (screen.at === "chat" || editOf(screen.id) === null)) {
    const chat = chatOf(screen.id) ?? (screen.at === "edit" ? chatOf(screen.chat) : null);
    next = chat === null ? start : { at: "chat", id: chat };
  } else if (screen.at === "start" && here.at === "start" && input.active) next = { at: "chat", id: input.active };
  const place = placeOf(next);
  const change = write(here, place, "replace");
  // Closing the editor goes back to the chat it was opened from, so Back does not have to pass the same chat twice.
  if (change.write && here.at === "edit" && place.at === "chat" && input.from === hrefOf(place)) change.write.how = "back";
  return { ...(sameScreen(next, screen) ? {} : { show: next }), ...change };
}

const sameScreen = (a: Screen, b: Screen) => sameAddress(placeOf(a), placeOf(b));
