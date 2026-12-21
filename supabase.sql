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
-- 'owner' or 'admin'. Shown as a badge next to their name on comments.
alter table public.admins add column if not exists role text not null default 'admin' check (role in ('owner', 'admin'));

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
-- Make the main account the owner (shows "Owner" on comments); other admins show "Admin":
-- update public.admins set role = 'owner' where user_id = (select id from auth.users where email = 'koricks@sotto.app');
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


-- =====================================================================
-- 7. Discover, public profiles and stalking
-- Safe to re-run. Notes stay anonymous: nothing here links a note to its author.
-- A person's "name" is their username. Notes addressed to that name show on their profile.
-- =====================================================================

-- Upgrade from older versions. If a profiles or stalks table from an earlier version exists with
-- different columns, it is renamed (profiles_old_..., stalks_old_...) so nothing is lost, and the
-- right tables are created below. A leftover "new user" trigger from an old version is removed too,
-- because it can make sign up fail with "Database error saving new user".
do $$
declare stamp text := to_char(now(), 'YYMMDDHH24MISS');
begin
  if to_regclass('public.profiles') is not null and (
       select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'profiles'
         and column_name in ('user_id', 'username', 'bio', 'avatar', 'anthem', 'anthem_meta', 'show_notes')
     ) < 7 then
    drop index if exists public.profiles_username_idx;
    execute format('alter table public.profiles rename to %I', 'profiles_old_' || stamp);
  end if;

  if to_regclass('public.stalks') is not null and (
       select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'stalks'
         and column_name in ('user_id', 'target', 'label', 'created_at')
     ) < 4 then
    drop index if exists public.stalks_target_idx;
    execute format('alter table public.stalks rename to %I', 'stalks_old_' || stamp);
  end if;

  begin
    drop trigger if exists on_auth_user_created on auth.users;
    drop function if exists public.handle_new_user();
  exception when others then
    null;   -- not allowed or not there: nothing to clean up
  end;
end $$;

-- Public profile details. Read and written only through the functions below.
create table if not exists public.profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  username    text not null check (char_length(username) between 1 and 40),
  bio         text not null default '' check (char_length(bio) <= 160),
  avatar      text not null default '' check (char_length(avatar) <= 8),
  anthem      text check (anthem is null or char_length(anthem) <= 500),
  anthem_meta jsonb check (anthem_meta is null or octet_length(anthem_meta::text) <= 2000),
  show_notes  boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists profiles_username_idx on public.profiles (lower(username));

-- Who stalks which name. Only the stalker can see their own rows.
create table if not exists public.stalks (
  user_id    uuid not null references auth.users (id) on delete cascade,
  target     text not null check (target = lower(btrim(target)) and char_length(target) between 1 and 24),
  label      text not null check (char_length(btrim(label)) between 1 and 24),
  created_at timestamptz not null default now(),
  primary key (user_id, target)
);
create index if not exists stalks_target_idx on public.stalks (target);

alter table public.profiles enable row level security;
alter table public.stalks   enable row level security;
revoke all on public.profiles from anon, authenticated;
revoke all on public.stalks   from anon, authenticated;

-- The caller's own profile, created on first use from their username.
create or replace function public.ensure_profile()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); handle text; pr public.profiles;
begin
  if uid is null then raise exception 'Log in first.' using errcode = '42501'; end if;
  select lower(split_part(u.email, '@', 1)) into handle from auth.users u where u.id = uid;
  insert into public.profiles (user_id, username) values (uid, handle) on conflict do nothing;
  select * into pr from public.profiles where user_id = uid;
  return jsonb_build_object(
    'found', true, 'is_me', true, 'username', pr.username,
    'bio', pr.bio, 'avatar', pr.avatar, 'anthem', pr.anthem, 'anthem_meta', pr.anthem_meta,
    'show_notes', pr.show_notes);
end $$;

create or replace function public.set_profile(new_bio text, new_avatar text, new_anthem text, new_anthem_meta jsonb, new_show_notes boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); song text := nullif(left(btrim(coalesce(new_anthem, '')), 500), '');
begin
  if uid is null then raise exception 'Log in first.' using errcode = '42501'; end if;
  perform public.ensure_profile();
  update public.profiles set
    bio         = left(btrim(coalesce(new_bio, '')), 160),
    avatar      = left(btrim(coalesce(new_avatar, '')), 8),
    anthem      = song,
    anthem_meta = case when song is null then null else new_anthem_meta end,
    show_notes  = coalesce(new_show_notes, true)
  where user_id = uid;
  return public.ensure_profile();
