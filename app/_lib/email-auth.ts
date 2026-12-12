import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getOtpRetrySeconds } from "./otp-cooldown.ts";

export type AuthMode = "signup" | "login";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let client: SupabaseClient | undefined;

export function getEmailAuth() {
  if (!url || !publishableKey) return undefined;
  return (client ??= createClient(url, publishableKey, {
    auth: { detectSessionInUrl: false },
  }));
}

const otpLength = Number(process.env.NEXT_PUBLIC_EMAIL_OTP_LENGTH);
export const verificationDigits = Number.isInteger(otpLength) && otpLength >= 6 && otpLength <= 10 ? otpLength : 6;

type RequestCodeError = { message: string; retryAfterSeconds?: number };

export async function requestEmailCode(email: string, mode: AuthMode): Promise<RequestCodeError | null> {
  const auth = getEmailAuth()?.auth;
  if (!auth) {
    return { message: "Email verification is not available on this deployment yet. No code was sent." };
  }

  const { error } = await auth.signInWithOtp({
    email,
    options: { shouldCreateUser: mode === "signup" },
  });
  if (!error) return null;
  if (error.status === 429) {
    const retryAfterSeconds = getOtpRetrySeconds(error.message);
    return {
      message: "Too many code requests. Try again later.",
      ...(retryAfterSeconds !== undefined && { retryAfterSeconds }),
    };
  }
  if (mode === "login" && error.code === "otp_disabled") {
    return { message: "Couldn’t send a login code. If you’re new to Airveek, choose Sign up." };
  }
  return { message: "Couldn’t send a code. Check your email address and try again." };
}

export async function confirmEmailCode(email: string, token: string) {
  const auth = getEmailAuth()?.auth;
  if (!auth) return { message: "Email verification is not available on this deployment yet.", invalid: false };

  const { data, error } = await auth.verifyOtp({ email, token, type: "email" });
  if (!error && data.session) return null;
  if (error?.status === 429) return { message: "Too many attempts. Please wait and try again.", invalid: false };
  if (error?.code === "otp_expired" || error?.code === "validation_failed") {
    return { message: "Invalid or expired code. Try again or request a new code.", invalid: true };
  }
  return { message: "Couldn’t verify the code. Try again.", invalid: false };
}
