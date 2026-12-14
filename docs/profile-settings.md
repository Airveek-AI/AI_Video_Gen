# Profile settings

The static Next.js route is `/profile/settings`. The workspace layout keeps the editor mounted while it is open. Supabase Auth supplies the current user ID and read-only email; the shared account provider supplies the editable profile to the settings page and sidebar. Successful writes update both without waiting for a new login.

The profile migration creates a private-by-policy `public.airveek_profiles` table keyed by `auth.users.id`. Row-level policies restrict reads and writes to the owner, and the profile save RPC updates just the requested field. Avatars are cropped and re-encoded as small 192×192 WebP images with an enforced database size and format bound. There is no separately hosted object or external URL. Account deletion removes the row and its avatar together, and it removes the user’s uploaded video files and finished video results from R2 before the Auth user, so the videos migration must be applied before this function version is deployed.

## Deployment order

1. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `NEXT_PUBLIC_EMAIL_AUTH_FLOW=custom pnpm build`.
2. Test the migration and `supabase/tests/airveek_profiles.sql` in a disposable Postgres environment, never on customer rows. Apply the migration once to the existing Airveek Supabase project.
3. Deploy `supabase/functions/delete-account` with the configuration in `supabase/config.toml`. The function checks the signed user token with Supabase Auth, confirms the session belongs to that user and is less than five minutes old, then calls the Auth admin hard-delete endpoint. `AIRVEEK_CODE_ORIGINS` is shared with the existing custom email OTP function; no additional public key is needed.
4. Confirm the function rejects a request without an authenticated session and accepts preflight from the deployed origin. Publish the frontend only after the database and function are ready.
5. Use a disposable test account, not a customer. Verify name and image updates, a logout/login cycle, sidebar synchronization, delete cancellation, and confirmed deletion. Check that the Auth user, profile, sessions, and temporary Airveek login challenges for the disposable account are gone.

If the deletion confirmation is attempted from an older session, the UI requires another five-digit OTP for the current email before the user can confirm again. The request never accepts a target user ID from the browser. The Auth hard delete revokes refresh capability on all devices and cascades the stored profile. Already issued JWTs remain cryptographically valid until their expiry; the new sensitive endpoint checks the actual session and user, and the deleted profile cannot be read or recreated by an old JWT.
