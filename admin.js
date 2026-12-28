/* Anonynote admin control panel: overview, notes, users and site controls.
   This page is a convenience: the database enforces who is allowed (see supabase.sql). */
(() => {
  'use strict';

  const { h, data, ago, formatDate, norm } = window.Hushtrack;
  const A = window.HTAuth;
  const root = document.getElementById('admin');
  const PAGE = 100;
  const TABS = [['overview', 'Overview'], ['reports', 'Reports'], ['manage', 'Notes & users']];

  let tab = 'overview';
  let mountedFor = null;
  let body = null;
  let tabBtns = {};

  const db = () => A.client;
  const rpc = async (name, args) => {
    const { data: out, error } = await db().rpc(name, args);
    if (error) throw new Error(error.message || 'Something went wrong. Try again.');
    return out;
  };

  function message(title, text, action) {
    root.replaceChildren(h('h1', { class: 'page-title' }, title), h('p', { class: 'page-sub' }, text), ...(action ? [action] : []));
  }

  async function gate() {
    await A.ready;
    const u = A.user();
    if (u && mountedFor === u.id) return;   // token refreshes shouldn't reset the panel
    mountedFor = null;
    if (!A.configured) return message('Admin', 'Supabase isn’t connected yet. Add your keys in config.js first.');
    if (!u) return message('Admin', 'Log in with the admin account to continue.', h('a', { class: 'btn', href: 'auth.html?next=admin.html' }, 'Log in'));
    if (!(await A.isAdmin())) return message('Admin', 'This page is only for the admin.', h('a', { class: 'btn', href: 'index.html' }, 'Back home'));
    mountedFor = u.id;
    mount();
  }

  function mount() {
    const bar = h('div', { class: 'seg admin-tabs', role: 'tablist', 'aria-label': 'Admin sections' });
    tabBtns = {};
    TABS.forEach(([id, label]) => {
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === tab) }, label);
      b.addEventListener('click', () => show(id));
      tabBtns[id] = b;
      bar.append(b);
    });
    body = h('div');
    root.classList.add('admin-wrap');
    root.replaceChildren(h('h1', { class: 'page-title' }, 'Admin panel'), bar, body);
    show(tab);
  }

  function show(id) {
    tab = id;
    Object.entries(tabBtns).forEach(([k, b]) => b.setAttribute('aria-selected', String(k === id)));
    body.replaceChildren();
    ({ overview: home, reports, manage })[id]();
  }

  const status = () => h('p', { class: 'error', role: 'alert' });
  const fail = (el, e) => { el.textContent = e.message || String(e); };

  /* ---------- Overview (stats + site controls) and Notes & users: fewer tabs ---------- */
  function home() {
    overview();
    body.append(h('h2', { class: 'admin-sub' }, 'Site controls'));
    site();
  }

  function manage() {
    const main = body;
    notes();
    const fold = h('details', { class: 'admin-fold' }, h('summary', {}, 'Users'));
    main.append(fold);
    let loaded = false;
    fold.addEventListener('toggle', () => {
      if (!fold.open || loaded) return;
      loaded = true;
      body = fold;            // users() appends into the fold, then we point body back
      try { users(); } finally { body = main; }
    });
  }

  /* ---------- Overview ---------- */
  async function overview() {
    const err = status(), grid = h('div', { class: 'stat-grid' });
    body.append(grid, err);
    try {
      const s = await rpc('admin_stats');
      [['Notes', s.notes], ['Sealed', s.sealed], ['Last 24 hours', s.last_24h], ['Last 7 days', s.last_7d],
       ['People written to', s.recipients], ['Accounts', s.users], ['Admins', s.admins]]
        .forEach(([label, n]) => grid.append(h('div', { class: 'stat' }, h('strong', {}, String(n)), h('span', {}, label))));
    } catch (e) { fail(err, e); }
  }

  /* ---------- Reports ---------- */
  const REASON_LABELS = {
    spam: 'Spam or scam', harassment: 'Harassment', hate: 'Hate or discrimination',
    self_harm: 'Self-harm or danger', sexual: 'Sexual content', other: 'Something else'
  };

  async function reports() {
    const err = status(), list = h('ul', { class: 'admin-list' });
    body.append(h('p', { class: 'page-sub' }, 'Notes and comments people have reported. Dismiss clears the reports and keeps the item. Delete removes it for good.'), err, list);

    async function resolve(r, del) {
      err.textContent = '';
      try {
        // A deleted note's text also lives in Cloudflare: remove it there first.
        if (del && r.target_type === 'note') await data.purgeNoteText([r.target_id]);
        await rpc('admin_resolve_reports', { p_type: r.target_type, p_id: r.target_id, p_delete: del });
        await refresh();
      } catch (e) { fail(err, e); }
    }

    function row(r) {
      const isNote = r.target_type === 'note';
      const dismiss = h('button', { type: 'button', class: 'btn-sm outline' }, 'Dismiss');
      dismiss.addEventListener('click', () => resolve(r, false));
      const del = h('button', { type: 'button', class: 'btn-sm outline danger' }, 'Delete');
      del.addEventListener('click', async () => { if (await window.Hushtrack.confirmDanger(`Delete this ${r.target_type}? This can’t be undone.`)) resolve(r, true); });
      return h('li', { class: 'admin-row' },
        h('div', { class: 'admin-meta' },
          h('strong', {}, isNote ? `Note for ${r.to_name || '?'}` : `Comment on a note for ${r.to_name || '?'}`),
          h('span', { class: 'admin-tag' }, `${r.reports} ${Number(r.reports) === 1 ? 'report' : 'reports'}`),
          h('span', {}, (r.reasons || []).map(x => REASON_LABELS[x] || x).join(', ')),
          h('span', {}, `Latest ${formatDate(new Date(r.last_at).getTime())}`)),
        h('p', { class: 'admin-thought' }, r.preview || ''),
        h('div', { class: 'admin-foot' },
          h('a', { class: 'text-btn', href: `note.html?id=${encodeURIComponent(r.note_id)}` }, isNote ? 'Open note' : 'Open the note it is on'),
          h('div', { class: 'admin-actions' }, dismiss, del)));
    }

    async function refresh() {
      const rows = await rpc('admin_list_reports');
      // Note text is stored in Cloudflare, so reported notes arrive without a preview: fetch it.
      const need = rows.filter(r => r.target_type === 'note' && !r.preview);
      if (need.length) {
        try {
          const texts = await data.adminTexts(need.map(r => r.target_id));
          need.forEach(r => { const n = texts[r.target_id]; if (n && n.thought) r.preview = String(n.thought).slice(0, 280); });
        } catch { /* show the reports without a preview */ }
      }
      list.replaceChildren(...rows.map(row));
      if (!rows.length) list.append(h('li', { class: 'empty' }, h('p', {}, 'No open reports. Nice and quiet.')));
    }
    try { await refresh(); } catch (e) { fail(err, e); }
  }

  /* ---------- Notes ---------- */
  function notes() {
    let rows = [], done = false, busy = false, filter = '';
    const picked = new Set();
    const err = status(), list = h('ul', { class: 'admin-list' }), count = h('p', { class: 'page-sub' });
    const search = h('input', { type: 'search', placeholder: 'Filter loaded notes', 'aria-label': 'Filter notes', autocomplete: 'off' });
    const delSel = h('button', { type: 'button', class: 'btn-sm outline danger', disabled: true }, 'Delete selected');
    const more = h('button', { type: 'button', class: 'btn-sm outline' }, 'Load more');
    body.append(count, h('div', { class: 'admin-bar' }, search, delSel), err, list, h('div', { class: 'admin-more' }, more));

    const visible = () => { const q = norm(filter); return q ? rows.filter(p => [p.to, p.thought, p.song].some(v => norm(v).includes(q))) : rows; };

    function row(post) {
      const sealed = post.unlockAt && post.unlockAt > Date.now();
      const box = h('input', { type: 'checkbox', 'aria-label': `Select note for ${post.to}` });
      box.checked = picked.has(post.id);
      box.addEventListener('change', () => { box.checked ? picked.add(post.id) : picked.delete(post.id); sync(); });
      const del = h('button', { type: 'button', class: 'btn-sm outline danger' }, 'Delete');
      del.addEventListener('click', async () => {
        if (!await window.Hushtrack.confirmDanger(`Delete this note for ${post.to}? This can’t be undone.`)) return;
        del.disabled = true; del.textContent = 'Deleting…';
        try { await data.remove(post, true); rows = rows.filter(p => p.id !== post.id); picked.delete(post.id); paint(); }
        catch (e) { del.disabled = false; del.textContent = 'Delete'; fail(err, e); }
      });
      return h('li', { class: 'admin-row' },
        h('div', { class: 'admin-meta admin-check' }, box,
          h('strong', {}, `For ${post.to}`), h('span', {}, ago(post.createdAt)),
          sealed ? h('span', { class: 'admin-tag' }, `Sealed until ${formatDate(post.unlockAt)}`) : null),
        h('p', { class: 'admin-thought' }, post.thought),
        h('div', { class: 'admin-foot' }, h('span', { class: 'admin-song' }, post.song), del));
    }

    function sync() { delSel.disabled = !picked.size; delSel.textContent = picked.size ? `Delete selected (${picked.size})` : 'Delete selected'; }

    function paint() {
      const v = visible();
      count.textContent = filter ? `${v.length} of ${rows.length} loaded` : `${rows.length} ${rows.length === 1 ? 'note' : 'notes'} loaded`;
      list.replaceChildren(...v.map(row));
      if (!v.length) list.append(h('li', { class: 'empty' }, h('p', {}, rows.length ? 'No notes match that search.' : 'No notes yet.')));
      more.hidden = done;
      sync();
    }

    async function load() {
      if (busy) return;
      busy = true; err.textContent = ''; more.disabled = true;
      try {
        const next = await data.adminList(rows.length, PAGE);
        rows = rows.concat(next);
        if (next.length < PAGE) done = true;
        paint();
      } catch (e) { fail(err, e); } finally { busy = false; more.disabled = false; }
    }

    search.addEventListener('input', () => { filter = search.value; paint(); });
    more.addEventListener('click', load);
    delSel.addEventListener('click', async () => {
      if (!await window.Hushtrack.confirmDanger(`Delete ${picked.size} selected note(s)? This can’t be undone.`)) return;
      delSel.disabled = true; err.textContent = '';
      try {
        const removed = new Set(await data.removeMany([...picked]));
        rows = rows.filter(p => !removed.has(p.id));
        picked.clear();
        paint();
      } catch (e) { fail(err, e); sync(); }
    });
    load();
  }

  /* ---------- Users ---------- */
  async function users() {
    const err = status(), list = h('ul', { class: 'admin-list' });
    body.append(h('p', { class: 'page-sub' }, 'Ban stops an account from logging in. Delete removes it for good. Admins can’t be changed here.'), err, list);

    async function act(fn, ok) {
      err.textContent = '';
      try { await fn(); await refresh(); } catch (e) { fail(err, e); }
    }

    function row(u) {
      const actions = h('div', { class: 'admin-actions' });
      if (!u.is_admin) {
        const ban = h('button', { type: 'button', class: 'btn-sm outline' }, u.banned ? 'Unban' : 'Ban');
        ban.addEventListener('click', () => act(() => rpc('admin_set_ban', { uid: u.id, banned: !u.banned })));
        const del = h('button', { type: 'button', class: 'btn-sm outline danger' }, 'Delete');
        del.addEventListener('click', async () => { if (await window.Hushtrack.confirmDanger(`Delete the account “${u.username}”? This can’t be undone.`)) act(() => rpc('admin_delete_user', { uid: u.id })); });
        actions.append(ban, del);
      }
      return h('li', { class: 'admin-row' },
        h('div', { class: 'admin-meta' },
          h('strong', {}, `@${u.username}`),
          u.is_admin ? h('span', { class: 'admin-tag' }, 'Admin') : null,
          u.banned ? h('span', { class: 'admin-tag' }, 'Banned') : null,
          h('span', {}, `Joined ${ago(new Date(u.created_at).getTime())}`),
          h('span', {}, u.last_sign_in_at ? `Last seen ${ago(new Date(u.last_sign_in_at).getTime())}` : 'Never signed in')),
        h('div', { class: 'admin-foot' }, h('span'), actions));
    }

    async function refresh() {
      const rows = await rpc('admin_list_users');
      list.replaceChildren(...rows.map(row));
      if (!rows.length) list.append(h('li', { class: 'empty' }, h('p', {}, 'No accounts yet.')));
    }
    try { await refresh(); } catch (e) { fail(err, e); }
  }

  /* ---------- Site controls ---------- */
  async function site() {
    const err = status(), ok = h('p', { class: 'admin-ok', role: 'status' });
    let s = { announcement: '', announcement_on: false, maintenance: false, posting_enabled: true };
    try { s = { ...s, ...(await rpc('get_site_settings')) }; } catch (e) { fail(err, e); }

    const toggle = (key, title, hint) => {
      const box = h('input', { type: 'checkbox', id: `s-${key}` });
      box.checked = Boolean(s[key]);
      box.addEventListener('change', () => { s[key] = box.checked; });
      return h('div', { class: 'setting' }, h('div', { class: 'admin-check' }, box, h('label', { for: `s-${key}` }, title)), h('p', {}, hint));
    };
    const text = h('textarea', { id: 's-announcement', rows: '2', maxlength: '280', placeholder: 'Shown as a banner at the top of every page' });
    text.value = s.announcement || '';
    text.addEventListener('input', () => { s.announcement = text.value; });

    const save = h('button', { type: 'button', class: 'btn' }, 'Save changes');
    save.addEventListener('click', async () => {
      save.disabled = true; err.textContent = ''; ok.textContent = '';
      try { s = { ...s, ...(await rpc('admin_set_site_settings', { s })) }; ok.textContent = 'Saved. Changes are live.'; }
      catch (e) { fail(err, e); } finally { save.disabled = false; }
    });

    body.append(
      toggle('posting_enabled', 'Allow new notes', 'Turn this off to pause posting. People can still read notes.'),
      toggle('maintenance', 'Maintenance mode', 'Visitors see a “back soon” page. You can still log in and use the admin panel.'),
      h('div', { class: 'setting' }, h('div', { class: 'admin-check' }, toggle('announcement_on', 'Show announcement banner', '').firstChild), text),
      err, ok, save);
  }

  gate();
  A.onChange(gate);
})();
