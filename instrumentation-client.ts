import * as Sentry from "@sentry/browser";
import { beforeSend } from "./app/_lib/sentry-scrub";

// Reports uncaught browser errors and unhandled promise rejections. Runs once for the whole app (never inside the editor chunk).
const environments: Record<string, string> = { "airveek.com": "production", "www.airveek.com": "production", "airveek-test.vercel.app": "test" };
const environment = typeof window === "undefined" ? undefined : environments[window.location.hostname];

if (process.env.NODE_ENV === "production" && environment) {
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
}
