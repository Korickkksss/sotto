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

The panel has three tabs: Overview (stats and site controls: pause posting, maintenance mode, announcement banner), Reports, and Notes & users (search, delete, bulk delete; a Users fold with ban, unban, delete).

## Flow

`welcome.html` > `get-started.html` (3 animated steps) > `auth.html` (log in / sign up) > `index.html`.
The hamburger menu on every app page opens a sidebar with Home, Discover, Wall, Profile and Settings (and Admin panel for the admin).

## Discover, profiles and stalking

**Already set up Supabase?** Open SQL Editor and run `supabase.sql` again. It is safe to re-run, and section 7 at the bottom adds everything below. Until you do, Discover still works (shuffled in the browser) but stalking and profile editing show a message asking you to run it.

- **Discover** (`discover.html`): an endless feed of random notes. The order is fixed while you scroll so nothing repeats; **Shuffle** deals a new one. A strip at the top suggests the names with the most notes. The **Stalking** tab shows the newest notes for every name you stalk.
- **Stalk**: the button next to any name (on Discover, the wall, profiles). You stalk a *name*, never an author, so notes stay anonymous. You need an account to stalk. Only counts are public: who stalks whom is private.
- **Profiles** (`profile.html`, or `profile.html?u=username` for anyone): avatar symbol, bio (160 characters), an "On repeat" song, stalker and stalking counts, and the notes left for that username. Your name on Anonynote is your username, so notes addressed to `maya` show on `@maya`. You can turn the notes off in the profile editor, and you can copy a share link.
- **The wall** (`search.html`): searching a name now shows its note and stalker counts, a Stalk button, and a link to its profile when that name is an account.



## Reactions, comments, views, reports and Popular

**Run `supabase.sql` again** (section 8 at the bottom adds everything below; it is safe to re-run). Until you do, cards still load and show zeros, and reacting or commenting shows a message asking you to run it.

- **Hearts and likes**: each note has a heart and a like. They are independent, tap again to take one back. You need an account to react, comment, vote or report; reading counts is open to everyone.
- **Comments**: tap the speech bubble on a card (the full note page opens them by default). Comments are up to 500 characters, with replies one level deep, the exact date and time, and up/down votes (sort by Top or New). Commenters are anonymous: they appear as "Quiet Fox", "Curious Otter" and so on, numbered per note, so the same person has the same name inside one note and nowhere else. Nothing public links a comment to an account.
- **Three dots**: the author of a note (in the browser that wrote it) and the admin can delete it; everyone else can report it. Comments work the same way: delete your own, report other people's.
- **Reports**: people pick a reason and optionally add details. The admin panel has a new **Reports** tab that groups reports by note or comment and lets you dismiss them or delete the item.
- **Views**: a note counts as viewed once per person (per account, or per browser for guests) after it has been on screen for a moment. The full note page counts too.
- **Popular** (the default Discover tab): ranks open notes by reactions (3 points each), comments (4) and views (1), with a gentle fade for older notes so new ones can rise. Sealed notes are left out until they open. **Shuffle** (next to the tabs) deals a random mix, and **Stalking** is unchanged. There are only two tabs: Popular and Stalking.
