import * as Sentry from "@sentry/browser";
import { beforeSend } from "./sentry-scrub";

/** Starts Sentry. Loaded on its own after the page is ready (see instrumentation-client.ts), so it never slows the first load. */
export function startSentry(environment: string, early: unknown[]): void {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || "https://09a218071bb32bebb2ee652ef78069c9@o4512638397382656.ingest.us.sentry.io/4512638424317952",
    environment,
    release: process.env.NEXT_PUBLIC_SENTRY_RELEASE || undefined,
    // v11 replaced sendDefaultPii with dataCollection: no user info, no cookies, no query values, no bodies.
    dataCollection: { userInfo: false, cookies: false, urlQueryParams: false, httpBodies: [] },
    tracesSampleRate: 0,
    ignoreErrors: ["ResizeObserver loop limit exceeded", "ResizeObserver loop completed with undelivered notifications."],
    beforeSend,
  });
  // Errors that happened before Sentry loaded are sent now, so none are lost.
  for (const error of early) Sentry.captureException(error);
}
