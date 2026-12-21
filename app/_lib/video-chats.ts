import type { VideoQuality } from "./video-rules";
import type { Video } from "./videos";

export type Chat = { id: string; title: string; videos: Video[]; newest: Video };

// A chat is the first version, every version made from it, and every new upload sent in it. Its id is the root's id.
export function chatIdOf(video: Pick<Video, "id" | "root">): string {
  return video.root ?? video.id;
}

// One chat per root, versions oldest first. A chat whose first version fell outside the list takes its title from the oldest version it has.
export function chatsOf(videos: readonly Video[]): Chat[] {
  const groups = new Map<string, Video[]>();
  for (const video of videos) {
    const id = chatIdOf(video);
    groups.set(id, [...(groups.get(id) ?? []), video]);
  }
  return [...groups].map(([id, items]) => {
    const videosOldestFirst = [...items].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const newest = videosOldestFirst[videosOldestFirst.length - 1]!;
    return { id, title: videosOldestFirst[0]!.title, videos: videosOldestFirst, newest };
  });
}

// The version a change starts from: the newest finished one, so a failed change can be tried again.
// None while something in the chat is in line or being edited, or when that version cannot be changed any more.
export function changeBase<T extends Pick<Video, "status" | "changeable">>(chatVideos: readonly T[], uploading: boolean): T | undefined {
  if (uploading || chatVideos.some((video) => video.status === "queued" || video.status === "processing")) return undefined;
  const newest = chatVideos.findLast((video) => video.status === "done");
  return newest?.changeable ? newest : undefined;
}

// Finished versions count from 1, the root. Zero for a video that is not a finished version of the chat.
export function versionNumber(video: Pick<Video, "id">, chat: Pick<Chat, "videos">): number {
  return chat.videos.filter((item) => item.status === "done").findIndex((item) => item.id === video.id) + 1;
}

// Whether a change can start from this version now: it is finished and changeable, and nothing in the chat is in line,
// being edited or uploading. This matches what the server accepts.
export function canChangeFrom(chatVideos: readonly Pick<Video, "id" | "status" | "changeable">[], id: string, uploading: boolean): boolean {
  if (uploading || chatVideos.some((video) => video.status === "queued" || video.status === "processing")) return false;
  return chatVideos.some((video) => video.id === id && video.status === "done" && video.changeable);
}

export type VersionRow<T> = { video: T; number: number; request: string };

// Every version of a chat, newest first. Finished versions are numbered from 1 in the order they were made; one that is not finished has no number yet.
// The request is what the creator asked for; the first version without one reads "First edit".
export function versionRows<T extends Pick<Video, "id" | "status" | "parent" | "prompt">>(chatVideos: readonly T[]): VersionRow<T>[] {
  const done = chatVideos.filter((video) => video.status === "done");
  return chatVideos.filter((video) => video.status !== "uploading").map((video) => ({
    video,
    number: done.findIndex((item) => item.id === video.id) + 1,
    request: video.parent === null && !video.prompt.trim() ? "First edit" : video.prompt.trim() || "Change",
  })).reverse();
}

// What the next message in a chat starts with unless the creator changes it: the style and quality of the newest video,
// and the answers to the first questions from the newest upload that has them (a change has none of its own).
export type ChatDefaults = { style: string | null; quality: VideoQuality; answers: Record<string, string> };
const FIRST_KEYS = ["goal", "look", "length"];

export function chatDefaults(chatVideos: readonly Pick<Video, "style" | "quality" | "parent" | "answers">[]): ChatDefaults | undefined {
  const newest = chatVideos.at(-1);
  if (!newest) return undefined;
  const answered = chatVideos.findLast((video) => video.parent === null && FIRST_KEYS.some((key) => key in video.answers));
  const answers = Object.fromEntries(FIRST_KEYS.filter((key) => answered && key in answered.answers).map((key) => [key, answered!.answers[key]!]));
  return { style: newest.style, quality: newest.quality, answers };
}

// The video and every version made from it, directly or through other versions. For a chat's first video, also every
// upload sent in the chat: deleting it deletes the whole chat.
export function branchOf(videos: readonly Pick<Video, "id" | "parent" | "root">[], id: string): string[] {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const video of videos) {
      const linked = (video.parent !== null && ids.has(video.parent)) || (video.root !== null && ids.has(video.root));
      if (linked && !ids.has(video.id)) {
        ids.add(video.id);
        grew = true;
      }
    }
  }
  return [...ids];
}

// The newest change made from version `baseId` when it failed; undefined when it is still being made, was made, or there is none.
// A change from another version, or an older failure that was tried again since, does not count. `pending` is the id a change has
// before the server gave it one.
export function failedChangeOf<T extends Pick<Video, "id" | "parent" | "status">>(chatVideos: readonly T[], baseId: string | undefined, pending = "pending"): T | undefined {
  if (!baseId) return undefined;
  const last = chatVideos.findLast((video) => video.parent === baseId && video.id !== pending);
  return last?.status === "failed" ? last : undefined;
}

// What the editor does when the change being made has just finished (`was` busy, now not). The version shown early from its live
// preview gets its final file in place: said once. A creator still on the version the change was made from (`fromId`) is taken to
// the new version ("open": results panel, auto-play, glow). One who opened another version meanwhile stays there and is offered the
// new one with a button ("offer"), which gives the same result when pressed.
export type ChangeFinish = { kind: "final-ready" } | { kind: "open"; id: string } | { kind: "offer"; id: string } | null;
export function changeFinished({ was, busy, openId, earlyId, newestDoneId, fromId }: {
  was: boolean; busy: boolean; openId: string | null; earlyId: string | null; newestDoneId: string | null; fromId: string | null;
}): ChangeFinish {
  if (!was || busy) return null;
  if (earlyId !== null && earlyId === openId && newestDoneId === openId) return { kind: "final-ready" };
  if (!openId || !newestDoneId || newestDoneId === openId) return null;
  return { kind: fromId !== null && fromId === openId ? "open" : "offer", id: newestDoneId };
}
