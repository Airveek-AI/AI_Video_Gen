import type { NextConfig } from "next";
// The commit SHA (set by Vercel) tags each Sentry report with the release it came from; absent on a CLI deploy without git.
const config: NextConfig = { output: "export", devIndicators: false, env: { NEXT_PUBLIC_SENTRY_RELEASE: process.env.VERCEL_GIT_COMMIT_SHA ?? "" } };
export default config;
