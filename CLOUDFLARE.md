# Notes storage on Cloudflare

Note text, song and song details are stored in Cloudflare (a Worker plus a D1 database).
Supabase keeps accounts, profiles, stalking, reactions, comments, reports, admin tools and a thin
index row per note (recipient and times).

- Worker: `anonynote-notes`, D1 database `anonynote` (source in `worker.js`, `worker-schema.sql` and `worker-wrangler.jsonc`)
- The Worker's public URL is `notesApi` in `config.js`. Remove that line to store notes in Supabase only.
- Run `002_notes_in_cloudflare.sql` in Supabase once (makes `thought` and `song` nullable).

How it works
- Posting: the browser inserts the index row in Supabase, then sends the text to the Worker.
  The Worker checks the note exists in Supabase, so Supabase rules, bans and the posting switch still apply.
  If the Worker save fails, the index row is removed again.
- Reading: lists come from Supabase, then open notes get their text from the Worker.
  Sealed notes stay sealed in both places.
- Deleting: an author uses the secret delete key saved in their browser; an admin uses their login.
  Both remove the text from Cloudflare and the row from Supabase.
