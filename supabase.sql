-- =====================================================================
-- Anonynote: Supabase setup. Paste this whole file into
-- Supabase > SQL Editor > New query, then click Run. Safe to re-run.
-- =====================================================================

-- 1. Tables ------------------------------------------------------------

create table if not exists public.notes (
  id         uuid primary key default gen_random_uuid(),
  to_name    text not null check (char_length(btrim(to_name))  between 1 and 24),
  thought    text not null check (char_length(btrim(thought))  between 1 and 10000),
  song       text not null check (char_length(btrim(song))     between 1 and 500),
  song_meta  jsonb        check (song_meta is null or octet_length(song_meta::text) <= 2000),
  unlock_at  timestamptz,
  delete_key text not null check (char_length(delete_key) between 16 and 128),
  created_at timestamptz not null default now()
);

create index if not exists notes_to_idx      on public.notes (lower(to_name));
create index if not exists notes_created_idx on public.notes (created_at desc);

-- Admin accounts. Nobody can read or change this table through the API.
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.notes  enable row level security;
alter table public.admins enable row level security;

-- 2. Helper: is the signed-in user an admin? ---------------------------

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- 3. Permissions on notes ----------------------------------------------
-- Visitors can only INSERT, and only these columns (created_at is set by the server).
-- They cannot read the table directly: sealed notes stay hidden until list_notes() says otherwise.

revoke all on public.notes  from anon, authenticated;
revoke all on public.admins from anon, authenticated;

grant insert (id, to_name, thought, song, song_meta, unlock_at, delete_key)
  on public.notes to anon, authenticated;
grant select, delete on public.notes to authenticated;   -- narrowed to admins by the policies below

drop policy if exists "anyone can post"      on public.notes;
drop policy if exists "admin can read all"   on public.notes;
drop policy if exists "admin can delete all" on public.notes;

create policy "anyone can post"      on public.notes for insert to anon, authenticated with check (true);
create policy "admin can read all"   on public.notes for select to authenticated using (public.is_admin());
create policy "admin can delete all" on public.notes for delete to authenticated using (public.is_admin());

-- 4. Public functions used by the site ---------------------------------

-- Find notes for a name (empty = latest). Text and song of sealed notes are withheld.
create or replace function public.list_notes(q text default '')
returns table (
  id uuid, to_name text, thought text, song text, song_meta jsonb,
  created_at timestamptz, unlock_at timestamptz
)
language sql stable security definer
set search_path = public
as $$
  select n.id, n.to_name,
         case when n.unlock_at is null or n.unlock_at <= now() then n.thought   end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song      end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song_meta end,
         n.created_at, n.unlock_at
  from public.notes n
  where btrim(coalesce(q, '')) = ''
     or strpos(lower(n.to_name), lower(btrim(q))) > 0
  order by n.created_at desc
  limit 200;
$$;

-- Names for the autocomplete list.
create or replace function public.note_names()
returns table (to_name text)
language sql stable security definer
set search_path = public
as $$
  select min(n.to_name) from public.notes n
  group by lower(n.to_name)
  order by lower(min(n.to_name))
  limit 100;
$$;

-- An author deletes their own note with the secret key saved in their browser.
create or replace function public.delete_own_note(note_id uuid, key text)
returns boolean
language plpgsql security definer
set search_path = public
as $$
declare removed int;
begin
  delete from public.notes where id = note_id and delete_key = key;
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke all on function public.is_admin()              from public;
revoke all on function public.list_notes(text)        from public;
revoke all on function public.note_names()            from public;
revoke all on function public.delete_own_note(uuid, text) from public;
grant execute on function public.is_admin()              to anon, authenticated;
grant execute on function public.list_notes(text)        to anon, authenticated;
grant execute on function public.note_names()            to anon, authenticated;
grant execute on function public.delete_own_note(uuid, text) to anon, authenticated;