end $$;

-- Anyone's public profile by username, with counts. Counts only: who stalks whom stays private.
create or replace function public.get_profile(handle text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  h text := lower(btrim(coalesce(handle, '')));
  me uuid := auth.uid();
  uid uuid; disp text; since timestamptz; pr public.profiles;
begin
  select u.id, coalesce(nullif(btrim(u.raw_user_meta_data->>'username'), ''), split_part(u.email, '@', 1)), u.created_at
    into uid, disp, since
  from auth.users u
  where lower(split_part(u.email, '@', 1)) = h
  limit 1;
  if uid is null then return jsonb_build_object('found', false); end if;

  select * into pr from public.profiles where user_id = uid;
  return jsonb_build_object(
    'found', true,
    'username', h,
    'display_name', disp,
    'since', since,
    'is_me', coalesce(uid = me, false),
    'bio', coalesce(pr.bio, ''),
    'avatar', coalesce(pr.avatar, ''),
    'anthem', pr.anthem,
    'anthem_meta', pr.anthem_meta,
    'show_notes', coalesce(pr.show_notes, true),
    'notes',    (select count(*) from public.notes n where lower(btrim(n.to_name)) = h),
    'stalkers', (select count(*) from public.stalks s where s.target = h),
    'stalking', (select count(*) from public.stalks s where s.user_id = uid),
    'am_stalking', exists (select 1 from public.stalks s where s.user_id = me and s.target = h));
end $$;

-- Stats for any name (the wall header): notes, stalkers, whether it is an account.
create or replace function public.name_stats(q text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with k as (select lower(btrim(coalesce(q, ''))) as t)
  select jsonb_build_object(
    'name', (select t from k),
    'notes',       (select count(*) from public.notes n, k where lower(btrim(n.to_name)) = k.t),
    'stalkers',    (select count(*) from public.stalks s, k where s.target = k.t),
    'is_account',  exists (select 1 from auth.users u, k where lower(split_part(u.email, '@', 1)) = k.t),
    'am_stalking', exists (select 1 from public.stalks s, k where s.user_id = auth.uid() and s.target = k.t));
$$;

create or replace function public.stalk(who text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); t text := lower(btrim(coalesce(who, ''))); own text;
begin
  if uid is null then raise exception 'Log in to stalk someone.' using errcode = '42501'; end if;
  if char_length(t) not between 1 and 24 or t = 'everyone' then raise exception 'That name can’t be stalked.'; end if;
  select lower(split_part(u.email, '@', 1)) into own from auth.users u where u.id = uid;
  if t = own then raise exception 'You can’t stalk yourself.'; end if;
  if (select count(*) from public.stalks s where s.user_id = uid) >= 200 then
    raise exception 'You’re stalking too many names. Unstalk one first.';
  end if;
  insert into public.stalks (user_id, target, label) values (uid, t, left(btrim(who), 24)) on conflict do nothing;
  return true;
end $$;

create or replace function public.unstalk(who text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in first.' using errcode = '42501'; end if;
  delete from public.stalks s where s.user_id = uid and s.target = lower(btrim(coalesce(who, '')));
  return true;
end $$;

-- Names the caller stalks, newest first.
create or replace function public.my_stalks()
returns table (target text, label text, notes bigint, is_account boolean, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.target, s.label,
         (select count(*) from public.notes n where lower(btrim(n.to_name)) = s.target),
         exists (select 1 from auth.users u where lower(split_part(u.email, '@', 1)) = s.target),
         s.created_at
  from public.stalks s
  where s.user_id = auth.uid()
  order by s.created_at desc
  limit 200;
$$;

-- Notes for the names the caller stalks. Sealed notes stay sealed, same as list_notes.
create or replace function public.stalking_notes(lim int default 12, off int default 0)
returns table (
  id uuid, to_name text, thought text, song text, song_meta jsonb,
  created_at timestamptz, unlock_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.to_name,
         case when n.unlock_at is null or n.unlock_at <= now() then n.thought   end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song      end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song_meta end,
         n.created_at, n.unlock_at
  from public.notes n
  where exists (select 1 from public.stalks s where s.user_id = auth.uid() and s.target = lower(btrim(n.to_name)))
  order by n.created_at desc, n.id
  offset greatest(coalesce(off, 0), 0)
  limit least(greatest(coalesce(lim, 12), 1), 30);
$$;

-- The Discover feed: every note in a random order that stays fixed for one seed,
-- so scrolling never repeats or skips. A new seed reshuffles.
create or replace function public.discover_notes(seed text default '', lim int default 12, off int default 0)
returns table (
  id uuid, to_name text, thought text, song text, song_meta jsonb,
  created_at timestamptz, unlock_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.to_name,
         case when n.unlock_at is null or n.unlock_at <= now() then n.thought   end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song      end,
         case when n.unlock_at is null or n.unlock_at <= now() then n.song_meta end,
         n.created_at, n.unlock_at
  from public.notes n
  order by md5(n.id::text || coalesce(seed, '')), n.id
  offset greatest(coalesce(off, 0), 0)
  limit least(greatest(coalesce(lim, 12), 1), 30);
$$;

-- "Who to stalk": the names with the most notes.
create or replace function public.popular_names(lim int default 12)
returns table (to_name text, notes bigint, stalkers bigint, is_account boolean, stalking boolean)
language sql stable security definer set search_path = ''
as $$
  with g as (
    select lower(btrim(n.to_name)) as k, min(btrim(n.to_name)) as label, count(*) as c, max(n.created_at) as last_at
    from public.notes n
    where lower(btrim(n.to_name)) <> 'everyone'
    group by 1
  )
  select g.label, g.c,
         (select count(*) from public.stalks s where s.target = g.k),
         exists (select 1 from auth.users u where lower(split_part(u.email, '@', 1)) = g.k),
         exists (select 1 from public.stalks s where s.user_id = auth.uid() and s.target = g.k)
  from g
  order by g.c desc, g.last_at desc
  limit least(greatest(coalesce(lim, 12), 1), 30);
$$;

revoke all on function public.ensure_profile(), public.set_profile(text, text, text, jsonb, boolean),
  public.get_profile(text), public.name_stats(text), public.stalk(text), public.unstalk(text),
  public.my_stalks(), public.stalking_notes(int, int), public.discover_notes(text, int, int),
  public.popular_names(int) from public;

grant execute on function public.get_profile(text), public.name_stats(text),
  public.discover_notes(text, int, int), public.popular_names(int) to anon, authenticated;
grant execute on function public.ensure_profile(), public.set_profile(text, text, text, jsonb, boolean),
  public.stalk(text), public.unstalk(text), public.my_stalks(), public.stalking_notes(int, int) to authenticated;


-- =====================================================================
-- 8. Reactions, comments, views, reports and the Popular feed
-- Safe to re-run. Authors stay anonymous: commenters are shown as "Anonymous <animal>",
-- numbered per note, and nothing public links a comment, vote or reaction to an account.
-- =====================================================================

create table if not exists public.note_reactions (
  note_id    uuid not null references public.notes (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('heart', 'like')),
  created_at timestamptz not null default now(),
  primary key (note_id, user_id, kind)
);

-- One row per viewer per note. Signed-in people count by account, guests by a random device id.
create table if not exists public.note_views (
  note_id    uuid not null references public.notes (id) on delete cascade,
  viewer     text not null check (char_length(viewer) between 8 and 64),
  created_at timestamptz not null default now(),
  primary key (note_id, viewer)
);

create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references public.notes (id) on delete cascade,
  parent_id  uuid references public.comments (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists comments_note_idx on public.comments (note_id, created_at);

create table if not exists public.comment_votes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  value      smallint not null check (value in (-1, 1)),
  primary key (comment_id, user_id)
);

-- An older version of this project may already have a differently shaped "reports" table.
-- Move it aside (kept as reports_legacy) so the new one can be created.
do $$
begin
  if to_regclass('public.reports') is not null and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'reports' and column_name = 'reporter'
  ) then
    drop index if exists public.reports_open_idx;
    drop policy if exists "anyone can report" on public.reports;
    alter table public.reports rename to reports_legacy;
  end if;
end $$;

create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('note', 'comment')),
  target_id   uuid not null,
  reporter    uuid not null references auth.users (id) on delete cascade,
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'self_harm', 'sexual', 'other')),
  details     text not null default '' check (char_length(details) <= 300),
  status      text not null default 'open' check (status in ('open', 'dismissed')),
  created_at  timestamptz not null default now(),
  unique (target_type, target_id, reporter)
);
create index if not exists reports_open_idx on public.reports (status, created_at desc);

alter table public.note_reactions enable row level security;
alter table public.note_views     enable row level security;
alter table public.comments       enable row level security;
alter table public.comment_votes  enable row level security;
alter table public.reports        enable row level security;
revoke all on public.note_reactions, public.note_views, public.comments, public.comment_votes, public.reports from anon, authenticated;

-- When a note or comment is deleted, its reports go with it.
create or replace function public.tg_drop_reports()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin delete from public.reports where target_type = tg_argv[0] and target_id = old.id; return old; end $$;

drop trigger if exists notes_drop_reports    on public.notes;
drop trigger if exists comments_drop_reports on public.comments;
create trigger notes_drop_reports    after delete on public.notes    for each row execute function public.tg_drop_reports('note');
create trigger comments_drop_reports after delete on public.comments for each row execute function public.tg_drop_reports('comment');

-- Counts for a batch of notes, plus what the caller has already done. Guests get counts only.
create or replace function public.note_engagement(ids uuid[])
returns table (note_id uuid, hearts bigint, likes bigint, comments bigint, views bigint, my_heart boolean, my_like boolean)
language sql stable security definer set search_path = ''
as $$
  select i.id,
    (select count(*) from public.note_reactions r where r.note_id = i.id and r.kind = 'heart'),
    (select count(*) from public.note_reactions r where r.note_id = i.id and r.kind = 'like'),
    (select count(*) from public.comments c where c.note_id = i.id),
    (select count(*) from public.note_views v where v.note_id = i.id),
    exists (select 1 from public.note_reactions r where r.note_id = i.id and r.kind = 'heart' and r.user_id = auth.uid()),
    exists (select 1 from public.note_reactions r where r.note_id = i.id and r.kind = 'like'  and r.user_id = auth.uid())
  from unnest((coalesce(ids, '{}'::uuid[]))[1:60]) as i(id);
$$;

-- Heart or like a note. Calling it again takes the reaction back.
create or replace function public.toggle_reaction(p_note uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); had boolean;
begin
  if uid is null then raise exception 'Log in to react.' using errcode = '42501'; end if;
  if p_kind not in ('heart', 'like') then raise exception 'Unknown reaction.'; end if;
  if not exists (select 1 from public.notes n where n.id = p_note and (n.unlock_at is null or n.unlock_at <= now())) then
    raise exception 'This note isn’t open yet.';
  end if;
  with d as (delete from public.note_reactions where note_id = p_note and user_id = uid and kind = p_kind returning 1)
    select count(*) > 0 into had from d;
  if not had then insert into public.note_reactions (note_id, user_id, kind) values (p_note, uid, p_kind); end if;
  return jsonb_build_object('on', not had,
    'hearts', (select count(*) from public.note_reactions where note_id = p_note and kind = 'heart'),
    'likes',  (select count(*) from public.note_reactions where note_id = p_note and kind = 'like'));
end $$;

-- Count one view per viewer per note. Returns the new total.
create or replace function public.record_view(p_note uuid, p_viewer text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare who text := coalesce(auth.uid()::text, left(btrim(coalesce(p_viewer, '')), 64));
begin
  if char_length(who) < 8 then raise exception 'Bad viewer.'; end if;
  if exists (select 1 from public.notes n where n.id = p_note and (n.unlock_at is null or n.unlock_at <= now())) then
    insert into public.note_views (note_id, viewer) values (p_note, who) on conflict do nothing;
  end if;
  return (select count(*) from public.note_views where note_id = p_note);
end $$;

-- Comments for a note. Each comment shows its author's username; "anon" still numbers commenters per note.
drop function if exists public.list_comments(uuid);
create or replace function public.list_comments(p_note uuid)
returns table (id uuid, parent_id uuid, body text, created_at timestamptz, score bigint, my_vote int, mine boolean, anon int, username text, role text)
language sql stable security definer set search_path = ''
as $$
  with firsts as (
    select c.user_id, row_number() over (order by min(c.created_at), c.user_id) as n
    from public.comments c where c.note_id = p_note group by c.user_id
  )
  select c.id, c.parent_id, c.body, c.created_at,
    coalesce((select sum(v.value) from public.comment_votes v where v.comment_id = c.id), 0)::bigint,
    coalesce((select v.value from public.comment_votes v where v.comment_id = c.id and v.user_id = auth.uid()), 0)::int,
    coalesce(c.user_id = auth.uid(), false),
    f.n::int,
    coalesce(nullif(btrim(u.raw_user_meta_data->>'username'), ''), split_part(u.email, '@', 1)),
    (select a.role from public.admins a where a.user_id = c.user_id)
  from public.comments c
  join firsts f on f.user_id = c.user_id
  left join auth.users u on u.id = c.user_id
  where c.note_id = p_note
    and exists (select 1 from public.notes n where n.id = p_note and (n.unlock_at is null or n.unlock_at <= now()))
  order by c.created_at, c.id
  limit 400;
$$;

-- Post a comment, or a reply to one. Replies to replies attach to the top comment (two levels).
create or replace function public.add_comment(p_note uuid, p_body text, p_parent uuid default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); b text := btrim(coalesce(p_body, '')); top uuid := null; new_id uuid;
begin
  if uid is null then raise exception 'Log in to comment.' using errcode = '42501'; end if;
  if char_length(b) not between 1 and 500 then raise exception 'Comments are 1 to 500 characters.'; end if;
  if not exists (select 1 from public.notes n where n.id = p_note and (n.unlock_at is null or n.unlock_at <= now())) then
    raise exception 'This note isn’t open yet.';
  end if;
  if (select count(*) from public.comments c where c.user_id = uid and c.created_at > now() - interval '1 minute') >= 6 then
    raise exception 'Slow down a little, then try again.';
  end if;
  if p_parent is not null then
    select coalesce(c.parent_id, c.id) into top from public.comments c where c.id = p_parent and c.note_id = p_note;
    if top is null then raise exception 'That comment is gone.'; end if;
  end if;
  insert into public.comments (note_id, parent_id, user_id, body) values (p_note, top, uid, b) returning id into new_id;
  return new_id;
end $$;

-- Up or down vote. Sending the same vote again takes it back.
create or replace function public.vote_comment(p_comment uuid, p_value int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); cur int; mine int;
begin
  if uid is null then raise exception 'Log in to vote.' using errcode = '42501'; end if;
  if p_value not in (-1, 1) then raise exception 'Bad vote.'; end if;
  if not exists (select 1 from public.comments where id = p_comment) then raise exception 'That comment is gone.'; end if;
  select v.value into cur from public.comment_votes v where v.comment_id = p_comment and v.user_id = uid;
  if cur is not distinct from p_value then
    delete from public.comment_votes where comment_id = p_comment and user_id = uid; mine := 0;
  else
    insert into public.comment_votes (comment_id, user_id, value) values (p_comment, uid, p_value)
    on conflict (comment_id, user_id) do update set value = excluded.value; mine := p_value;
  end if;
  return jsonb_build_object('my_vote', mine,
    'score', coalesce((select sum(v.value) from public.comment_votes v where v.comment_id = p_comment), 0));
end $$;

-- The author (or an admin) deletes a comment and its replies.
create or replace function public.delete_comment(p_comment uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); removed int;
begin
  if uid is null then raise exception 'Log in first.' using errcode = '42501'; end if;
  delete from public.comments where id = p_comment and (user_id = uid or public.is_admin());
  get diagnostics removed = row_count;
  return removed > 0;
end $$;

-- Report a note or a comment. One report per person per item.
create or replace function public.report_content(p_type text, p_id uuid, p_reason text, p_details text default '')
returns boolean language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in to report.' using errcode = '42501'; end if;
  if p_type = 'note' then
    if not exists (select 1 from public.notes where id = p_id) then raise exception 'That note is gone.'; end if;
  elsif p_type = 'comment' then
    if not exists (select 1 from public.comments where id = p_id) then raise exception 'That comment is gone.'; end if;
    if exists (select 1 from public.comments where id = p_id and user_id = uid) then raise exception 'You can’t report your own comment.'; end if;
  else
    raise exception 'Bad report.';
  end if;
  if p_reason not in ('spam', 'harassment', 'hate', 'self_harm', 'sexual', 'other') then raise exception 'Pick a reason.'; end if;
  insert into public.reports (target_type, target_id, reporter, reason, details)
  values (p_type, p_id, uid, p_reason, left(btrim(coalesce(p_details, '')), 300))
  on conflict (target_type, target_id, reporter) do nothing;
  return true;
end $$;

-- Admin: open reports grouped by item, most recent first.
create or replace function public.admin_list_reports()
returns table (target_type text, target_id uuid, reports bigint, reasons text[], last_at timestamptz, preview text, to_name text, note_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select r.target_type, r.target_id, count(*), array_agg(distinct r.reason), max(r.created_at),
      case r.target_type when 'note' then (select left(n.thought, 280) from public.notes n where n.id = r.target_id)
                         else (select left(c.body, 280) from public.comments c where c.id = r.target_id) end,
      case r.target_type when 'note' then (select n.to_name from public.notes n where n.id = r.target_id)
                         else (select n.to_name from public.comments c join public.notes n on n.id = c.note_id where c.id = r.target_id) end,
      case r.target_type when 'note' then r.target_id
                         else (select c.note_id from public.comments c where c.id = r.target_id) end
    from public.reports r
    where r.status = 'open'
    group by r.target_type, r.target_id
    order by max(r.created_at) desc
    limit 200;
end $$;

-- Admin: dismiss the reports on an item, or delete the item (its reports go with it).
create or replace function public.admin_resolve_reports(p_type text, p_id uuid, p_delete boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_delete then
    if p_type = 'note' then delete from public.notes where id = p_id;
    else delete from public.comments where id = p_id; end if;
  else
    update public.reports set status = 'dismissed' where target_type = p_type and target_id = p_id;
  end if;
end $$;

-- Popular: unsealed notes ranked by reactions, comments and views, with a gentle fade for old notes.
-- Notes nobody has touched follow, newest first.
create or replace function public.popular_notes(lim int default 12, off int default 0)
returns table (
  id uuid, to_name text, thought text, song text, song_meta jsonb,
  created_at timestamptz, unlock_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  with e as (
    select n.id,
      (select count(*) from public.note_reactions r where r.note_id = n.id) as rx,
      (select count(*) from public.comments c where c.note_id = n.id)       as cm,
      (select count(*) from public.note_views v where v.note_id = n.id)     as vw
    from public.notes n
    where n.unlock_at is null or n.unlock_at <= now()
  )
  select n.id, n.to_name, n.thought, n.song, n.song_meta, n.created_at, n.unlock_at
  from e join public.notes n on n.id = e.id
  order by ((e.rx * 3 + e.cm * 4 + e.vw)::float8
            / (1 + extract(epoch from now() - n.created_at) / 86400 / 30)) desc,
           n.created_at desc, n.id
  offset greatest(coalesce(off, 0), 0)
  limit least(greatest(coalesce(lim, 12), 1), 30);
$$;

revoke all on function public.note_engagement(uuid[]), public.toggle_reaction(uuid, text), public.record_view(uuid, text),
  public.list_comments(uuid), public.add_comment(uuid, text, uuid), public.vote_comment(uuid, int),
  public.delete_comment(uuid), public.report_content(text, uuid, text, text), public.admin_list_reports(),
  public.admin_resolve_reports(text, uuid, boolean), public.popular_notes(int, int) from public;

grant execute on function public.note_engagement(uuid[]), public.record_view(uuid, text),
  public.list_comments(uuid), public.popular_notes(int, int) to anon, authenticated;
grant execute on function public.toggle_reaction(uuid, text), public.add_comment(uuid, text, uuid),
  public.vote_comment(uuid, int), public.delete_comment(uuid), public.report_content(text, uuid, text, text),
  public.admin_list_reports(), public.admin_resolve_reports(text, uuid, boolean) to authenticated;
