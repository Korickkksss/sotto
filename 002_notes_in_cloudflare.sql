-- Notes in Cloudflare: Supabase keeps a thin index row per note (recipient and times),
-- while the text, song and song details are stored in the Cloudflare Worker + D1 database.
-- Run once in Supabase > SQL Editor. Safe to re-run.
alter table public.notes alter column thought drop not null;
alter table public.notes alter column song    drop not null;