-- 5. Make the admin ----------------------------------------------------
-- DO THIS LAST, after creating the admin user in the dashboard:
--   Authentication > Users > Add user > Create new user
--   Email: koricks@sotto.app   Password: (choose a strong one)   tick "Auto Confirm User"
--   (Usernames map to username@sotto.app. No email is ever sent.)
-- Then run this line (alone, in a new query):
--
-- insert into public.admins (user_id)
-- select id from auth.users where email = 'koricks@sotto.app'
-- on conflict do nothing;

-- =====================================================================
-- 6. Admin control panel (site settings, stats, user management)
-- =====================================================================

create table if not exists public.site_settings (
  key   text primary key,
  value jsonb not null
);
alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;

insert into public.site_settings (key, value)
values ('site', '{"announcement":"","announcement_on":false,"maintenance":false,"posting_enabled":true}')
on conflict (key) do nothing;

-- Public read of the settings the site needs.
create or replace function public.get_site_settings()
returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce((select value from public.site_settings where key = 'site'), '{}'::jsonb); $$;

-- Admin-only update. Only known keys are accepted.
create or replace function public.admin_set_site_settings(s jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare cur jsonb; nxt jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  cur := public.get_site_settings();
  nxt := jsonb_build_object(
    'announcement',    left(coalesce(s->>'announcement', cur->>'announcement', ''), 280),
    'announcement_on', coalesce((s->>'announcement_on')::boolean, (cur->>'announcement_on')::boolean, false),
    'maintenance',     coalesce((s->>'maintenance')::boolean,     (cur->>'maintenance')::boolean, false),
    'posting_enabled', coalesce((s->>'posting_enabled')::boolean, (cur->>'posting_enabled')::boolean, true)
  );
  insert into public.site_settings (key, value) values ('site', nxt)
  on conflict (key) do update set value = excluded.value;
  return nxt;
end $$;

-- Posting can be switched off from the panel.
drop policy if exists "anyone can post" on public.notes;
create policy "anyone can post" on public.notes for insert to anon, authenticated
  with check (coalesce((public.get_site_settings()->>'posting_enabled')::boolean, true));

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
    'admins',     (select count(*) from public.admins)
  );
end $$;

create or replace function public.admin_list_users()
returns table (id uuid, username text, created_at timestamptz, last_sign_in_at timestamptz, banned boolean, is_admin boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select u.id, split_part(u.email, '@', 1), u.created_at, u.last_sign_in_at,
           (u.banned_until is not null and u.banned_until > now()),
           exists (select 1 from public.admins a where a.user_id = u.id)
    from auth.users u order by u.created_at desc limit 500;
end $$;

create or replace function public.admin_set_ban(uid uuid, banned boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.admins where user_id = uid) then raise exception 'cannot change an admin'; end if;
  update auth.users set banned_until = case when banned then now() + interval '100 years' else null end where id = uid;
end $$;

create or replace function public.admin_delete_user(uid uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.admins where user_id = uid) then raise exception 'cannot delete an admin'; end if;
  delete from auth.users where id = uid;
end $$;

revoke all on function public.get_site_settings(), public.admin_set_site_settings(jsonb), public.admin_stats(),
  public.admin_list_users(), public.admin_set_ban(uuid, boolean), public.admin_delete_user(uuid) from public;
grant execute on function public.get_site_settings() to anon, authenticated;
grant execute on function public.admin_set_site_settings(jsonb), public.admin_stats(),
  public.admin_list_users(), public.admin_set_ban(uuid, boolean), public.admin_delete_user(uuid) to authenticated;


-- 5. One note by id (the full-note page) -------------------------------
-- Same rule as list_notes: text and song of a sealed note are withheld.
create or replace function public.get_note(note_id uuid)
returns table (
  id uuid, to_name text, thought text, song text, song_meta jsonb,
  created_at timestamptz, unlock_at timestamptz
)
language sql stable security definer
set search_path = public
as $$
  select n.id, n.to_name,
         case when n.unlock_at is null or n.unlock_at <= now() then n.thought   end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song      end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song_meta end,
         n.created_at, n.unlock_at
  from public.notes n
  where n.id = note_id;
$$;

revoke all on function public.get_note(uuid) from public;
grant execute on function public.get_note(uuid) to anon, authenticated;
