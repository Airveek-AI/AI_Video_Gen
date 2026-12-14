export type Put = (url: string, body: Blob, signal: AbortSignal, onProgress: (loaded: number) => void) => Promise<number>;

export type UploadPartsInput = {
  file: Blob;
  partSize: number;
  urls: readonly string[];
  resign: () => Promise<readonly string[]>;
  signal: AbortSignal;
  onBytes: (bytes: number) => void;
  put?: Put;
  retryMs?: readonly number[];
};

export const PART_RETRY_MS = [1000, 3000, 8000, 15000];
const CONCURRENCY = 3;

const abortError = () => new DOMException("Upload cancelled.", "AbortError");
const retryable = (status: number) => status === 0 || status === 408 || status === 429 || status >= 500;

export const putBlob: Put = (url, body, signal, onProgress) => new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest();
  const cancel = () => xhr.abort();
  const done = () => signal.removeEventListener("abort", cancel);
  xhr.open("PUT", url);
  xhr.upload.onprogress = (event) => onProgress(event.loaded);
  xhr.onload = () => {
    done();
    resolve(xhr.status);
  };
  xhr.onerror = () => {
    done();
    reject(new Error("Network error."));
  };
  xhr.onabort = () => {
    done();
    reject(abortError());
  };
  signal.addEventListener("abort", cancel, { once: true });
  xhr.send(body);
});

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(abortError());
  const cancel = () => {
    clearTimeout(timer);
    reject(abortError());
  };
  const timer = setTimeout(() => {
    signal.removeEventListener("abort", cancel);
    resolve();
  }, ms);
  signal.addEventListener("abort", cancel, { once: true });
});

export async function uploadParts({ file, partSize, urls, resign, signal, onBytes, put = putBlob, retryMs = PART_RETRY_MS }: UploadPartsInput): Promise<void> {
  if (signal.aborted) throw abortError();
  const count = Math.ceil(file.size / partSize);
  if (urls.length !== count) throw new Error("Upload plan does not match the file.");

  let current = [...urls];
  let generation = 0;
  let renewal: Promise<void> | undefined;
  // Parts that failed with the same links share one resign; a part that saw an older generation just retries.
  const renew = (seen: number) => {
    if (seen !== generation) return Promise.resolve();
    renewal ??= resign().then((next) => {
      if (next.length !== count) throw new Error("Upload plan does not match the file.");
      current = [...next];
      generation += 1;
      renewal = undefined;
    });
    return renewal;
  };

  const sent = new Array<number>(count).fill(0);
  const report = () => onBytes(sent.reduce((sum, bytes) => sum + bytes, 0));
  // Stops every part in flight when one fails for good, so the first error is the one reported.
  const stop = new AbortController();
  const stopOnAbort = () => stop.abort();
  signal.addEventListener("abort", stopOnAbort, { once: true });

  const sendPart = async (index: number) => {
    const start = index * partSize;
    const body = file.slice(start, Math.min(file.size, start + partSize));
    let attempt = 0;
    let refreshed = false;
    for (;;) {
      if (stop.signal.aborted) throw abortError();
      const seen = generation;
      const url = current[index];
      sent[index] = 0;
      report();
      let status: number;
      try {
        status = await put(url, body, stop.signal, (loaded) => {
          sent[index] = loaded;
          report();
        });
      } catch {
        if (stop.signal.aborted) throw abortError();
        status = 0;
      }
      if (status >= 200 && status < 300) {
        sent[index] = body.size;
        report();
        return;
      }
      if (status === 403) {
        if (refreshed) throw new Error("Upload link refused twice.");
        refreshed = true;
        await renew(seen);
        continue;
      }
      if (!retryable(status) || attempt >= retryMs.length) throw new Error(`Upload part failed with ${status}.`);
      await pause(retryMs[attempt], stop.signal);
      attempt += 1;
    }
  };

  let next = 0;
  const worker = async () => {
    while (next < count) {
      const index = next;
      next += 1;
      await sendPart(index);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, count) }, worker));
  } catch (error) {
    stop.abort();
    throw error;
  } finally {
    signal.removeEventListener("abort", stopOnAbort);
  }
}
