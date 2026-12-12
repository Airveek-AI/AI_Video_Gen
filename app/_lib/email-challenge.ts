import { confirmEmailCode, getEmailAuth, requestEmailCode, verificationDigits as nativeDigits, type AuthMode } from "./email-auth.ts";

const custom = process.env.NEXT_PUBLIC_EMAIL_AUTH_FLOW === "custom";
export const verificationDigits = custom ? 5 : nativeDigits;

async function call(operation: "request" | "verify", body: Record<string, string>) {
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!project || !key) return { error: "unavailable" };
  const response = await fetch(`${project}/functions/v1/email-code/${operation}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: key },
    body: JSON.stringify(body),
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json() as Record<string, unknown>;
  return response.ok ? data : { error: data.error ?? "unavailable", retryAfter: data.retryAfter };
}

type RequestError = { message: string; retryAfterSeconds?: number };
type Requested = { error: RequestError } | { challengeId: string | null };

export async function requestEmailChallenge(email: string, mode: AuthMode): Promise<Requested> {
  if (!custom) {
    const error = await requestEmailCode(email, mode);
    return error ? { error } : { challengeId: null };
  }
  const data = await call("request", { email, mode });
  if (typeof data.challengeId === "string") return { challengeId: data.challengeId };
  if (data.error === "cooldown" && typeof data.retryAfter === "number" && data.retryAfter > 0) {
    return { error: { message: "Please wait before requesting another code.", retryAfterSeconds: data.retryAfter } };
  }
  if (data.error === "address_limit") {
    const minutes = typeof data.retryAfter === "number" ? Math.max(1, Math.ceil(data.retryAfter / 60)) : null;
    return { error: { message: minutes
      ? `This address reached its code limit. Try again in about ${minutes} min.`
      : "This address reached its code limit. Try again later." } };
  }
  if (data.error === "network_limit") return { error: { message: "Too many code requests from this network. Try again in a few minutes." } };
  if (data.error === "capacity") return { error: { message: "Email verification is busy. Try again later." } };
  return { error: { message: "Couldn’t send a code. Check your email address and try again." } };
}

export async function confirmEmailChallenge(email: string, code: string, challengeId: string | null) {
  if (!custom) return confirmEmailCode(email, code);
  if (!challengeId) return { message: "Request a new code and try again.", invalid: true };
  const data = await call("verify", { challengeId, code });
  const auth = getEmailAuth()?.auth;
  if (auth && typeof data.access_token === "string" && typeof data.refresh_token === "string") {
    const { data: session, error } = await auth.setSession({
      access_token: data.access_token, refresh_token: data.refresh_token,
    });
    if (session.session && !error) return null;
  }
  if (data.error === "attempt_limit") return { message: "Too many incorrect attempts. Wait and request a new code.", invalid: false };
  if (data.error === "account") return { message: "No eligible account could be signed in. If you’re new, use Sign up.", invalid: false };
  if (data.error === "invalid") return { message: "Invalid or expired code. Try again or request a new code.", invalid: true };
  return { message: "Couldn’t finish signing in. Request a new code and try again.", invalid: false };
}
