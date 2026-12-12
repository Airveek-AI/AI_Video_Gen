import { createSendOtpHandler } from "./handler.ts";

Deno.serve(createSendOtpHandler({
  hookSecret: Deno.env.get("SEND_EMAIL_HOOK_SECRET") ?? "",
  brevoApiKey: Deno.env.get("BREVO_API_KEY") ?? "",
  templateId: Number(Deno.env.get("BREVO_OTP_TEMPLATE_ID")),
  otpParam: Deno.env.get("BREVO_OTP_TEMPLATE_PARAM") ?? "otp",
}));
