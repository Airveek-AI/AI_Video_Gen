export type VideoGroupKey = "today" | "yesterday" | "previous7" | "older";
export type VideoGroup<T> = { key: VideoGroupKey; label: string; videos: T[] };

const order: VideoGroupKey[] = ["today", "yesterday", "previous7", "older"];
const labels: Record<VideoGroupKey, string> = {
  today: "Today", yesterday: "Yesterday", previous7: "Previous 7 days", older: "Older",
};

// Local calendar days. "Previous 7 days" starts exactly seven calendar days before today.
export function groupVideos<T extends { createdAt: string }>(videos: readonly T[], now: Date): VideoGroup<T>[] {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const starts = {
    today: new Date(year, month, day).getTime(),
    yesterday: new Date(year, month, day - 1).getTime(),
    previous7: new Date(year, month, day - 7).getTime(),
  };
  const newestFirst = [...videos].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const keyOf = (createdAt: string): VideoGroupKey => {
    const time = Date.parse(createdAt);
    if (time >= starts.today) return "today";
    if (time >= starts.yesterday) return "yesterday";
    if (time >= starts.previous7) return "previous7";
    return "older";
  };

  return order
    .map((key) => ({ key, label: labels[key], videos: newestFirst.filter((video) => keyOf(video.createdAt) === key) }))
    .filter((group) => group.videos.length > 0);
}
