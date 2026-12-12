# Airveek email OTP with Supabase and Brevo

Airveek calls Supabase Auth to request and verify one-time codes. Supabase signs the Send Email Hook request; the Edge Function checks that signature and forwards the code to your existing Brevo transactional template. Brevo does not issue or verify codes. No SMTP configuration or service-role key is needed for this integration.

## Configure the providers

1. Select a dedicated Supabase project for this public site. Enable the Email provider and email signups, require email confirmation, and keep social providers off. Set an appropriate OTP expiry and Auth rate limits. The hook is designed for the `signup` and `magiclink` events used for email OTP; do not replace a shared project’s recovery, email-change or invite delivery with this OTP-only hook.
2. In Brevo, confirm the existing transactional template is active and has the intended verified sender, subject, and code placeholder. Copy the numeric template ID. For `{{ params.otp }}`, keep the default parameter name `otp`; for `{{ params.CODE }}`, set `BREVO_OTP_TEMPLATE_PARAM` to `CODE`. Preserve the template’s design. Disable any dynamic placeholders the template doesn't need, or supply their values explicitly in the hook before launch. Keep the email OTP-only, without a link that could complete authentication.
3. In Supabase Auth Hooks, create a **Send Email** hook of type **HTTPS**, targeting `https://<project-ref>.supabase.co/functions/v1/send-otp` (use your project’s actual functions URL). Generate its signing secret. Keep the hook disabled until the Edge Function and secrets are ready.
4. In **Edge Functions → Secrets**, set `SEND_EMAIL_HOOK_SECRET` to the full Supabase signing secret (including `v1,whsec_`), `BREVO_API_KEY` to a server-side Brevo API key, `BREVO_OTP_TEMPLATE_ID` to the existing template ID, and optionally `BREVO_OTP_TEMPLATE_PARAM` as described above. Deploy `send-otp` with the checked-in `supabase/config.toml` using the Supabase CLI. The gateway JWT check is disabled because this is an Auth hook; the function itself verifies the signed request. Enable the HTTPS hook once deployment succeeds. With it enabled, Supabase does not use SMTP for these messages.
5. In the Next.js build, set only the project URL, the Supabase **publishable** key, and the OTP length from `.env.example`. Set `NEXT_PUBLIC_EMAIL_OTP_LENGTH` to the length configured in the same Supabase project (typically six digits). Rebuild with `pnpm build` and publish the static output. Do not put the signing secret or the Brevo API key in Next.js variables, chat, or source control.

## Verify before enabling on the public site

- Test locally with `deno test supabase/functions/send-otp/handler_test.ts` and `node --test scripts/test-email-auth.mjs`. These tests use simulated provider responses; they do not send email.
- On a test build, sign up with an approved, unused test inbox. Confirm Brevo shows **Delivered** and the inbox has the intended template and a code, including any leading zero. Verify the code in the app and refresh to confirm the session persists.
- Log out and log back in with a fresh code. Verify that Log in does not create an account for an unknown address. Check that a wrong, expired, or already-used code does not create a session.
- Verify resend follows Supabase’s rate limit and that a Brevo rejection displays an error rather than the code-entry screen. Do not use primary or customer inboxes for tests without approval.

[Supabase Send Email Hook](https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook) · [Brevo transactional send API](https://developers.brevo.com/reference/send-transac-email)

## OTP cooldown and troubleshooting

Airveek uses a fixed **60-second** countdown after Supabase accepts a code request. Keep the Supabase per-user minimum interval at 60 seconds to match. The countdown stays active if the modal closes or the user signs out in the same tab. If Supabase reports fewer seconds remaining on a rejected request, the UI shows that remaining time rather than starting a new minute.

The project-wide hourly send limit is separate. When it is reached, the UI does not show a countdown unless Supabase supplies a retry time. Use the Auth logs to distinguish hourly email caps, per-user cooldowns, and delivery failures. Supabase can reject a request before the Brevo hook runs.
