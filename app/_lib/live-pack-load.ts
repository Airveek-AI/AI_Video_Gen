import { parseLivePack, type LivePack } from "./live-pack.ts";

type Get = (link: string, init: RequestInit) => Promise<Response>;

// Reads a version's live pack (one small file) and hands it over: null when it cannot be used. Returns the way to stop listening.
// Stopping does not abort the request. An abort rejects it, also for anything else that watches the page's requests (a browser
// extension, a monitoring script), and that showed up as an uncaught AbortError; the late answer is simply not used.
export function watchLivePack(link: string, id: string, onPack: (pack: LivePack | null) => void, get: Get = (url, init) => fetch(url, init)): () => void {
  let wanted = true;
  get(link, { credentials: "omit" })
    .then((response): Promise<unknown> => (response.ok ? response.json() : Promise.reject(new Error("pack"))))
    .then((raw) => {
      if (!wanted) return;
      const pack = parseLivePack(raw);
      onPack(pack && pack.id === id ? pack : null);
    }, () => { if (wanted) onPack(null); });
  return () => { wanted = false; };
}
