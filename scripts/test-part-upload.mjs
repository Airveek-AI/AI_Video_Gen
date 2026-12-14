import assert from "node:assert/strict";
import { test } from "node:test";
import { uploadParts } from "../app/_lib/part-upload.ts";

const bytes = (size) => Uint8Array.from({ length: size }, (_, index) => index % 251);
const fileOf = (size) => new Blob([bytes(size)]);
const pause = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new DOMException("aborted", "AbortError"));
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => {
    clearTimeout(timer);
    reject(new DOMException("aborted", "AbortError"));
  }, { once: true });
});
const urlsFor = (count, prefix = "old") => Array.from({ length: count }, (_, index) => `${prefix}-${index}`);

test("every part is sent once with its own byte range", async () => {
  const size = 10;
  const seen = [];
  const put = async (url, body) => {
    seen.push({ url, text: [...new Uint8Array(await body.arrayBuffer())] });
    return 200;
  };
  const progress = [];
  await uploadParts({
    file: fileOf(size), partSize: 4, urls: urlsFor(3), resign: async () => assert.fail("no resign"),
    signal: new AbortController().signal, onBytes: (bytes) => progress.push(bytes), put, retryMs: [],
  });
  seen.sort((a, b) => a.url.localeCompare(b.url));
  assert.deepEqual(seen.map((part) => part.url), ["old-0", "old-1", "old-2"]);
  assert.deepEqual(seen[0].text, [...bytes(size).slice(0, 4)]);
  assert.deepEqual(seen[1].text, [...bytes(size).slice(4, 8)]);
  assert.deepEqual(seen[2].text, [...bytes(size).slice(8, 10)]);
});

test("never more than three parts run at once", async () => {
  let running = 0;
  let peak = 0;
  const put = async () => {
    running += 1;
    peak = Math.max(peak, running);
    await pause(5);
    running -= 1;
    return 200;
  };
  await uploadParts({
    file: fileOf(20), partSize: 2, urls: urlsFor(10), resign: async () => [], signal: new AbortController().signal,
    onBytes: () => {}, put, retryMs: [],
  });
  assert.equal(peak, 3);
});

test("a failed part is retried after each delay and then succeeds", async () => {
  const attempts = [];
  const put = async (url) => {
    attempts.push(url);
    return attempts.length < 3 ? 503 : 200;
  };
  await uploadParts({
    file: fileOf(4), partSize: 4, urls: urlsFor(1), resign: async () => [], signal: new AbortController().signal,
    onBytes: () => {}, put, retryMs: [0, 0, 0, 0],
  });
  assert.equal(attempts.length, 3);
});

test("a part gives up after the last delay", async () => {
  let attempts = 0;
  const put = async () => {
    attempts += 1;
    return 500;
  };
  await assert.rejects(uploadParts({
    file: fileOf(4), partSize: 4, urls: urlsFor(1), resign: async () => [], signal: new AbortController().signal,
    onBytes: () => {}, put, retryMs: [0, 0, 0],
  }));
  assert.equal(attempts, 4);
});

test("a 403 resigns once for parallel parts and then succeeds", async () => {
  let resigns = 0;
  const put = async (url) => {
    await pause(2);
    return url.startsWith("old-") ? 403 : 200;
  };
  const progress = [];
  await uploadParts({
    file: fileOf(12), partSize: 4, urls: urlsFor(3), signal: new AbortController().signal,
    resign: async () => {
      resigns += 1;
      return urlsFor(3, "new");
    },
    onBytes: (bytes) => progress.push(bytes), put, retryMs: [0],
  });
  assert.equal(resigns, 1);
  assert.equal(progress.at(-1), 12);
});

test("a 403 on a fresh link fails", async () => {
  let resigns = 0;
  let attempts = 0;
  const put = async () => {
    attempts += 1;
    return 403;
  };
  await assert.rejects(uploadParts({
    file: fileOf(4), partSize: 4, urls: urlsFor(1), signal: new AbortController().signal,
    resign: async () => {
      resigns += 1;
      return urlsFor(1, "new");
    },
    onBytes: () => {}, put, retryMs: [0, 0],
  }));
  assert.equal(resigns, 1);
  assert.equal(attempts, 2);
});

test("a 400 fails at once without retrying", async () => {
  let attempts = 0;
  const put = async () => {
    attempts += 1;
    return 400;
  };
  await assert.rejects(uploadParts({
    file: fileOf(4), partSize: 4, urls: urlsFor(1), resign: async () => [], signal: new AbortController().signal,
    onBytes: () => {}, put, retryMs: [0, 0, 0],
  }));
  assert.equal(attempts, 1);
});

test("abort stops running parts and rejects with AbortError", async () => {
  const controller = new AbortController();
  let started = 0;
  const put = async (url, body, signal) => {
    started += 1;
    await pause(50, signal);
    return 200;
  };
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(uploadParts({
    file: fileOf(40), partSize: 4, urls: urlsFor(10), resign: async () => [], signal: controller.signal,
    onBytes: () => {}, put, retryMs: [],
  }), { name: "AbortError" });
  assert.equal(started, 3);
  await pause(60);
  assert.equal(started, 3);
});

test("a file smaller than one part is sent as one part", async () => {
  const sizes = [];
  const put = async (url, body) => {
    sizes.push(body.size);
    return 200;
  };
  const progress = [];
  await uploadParts({
    file: fileOf(3), partSize: 10, urls: urlsFor(1), resign: async () => [], signal: new AbortController().signal,
    onBytes: (bytes) => progress.push(bytes), put, retryMs: [],
  });
  assert.deepEqual(sizes, [3]);
  assert.equal(progress.at(-1), 3);
});

test("progress ends at the file size", async () => {
  const progress = [];
  const put = async (url, body, signal, onProgress) => {
    onProgress(body.size / 2);
    await pause(1);
    return 200;
  };
  await uploadParts({
    file: fileOf(25), partSize: 10, urls: urlsFor(3), resign: async () => [], signal: new AbortController().signal,
    onBytes: (bytes) => progress.push(bytes), put, retryMs: [],
  });
  assert.equal(progress.at(-1), 25);
});

test("a wrong number of links is rejected before any upload", async () => {
  let attempts = 0;
  await assert.rejects(uploadParts({
    file: fileOf(10), partSize: 4, urls: urlsFor(2), resign: async () => [], signal: new AbortController().signal,
    onBytes: () => {}, put: async () => {
      attempts += 1;
      return 200;
    }, retryMs: [],
  }));
  assert.equal(attempts, 0);
});
