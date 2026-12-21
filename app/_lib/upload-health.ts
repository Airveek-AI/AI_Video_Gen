// Pure rules for uploads that never finish, files that are not videos, and the dismissed tutorial card.

// An upload row with no progress for this long (60 min) is treated as failed. The database uses the same 60 minutes.
export const STALE_UPLOAD_MS = 60 * 60 * 1000;
export const STALE_UPLOAD_TEXT = "Upload didn’t finish. Delete it and upload again.";

export function isStaleUpload(status: string, lastActivity: string, now: number = Date.now()): boolean {
  if (status !== "uploading") return false;
  const at = Date.parse(lastActivity);
  return Number.isFinite(at) && now - at > STALE_UPLOAD_MS;
}

export const NOT_A_VIDEO_TEXT = "This file isn’t a video we can open. Try an MP4 or MOV.";
export const VIDEO_PROBE_MS = 10_000;

// True when the first bytes belong to a known video container: ftyp (MP4, MOV, M4V), EBML (WebM, MKV) or RIFF (AVI).
export function hasVideoMagic(head: Uint8Array): boolean {
  const at = (i: number, ...codes: number[]) => codes.every((code, n) => head[i + n] === code);
  if (head.length >= 8 && at(4, 0x66, 0x74, 0x79, 0x70)) return true;
  if (head.length >= 4 && at(0, 0x1a, 0x45, 0xdf, 0xa3)) return true;
  if (head.length >= 4 && at(0, 0x52, 0x49, 0x46, 0x46)) return true;
  return false;
}

// A file is refused only when the browser cannot read it AND its first bytes are not a known video container.
// A real video in a codec this browser cannot decode (HEVC, for one) passes.
export function shouldBlockVideo(probe: "ok" | "error" | "timeout", head: Uint8Array): boolean {
  return probe === "error" && !hasVideoMagic(head);
}

function probeVideo(file: File): Promise<"ok" | "error" | "timeout"> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const element = document.createElement("video");
    let done = false;
    const finish = (result: "ok" | "error" | "timeout") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      element.removeAttribute("src");
      element.load();
      URL.revokeObjectURL(url);
      resolve(result);
    };
    const timer = setTimeout(() => finish("timeout"), VIDEO_PROBE_MS);
    element.preload = "metadata";
    element.muted = true;
    element.onloadedmetadata = () => finish("ok");
    element.onerror = () => finish("error");
    element.src = url;
  });
}

// Browser check before an upload starts. Returns a plain message when the file should be refused, else null.
export async function videoFileProblem(file: File): Promise<string | null> {
  try {
    const probe = await probeVideo(file);
    if (probe !== "error") return null;
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    return shouldBlockVideo(probe, head) ? NOT_A_VIDEO_TEXT : null;
  } catch {
    return null;
  }
}

export const TUTORIAL_DISMISSED_KEY = "airveek.tutorial.dismissed";

type Store = Pick<Storage, "getItem" | "setItem">;

export function isTutorialDismissed(store: Store | null | undefined): boolean {
  try {
    return store?.getItem(TUTORIAL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissTutorial(store: Store | null | undefined): void {
  try {
    store?.setItem(TUTORIAL_DISMISSED_KEY, "1");
  } catch {
    // Private mode or a full store: the card simply returns next time.
  }
}
