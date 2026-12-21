# Video jobs

Video files go to Cloudflare R2, never to Supabase. Supabase keeps login, the database and Edge Functions. Each video request is one `public.airveek_videos` row and its files are `public.airveek_video_files` rows (with the R2 object path and multipart upload id, which the browser never sees).

## Flow

1. `start` (Edge Function `video-upload`): checks the Supabase session, creates the rows and opens one R2 multipart upload per file.
2. `sign`: returns one presigned PUT URL per 10 MiB part, valid for 1 hour. Each URL signs its exact part size.
3. The browser PUTs the parts straight to R2.
4. `finish`: checks every part (count, numbers, sizes), completes each upload and sets the video to `queued`. Safe to repeat.
5. The worker (below) claims the video, edits it and stores the result at `<user>/<video>/result-<claim>.mp4`. The row becomes `done` (or `failed`).
6. `result`: presigned GET links for the owner's `done` video, valid 1 hour. `watch` plays it inline; `download` names the file from the title (ASCII letters, digits, spaces, dashes and underscores, max 60 characters, fallback `airveek-video`).
7. `answer` (action `answer`): saves the creator's answers for one video. Up to six keys: `goal`, `look`, `length` (first questions, asked while the video waits) and `q1`..`q3` (questions the worker asks about the footage). Values are trimmed, at most 200 characters, no control characters. A `name` answer also goes into `airveek_names` (the creator's last 30 names, used to suggest spellings). Answers are refused with 409 `video_busy` once the video is past its questions and not `uploading`, `queued` or `processing`.
8. `delete`: marks the video `deleting`, aborts open uploads, deletes the originals and the result, then removes the row. Account deletion (`delete-account`) removes every original and result the same way, before the Auth user.

## Questions and draft picture

- While a video is `processing`, the worker may ask up to three questions once (`airveek_ask_video`): `name` (spelling of a name heard in the footage, with the heard value) or `choice` (2 to 4 options). It writes `airveek_videos.questions` only if its claim matches, the video is `processing` and no questions were written before.
- The worker may save one JPEG draft frame (`airveek_preview_video`): a `data:image/jpeg;base64,` string of at most 300,000 characters, stored in `airveek_videos.preview` with `preview_at`. When the video becomes done, failed or deleting, the frame is cleared. When it goes from processing back to queued, the questions are cleared and the `q1`..`q3` answers are removed.
- The browser reads these columns directly (`answers`, `questions`, `preview`, `preview_at`, granted to `authenticated`). `airveek_video_context` gives the worker the creator's answers and recent names.
- Columns and RPCs come from `supabase/migrations/20261216120000_airveek_video_questions.sql`. If the browser finds no `answers` or `questions` column, it still lists videos (without questions).

## Quick changes

- A change is a new `airveek_videos` row with `parent` (the finished version it starts from) and `root` (the first version of the chat). It has no files of its own: its `prompt` is the change text, and its title and style come from the parent.
- `change` (action `change`, `{ video, text }`, text 1 to 1000 characters once trimmed) calls `airveek_change_video`. It is refused with 409 `not_changeable` unless the video is `done` and the worker marked it `changeable` (`airveek_mark_changeable`, while its claim is valid). A chat with a version queued or processing gives 409 `video_busy`. The limits (3 active videos, 2 GiB per user, `R2_CAP_BYTES` in total) are the same as for a new video.
- Deleting a version deletes every version made from it, at any depth. The delete lists the originals and results of all of them; the rows go when the delete finishes.
- Worker only: claims take changes before other queued videos. `airveek_kept_projects` and `airveek_drop_projects` tell it which kept projects still exist. `airveek_correct_name` saves a name the creator corrected in a change.
- Migration `supabase/migrations/20261217090000_airveek_video_changes.sql` (after the questions migration). It replaces `airveek_claim_video`, `airveek_begin_delete_video` and `airveek_expired_videos` with `create or replace`; the rights stay as before.

## Quality

- Each video has `quality`: `normal` (the default, good for most videos), `medium` (smarter planning) or `high` (best planning, slower). It says how strong the planning is.
- `start` takes `quality`. A missing one counts as `normal` (older pages do not send it); any other value is refused with 400 `invalid_request` before anything is created.
- A change keeps the quality of the video it starts from (`airveek_change_video` copies it). The worker gets `quality` in the claim.
- Migration `supabase/migrations/20261217120000_airveek_video_quality.sql`: adds the column, replaces `airveek_create_video` (sixth argument `p_quality`, default `normal`), and updates `airveek_change_video` and `airveek_claim_video` with `create or replace`.
- Deploy order: database, then the `video-upload` function, then the worker, then the site.

## Worker (outside this repo)

The worker runs on a private machine and its code is not in this public repo. It talks to the database only through the service role RPCs (`airveek_claim_video`, `airveek_progress_video`, `airveek_complete_video`, `airveek_fail_video`, `airveek_expired_videos`, `airveek_expired_originals`, `airveek_mark_originals_removed`), and to R2 with its own R2 token.

