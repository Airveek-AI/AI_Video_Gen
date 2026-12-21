import type { ErrorEvent } from "@sentry/browser";

/** Keeps the path of a URL and the NAMES of its query parameters, never their values (our URLs carry `?edit=<video id>`). */
export function scrubUrl(url: string): string {
  const hash = url.indexOf("#");
  const noHash = hash === -1 ? url : url.slice(0, hash);
  const q = noHash.indexOf("?");
  if (q === -1) return noHash;
  const names = noHash
    .slice(q + 1)
    .split("&")
    .map((pair) => pair.split("=")[0])
    .filter(Boolean);
  return names.length ? `${noHash.slice(0, q)}?${names.map((name) => `${name}=`).join("&")}` : noHash.slice(0, q);
}

const extensionFrame = /^(?:chrome|moz|safari-web|safari)-extension:\/\//;

/** True when the error was thrown by code that lives in a browser extension, not on our site. */
export function isExtensionError(event: ErrorEvent): boolean {
  const frames = (event.exception?.values ?? []).flatMap((value) => value.stacktrace?.frames ?? []);
  return frames.some((frame) => extensionFrame.test(frame.filename ?? ""));
}

/** Sentry `beforeSend`: drops extension noise and removes query values from every URL in the event. */
export function beforeSend(event: ErrorEvent): ErrorEvent | null {
  if (isExtensionError(event)) return null;
  if (event.request?.url) event.request.url = scrubUrl(event.request.url);
  if (event.request?.query_string) event.request.query_string = "";
  const headers = event.request?.headers;
  if (headers) for (const key of Object.keys(headers)) if (key.toLowerCase() === "referer") headers[key] = scrubUrl(headers[key]);
  for (const value of event.exception?.values ?? []) {
    for (const frame of value.stacktrace?.frames ?? []) if (frame.filename) frame.filename = scrubUrl(frame.filename);
  }
  for (const crumb of event.breadcrumbs ?? []) {
    const data = crumb.data;
    if (!data) continue;
    for (const key of ["url", "from", "to"]) if (typeof data[key] === "string") data[key] = scrubUrl(data[key]);
  }
  if (event.transaction) event.transaction = scrubUrl(event.transaction);
  return event;
}
