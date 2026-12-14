import { useCallback, useEffect, useState } from "react";
import { isActive } from "../_lib/video-rules";
import { listVideos, type Video } from "../_lib/videos";

const POLL_MS = 4000;
const none: Video[] = [];

type Listing = { owner: string; videos: Video[]; failed: boolean };
type VideoList = { videos: Video[]; status: "loading" | "ready" | "error"; refresh: () => void };

export function useVideos(userId: string | undefined): VideoList {
  const [listing, setListing] = useState<Listing | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  const current = listing && listing.owner === userId ? listing : null;
  const videos = current?.videos ?? none;
  const active = videos.some((video) => isActive(video.status));

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    listVideos(userId, controller.signal).then((loaded) => {
      if (!controller.signal.aborted) setListing({ owner: userId, videos: loaded, failed: false });
    }).catch(() => {
      // A failed refresh keeps the last list; only a first failure shows the error.
      if (!controller.signal.aborted) setListing((previous) => previous?.owner === userId ? previous : { owner: userId, videos: none, failed: true });
    });
    return () => controller.abort();
  }, [userId, version]);

  useEffect(() => {
    if (!userId || !active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [userId, active, refresh]);

  useEffect(() => {
    if (!userId) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [userId, refresh]);

  if (!userId) return { videos: none, status: "ready", refresh };
  if (!current) return { videos: none, status: "loading", refresh };
  return { videos: current.videos, status: current.failed ? "error" : "ready", refresh };
}
