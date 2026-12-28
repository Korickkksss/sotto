/* Anonynote core: shared by every page.
   Loaded in <head> (not deferred) so the saved theme applies before first paint. */
(() => {
  'use strict';

  const POSTS_KEY = 'bside.posts.v2';
  const OLD_POSTS_KEY = 'bside.posts.v1';
  const THEME_KEY = 'bside.theme';
  const MAX_NOTE = 10000;    // longest note a person can write
  const PREVIEW_CHARS = 150; // cards show this much of a note, then "Read more"
  const PREVIEW_LINES = 3;

  /* ---------- Storage ---------- */

  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* unavailable */ } }
  };

  /* ---------- Fonts: loaded after first paint so they never block rendering ---------- */

  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = 'https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=Gaegu:wght@400;700&family=Geist:wght@400;500;600&family=Courier+Prime:wght@400;700&display=swap';
  document.head.append(fonts);

  /* ---------- Theme (applied immediately) ---------- */

  const root = document.documentElement;
  const savedTheme = store.get(THEME_KEY);
  if (savedTheme === 'light' || savedTheme === 'dark') root.setAttribute('data-theme', savedTheme);

  const effectiveTheme = () =>
    root.getAttribute('data-theme') ||
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  function themeMode() { return root.getAttribute('data-theme') || 'system'; }

  function setTheme(mode) {
    if (mode === 'light' || mode === 'dark') {
      root.setAttribute('data-theme', mode);
      store.set(THEME_KEY, mode);
    } else {
      root.removeAttribute('data-theme');
      try { localStorage.removeItem(THEME_KEY); } catch { /* unavailable */ }
    }
    document.dispatchEvent(new Event('themechange'));
  }

  /* ---------- Font and text size (applied immediately, saved in this browser) ---------- */

  const FONT_KEY = 'bside.font';
  const SIZE_KEY = 'bside.size';
  const FONT_LIST = ['classic', 'serif', 'sans', 'mono'];

  const savedFont = store.get(FONT_KEY);
  if (FONT_LIST.includes(savedFont) && savedFont !== 'classic') root.setAttribute('data-font', savedFont);
  const savedSize = store.get(SIZE_KEY);
  if (savedSize === 'small' || savedSize === 'large') root.setAttribute('data-size', savedSize);

  const fontMode = () => root.getAttribute('data-font') || 'classic';
  const sizeMode = () => root.getAttribute('data-size') || 'medium';

  function setFont(mode) {
    if (FONT_LIST.includes(mode) && mode !== 'classic') {
      root.setAttribute('data-font', mode);
      store.set(FONT_KEY, mode);
    } else {
      root.removeAttribute('data-font');
      store.set(FONT_KEY, 'classic');
    }
  }

  function setSize(mode) {
    if (mode === 'small' || mode === 'large') {
      root.setAttribute('data-size', mode);
      store.set(SIZE_KEY, mode);
    } else {
      root.removeAttribute('data-size');
      store.set(SIZE_KEY, 'medium');
    }
  }

  /* ---------- Helpers ---------- */

  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === false || value == null) continue;
      if (key === 'class') el.className = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return el;
  }

  const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

  function ago(ts) {
    const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m ago`;
    const hr = Math.round(m / 60);
    if (hr < 24) return `${hr}h ago`;
    const d = Math.round(hr / 24);
    if (d < 30) return `${d}d ago`;
    return new Date(ts).toLocaleDateString();
  }

  function duration(ms) {
    const m = Math.max(0, Math.ceil(ms / 60000));
    const d = Math.floor(m / 1440);
    const hr = Math.floor((m % 1440) / 60);
    const mi = m % 60;
    if (d) return `${d}d ${hr}h`;
    if (hr) return `${hr}h ${mi}m`;
    return `${mi}m`;
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleString([], {
      weekday: 'short', month: 'short', day: 'numeric',
      hour: 'numeric', minute: '2-digit'
    });
  }

  // "Dec 21, 3:42 PM" (the year is added for older notes). Used for every post and comment time.
  function stamp(ts) {
    const d = new Date(ts);
    const opts = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleString([], opts);
  }

  // The exact date and time, plus "2h ago" while it is recent.
  function whenText(ts) {
    return Date.now() - ts < 30 * 86400000 ? `${stamp(ts)} · ${ago(ts)}` : stamp(ts);
  }

  function toLocalInput(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
           `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  // A note whose text the server withheld is sealed even if the local clock disagrees.
  const isSealed = post => post.thought == null || Boolean(post.unlockAt && post.unlockAt > Date.now());

  /* ---------- Posts (all anonymous) ---------- */

  function seedPosts() {
    const now = Date.now();
    const day = 86400000;
    return [
      {
        id: 'seed-4', to: 'Everyone',
        thought: 'Welcome. Search a name to find the notes left for it, or leave one of your own.',
        song: 'Heroes – David Bowie', createdAt: now - 60000, unlockAt: null
      },
      {
        id: 'seed-3', to: 'Maya',
        thought: 'Open this when the semester is over. You made it.',
        song: 'Here Comes the Sun – The Beatles', createdAt: now - 3600000, unlockAt: now + 7 * day
      },
      {
        id: 'seed-2', to: 'Sam',
        thought: 'This is the song that explains me better than I can.',
        song: 'Motion Sickness – Phoebe Bridgers', createdAt: now - 7200000, unlockAt: null
      },
      {
        id: 'seed-1', to: 'Maya',
        thought: 'Play this on the drive home. Windows down, no skipping.',
        song: 'Dreams – Fleetwood Mac', createdAt: now - 86400000, unlockAt: null
      }
    ];
  }

  function loadPosts() {
    const raw = store.get(POSTS_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Drop any sender names saved by an earlier version: notes are anonymous.
          return parsed.filter(p => p && typeof p === 'object').map(({ from, ...rest }) => ({
            ...rest,
            to: String(rest.to || '').slice(0, 24),
            thought: String(rest.thought || '').slice(0, MAX_NOTE),
            song: String(rest.song || '').slice(0, 500)
          }));
        }
      } catch { /* fall through */ }
    }
    const old = store.get(OLD_POSTS_KEY);
    if (old) {
      try {
        const parsed = JSON.parse(old);
        if (Array.isArray(parsed) && parsed.length) {
          const migrated = parsed.map(p => ({
            id: p.id, to: 'Everyone', thought: p.thought, song: p.song,
            createdAt: p.createdAt, unlockAt: p.unlockAt || null
          }));
          store.set(POSTS_KEY, JSON.stringify(migrated));
          return migrated;
        }
      } catch { /* ignore */ }
    }
    const seeded = seedPosts();
    store.set(POSTS_KEY, JSON.stringify(seeded));
    return seeded;
  }

  let posts = loadPosts();
  const persist = () => store.set(POSTS_KEY, JSON.stringify(posts));
  const newest = list => [...list].sort((a, b) => b.createdAt - a.createdAt);

  /* The data layer works in two modes. With Supabase connected, notes live in the
     shared database (see supabase.sql). Without it, notes stay in this browser.
     With Supabase AND notesApi set in config.js, the text, song and song details of every
     note live in Cloudflare instead (see CLOUDFLARE.md). Supabase keeps accounts, reactions,
     comments and a thin index row per note (recipient and times). */
  const MINE_KEY = 'sotto.mine';   // { noteId: { key, unlockAt } }: lets an author delete their own note
  const mineMap = () => { try { return JSON.parse(store.get(MINE_KEY) || '{}') || {}; } catch { return {}; } };
  const saveMine = m => store.set(MINE_KEY, JSON.stringify(m));
  const sb = () => (window.HTAuth && window.HTAuth.client) || null;
  const ms = v => (v ? new Date(v).getTime() : null);

  function randomHex(bytes) {
    const a = new Uint8Array(bytes);
    crypto.getRandomValues(a);
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const x = randomHex(16);
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-a${x.slice(17, 20)}-${x.slice(20, 32)}`;
  }

  function fromRow(r, mine) {
    return {
      id: r.id, to: r.to_name, thought: r.thought, song: r.song, songMeta: r.song_meta || null,
      createdAt: ms(r.created_at), unlockAt: ms(r.unlock_at), mine: Boolean(mine[r.id])
    };
  }

  function check(res) {
    if (res.error) {
      const e = res.error;
      if (e.code === 'PGRST202' || /could not find the function/i.test(e.message || '')) {
        throw new Error('This feature needs the latest supabase.sql. Run it in the Supabase SQL Editor.');
      }
      throw new Error(e.message || 'Something went wrong. Try again.');
    }
    return res.data;
  }


  /* ---------- Cloudflare note storage ---------- */

  // config.js loads after this file, so the address is read when needed, not at load time.
  const notesApi = () => String((window.HUSHTRACK_CONFIG || {}).notesApi || '').replace(/\/+$/, '');
  const cloudOn = () => Boolean(notesApi()) && Boolean(sb());

  async function cloud(path, { method = 'GET', body, headers } = {}) {
    let res;
    try {
      res = await fetch(notesApi() + path, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(headers || {}) },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch { throw new Error('Couldn’t reach the notes service. Check your connection and try again.'); }
    let out = null;
    try { out = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) throw new Error((out && out.error) || 'Something went wrong. Try again.');
    return out || {};
  }

  async function accessToken() {
    try {
      const s = await sb().auth.getSession();
      return (s.data && s.data.session && s.data.session.access_token) || '';
    } catch { return ''; }
  }

  async function adminHeaders() {
    const t = await accessToken();
    if (!t) throw new Error('Log in again to do that.');
    return { authorization: `Bearer ${t}` };
  }

  const chunks = (list, size) => {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  };

  // Fill in the text and song of open notes from Cloudflare. Notes whose text is gone are dropped.
  async function hydrate(list) {
    if (!cloudOn()) return list;
    const now = Date.now();
    const open = list.filter(p => p.thought == null && !(p.unlockAt && p.unlockAt > now));
    if (!open.length) return list;
    const found = {};
    const parts = await Promise.all(chunks(open.map(p => p.id), 50)
      .map(ids => cloud('/notes/batch', { method: 'POST', body: { ids } })));
    parts.forEach(r => Object.assign(found, r.notes || {}));
    const gone = new Set();
    for (const p of open) {
      const n = found[p.id];
      if (!n) gone.add(p.id);
      else if (!n.sealed) { p.thought = n.thought; p.song = n.song; p.songMeta = n.song_meta || null; }
    }
    return gone.size ? list.filter(p => !gone.has(p.id)) : list;
  }

  // Admin only: the full text of notes, sealed or not. Returns { id: { thought, song, song_meta } }.
  async function adminTexts(ids) {
    const out = {};
    if (!cloudOn() || !ids.length) return out;
    const headers = await adminHeaders();
    const parts = await Promise.all(chunks(ids, 50)
      .map(part => cloud('/admin/notes', { method: 'POST', body: { ids: part }, headers })));
    parts.forEach(r => Object.assign(out, r.notes || {}));
    return out;
  }

  // Admin only: remove the stored text of notes in Cloudflare.
  async function purgeText(ids) {
    if (!cloudOn() || !ids.length) return;
    const headers = await adminHeaders();
    for (const part of chunks(ids, 200)) await cloud('/notes/delete', { method: 'POST', body: { ids: part }, headers });
  }


  /* ---------- Stalking and profiles ----------
     Signed in with Supabase: stored in the database (see supabase.sql, section 7).
     Otherwise (no Supabase, or the local dev admin): stored in this browser. */

  const STALKS_KEY = 'sotto.stalks';       // [{ target, label, at }]
  const PROFILE_KEY = 'sotto.profile';     // the local profile
  const A = () => window.HTAuth || null;
  const me = () => { const a = A(); return a ? a.user() : null; };
  const remoteUser = () => Boolean(sb() && me() && !(A() && A().isLocal && A().isLocal()));
  const readJson = (key, fallback) => { try { return JSON.parse(store.get(key) || 'null') ?? fallback; } catch { return fallback; } };
  const handleOf = u => (A() && u ? A().username(u).toLowerCase() : '');

  const localStalks = () => readJson(STALKS_KEY, []).filter(x => x && x.target);
  let stalkCache = null;   // Promise<Set<string>> of lowercase names the person stalks

  function loadStalkSet() {
    if (!stalkCache) {
      stalkCache = (async () => {
        const a = A();
        if (a) { try { await a.ready; } catch { /* ignore */ } }
        if (!me()) return new Set();
        if (!remoteUser()) return new Set(localStalks().map(x => x.target));
        try {
          const rows = check(await sb().rpc('my_stalks'));
          return new Set((rows || []).map(r => r.target));
        } catch { return new Set(); }
      })();
    }
    return stalkCache;
  }
  // A different person signed in or out: forget what we knew about who is stalked.
  document.addEventListener('DOMContentLoaded', () => {
    const a = A();
    if (a) a.onChange(() => { stalkCache = null; document.dispatchEvent(new Event('htstalkreset')); });
  });

  // Same shuffle on every call for one seed, so paging a feed never repeats or skips.
  const hashStr = str => { let x = 2166136261; for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
  const shuffled = (list, seed) => [...list].sort((a, b) => hashStr(String(a.id) + seed) - hashStr(String(b.id) + seed));

  function localNameStats(name) {
    const t = norm(name);
    return {
      name: t, notes: posts.filter(p => norm(p.to) === t).length,
      stalkers: localStalks().some(x => x.target === t) ? 1 : 0,
      is_account: false, am_stalking: localStalks().some(x => x.target === t)
    };
  }

  function localProfile() {
    const u = me();
    const saved = readJson(PROFILE_KEY, {});
    return {
      found: Boolean(u), is_me: true, username: handleOf(u), display_name: u ? A().displayName(u) : '',
      since: u && u.created_at, bio: saved.bio || '', avatar: saved.avatar || '',
      anthem: saved.anthem || null, anthem_meta: saved.anthem_meta || null, show_notes: saved.show_notes !== false,
      notes: posts.filter(p => norm(p.to) === handleOf(u)).length,
      stalkers: 0, stalking: localStalks().length, am_stalking: false
    };
  }

  const data = {
    isRemote: () => Boolean(sb()),

    async list(query) {
      const db = sb();
      if (!db) {
        const n = norm(query);
        return n ? newest(posts.filter(p => norm(p.to).includes(n))) : newest(posts);
      }
      const mine = mineMap();
      const rows = check(await db.rpc('list_notes', { q: String(query || '').trim() }));
      return hydrate((rows || []).map(r => fromRow(r, mine)));
    },

    // One note by id (the full-note page). Sealed notes come back with their text withheld.
    async get(id) {
      const db = sb();
      if (!db) return posts.find(p => p.id === id) || null;
      const mine = mineMap();
      let one = null;
      try {
        const rows = check(await db.rpc('get_note', { note_id: id }));
        const r = Array.isArray(rows) ? rows[0] : rows;
        one = r ? fromRow(r, mine) : null;
      } catch {
        // get_note isn't installed yet: fall back to the latest notes.
        const all = check(await db.rpc('list_notes', { q: '' }));
        const hit = (all || []).find(r => r.id === id);
        one = hit ? fromRow(hit, mine) : null;
      }
      return one ? ((await hydrate([one]))[0] || null) : null;
    },

    async names() {
      const db = sb();
      if (!db) {
        const seen = new Map();
        posts.forEach(p => {
          const key = norm(p.to);
          if (key && key !== 'everyone' && !seen.has(key)) seen.set(key, String(p.to).trim());
        });
        return [...seen.values()].sort((a, b) => a.localeCompare(b));
      }
      try {
        const rows = check(await db.rpc('note_names'));
        return (rows || []).map(r => r.to_name).filter(n => norm(n) !== 'everyone');
      } catch { return []; }
    },

    async add(post) {
      const db = sb();
      if (!db) { posts.push({ ...post, mine: true }); persist(); return; }
      const key = randomHex(24);
      const toCloud = cloudOn();
      check(await db.from('notes').insert({
        id: post.id,
        to_name: post.to,
        thought: toCloud ? null : post.thought,
        song: toCloud ? null : post.song,
        song_meta: toCloud ? null : post.songMeta,
        unlock_at: post.unlockAt ? new Date(post.unlockAt).toISOString() : null,
        delete_key: key
      }));
      if (toCloud) {
        try {
          await cloud('/notes', {
            method: 'POST',
            body: { id: post.id, thought: post.thought, song: post.song, song_meta: post.songMeta || null, delete_key: key }
          });
        } catch (e) {
          // The text didn't save: take the index row back so no empty note is left behind.
          try { await db.rpc('delete_own_note', { note_id: post.id, key }); } catch { /* hidden until it has text */ }
          throw e;
        }
      }
      const m = mineMap();
      m[post.id] = { key, unlockAt: post.unlockAt || null };
      saveMine(m);
    },

    // asAdmin deletes through the admin policy; otherwise the author's own key is used.
    async remove(post, asAdmin) {
      const db = sb();
      if (!db) { posts = posts.filter(p => p.id !== post.id); persist(); return; }
      if (asAdmin) {
        await purgeText([post.id]);
        const rows = check(await db.from('notes').delete().eq('id', post.id).select('id'));
        if (!rows || !rows.length) throw new Error('Not allowed, or the note is already gone.');
        return;
      }
      const m = mineMap();
      const entry = m[post.id];
      if (!entry) throw new Error('Only the person who wrote this note can delete it.');
      if (cloudOn()) {
        await cloud(`/notes/${encodeURIComponent(post.id)}`, { method: 'DELETE', headers: { 'x-delete-key': entry.key } });
      }
      const removed = check(await db.rpc('delete_own_note', { note_id: post.id, key: entry.key }));
      delete m[post.id];
      saveMine(m);
      if (removed === false) throw new Error('That note is already gone.');
    },

    // Admin only: delete several notes. Returns the ids that were removed.
    async removeMany(ids) {
      const db = sb();
      if (!db) {
        const gone = new Set(ids);
        posts = posts.filter(p => !gone.has(p.id));
        persist();
        return [...gone];
      }
      await purgeText(ids);
      const rows = check(await db.from('notes').delete().in('id', ids).select('id'));
      return (rows || []).map(r => r.id);
    },

    async mineSummary() {
      if (!sb()) {
        const mine = posts.filter(p => p.mine);
        return { count: mine.length, sealed: mine.filter(p => p.unlockAt && p.unlockAt > Date.now()).length };
      }
      const list = Object.values(mineMap());
      return { count: list.length, sealed: list.filter(e => e.unlockAt && e.unlockAt > Date.now()).length };
    },

    // Admin only: every note in full, sealed or not. The database enforces who may call this.
    async adminList(offset, limit) {
      const db = sb();
      if (!db) return [];
      const rows = check(await db.from('notes')
        .select('id,to_name,thought,song,created_at,unlock_at')
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1));
      const list = (rows || []).map(r => fromRow(r, {}));
      if (!cloudOn()) return list;
      const need = list.filter(p => p.thought == null);
      const texts = await adminTexts(need.map(p => p.id));
      need.forEach(p => {
        const n = texts[p.id];
        p.thought = n ? n.thought : '(text missing)';
        p.song = n ? n.song : '';
        p.songMeta = n ? (n.song_meta || null) : null;
      });
      return list;
    },

    // Admin only: the full text of notes by id (used for report previews).
    adminTexts,

    // Admin only: remove the stored text of notes in Cloudflare before their rows are deleted.
    purgeNoteText: purgeText,

    /* ----- Discover ----- */

    // Every note in a random order that stays fixed for one seed (see discover_notes in supabase.sql).
    async discover(seed, offset, limit) {
      const db = sb();
      if (!db) return shuffled(posts, seed).slice(offset, offset + limit);
      const mine = mineMap();
      let list;
      try {
        const rows = check(await db.rpc('discover_notes', { seed: String(seed), lim: limit, off: offset }));
        list = (rows || []).map(r => fromRow(r, mine));
      } catch {
        // discover_notes isn't installed yet: shuffle the latest notes in the browser instead.
        const all = check(await db.rpc('list_notes', { q: '' }));
        list = shuffled((all || []).map(r => fromRow(r, mine)), seed).slice(offset, offset + limit);
      }
      return hydrate(list);
    },

    // Notes for the names the person stalks, newest first.
    async stalkingFeed(offset, limit) {
      const stalked = await loadStalkSet();
      if (!stalked.size) return [];
      if (!remoteUser()) return newest(posts.filter(p => stalked.has(norm(p.to)))).slice(offset, offset + limit);
      const mine = mineMap();
      const rows = check(await sb().rpc('stalking_notes', { lim: limit, off: offset }));
      return hydrate((rows || []).map(r => fromRow(r, mine)));
    },

    // Names with the most notes: the "who to stalk" strip.
    async popularNames(limit) {
      const db = sb();
      if (!db) {
        const seen = new Map();
        posts.forEach(p => {
          const k = norm(p.to);
          if (!k || k === 'everyone') return;
          const cur = seen.get(k) || { to_name: String(p.to).trim(), notes: 0, stalkers: 0, is_account: false };
          cur.notes += 1;
          seen.set(k, cur);
        });
        return [...seen.values()].sort((a, b) => b.notes - a.notes).slice(0, limit);
      }
      try { return check(await db.rpc('popular_names', { lim: limit })) || []; } catch { return []; }
    },

    /* ----- Stalking ----- */

    stalkSet: loadStalkSet,

    async stalk(name) {
      const label = String(name || '').trim().slice(0, 24);
      const target = norm(label);
      if (!target || target === 'everyone') throw new Error('That name can’t be stalked.');
      if (target === handleOf(me())) throw new Error('You can’t stalk yourself.');
      if (remoteUser()) {
        check(await sb().rpc('stalk', { who: label }));
      } else {
        const list = localStalks();
        if (!list.some(x => x.target === target)) { list.unshift({ target, label, at: Date.now() }); store.set(STALKS_KEY, JSON.stringify(list.slice(0, 200))); }
      }
      (await loadStalkSet()).add(target);
      document.dispatchEvent(new CustomEvent('htstalk', { detail: { target, on: true } }));
    },

    async unstalk(name) {
      const target = norm(name);
      if (remoteUser()) check(await sb().rpc('unstalk', { who: String(name || '') }));
      else store.set(STALKS_KEY, JSON.stringify(localStalks().filter(x => x.target !== target)));
      (await loadStalkSet()).delete(target);
      document.dispatchEvent(new CustomEvent('htstalk', { detail: { target, on: false } }));
    },

    // The list on your own profile.
    async myStalks() {
      if (!me()) return [];
      if (!remoteUser()) {
        return localStalks().map(x => ({
          target: x.target, label: x.label, created_at: new Date(x.at || Date.now()).toISOString(),
          notes: posts.filter(p => norm(p.to) === x.target).length, is_account: false
        }));
      }
      return check(await sb().rpc('my_stalks')) || [];
    },

    // Notes, stalkers and whether the name is an account (the wall header).
    async nameStats(name) {
      if (!sb()) return localNameStats(name);
      try { return check(await sb().rpc('name_stats', { q: String(name || '') })) || localNameStats(name); } catch { return null; }
    },

    /* ----- Profiles ----- */

    async profile(handle) {
      const h = norm(handle);
      if (!sb()) return h && h === handleOf(me()) ? localProfile() : { found: false };
      if (h && h === handleOf(me()) && !remoteUser()) return localProfile();
      return check(await sb().rpc('get_profile', { handle: h })) || { found: false };
    },

    // Your own profile (created on first use).
    async ownProfile() {
      if (!remoteUser()) return localProfile();
      const mine = check(await sb().rpc('ensure_profile'));
      // Counts and dates come from the public lookup.
      const pub = check(await sb().rpc('get_profile', { handle: mine.username })) || {};
      return { ...pub, ...mine, is_me: true };
    },

    async saveProfile(p) {
      if (!remoteUser()) {
        store.set(PROFILE_KEY, JSON.stringify({
          bio: p.bio, avatar: p.avatar, anthem: p.anthem || null, anthem_meta: p.anthemMeta || null, show_notes: p.showNotes
        }));
        return;
      }
      check(await sb().rpc('set_profile', {
        new_bio: p.bio, new_avatar: p.avatar, new_anthem: p.anthem || '',
        new_anthem_meta: p.anthem ? (p.anthemMeta || null) : null, new_show_notes: p.showNotes
      }));
    }
  };

  /* ---------- Reactions, comments, views, reports, Popular ----------
     Connected to Supabase these call the functions in supabase.sql (section 8) and need an account.
     Without Supabase everything is kept in this browser so the site still works for testing. */

  const ENGAGE_KEY = 'anonynote.engage';   // { rx, cm, vt, vw, rp }
  const DEVICE_KEY = 'anonynote.device';
  const VIEWED_KEY = 'anonynote.viewed';
  const REASONS = [
    ['spam', 'Spam or scam'], ['harassment', 'Harassment or bullying'], ['hate', 'Hate or discrimination'],
    ['self_harm', 'Self-harm or danger'], ['sexual', 'Sexual content'], ['other', 'Something else']
  ];

  const localEngage = () => {
    const e = readJson(ENGAGE_KEY, {}) || {};
    return { rx: e.rx || {}, cm: Array.isArray(e.cm) ? e.cm : [], vt: e.vt || {}, vw: e.vw || {}, rp: Array.isArray(e.rp) ? e.rp : [] };
  };
  const saveEngage = e => store.set(ENGAGE_KEY, JSON.stringify(e));

  function deviceId() {
    let id = store.get(DEVICE_KEY);
    if (!id || id.length < 8) { id = randomHex(16); store.set(DEVICE_KEY, id); }
    return id;
  }

  // Signed-out people can read counts, but reacting, commenting and reporting need an account.
  function needLogin(what) {
    if (sb() && !remoteUser()) throw Object.assign(new Error(`Log in to ${what}.`), { needsLogin: true });
  }

  const emptyCounts = () => ({ hearts: 0, likes: 0, comments: 0, views: 0, myHeart: false, myLike: false });

  function localCounts(id) {
    const e = localEngage();
    const r = e.rx[id] || {};
    return {
      hearts: r.heart ? 1 : 0, likes: r.like ? 1 : 0, myHeart: Boolean(r.heart), myLike: Boolean(r.like),
      comments: e.cm.filter(c => c.noteId === id).length, views: Number(e.vw[id]) || 0
    };
  }

  // Cards ask for their counts one by one; this sends one request for all the cards on screen.
  const wanted = new Map();
  let wantTimer = 0;

  async function flushEngagement() {
    wantTimer = 0;
    const batch = [...wanted.entries()];
    wanted.clear();
    for (let i = 0; i < batch.length; i += 60) {
      const chunk = batch.slice(i, i + 60);
      let byId = new Map();
      try {
        const rows = check(await sb().rpc('note_engagement', { ids: chunk.map(([id]) => id) }));
        byId = new Map((rows || []).map(r => [String(r.note_id), {
          hearts: Number(r.hearts), likes: Number(r.likes), comments: Number(r.comments), views: Number(r.views),
          myHeart: Boolean(r.my_heart), myLike: Boolean(r.my_like)
        }]));
      } catch { /* the SQL isn't installed yet: show zeros */ }
      chunk.forEach(([id, waiting]) => waiting.forEach(done => done(byId.get(id) || emptyCounts())));
    }
  }

  const fromComment = r => ({
    id: r.id, parentId: r.parent_id || null, body: r.body, createdAt: ms(r.created_at),
    score: Number(r.score) || 0, myVote: Number(r.my_vote) || 0, mine: Boolean(r.mine), anon: Number(r.anon) || 1, username: r.username || '', role: r.role || ''
  });

  const reacting = new Map();

  Object.assign(data, {
    // Connected to Supabase, reacting and commenting need an account. Offline it is always open.
    canInteract: () => !sb() || remoteUser(),
    isAdminUser: async () => { const a = A(); try { return Boolean(a && await a.isAdmin()); } catch { return false; } },

    // The Popular feed: most reacted to, commented on and viewed first.
    async popular(offset, limit) {
      const db = sb();
      const score = p => { const c = localCounts(p.id); return c.hearts * 3 + c.likes * 3 + c.comments * 4 + c.views; };
      if (!db) {
        return posts.filter(p => !isSealed(p)).sort((a, b) => score(b) - score(a) || b.createdAt - a.createdAt).slice(offset, offset + limit);
      }
      const mine = mineMap();
      let list;
      try {
        const rows = check(await db.rpc('popular_notes', { lim: limit, off: offset }));
        list = (rows || []).map(r => fromRow(r, mine));
      } catch {
        // popular_notes isn't installed yet: fall back to the newest notes.
        const all = check(await db.rpc('list_notes', { q: '' }));
        list = (all || []).map(r => fromRow(r, mine)).slice(offset, offset + limit);
      }
      return hydrate(list);
    },

    engagement(id) {
      id = String(id);
      if (!sb()) return Promise.resolve(localCounts(id));
      return new Promise(resolve => {
        const waiting = wanted.get(id) || [];
        waiting.push(resolve);
        wanted.set(id, waiting);
        if (!wantTimer) wantTimer = setTimeout(flushEngagement, 30);
      });
    },

    // Ignore a second tap on the same reaction while the first is still saving.
    react(id, kind) {
      const key = `${id}:${kind}`;
      if (reacting.has(key)) return reacting.get(key);
      const run = data._react(id, kind).finally(() => reacting.delete(key));
      reacting.set(key, run);
      return run;
    },

    async _react(id, kind) {
      needLogin('react');
      if (sb()) {
        const r = check(await sb().rpc('toggle_reaction', { p_note: id, p_kind: kind }));
        return { on: Boolean(r.on), hearts: Number(r.hearts), likes: Number(r.likes) };
      }
      const e = localEngage();
      const cur = e.rx[id] || {};
      cur[kind] = !cur[kind];
      e.rx[id] = cur;
      saveEngage(e);
      return { on: cur[kind], hearts: cur.heart ? 1 : 0, likes: cur.like ? 1 : 0 };
    },

    // Counts one view per person per note. Returns the new total, or null when it was already counted.
    async recordView(id) {
      id = String(id);
      let seen = readJson(VIEWED_KEY, []);
      if (!Array.isArray(seen)) seen = [];
      if (seen.includes(id)) return null;
      seen.push(id);
      store.set(VIEWED_KEY, JSON.stringify(seen.slice(-500)));
      if (sb()) {
        try { return Number(check(await sb().rpc('record_view', { p_note: id, p_viewer: deviceId() }))); } catch { return null; }
      }
      const e = localEngage();
      e.vw[id] = (Number(e.vw[id]) || 0) + 1;
      saveEngage(e);
      return e.vw[id];
    },

    async comments(id) {
      if (sb()) return (check(await sb().rpc('list_comments', { p_note: id })) || []).map(fromComment);
      const e = localEngage();
      return e.cm.filter(c => c.noteId === id).map(c => ({
        id: c.id, parentId: c.parentId || null, body: c.body, createdAt: c.createdAt,
        score: e.vt[c.id] || 0,
        myVote: e.vt[c.id] || 0, mine: true, anon: 1, username: handleOf(me())
      }));
    },

    async addComment(id, body, parentId) {
      needLogin('comment');
      const text = String(body || '').trim();
      if (!text) throw new Error('Write something first.');
      if (text.length > 500) throw new Error('Comments can be up to 500 characters.');
      if (sb()) return check(await sb().rpc('add_comment', { p_note: id, p_body: text, p_parent: parentId || null }));
      const e = localEngage();
      const top = parentId ? (e.cm.find(c => c.id === parentId) || {}) : {};
      const comment = { id: newId(), noteId: id, parentId: parentId ? (top.parentId || top.id) : null, body: text, createdAt: Date.now() };
      e.cm.push(comment);
      saveEngage(e);
      return comment.id;
    },

    async voteComment(commentId, value) {
      needLogin('vote');
      if (sb()) {
        const r = check(await sb().rpc('vote_comment', { p_comment: commentId, p_value: value }));
        return { score: Number(r.score) || 0, myVote: Number(r.my_vote) || 0 };
      }
      const e = localEngage();
      if (e.vt[commentId] === value) delete e.vt[commentId]; else e.vt[commentId] = value;
      saveEngage(e);
      return { score: e.vt[commentId] || 0, myVote: e.vt[commentId] || 0 };
    },

    async deleteComment(commentId) {
      if (sb()) { check(await sb().rpc('delete_comment', { p_comment: commentId })); return; }
      const e = localEngage();
      const gone = new Set([commentId, ...e.cm.filter(c => c.parentId === commentId).map(c => c.id)]);
      e.cm = e.cm.filter(c => !gone.has(c.id));
      saveEngage(e);
    },

    async report(type, id, reason, details) {
      needLogin('report');
      if (sb()) { check(await sb().rpc('report_content', { p_type: type, p_id: id, p_reason: reason, p_details: details || '' })); return; }
      const e = localEngage();
      e.rp.push({ type, id, reason, details: details || '', at: Date.now() });
      saveEngage(e);
    }
  });


  /* ---------- Songs ---------- */

  function parseSong(raw) {
    const input = String(raw).trim();
    let url = null;
    try { url = new URL(input); } catch { /* not a URL */ }

    if (url && /^https?:$/.test(url.protocol)) {
      const host = url.hostname.replace(/^www\./, '');

      if (host === 'open.spotify.com') {
        const m = url.pathname.match(/\/(track|album|playlist|episode)\/([A-Za-z0-9]+)/);
        if (m) {
          return {
            kind: 'spotify',
            label: `Spotify ${m[1]}`,
            url: input,
            embed: `https://open.spotify.com/embed/${m[1]}/${m[2]}`,
            height: (m[1] === 'track' || m[1] === 'episode') ? 152 : 352
          };
        }
      }

      let id = null;
      if (host === 'youtu.be') {
        id = url.pathname.slice(1).split('/')[0];
      } else if (host.endsWith('youtube.com')) {
        id = url.searchParams.get('v');
        if (!id) {
          const m = url.pathname.match(/\/(shorts|embed|live)\/([\w-]{11})/);
          if (m) id = m[2];
        }
      }
      if (id && /^[\w-]{11}$/.test(id)) {
        return {
          kind: 'youtube',
          label: 'YouTube video',
          url: input,
          embed: `https://www.youtube-nocookie.com/embed/${id}`
        };
      }

      // Voice messages and audio files that play right in the note.
      const vocaroo = (host === 'vocaroo.com' || host === 'voca.ro') && url.pathname.match(/\/([A-Za-z0-9]{6,})\/?$/);
      if (vocaroo) return { kind: 'audio', label: 'Voice message', url: input, src: `https://media.vocaroo.com/mp3/${vocaroo[1]}` };
      if (/\.(mp3|m4a|aac|ogg|oga|opus|wav|webm|flac)$/i.test(url.pathname)) {
        return { kind: 'audio', label: /voice|vm|message/i.test(url.pathname) ? 'Voice message' : 'Audio clip', url: input, src: input };
      }
      if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com')) {
        return { kind: 'soundcloud', label: 'SoundCloud', url: input, height: 166,
                 embed: `https://w.soundcloud.com/player/?url=${encodeURIComponent(input)}&auto_play=true` };
      }
      if (host === 'music.apple.com') {
        return { kind: 'apple', label: 'Apple Music', url: input, height: 175, embed: `https://embed.music.apple.com${url.pathname}` };
      }

      return { kind: 'link', label: host, url: input };
    }

    return { kind: 'text', title: input };
  }


  /* ---------- Toast, avatars, Stalk button ---------- */

  function toast(text) {
    let el = document.getElementById('toast');
    if (!el) { el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
  }

  /* Avatar icons, saved as "i:name" (the database allows 8 characters). */
  const AVATAR_ICONS = {
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/>',
    star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.3l8.8-8.9a5.5 5.5 0 0 0 0-7.8z"/>',
    flower: '<circle cx="12" cy="12" r="2.5"/><path d="M12 9.5a3.5 3.5 0 1 1 2.5 2.5M14.500 12a3.5 3.5 0 1 1-2.500 2.500M12 14.500A3.5 3.5 0 1 1 9.500 12M9.500 12A3.5 3.5 0 1 1 12 9.500"/>',
    leaf: '<path d="M5 19C3 10 10 4 20 4c0 10-6 17-15 15z"/><path d="M5 19c3-6 6-8 10-10"/>',
    cup: '<path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM7 2v3M11 2v3"/>',
    cat: '<path d="M4 10V3l5 4h6l5-4v7a8 8 0 0 1-16 0z"/><path d="M9 12h.01M15 12h.01M11 15h2"/>',
    ghost: '<path d="M5 21V10a7 7 0 0 1 14 0v11l-2.5-2-2.3 2-2.2-2-2.2 2-2.3-2z"/><path d="M9 10h.01M15 10h.01"/>',
    fire: '<path d="M12 22a7 7 0 0 0 7-7c0-5-5-7-5-13-4 3-4 7-4 9-2-1-2-3-2-3-2 2-3 4-3 7a7 7 0 0 0 7 7z"/>',
    wave: '<path d="M2 9c3-4 7-4 10 0s7 4 10 0M2 16c3-4 7-4 10 0s7 4 10 0"/>',
    phones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-3v-7h5zM3 19a2 2 0 0 0 2 2h3v-7H3z"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    gift: '<path d="M4 11v10h16V11M2 7h20v4H2zM12 7v14M12 7S10 2 7.500 3.500 9 7 12 7zM12 7s2-5 4.500-3.500S15 7 12 7z"/>'
  };
  // Avatars saved earlier as emoji show the closest icon.
  const OLD_AVATARS = { '♪': 'music', '☾': 'moon', '🌙': 'moon', '✦': 'star', '✧': 'star', '⭐': 'star', '☼': 'sun', '✿': 'flower', '🌷': 'flower', '🌻': 'flower', '🌸': 'flower', '♥': 'heart', '☕': 'cup', '🧋': 'cup', '🐱': 'cat', '🍀': 'leaf', '🌵': 'leaf', '🔥': 'fire', '🌊': 'wave', '🎧': 'phones', '💿': 'disc', '📮': 'mail', '💌': 'mail', '🎀': 'gift', '👻': 'ghost' };

  function avatarKey(value) {
    const v = String(value || '').trim();
    const k = v.startsWith('i:') ? v.slice(2) : OLD_AVATARS[v];
    return k && Object.prototype.hasOwnProperty.call(AVATAR_ICONS, k) ? k : '';
  }

  function avatarIcon(key) {
    const el = h('span', { class: 'av-ico', 'aria-hidden': 'true' });
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${AVATAR_ICONS[key]}</svg>`;
    return el;
  }

  // A yes/no box with a red button, for anything that deletes.
  function confirmDanger(message, action = 'Delete') {
    return new Promise(resolve => {
      const dlg = h('dialog', { class: 'dlg' });
      if (!dlg.showModal) { resolve(window.confirm(message)); return; }
      const done = ok => { dlg.close(); dlg.remove(); resolve(ok); };
      const no = h('button', { type: 'button', class: 'btn-sm outline', onclick: () => done(false) }, 'Cancel');
      const yes = h('button', { type: 'button', class: 'btn-sm danger', onclick: () => done(true) }, action);
      dlg.append(h('p', {}, message), h('div', { class: 'actions' }, no, yes));
      dlg.addEventListener('cancel', e => { e.preventDefault(); done(false); });
      document.body.append(dlg);
      dlg.showModal();
    });
  }

  // A round avatar: the person's chosen icon, or the first letter of their name.
  function avatarEl(name, value, size) {
    const key = avatarKey(value);
    return h('span', { class: `avatar${size ? ` ${size}` : ''}`, 'aria-hidden': 'true' },
      key ? avatarIcon(key) : String(name || '?').trim().charAt(0).toUpperCase() || '?');
  }

  // "Stalk" / "Stalking" toggle for a name. Keeps every copy of itself on the page in sync.
  function stalkButton(name, opts = {}) {
    const label = String(name || '').trim();
    const key = norm(label);
    const btn = h('button', { type: 'button', class: `stalk-btn${opts.big ? ' big' : ''}`, 'aria-pressed': 'false' },
      h('span', { class: 'on-off off' }, 'Stalk'),
      h('span', { class: 'on-off on' }, 'Stalking'),
      h('span', { class: 'on-off un' }, 'Unstalk'));
    if (!key || key === 'everyone') { btn.hidden = true; return btn; }

    const isOn = () => btn.getAttribute('aria-pressed') === 'true';
    const paint = on => {
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', on ? `Stop stalking ${label}` : `Stalk ${label}`);
    };
    paint(false);
    loadStalkSet().then(set => {
      paint(set.has(key));
      if (key === handleOf(me())) btn.hidden = true;   // you can't stalk yourself
    });

    const onEvent = e => {
      if (!btn.isConnected) { document.removeEventListener('htstalk', onEvent); document.removeEventListener('htstalkreset', onReset); return; }
      if (e.detail.target === key) paint(e.detail.on);
    };
    const onReset = () => {
      if (!btn.isConnected) { document.removeEventListener('htstalk', onEvent); document.removeEventListener('htstalkreset', onReset); return; }
      loadStalkSet().then(set => paint(set.has(key)));
    };
    document.addEventListener('htstalk', onEvent);
    document.addEventListener('htstalkreset', onReset);

    btn.addEventListener('click', async e => {
      e.preventDefault();
      e.stopPropagation();
      const a = A();
      if (a) await a.ready;
      if (!me()) {
        const here = `${window.location.pathname.split('/').pop() || 'index.html'}${window.location.search}`;
        window.location.href = `auth.html?next=${encodeURIComponent(here)}`;
        return;
      }
      btn.disabled = true;
      try { if (isOn()) await data.unstalk(label); else await data.stalk(label); }
      catch (error) { toast(error.message || 'Something went wrong. Try again.'); }
      finally { btn.disabled = false; }
    });
    return btn;
  }

  /* ---------- Cards ---------- */

  function nameLink(name) {
    const clean = String(name || '').trim() || 'Everyone';
    return h('a', { href: `search.html?q=${encodeURIComponent(clean)}` }, clean);
  }

  const trusted = u => {
    try {
      const x = new URL(u);
      return x.protocol === 'https:' && /(^|\.)(apple\.com|mzstatic\.com)$/.test(x.hostname);
    } catch { return false; }
  };

  // Songs picked from search play in the mini-player.
  function playable(meta) {
    if (!meta || !meta.title || !trusted(meta.preview)) return null;
    return { key: meta.preview, src: meta.preview };
  }

  // Last-resort player so a song still plays even if player.js didn't load.
  let basic = null;
  function basicPlay(key, src, btn) {
    if (basic && basic.key === key && !basic.audio.paused) { basic.audio.pause(); btn.classList.remove('is-open'); return; }
    if (basic) { basic.audio.pause(); basic.btn.classList.remove('is-open'); }
    const audio = new Audio(src);
    audio.loop = true;   // repeat the preview until it is paused
    basic = { key, audio, btn };
    audio.addEventListener('ended', () => btn.classList.remove('is-open'));
    audio.addEventListener('error', () => { btn.classList.remove('is-open'); toast('This couldn’t be played here. Tap Open to listen.'); });
    audio.play().then(() => btn.classList.add('is-open')).catch(() => toast('Tap the play button again to start the song.'));
  }

  function songRow(song, meta, autoplay) {
    const playerSlot = h('div');
    let title;
    let source;
    let action;
    let art = null;
    let sourceEl = null;
    const track = playable(meta);

    if (track) {
      title = meta.title;
      source = meta.artist;
      const hasArt = /^https:\/\//.test(meta.art || '');
      if (hasArt) art = h('img', { class: 'art', src: meta.art, alt: '', width: '44', height: '44', loading: 'lazy' });
      const btn = h('button', { type: 'button', class: 'play-btn', 'aria-label': `Play ${meta.title}` });
      const sync = () => {
        if (!btn.isConnected) { document.removeEventListener('htplayer', sync); return; }
        btn.classList.toggle('is-open', Boolean(window.HTPlayer && window.HTPlayer.isPlaying(track.key)));
      };
      document.addEventListener('htplayer', sync);
      queueMicrotask(sync);
      btn.addEventListener('click', () => {
        if (window.HTPlayer) {
          window.HTPlayer.toggle({ key: track.key, src: track.src, title: meta.title, artist: meta.artist, art: hasArt ? meta.art : '' });
        } else {
          basicPlay(track.key, track.src, btn);   // player.js missing or old: play right here instead
        }
      });
      action = btn;
      if (autoplay) {
        const t = { key: track.key, src: track.src, title: meta.title, artist: meta.artist, art: hasArt ? meta.art : '' };
        queueMicrotask(() => { if (window.HTPlayer) window.HTPlayer.autoplay(t); });
      }
    } else if (song.kind === 'audio') {
      // Voice messages get a real audio player right on the card: play, scrub bar and time.
      title = song.label;
      source = 'Press play to listen';
      const audioEl = h('audio', { class: 'voice-audio', controls: '', preload: 'metadata', src: song.src });
      audioEl.setAttribute('controls', '');
      const note = h('p', { class: 'voice-note', hidden: true }, 'This recording couldn’t load here. Tap Open to listen.');
      audioEl.addEventListener('error', () => { note.hidden = false; });
      audioEl.addEventListener('play', () => { if (window.HTPlayer) window.HTPlayer.close(); });
      playerSlot.append(h('div', { class: 'voice-wrap' }, audioEl, note));
      action = h('a', { class: 'pill', href: song.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open');
      if (autoplay) queueMicrotask(() => { audioEl.play().catch(() => {}); });
    } else if (song.kind === 'spotify' || song.kind === 'youtube' || song.kind === 'soundcloud' || song.kind === 'apple') {
      title = song.label;
      source = 'Plays in this note';
      const btn = h('button', { type: 'button', class: 'play-btn', 'aria-label': 'Play song', 'aria-expanded': 'false' });
      btn.addEventListener('click', () => {
        const open = btn.getAttribute('aria-expanded') === 'true';
        playerSlot.replaceChildren();
        if (open) {
          btn.setAttribute('aria-expanded', 'false');
          btn.setAttribute('aria-label', 'Play song');
          btn.classList.remove('is-open');
          return;
        }
        const iframe = h('iframe', {
          src: song.kind === 'youtube' ? `${song.embed}?autoplay=1` : song.embed,
          title: `${song.label} player`,
          allow: 'autoplay; encrypted-media; clipboard-write; fullscreen; picture-in-picture',
          loading: 'lazy',
          class: song.kind === 'youtube' ? 'yt' : '',
          height: song.height || null
        });
        playerSlot.append(h('div', { class: 'player' }, iframe));
        btn.setAttribute('aria-expanded', 'true');
        btn.setAttribute('aria-label', 'Close player');
        btn.classList.add('is-open');
      });
      action = btn;
      if (autoplay) queueMicrotask(() => btn.click());   // opens the embedded player
    } else if (song.kind === 'link') {
      title = song.label;
      source = 'External link';
      action = h('a', { class: 'pill', href: song.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open');
    } else {
      // A song typed as plain text: look up a 30-second preview and play it in the mini-player.
      title = song.title;
      source = 'Tap to play a preview';
      const btn = h('button', { type: 'button', class: 'play-btn', 'aria-label': `Play ${song.title}` });
      let found = null;
      let busy = false;
      const sync = () => {
        if (!btn.isConnected) { document.removeEventListener('htplayer', sync); return; }
        btn.classList.toggle('is-open', Boolean(found && window.HTPlayer && window.HTPlayer.isPlaying(found.key)));
      };
      document.addEventListener('htplayer', sync);
      const giveUp = () => {
        sourceEl.textContent = 'No preview found';
        const link = h('a', {
          class: 'pill', target: '_blank', rel: 'noopener noreferrer',
          href: `https://www.youtube.com/results?search_query=${encodeURIComponent(song.title)}`
        }, 'Find it');
        btn.replaceWith(link);
      };
      async function go(auto) {
        if (busy) return;
        if (!window.HTPlayer) { toast('The player didn’t load. Refresh the page.'); return; }
        if (found) return auto ? window.HTPlayer.autoplay(found) : window.HTPlayer.toggle(found);
        if (!window.HTMusic) return giveUp();
        busy = true;
        btn.classList.add('is-loading');
        sourceEl.textContent = 'Finding it…';
        try {
          const hit = (await window.HTMusic.search(song.title))[0];
          if (!hit || !trusted(hit.preview)) return giveUp();
          found = { key: hit.preview, src: hit.preview, title: hit.title, artist: hit.artist, art: /^https:\/\//.test(hit.art || '') ? hit.art : '' };
          sourceEl.textContent = hit.artist;
          if (auto) window.HTPlayer.autoplay(found); else window.HTPlayer.toggle(found);
        } catch { giveUp(); }
        finally { busy = false; btn.classList.remove('is-loading'); sync(); }
      }
      btn.addEventListener('click', () => go(false));
      action = btn;
      if (autoplay) queueMicrotask(() => go(true));
    }

    const row = h('div', { class: 'song' },
      h('div', { class: 'song-main' },
        art,
        h('div', { class: 'song-info' },
          h('span', { class: 'song-title' }, title),
          (sourceEl = h('span', { class: 'song-source' }, source))
        )
      ),
      action
    );
    return [row, playerSlot];
  }

  // First few lines of a note, cut at a word. `cut` says whether anything was left out.
  function previewOf(text) {
    const lines = String(text).split('\n').slice(0, PREVIEW_LINES).join('\n');
    let out = lines;
    if (out.length > PREVIEW_CHARS) {
      out = out.slice(0, PREVIEW_CHARS);
      const space = out.lastIndexOf(' ');
      if (space > PREVIEW_CHARS * 0.6) out = out.slice(0, space);
    }
    const cut = out.length < String(text).length;
    return { text: cut ? out.replace(/[\s.,;:!?-]+$/, '') + '…' : out, cut };
  }

  const noteUrl = post => `note.html?id=${encodeURIComponent(post.id)}`;

  // The whole text area of a card opens the note, which is a big target on a phone.
  function openOnTap(card, post) {
    const body = card.querySelector('.card-body');
    if (!body) return;
    card.classList.add('has-more');
    body.addEventListener('click', e => {
      if (e.target.closest('a, button')) return;
      window.location.href = noteUrl(post);
    });
  }

  function buildCard(post, opts = {}) {
    const sealed = isSealed(post);
    const card = h('article', { class: sealed ? 'card sealed' : 'card' });

    card.append(
      h('div', { class: 'card-head' },
        h('div', { class: 'card-head-main' },
          h('span', { class: 'card-to' }, 'Dear ', nameLink(post.to), ',', opts.stalk ? stalkButton(post.to) : null),
          h('span', { class: 'when', title: new Date(post.createdAt).toLocaleString() }, whenText(post.createdAt))
        )
      )
    );

    if (sealed) {
      card.append(
        h('div', { class: 'card-body' },
          h('p', { class: 'sealed-label' }, 'Opens in'),
          h('p', { class: 'sealed-count' },
            h('span', { 'data-unlock': String(post.unlockAt) }, duration(post.unlockAt - Date.now()))),
          h('p', { class: 'sealed-date' }, formatDate(post.unlockAt)),
          opts.full ? null : h('a', { class: 'read-more', href: noteUrl(post) }, 'Open')
        ),
        h('div', { class: 'song song-hidden' },
          h('div', { class: 'song-info' },
            h('span', { class: 'song-title' }, 'Song hidden'),
            h('span', { class: 'song-source' }, 'Revealed when the note opens')
          )
        )
      );
      if (!opts.full) openOnTap(card, post);
    } else {
      const body = h('div', { class: 'card-body' });
      if (opts.full) {
        body.append(h('p', { class: 'thought full' }, post.thought));
        body.append(h('p', { class: 'signoff' }, '— anonymous'));
      } else {
        const pv = previewOf(post.thought);
        body.append(h('p', { class: pv.cut ? 'thought preview' : 'thought' }, pv.text));
        if (!pv.cut) body.append(h('p', { class: 'signoff' }, '— anonymous'));
        body.append(h('a', { class: 'read-more', href: noteUrl(post) }, pv.cut ? 'Read more' : 'Open note'));
      }
      if (post.unlockAt) {
        body.append(h('p', { class: 'opened-tag' }, `Opened after ${duration(post.unlockAt - post.createdAt)}`));
      }
      card.append(body, ...songRow(parseSong(post.song), post.songMeta, opts.autoplay));
      if (opts.full) {
        // A big record for songs that came with album art. Tap it to play or pause.
        const cover = post.songMeta && typeof post.songMeta.art === 'string' && /^https:\/\//.test(post.songMeta.art) ? post.songMeta.art : '';
        if (cover) {
          const disc = h('button', { type: 'button', class: 'record', 'aria-label': `Play or pause ${post.songMeta.title || 'the song'}` },
            h('span', { class: 'disc' }, h('img', { src: cover, alt: '', width: '176', height: '176' })));
          disc.addEventListener('click', () => { const b = card.querySelector('.song .play-btn'); if (b) b.click(); });
          body.before(disc);
        }
      } else {
        openOnTap(card, post);
      }
    }

    // Album art from the song glows softly behind the card (only for songs picked from search).
    const glow = !sealed && post.songMeta && typeof post.songMeta.art === 'string' ? post.songMeta.art : '';
    if (/^https:\/\/[^\s"'()\\]+$/.test(glow)) {
      card.classList.add('has-art');
      card.style.setProperty('--art', `url("${glow}")`);
    }

    // The three-dot menu, reactions, views and comments live in engage.js.
    if (window.Hushtrack.engage) window.Hushtrack.engage.mount(card, post, { ...opts, sealed });

    if (opts.full) { card.classList.add('note-card'); return card; }
    return h('li', { style: `--i:${Math.min(opts.index || 0, 8)}` }, card);
  }

  // Refresh countdowns in place so open players keep playing.
  function watchCountdowns(onUnlock) {
    setInterval(() => {
      let unlocked = false;
      document.querySelectorAll('[data-unlock]').forEach(el => {
        const left = Number(el.dataset.unlock) - Date.now();
        if (left <= 0) unlocked = true;
        else el.textContent = duration(left);
      });
      if (unlocked) onUnlock();
    }, 15000);
  }

  /* ---------- Page chrome ---------- */

  function initChrome() {
    const btn = document.getElementById('theme-toggle');
    const updateBtn = () => {
      if (btn) btn.textContent = effectiveTheme() === 'dark' ? 'Light' : 'Dark';
    };
    if (btn) {
      btn.addEventListener('click', () => {
        const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
        setTheme(next);
      });
    }
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateBtn);
    document.addEventListener('themechange', updateBtn);
    updateBtn();
  }

  document.addEventListener('DOMContentLoaded', initChrome);

  window.Hushtrack = {
    h, norm, ago, themeMode, setTheme, fontMode, setFont, sizeMode, setSize, duration, formatDate, toLocalInput, isSealed,
    parseSong, songRow, buildCard, watchCountdowns, data, newId, toast, avatarEl, avatarKey, avatarIcon, avatarNames: Object.keys(AVATAR_ICONS), confirmDanger, stalkButton, nameLink,
    stamp, whenText, REASONS
  };
})();
