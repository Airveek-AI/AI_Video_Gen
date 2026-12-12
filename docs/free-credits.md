# Free credits

Airveek grants 10 credits once per Supabase account when its email is first confirmed. The migration also grants the bonus to existing confirmed, non-deleted email accounts. Sending an OTP, signing in again, and opening the credits UI do not add credits. Deleting an account deletes that account’s ledger.

- Migration: `supabase/migrations/20261212130440_airveek_credits.sql`.
- Ledger: `airveek_credits.credit_ledger`. The private schema should not be added to the Data API’s exposed schemas. A unique partial index on the user ID prevents a second welcome grant. RLS limits reads to the owner and web clients cannot write.
- Read path: the authenticated `airveek_credit_balance(p_expected_user)` RPC sums ledger entries for the caller. The account provider loads one balance for both Credits surfaces and discards results for a signed-out or switched account. The UI shows a retry if the read fails; it never substitutes a static 10.
- Deployment order: apply the migration before publishing the frontend. Run `supabase/tests/free-credits.sql` against an isolated database with the migrations applied. Test the five-digit signup, verify the balance after refresh and login, and verify an existing account received its backfill.
- This change does not deduct credits, connect payments, or add generation. When generation is connected, its trusted backend must enforce available balance and use an atomic, idempotent debit per job.
