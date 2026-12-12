import { Webhook } from "npm:standardwebhooks@1.0.0";

const brevoEndpoint = "https://api.brevo.com/v3/smtp/email";

type Config = {
  hookSecret: string;
  brevoApiKey: string;
  templateId: number;
  otpParam: string;
};

type AuthEmailEvent = {
  user?: { email?: unknown };
  email_data?: { token?: unknown; email_action_type?: unknown };
};

function fail(status: number, message: string) {
  return Response.json({ error: { http_code: status, message } }, { status });
}

function readOtp(event: unknown) {
  if (!event || typeof event !== "object") return null;
  const { user, email_data } = event as AuthEmailEvent;
  const email = user?.email;
  const token = email_data?.token;
  const action = email_data?.email_action_type;

  if (action !== "signup" && action !== "magiclink") return null;
  if (
    typeof email !== "string" || email.length > 254 ||
    !/^[^\s@]+@[^\s@]+$/.test(email)
  ) return null;
  if (typeof token !== "string" || !/^[0-9]{5,10}$/.test(token)) return null;
  return { email, token };
}

export function createSendOtpHandler(
  config: Config,
  send: typeof fetch = fetch,
) {
  const { hookSecret, brevoApiKey, templateId, otpParam } = config;
  if (
    !hookSecret.startsWith("v1,whsec_") || !brevoApiKey.trim() ||
    !Number.isSafeInteger(templateId) || templateId < 1 ||
    !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(otpParam)
  ) {
    throw new Error("Missing or invalid OTP hook configuration");
  }
  const webhook = new Webhook(hookSecret.slice("v1,whsec_".length));

  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return fail(405, "Method not allowed");

    let event: unknown;
    try {
      // The signature must be checked over the original body, not re-serialized JSON.
      event = webhook.verify(
        await request.text(),
        Object.fromEntries(request.headers),
      );
    } catch {
      return fail(401, "Invalid hook signature");
    }
    const otp = readOtp(event);
    if (!otp) return fail(400, "Unsupported or invalid email event");

    try {
      const result = await send(brevoEndpoint, {
        method: "POST",
        redirect: "error",
        headers: {
          "api-key": brevoApiKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          templateId,
          to: [{ email: otp.email }],
          params: { [otpParam]: otp.token },
        }),
        signal: AbortSignal.timeout(3500),
      });
      if (result.status === 201) {
        const data = await result.json();
        if (typeof data?.messageId === "string" && data.messageId) {
          return Response.json({});
        }
      } else {
        await result.body?.cancel();
      }
    } catch {
      // Keep the signed request, OTP, recipient and provider details out of responses and logs.
    }
    return fail(502, "Could not send verification email");
  };
}
