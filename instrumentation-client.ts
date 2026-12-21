// Reports uncaught browser errors and unhandled promise rejections to Sentry. Runs once for the whole app (never inside
// the editor chunk). Sentry itself loads only when the browser is idle, so the first page load is not slowed; errors
// before that are kept here and sent once it has loaded.
const environments: Record<string, string> = { "airveek.com": "production", "www.airveek.com": "production", "airveek-test.vercel.app": "test" };
const environment = typeof window === "undefined" ? undefined : environments[window.location.hostname];

if (process.env.NODE_ENV === "production" && environment) {
  const early: unknown[] = [];
  const onError = (event: ErrorEvent) => { if (early.length < 20) early.push(event.error ?? event.message); };
  const onRejection = (event: PromiseRejectionEvent) => { if (early.length < 20) early.push(event.reason); };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  const start = () => {
    import("./app/_lib/sentry-init")
      .then(({ startSentry }) => {
        window.removeEventListener("error", onError);
        window.removeEventListener("unhandledrejection", onRejection);
        startSentry(environment, early.splice(0));
      })
      .catch(() => {}); // reporting must never break the site
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(start, { timeout: 4000 });
  else setTimeout(start, 2000);
}
