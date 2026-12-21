// What the editor needs from whatever plays the film: the preview video, or the live player in its sandbox.
// Each player registers one of these; the editor's seek, play and pause go through it.
export type PlayerDriver = {
  play: () => Promise<void>;
  pause: () => void;
  paused: () => boolean;
  time: () => number;
  // `fast` is a quicker, less exact move (dragging the playhead).
  seek: (seconds: number, fast?: boolean) => void;
  // The length of the film, or null while it is not known.
  duration: () => number | null;
};

export function videoDriver(element: HTMLVideoElement): PlayerDriver {
  return {
    play: () => element.play(),
    pause: () => element.pause(),
    paused: () => element.paused,
    time: () => element.currentTime,
    seek: (seconds, fast = false) => {
      if (fast && typeof element.fastSeek === "function") element.fastSeek(seconds);
      else element.currentTime = seconds;
    },
    duration: () => (Number.isFinite(element.duration) ? element.duration : null),
  };
}

// A play the viewer started that the browser refuses at once cannot be fixed by another tap (the live player is not allowed to make
// sound here): the preview video plays instead. `startedAt` is when that play was started (0 when none was).
export const BLOCKED_SOON_MS = 2000;
export const blockedSoon = (startedAt: number, now: number): boolean => startedAt > 0 && now - startedAt >= 0 && now - startedAt < BLOCKED_SOON_MS;

// What the preview video reports to the editor: its time and whether it plays.
export type VideoReport = { onTime: (seconds: number) => void; onPlaying: (playing: boolean) => void };
type FollowedVideo = Pick<HTMLVideoElement, "currentTime" | "paused" | "ended" | "addEventListener" | "removeEventListener"> &
  Partial<Pick<HTMLVideoElement, "requestVideoFrameCallback" | "cancelVideoFrameCallback">>;

// Keeps the editor's clock and Play button on one video element: each painted frame when the browser can say so, else the media
// clock. It says at once whether the element plays, so an element that replaces another (the live player handing back to the
// preview video) never leaves a stale "playing". Returns the way to let go; call it before following another element.
export function followVideo(element: FollowedVideo, report: VideoReport, onPlay: () => void = () => {}): () => void {
  let frameHandle = 0;
  let rafHandle = 0;
  let stopped = false;
  const withFrames = typeof element.requestVideoFrameCallback === "function";
  const playing = () => !element.paused && !element.ended;
  const onFrame = () => {
    if (stopped) return;
    report.onTime(element.currentTime);
    frameHandle = element.requestVideoFrameCallback!(onFrame);
  };
  const tick = () => {
    rafHandle = 0;
    if (stopped) return;
    report.onTime(element.currentTime);
    if (playing()) rafHandle = requestAnimationFrame(tick);
  };
  const startTicks = () => { if (!withFrames && !rafHandle) rafHandle = requestAnimationFrame(tick); };
  const onPlayEvent = () => {
    report.onPlaying(true);
    onPlay();
    startTicks();
  };
  const onPause = () => {
    report.onPlaying(false);
    report.onTime(element.currentTime);
  };
  const onSeeked = () => report.onTime(element.currentTime);
  report.onPlaying(playing());
  if (playing()) startTicks();
  if (withFrames) frameHandle = element.requestVideoFrameCallback!(onFrame);
  element.addEventListener("play", onPlayEvent);
  element.addEventListener("pause", onPause);
  element.addEventListener("ended", onPause);
  element.addEventListener("seeked", onSeeked);
  element.addEventListener("timeupdate", onSeeked);
  return () => {
    stopped = true;
    if (withFrames) element.cancelVideoFrameCallback?.(frameHandle);
    if (rafHandle) cancelAnimationFrame(rafHandle);
    element.removeEventListener("play", onPlayEvent);
    element.removeEventListener("pause", onPause);
    element.removeEventListener("ended", onPause);
    element.removeEventListener("seeked", onSeeked);
    element.removeEventListener("timeupdate", onSeeked);
  };
}
