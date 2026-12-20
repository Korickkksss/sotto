-- =====================================================================
-- Anonynote migration 001: voice attachments (metadata only; audio lives in R2)
-- Additive and safe to re-run. Does NOT touch existing notes, columns or policies.
-- Run in Supabase > SQL Editor after the original supabase.sql.
--
-- Rollback (only if you want to remove the feature; delete R2 objects first):
--   drop function if exists public.note_voice(uuid);
--   drop table if exists public.voice_cleanup_queue;
--   drop table if exists public.voice_attachments;
--   (then re-run the admin_stats() block from supabase.sql to restore the old version)
-- =====================================================================

-- 1. Voice attachments ---------------------------------------------------
-- One recording per note. owner_id links the recording to the account that uploaded it,
-- so limits and removal can be enforced. It is NEVER exposed to browsers: the table has
-- no public access at all, only the Edge Functions (service role) and admins can read it.
create table if not exists public.voice_attachments (
  id           uuid primary key default gen_random_uuid(),
  note_id      uuid not null references public.notes (id) on delete cascade,
  owner_id     uuid references auth.users (id) on delete set null,
  object_key   text not null unique check (char_length(object_key) between 10 and 200),
  mime_type    text not null check (mime_type in ('audio/webm', 'audio/ogg', 'audio/mp4')),
  size_bytes   integer not null check (size_bytes between 1 and 4194304),
  duration_ms  integer check (duration_ms is null or duration_ms between 0 and 61000),
  status       text not null default 'pending' check (status in ('pending', 'ready')),
  created_at   timestamptz not null default now(),
  completed_at timestamptz
);

create unique index if not exists voice_attachments_note_uidx  on public.voice_attachments (note_id);
create index        if not exists voice_attachments_owner_idx  on public.voice_attachments (owner_id, created_at desc);
create index        if not exists voice_attachments_status_idx on public.voice_attachments (status, created_at);

alter table public.voice_attachments enable row level security;
revoke all on public.voice_attachments from anon, authenticated;

-- Admins may read the metadata (for the moderation panel). Nobody else can.
grant select on public.voice_attachments to authenticated;
drop policy if exists "admin can read voice" on public.voice_attachments;
create policy "admin can read voice" on public.voice_attachments
  for select to authenticated using (public.is_admin());

-- 2. Cleanup queue -------------------------------------------------------
-- Deleting a note (author key, admin, or cascade) deletes its voice row, and this trigger
-- queues the R2 object for removal. The voice-cleanup Edge Function drains the queue.
create table if not exists public.voice_cleanup_queue (
  object_key text primary key,
  queued_at  timestamptz not null default now()
);
alter table public.voice_cleanup_queue enable row level security;
revoke all on public.voice_cleanup_queue from anon, authenticated;

create or replace function public.voice_queue_cleanup()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.voice_cleanup_queue (object_key) values (old.object_key)
  on conflict do nothing;
  return old;
end $$;

drop trigger if exists voice_attachments_cleanup on public.voice_attachments;
create trigger voice_attachments_cleanup
  after delete on public.voice_attachments
  for each row execute function public.voice_queue_cleanup();

revoke all on function public.voice_queue_cleanup() from public, anon, authenticated;

-- 3. Does an opened note have a voice message? -----------------------------
-- Returns a row only when the note is unlocked AND the recording finished uploading.
-- A sealed note returns nothing, so its voice attachment stays secret until it opens.
create or replace function public.note_voice(note_id uuid)
returns table (duration_ms integer, mime_type text)
language sql stable security definer
set search_path = ''
as $$
  select v.duration_ms, v.mime_type
  from public.voice_attachments v
  join public.notes n on n.id = v.note_id
  where v.note_id = note_voice.note_id
    and v.status = 'ready'
    and (n.unlock_at is null or n.unlock_at <= now());
$$;

revoke all on function public.note_voice(uuid) from public;
grant execute on function public.note_voice(uuid) to anon, authenticated;

-- 4. Admin stats: add voice numbers (same return type, existing keys unchanged) ---
create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'notes',      (select count(*) from public.notes),
    'sealed',     (select count(*) from public.notes where unlock_at is not null and unlock_at > now()),
    'last_24h',   (select count(*) from public.notes where created_at > now() - interval '24 hours'),
    'last_7d',    (select count(*) from public.notes where created_at > now() - interval '7 days'),
    'recipients', (select count(distinct lower(to_name)) from public.notes),
    'users',      (select count(*) from auth.users),
    'admins',     (select count(*) from public.admins),
    'voices',      (select count(*) from public.voice_attachments where status = 'ready'),
    'voice_bytes', (select coalesce(sum(size_bytes), 0) from public.voice_attachments where status = 'ready')
  );
end $$;
revoke all on function public.admin_stats() from public;
grant execute on function public.admin_stats() to authenticated;
