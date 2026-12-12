# Airveek five-digit email authentication

The live/default build remains on native Supabase OTP unless built with
`NEXT_PUBLIC_EMAIL_AUTH_FLOW=custom`. Roll the frontend back to the native
build without deleting the database objects or changing the Send Email hook.
Do not run the verification SQL test against production.

## Staging and rollout

1. Use an isolated Supabase environment with disposable accounts. Apply the
   tracked migration, and confirm that only the Edge service role can execute
   the four public RPCs. The challenge and attempt tables are in a private
   schema; do not add the schema to exposed API schemas.
2. In **Edge Functions → Secrets** configure `AIRVEEK_CODE_HMAC_KEY` with 32
   cryptographically random bytes encoded as 64 hex characters; do not commit
   or share the value. Provide exact comma-separated browser origins in
   `AIRVEEK_CODE_ORIGINS`. Provide the staging `BREVO_API_KEY`,
   `BREVO_OTP_TEMPLATE_ID` (11 for Airveek if reused), and optionally
   `BREVO_OTP_TEMPLATE_PARAM` (defaults to `otp`). Confirm the template content
   does not describe the previous eight-digit length. Pick
   `AIRVEEK_CODE_PROJECT_HOURLY_CAP` for normal peak traffic and available Brevo
   credits (default 120 reservations/hour, configurable). Supabase supplies the
   server-side project credentials; none go into the public build.
3. Deploy the `email-code` function from source with its configured JWT gateway
   setting. Before login, clients have no user JWT. Origin validation is browser
   hygiene, not an anti-bot boundary; raw clients can set Origin arbitrarily.
   The hosted function expects the Cloudflare ingress client address. It
   rejects missing/multi-valued addresses and never falls back to client-supplied
   forwarding headers. Verify this trust boundary on the deployed public host
   before cutover. A keyed network fingerprint limits each IPv4 address or IPv6
   /64 to 12 send reservations per rolling five minutes. In **Cron**, schedule the owner-only
   `select airveek_auth.prune();` at least hourly. Monitor send acceptance,
   queue/delivery failures, capacity limits and unexpected traffic without
   logging addresses, OTPs, request bodies or session secrets.
4. Build an isolated frontend with the staging Supabase URL and publishable key
   and `NEXT_PUBLIC_EMAIL_AUTH_FLOW=custom`. Verify a new account and then log
   out and log back into the same account. Confirm login doesn't create an
   account, suspended accounts are rejected, and no Supabase Auth email is sent
   during the session exchange. Test a second address after the first reaches
   its limit. Verify Brevo delivery, expired and incorrect codes, one-time use,
   resend, and rapid requests from multiple tabs. Test approved inboxes only.
5. After staging passes, apply the same migration and Edge deployment to the
   live project, keeping the native flow active until ready. Build with the
   opt-in flag and run a live smoke test before retiring any native paths.
   Review direct native Auth routes separately; changing the app build does
   not disable those routes. Keep the existing Auth hook unchanged during
   rollout, and verify a rollback to the native build.

## Design and remaining platform limits

- Direct Brevo sends aren't billed against Supabase Auth's 4 email sends/hour.
  Brevo quotas and deliverability still apply. Per address: four reservations
  per rolling hour and 60 seconds between reservations. Provider failures still
  consume a reservation, to prevent retry floods on ambiguous delivery.
- A uniformly sampled five-digit string is HMACed with the random challenge ID.
  Codes expire after five minutes. A new reservation invalidates previous codes.
  The same email has five failed verification attempts across challenges in a
  rolling 15 minutes. Database locks serialize send/verify decisions; a correct
  code is consumed before issuing a session. Request responses don't disclose
  whether an address has an account.
- The server creates an account only after a sign-up challenge verifies. For
  both paths, Supabase admin generates a private existing-account link token
  using the recovery token type (no email is sent and this type cannot create a
  user). The server exchanges the token immediately via Supabase verification,
  checks the returned user ID, and gives the browser only the actual Supabase
  access/refresh session. This does not add a password reset screen. Native
  verification limits still apply. Measure real session throughput from hosted
  Edge Functions before launch, including Supabase's IP-based verification
  limit; if needed, use supported trusted end-user IP forwarding while keeping
  the project's standard Auth protections in place.

Run `pnpm test`, `pnpm typecheck`, and `pnpm build`. The
`supabase/tests/email-code.sql` assertions cover the database behavior on an
isolated database after the migration. JS tests simulate Brevo and sessions,
not real online delivery.
