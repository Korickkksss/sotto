# Anonynote

Anonymous notes with a song pinned to them. Static site: serve the folder with any static host (GitHub Pages works). All files sit in one folder.

## Connect Supabase

1. Create a project at supabase.com.
2. SQL Editor > New query: paste all of `supabase.sql` and run it. This creates the notes table, the safety rules and the admin check.
3. Authentication > Users > Add user > Create new user: email `koricks@sotto.app`, a strong password, and tick **Auto Confirm User**. (Accounts are username + password only. A username becomes `username@sotto.app` behind the scenes. No email is ever sent.)
4. SQL Editor, new query: run the `insert into public.admins ...` line from the bottom of `supabase.sql` (uncomment it first).
5. Project Settings > API: copy the Project URL and the anon public key into `config.js`.
6. Authentication > URL Configuration: set the Site URL to where you host this, and add `index.html` and `settings.html` on that host to the Redirect URLs.
7. Authentication > Providers > Email: **turn off "Confirm email"**. This is required, because accounts have no real email to confirm.

## Admin

Log in on `auth.html` with the username `Koricks` and the password you set in step 3. An **Admin panel** link appears in the menu. The panel lists every note (sealed ones too) and can delete any of them. Only users listed in the `admins` table are allowed; the database enforces this, not the page.

The panel has four tabs: Overview (stats), Notes (search, delete, bulk delete), Users (ban, unban, delete) and Site (pause posting, maintenance mode, announcement banner).

## Flow

`welcome.html` > `get-started.html` (3 animated steps) > `auth.html` (log in / sign up) > `index.html`.
The hamburger menu on every app page opens a sidebar with Home, Profile and Settings (and Admin panel for the admin).

## Naming note

The site is called **Anonynote**. A few internal identifiers still say `sotto` on purpose and must not be renamed: the hidden login domain `@sotto.app` (changing it would lock out every existing account) and the browser storage keys `sotto.mine` / `sotto.wall.*` (changing them would lose each author's note-delete keys). Visitors never see these.
