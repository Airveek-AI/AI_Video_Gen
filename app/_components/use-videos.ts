import { useCallback, useEffect, useState } from "react";
import { isActive } from "../_lib/video-rules";
import { listVideos, type Video } from "../_lib/videos";

// Two seconds while a video is being edited, four while one is only waiting in line.
const POLL_MS = 4000;
const EDITING_POLL_MS = 2000;
const none: Video[] = [];

type Listing = { owner: string; videos: Video[]; questions: boolean; failed: boolean };
type VideoList = { videos: Video[]; status: "loading" | "ready" | "error"; questions: boolean; refresh: () => void; forget: (ids: string[]) => void };

export function useVideos(userId: string | undefined): VideoList {
  const [listing, setListing] = useState<Listing | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  // Drops deleted videos at once, then reads the list again.
  const forget = useCallback((ids: string[]) => {
    setListing((previous) => previous ? { ...previous, videos: previous.videos.filter((video) => !ids.includes(video.id)) } : previous);
    setVersion((value) => value + 1);
  }, []);
  const current = listing && listing.owner === userId ? listing : null;
  const videos = current?.videos ?? none;
  const active = videos.some((video) => isActive(video.status));
  const editing = videos.some((video) => video.status === "processing");

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    listVideos(userId, controller.signal).then((loaded) => {
      if (!controller.signal.aborted) setListing({ owner: userId, videos: loaded.videos, questions: loaded.questions, failed: false });
    }).catch(() => {
      // A failed refresh keeps the last list; only a first failure shows the error.
      if (!controller.signal.aborted) {
        setListing((previous) => previous?.owner === userId ? previous : { owner: userId, videos: none, questions: false, failed: true });
      }
    });
    return () => controller.abort();
  }, [userId, version]);

  useEffect(() => {
    if (!userId || !active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, editing ? EDITING_POLL_MS : POLL_MS);
    return () => window.clearInterval(timer);
  }, [userId, active, editing, refresh]);

  useEffect(() => {
    if (!userId) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [userId, refresh]);

  if (!userId) return { videos: none, status: "ready", questions: true, refresh, forget };
  if (!current) return { videos: none, status: "loading", questions: true, refresh, forget };
  return { videos: current.videos, status: current.failed ? "error" : "ready", questions: current.questions, refresh, forget };
}