- A claim is a random id that must match on every call. A worker that gets `false` back has lost its video and must stop.
- A worker that sends no heartbeat for 10 minutes loses the video: the first time it is queued again, the second time it fails.
- Originals are removed from R2 24 hours after the video finished (done or failed), then marked removed in the database.
- Input: at most 10 minutes of footage in total across the files (`SHORTS_MAX_INPUT_SEC` = 600). Output: at most 60 seconds, unless the brief sets less.
- The worker also calls `airveek_ask_video`, `airveek_preview_video` and `airveek_video_context` (service role only), and `airveek_answer_video` is called by the `answer` action.
- Worker environment variable names: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `JOBS_DIR`, `KEEP_JOBS`, `SHORTS_MODEL`, `SHORTS_MAX_INPUT_SEC`, `GEMINI_PROJECT`, `GEMINI_LOCATION`, `GEMINI_MODEL`, `GEMINI_OFF`. Values are never written in the repo.

## Limits

- 10 files per video, 500 MB per file, and at least one `video/*` file.
- 3 active videos per user. An upload not finished within 24 hours stops counting.
- 2 GiB per user, counting the originals still kept and the results.
- `R2_CAP_BYTES` = 107374182400 (100 GiB) for the whole project for the beta (it was 9663676416, 9 GiB, inside R2's 10 GB free allowance), counting originals still kept and every result. It is a Supabase function secret, not code: set it for `video-upload`. Past the cap, `start` answers 409 `storage_full`.
- Daily limit: a person not in `airveek_team` may add at most `airveek_daily_video_limit()` (10) rows to `airveek_videos` in any rolling 24 hours (new video, change, chat follow-up, template video). A `before insert` trigger enforces it and answers `daily_limit`, which the handler maps to 429. Change the number in that one SQL function (and `DAILY_VIDEO_LIMIT` in `app/_lib/video-rules.ts`, which only words the message). Deleting a video removes its row, so it also frees a slot.
- Uploads still incomplete after 1 day are removed by R2's lifecycle rule.
- Originals are removed 24 hours after editing; results stay until the user deletes the video.

## Secrets (names only)

The editing server sleeps when it is idle. `video-upload` starts it on `start` (so it boots during the upload) and again on `finish`. Optional settings: `ENGINE_WAKE_URL` (the wake service, which may only start that one VM) and `ENGINE_WAKE_SECRET` (shared with it). Without them nothing is started and videos wait in the queue.

Set in Supabase for `video-upload` and `delete-account`: `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_CAP_BYTES`. `AIRVEEK_CODE_ORIGINS` is shared with the other functions. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` come from Supabase.

## R2 setup (owner)

- Create a private bucket `airveek-videos`.
- Create an API token with Object Read & Write on that bucket only. Its access key ID and secret become the R2 secrets above.
- CORS rule: AllowedOrigins = the site origin and `http://localhost:3000`; AllowedMethods `PUT`; AllowedHeaders `content-type`.
- Lifecycle rule: "abort incomplete multipart uploads after 1 day".

## Deployment order

1. Set up the R2 bucket, token, CORS and lifecycle rule (above).
2. Set the secrets.
3. Apply `supabase/migrations/20261213060000_airveek_videos.sql`, then `supabase/migrations/20261216120000_airveek_video_questions.sql`, then `supabase/migrations/20261217090000_airveek_video_changes.sql`.
4. Deploy the `video-upload` and `delete-account` functions.
5. Start the worker, then publish the frontend.

## Explore

- `explore` (public, `verify_jwt = false`): `list`, `get`, `watch`, `report` work signed out; `share`, `unshare`, `like`, `unlike`, `mine` need a sign-in. Data in `supabase/migrations/20261218090000_airveek_explore.sql`; no new secrets (the network hash key is derived from the service key; R2 and origin settings are the ones above).
- `watch` signs 15-minute links to the final file of live shares. Limits: 120 `watch` and 5 `report` calls per hour per hashed network, 60 likes per hour per user.
- 3 reports from different people send a share to review (off Explore). To hide or restore one, in the SQL editor: `update public.airveek_explore_shares set status = 'hidden' | 'live' where id = '…';` (logged in `airveek_explore_events`).
- A future cold-storage job must skip every video that has a row in `airveek_explore_shares`.
- Deploy: apply the migration, then deploy `explore` and `video-upload`, then publish the frontend.

## Checks

- SQL: `psql -v ON_ERROR_STOP=1 -f supabase/tests/videos.sql` `supabase/tests/explore.sql` and `supabase/tests/daily-limit.sql` (roll back, synthetic accounts only).
- Unit: `pnpm test`. The video handler, account deletion, R2 XML, progress and question tests use fake dependencies.
- Type check: `deno check` on both functions. In this repo, set `DENO_NO_PACKAGE_JSON=1` so Deno ignores the root `package.json`.
