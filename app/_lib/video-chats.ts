import type { Video } from "./videos";

export type Chat = { id: string; title: string; videos: Video[]; newest: Video };

// A chat is the first version and every version made from it. Its id is the root's id.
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

// The video and every version made from it, directly or through other versions.
export function branchOf(videos: readonly Pick<Video, "id" | "parent">[], id: string): string[] {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const video of videos) {
      if (video.parent !== null && ids.has(video.parent) && !ids.has(video.id)) {
        ids.add(video.id);
        grew = true;
      }
    }
  }
  return [...ids];
}
