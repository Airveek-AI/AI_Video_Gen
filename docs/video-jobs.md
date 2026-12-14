# Video jobs

Video files go to Cloudflare R2, never to Supabase. Supabase keeps login, the database and Edge Functions. Each video request is one `public.airveek_videos` row and its files are `public.airveek_video_files` rows (with the R2 object path and multipart upload id, which the browser never sees).

## Flow

1. `start` (Edge Function `video-upload`): checks the Supabase session, creates the rows and opens one R2 multipart upload per file.
2. `sign`: returns one presigned PUT URL per 10 MiB part, valid for 1 hour. Each URL signs its exact part size.
3. The browser PUTs the parts straight to R2.
4. `finish`: checks every part (count, numbers, sizes), completes each upload and sets the video to `queued`. Safe to repeat.
5. The worker (below) claims the video, edits it and stores the result at `<user>/<video>/result-<claim>.mp4`. The row becomes `done` (or `failed`).
6. `result`: presigned GET links for the owner's `done` video, valid 1 hour. `watch` plays it inline; `download` names the file from the title (ASCII letters, digits, spaces, dashes and underscores, max 60 characters, fallback `airveek-video`).
7. `delete`: marks the video `deleting`, aborts open uploads, deletes the originals and the result, then removes the row. Account deletion (`delete-account`) removes every original and result the same way, before the Auth user.

## Worker (outside this repo)

The worker runs on a private machine and its code is not in this public repo. It talks to the database only through the service role RPCs (`airveek_claim_video`, `airveek_progress_video`, `airveek_complete_video`, `airveek_fail_video`, `airveek_expired_videos`, `airveek_expired_originals`, `airveek_mark_originals_removed`), and to R2 with its own R2 token.

- A claim is a random id that must match on every call. A worker that gets `false` back has lost its video and must stop.
- A worker that sends no heartbeat for 10 minutes loses the video: the first time it is queued again, the second time it fails.
- Originals are removed from R2 24 hours after the video finished (done or failed), then marked removed in the database.
- Input: at most 10 minutes of footage in total across the files (`SHORTS_MAX_INPUT_SEC` = 600). Output: at most 60 seconds, unless the brief sets less.
- Worker environment variable names: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `JOBS_DIR`, `KEEP_JOBS`, `SHORTS_MODEL`, `SHORTS_MAX_INPUT_SEC`, `GEMINI_PROJECT`, `GEMINI_LOCATION`, `GEMINI_MODEL`, `GEMINI_OFF`. Values are never written in the repo.

## Limits

- 10 files per video, 500 MB per file, and at least one `video/*` file.
- 3 active videos per user. An upload not finished within 24 hours stops counting.
- 2 GiB per user, counting the originals still kept and the results.
- `R2_CAP_BYTES` = 9663676416 (9 GiB) for the whole project, inside R2's 10 GB free allowance, counting originals still kept and every result. Past the cap, `start` answers 409 `storage_full`.
- Uploads still incomplete after 1 day are removed by R2's lifecycle rule.
- Originals are removed 24 hours after editing; results stay until the user deletes the video.

## Secrets (names only)

Set in Supabase for `video-upload` and `delete-account`: `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_CAP_BYTES`. `AIRVEEK_CODE_ORIGINS` is shared with the other functions. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` come from Supabase.

## R2 setup (owner)

- Create a private bucket `airveek-videos`.
- Create an API token with Object Read & Write on that bucket only. Its access key ID and secret become the R2 secrets above.
- CORS rule: AllowedOrigins = the site origin and `http://localhost:3000`; AllowedMethods `PUT`; AllowedHeaders `content-type`.
- Lifecycle rule: "abort incomplete multipart uploads after 1 day".

## Deployment order

1. Set up the R2 bucket, token, CORS and lifecycle rule (above).
2. Set the secrets.
3. Apply `supabase/migrations/20261213060000_airveek_videos.sql`.
4. Deploy the `video-upload` and `delete-account` functions.
5. Start the worker, then publish the frontend.

## Checks

- SQL: `psql -v ON_ERROR_STOP=1 -f supabase/tests/videos.sql` (rolls back, synthetic accounts only).
- Unit: `pnpm test`. The video handler, account deletion and R2 XML tests use fake dependencies.
- Type check: `deno check` on both functions. In this repo, set `DENO_NO_PACKAGE_JSON=1` so Deno ignores the root `package.json`.
