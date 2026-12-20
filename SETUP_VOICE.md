# Anonynote: voice messages setup

Voice messages are an optional attachment to a written note. Audio lives in a **private** Cloudflare R2 bucket; Supabase stores only metadata. The browser never receives an R2 secret, only short-lived signed URLs.

```
Browser ──JWT──> Edge Function (checks account, note key, limits) ──> signed URL
Browser ──PUT──> R2 (private bucket)         Browser ──GET (signed, 10 min)──> R2
```

## 1. Database (once)
Supabase > SQL Editor > run `migrations/001_voice_attachments.sql`. It only **adds** things (new tables, one new function, and an updated `admin_stats()` that keeps every old key). Existing notes, columns and policies are untouched. Rollback steps are at the top of the file.

## 2. Secrets (you already did this)
Edge Function secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically.

## 3. R2 bucket CORS (required, easy to miss)
Browsers upload and play directly against R2, so the bucket must allow your site. Cloudflare > R2 > your bucket > Settings > CORS policy:
```json
[{
  "AllowedOrigins": ["https://YOUR-SITE-DOMAIN", "http://localhost:8000"],
  "AllowedMethods": ["GET", "PUT", "HEAD"],
  "AllowedHeaders": ["Content-Type"],
  "MaxAgeSeconds": 3600
}]
```
Keep the bucket **private** (no public access, no r2.dev URL). The R2 API token should be scoped to this one bucket with Object Read & Write.

## 4. Deploy the functions
```
supabase login
supabase link --project-ref flranbgbvraijokiqdmr
supabase functions deploy voice-upload voice-complete voice-play voice-delete voice-cleanup
```
`supabase/config.toml` sets `verify_jwt = false` for them on purpose: your project uses the new `sb_publishable_` keys (not JWTs), so the gateway check would reject signed-out visitors. Each function verifies the caller itself.

## 5. Optional: scheduled cleanup
The site already triggers cleanup after every note deletion. To also sweep abandoned uploads daily, enable `pg_cron` + `pg_net` and run:
```sql
select cron.schedule('anonynote-voice-cleanup', '17 3 * * *', $$
  select net.http_post(
    url := 'https://flranbgbvraijokiqdmr.supabase.co/functions/v1/voice-cleanup',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb);
$$);
```

## 6. Host the site over HTTPS
Microphone access only works on HTTPS (or localhost). GitHub Pages is fine.

## Rules enforced on the server
| Rule | Where |
|---|---|
| Must be signed in (banned accounts refused) | every upload/complete |
| Only the holder of the note's secret delete key can attach audio to it | voice-upload |
| Types: webm, ogg, mp4 only. Max 4 MB, max 60 s, one per note | voice-upload + table checks |
| Presigned PUT signs Content-Type **and** Content-Length, expires in 5 min | voice-upload |
| Real file type checked from the file's first bytes; mismatches are deleted | voice-complete |
| 10 uploads/hour and 30/day per account | voice-upload |
| Sealed notes: no URL is issued and the note reports no voice (admins can listen, for moderation) | voice-play, `note_voice()` |
| Remove: uploading account, note author (delete key) or admin | voice-delete |
| Note deleted (author, admin, bulk) -> row cascades -> trigger queues the R2 object -> cleanup deletes it | DB trigger + voice-cleanup |

## Privacy note
Notes remain unlinked to accounts. Only a note that has a **voice message** has a private link (`voice_attachments.owner_id`), in a table browsers cannot read (admins can see the metadata). The composer says so next to the recorder. Duration is reported by the browser and cannot be verified server-side beyond the size cap.

## Testing report
**Status on your project (2026-12-20):** migration `voice_attachments` applied; all five functions deployed (ACTIVE, `verify_jwt = false`). Your 5 existing notes were untouched.

**Verified live in your database (19/19, run inside a rolled-back transaction, nothing left behind):**
signed-out visitors see a voice message on an opened note (1) but not on a sealed note (0) or an unfinished upload (0); signed-out visitors cannot read `voice_attachments` or the cleanup queue; a signed-in stranger sees 0 voice rows, cannot call `admin_stats()` and cannot insert directly; an admin sees the rows and `admin_stats()` reports voices with all old keys intact; a second voice on one note, a 5 MB file, an mp3 and a 90 s duration are all rejected; deleting a note with its author key removes the voice row and queues the R2 file for cleanup; a wrong key deletes nothing; deleting sealed/pending notes queues their files too.

**Verified in headless Chromium with mocked endpoints (17/17):** recorder, preview, re-record, upload order and payload, WebM bytes, signed-out prompt, lazy signed-URL playback, no voice block when none.

**Type-check:** all five functions pass `deno check`.

**Not yet verified (this sandbox cannot reach supabase.co or R2):** calling the deployed functions over HTTP, a real upload/play/delete against R2, and the R2 CORS behaviour from your domain. Run one real test after uploading the new site files: log in on anonynote.online, post a note with a 5-second voice message, open it, play it, then delete the note. Check Supabase > Edge Functions > Logs for errors.
