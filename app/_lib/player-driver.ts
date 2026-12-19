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
