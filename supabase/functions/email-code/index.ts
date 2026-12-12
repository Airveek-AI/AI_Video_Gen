import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { createEmailCodeHandler, type Dependencies } from "./handler.ts";
import { createSessionIssuer } from "./session.ts";

const required = (name: string) => {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
};
const url = required("SUPABASE_URL");
const providerKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || required("SUPABASE_ANON_KEY");
const admin = createClient(url, required("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const brevoKey = required("BREVO_API_KEY");
const templateId = Number(required("BREVO_OTP_TEMPLATE_ID"));
const parameter = Deno.env.get("BREVO_OTP_TEMPLATE_PARAM") ?? "otp";
const secretHex = required("AIRVEEK_CODE_HMAC_KEY");
const hourlyCap = Number(Deno.env.get("AIRVEEK_CODE_PROJECT_HOURLY_CAP") ?? "120");
const origins = new Set(required("AIRVEEK_CODE_ORIGINS").split(",").map((origin) => origin.trim()));
if (!Number.isSafeInteger(templateId) || templateId < 1 ||
    !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(parameter) || !/^[0-9a-f]{64}$/i.test(secretHex) ||
    !Number.isInteger(hourlyCap) || hourlyCap < 5 || hourlyCap > 100000 ||
    [...origins].some((origin) => {
      const parsed = new URL(origin);
      return parsed.origin !== origin || (parsed.protocol !== "https:" &&
        !(parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname)));
    })) throw new Error("Invalid email-code configuration");

const hmac = await crypto.subtle.importKey(
  "raw", Uint8Array.from(secretHex.match(/../g)!, (octet) => parseInt(octet, 16)),
  { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
);

async function rpc<T>(name: string, params: Record<string, string | number>): Promise<T> {
  const { data, error } = await admin.rpc(name, params);
  if (error) throw new Error("Email code database operation failed");
  return data as T;
}

const openSession = createSessionIssuer({
  findAccount: (email) => rpc("airveek_code_account", { p_email: email }),
  createVerifiedAccount: async (email) => {
    const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    // A concurrent signup might create the same verified account first.
    if (error && error.code !== "email_exists" && error.code !== "user_already_exists") {
      throw new Error("Account creation failed");
    }
  },
  generateExistingAccountLink: async (email) => {
    // This link type operates on existing users only. Generate it without
    // sending email, after proof of ownership has already been verified.
    const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
    if (error || !data.properties?.hashed_token || !data.user?.id) throw new Error("Session handoff failed");
    return { userId: data.user.id, tokenHash: data.properties.hashed_token };
  },
  exchangeLink: async (tokenHash) => {
    // A fresh non-admin client per request avoids cross-user state on warm workers.
    const auth = createClient(url, providerKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }).auth;
    const { data, error } = await auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    if (error || !data.session) throw new Error("Session issuance failed");
    return {
      userId: data.session.user.id, access_token: data.session.access_token, refresh_token: data.session.refresh_token,
    };
  },
});

Deno.serve(createEmailCodeHandler({
  origins,
  hmac,
  reserve: ({ id, email, mode, digest, network }) => rpc<Awaited<ReturnType<Dependencies["reserve"]>>>("airveek_code_reserve", {
    p_id: id, p_email: email, p_mode: mode, p_digest: digest, p_project_cap: hourlyCap, p_network: network,
  }),
  consume: (id, digest) => rpc<Awaited<ReturnType<Dependencies["consume"]>>>("airveek_code_consume", {
    p_id: id, p_digest: digest,
  }),
  discard: async (id) => { await rpc("airveek_code_discard", { p_id: id }); },
  deliver: async (email, code) => {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { "api-key": brevoKey, "content-type": "application/json" },
      body: JSON.stringify({ templateId, to: [{ email }], params: { [parameter]: code } }),
    });
    if (response.status !== 201) { await response.body?.cancel(); throw new Error("Brevo did not accept the email"); }
    const payload = await response.json();
    if (typeof payload?.messageId !== "string" || !payload.messageId) throw new Error("Brevo acceptance was not confirmed");
  },
  makeSession: openSession,
}));
