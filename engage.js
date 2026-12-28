/* Anonynote engagement: the three-dot menu, hearts and likes, views, threaded comments with
   up/down votes, and reporting. Loaded after core.js on every page that shows note cards.
   core.js calls Hushtrack.engage.mount() for each card it builds. */
(() => {
  'use strict';

  const H = window.Hushtrack;
  if (!H) return;
  const { h, data, toast, stamp, whenText, REASONS, stalkButton } = H;
  // If core.js is an older copy than this file (a half-finished upload or a cached copy), say so.
  if (typeof data.report !== 'function' || typeof data.ownProfile !== 'function') {
    document.addEventListener('DOMContentLoaded', () => toast('Some site files are out of date. Re-upload every file, then hard refresh.'));
    return;
  }

  /* ---------- Small helpers ---------- */

  const PATHS = {
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.3l7.8-7.8 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    like: '<path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.3a2 2 0 0 0 2-1.7l1.4-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/>',
    comment: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
    up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    reply: '<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>'
  };

  function icon(name) {
    const el = h('span', { class: `ico ico-${name}`, 'aria-hidden': 'true' });
    el.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
    return el;
  }

  const fmt = n => {
    n = Number(n) || 0;
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '')}k`;
    return String(n);
  };
  const plural = (n, one, many) => `${fmt(n)} ${Number(n) === 1 ? one : many}`;

  function goLogin() {
    const here = `${window.location.pathname.split('/').pop() || 'index.html'}${window.location.search}`;
    window.location.href = `auth.html?next=${encodeURIComponent(here)}`;
  }

  function fail(e) {
    if (e && e.needsLogin) { toast(e.message); setTimeout(goLogin, 900); }
    else toast((e && e.message) || 'Something went wrong. Try again.');
  }

  let moderator = false;   // true for the admin: they may delete anything
  data.isAdminUser().then(ok => { moderator = ok; });
  if (window.HTAuth) window.HTAuth.onChange(() => { moderator = false; data.isAdminUser().then(ok => { moderator = ok; }); });

  /* ---------- The three-dot popover (lives on <body> so cards can't clip it) ---------- */

  let pop = null;
  let popAnchor = null;
  const popOff = [];

  function closeMenu(restoreFocus) {
    if (!pop) return;
    pop.remove();
    popOff.splice(0).forEach(off => off());
    popAnchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus) popAnchor.focus({ preventScroll: true });
    pop = null;
    popAnchor = null;
  }

  function openMenu(anchor, items) {
    if (pop && popAnchor === anchor) return closeMenu(true);
    closeMenu();
    popAnchor = anchor;
    pop = h('div', { class: 'pop', role: 'menu' }, items.map(it => {
      const b = h('button', { type: 'button', role: 'menuitem', class: `pop-item${it.danger ? ' danger' : ''}` }, icon(it.icon), it.label);
      b.addEventListener('click', () => { closeMenu(); it.run(); });
      return b;
    }));
    document.body.append(pop);
    anchor.setAttribute('aria-expanded', 'true');

    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, ph = pop.offsetHeight;
    const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    const below = r.bottom + 6;
    const top = below + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 6) : below;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    const buttons = () => [...pop.querySelectorAll('button')];
    buttons()[0].focus({ preventScroll: true });

    const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); popOff.push(() => target.removeEventListener(type, fn, opts)); };
    on(document, 'pointerdown', e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closeMenu(); }, true);
    on(document, 'keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
      else if (e.key === 'Tab') closeMenu();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const list = buttons();
        const i = list.indexOf(document.activeElement);
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus({ preventScroll: true });
      }
    });
    on(window, 'scroll', () => closeMenu(), { capture: true, passive: true });
    on(window, 'resize', () => closeMenu());
  }

  function menuButton(label, getItems) {
    const btn = h('button', { type: 'button', class: 'more-btn', 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('more'));
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const items = getItems();
      if (items.length) openMenu(btn, items);
    });
    return btn;
  }

  /* ---------- Report dialog ---------- */

  // Turn raw database/network errors into something a person can act on.
  function reportError(e) {
    const m = String((e && e.message) || '');
    if (e && e.needsLogin) return e;
    if (/uuid/i.test(m)) return new Error('This note was never saved online, so it can’t be reported.');
    if (/jwt|not authenticated|permission denied|log in/i.test(m)) return Object.assign(new Error('Your login ran out. Log in again to report.'), { needsLogin: true });
    if (/failed to fetch|networkerror|load failed/i.test(m)) return new Error('No connection. Check your internet and try again.');
    return e instanceof Error && m ? e : new Error('Couldn’t send that. Try again.');
  }

  function openReport(type, id) {
    document.querySelectorAll('dialog.dlg').forEach(d => d.remove());
    try { buildReport(type, id); } catch (e) { fail(reportError(e)); }
  }

  function buildReport(type, id) {
    const what = type === 'note' ? 'note' : 'comment';
    const cancel = h('button', { type: 'button', class: 'btn outline' }, 'Cancel');
    let dlg;
    const close = () => { try { if (dlg.open && dlg.close) dlg.close(); } catch { /* already closed */ } dlg.remove(); };
    const show = () => {
      document.body.append(dlg);
      dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
      dlg.addEventListener('click', e => { if (e.target === dlg) close(); });   // the dimmed area
      cancel.addEventListener('click', close);
      try {
        if (dlg.showModal) dlg.showModal(); else throw new Error('no dialog');
      } catch {
        dlg.setAttribute('open', '');       // very old browsers: show it as a plain overlay
        dlg.classList.add('dlg-plain');
      }
    };

    // Guests get a clear message instead of an error and a surprise redirect.
    if (!data.canInteract()) {
      const login = h('button', { type: 'button', class: 'btn' }, 'Log in');
      login.addEventListener('click', goLogin);
      dlg = h('dialog', { class: 'dlg', 'aria-labelledby': 'rp-title' },
        h('div', { class: 'dlg-form' },
          h('h2', { id: 'rp-title', class: 'dlg-title' }, `Report this ${what}`),
          h('p', { class: 'dlg-sub' }, 'Log in to send a report. It stays private: nobody can see who reported.'),
          h('div', { class: 'dlg-actions' }, cancel, login)));
      return show();
    }

    let reason = '';
    const err = h('p', { class: 'error', role: 'alert' });
    const send = h('button', { type: 'submit', class: 'btn', disabled: true }, 'Send report');
    const details = h('textarea', { id: 'rp-details', rows: '3', maxlength: '300', placeholder: 'Anything we should know? (optional)', 'aria-label': 'More details (optional)' });

    const options = REASONS.map(([value, label]) => {
      const input = h('input', { type: 'radio', name: 'reason', value });
      input.addEventListener('change', () => { reason = value; send.disabled = false; });
      return h('label', { class: 'opt' }, input, h('span', {}, label));
    });

    const form = h('form', { class: 'dlg-form', novalidate: true },
      h('h2', { id: 'rp-title', class: 'dlg-title' }, `Report this ${what}`),
      h('p', { class: 'dlg-sub' }, 'Reports are private. The person who posted it won’t know it was you.'),
      h('div', { class: 'opts', role: 'radiogroup', 'aria-labelledby': 'rp-title' }, options),
      details, err,
      h('div', { class: 'dlg-actions' }, cancel, send));
    dlg = h('dialog', { class: 'dlg', 'aria-labelledby': 'rp-title' }, form);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!reason) return;
      send.disabled = true;
      err.textContent = '';
      try {
        await data.report(type, id, reason, details.value);
        close();
        toast('Thanks. We’ll take a look.');
      } catch (raw) {
        const error = reportError(raw);
        if (error.needsLogin) { close(); return fail(error); }
        err.textContent = error.message;
        send.disabled = false;
      }
    });

    show();
  }

  /* ---------- Views: counted once the card has been on screen for a moment ---------- */

  const viewWatch = new Map();   // card -> { timer, fire }
  const viewIO = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => entries.forEach(en => {
        const w = viewWatch.get(en.target);
        if (!w) return;
        clearTimeout(w.timer);
        if (en.isIntersecting) w.timer = setTimeout(() => { if (en.target.isConnected) { viewIO.unobserve(en.target); viewWatch.delete(en.target); w.fire(); } }, 1200);
      }), { threshold: 0.5 })
    : null;

  function watchView(card, fire) {
    if (!viewIO) return fire();
    viewWatch.set(card, { timer: 0, fire });
    viewIO.observe(card);
  }

  /* ---------- Comments ---------- */

  const ADJ = ['Quiet', 'Curious', 'Gentle', 'Sleepy', 'Bright', 'Brave', 'Calm', 'Clever', 'Cosy', 'Dreamy'];
  const ANI = ['Fox', 'Otter', 'Owl', 'Panda', 'Heron', 'Moth', 'Lynx', 'Finch', 'Koala', 'Seal'];
  function anonName(n) {
    const i = Math.max(1, Number(n) || 1) - 1;
    const base = `${ADJ[i % 10]} ${ANI[Math.floor(i / 10) % 10]}`;
    return i >= 100 ? `${base} ${Math.floor(i / 100) + 1}` : base;
  }

  function buildComments(post, onCount) {
    let list = [];
    let sort = 'top';
    let loaded = false;
    const collapsed = new Set();
    let replying = null;

    const panel = h('section', { class: 'comments', 'aria-label': 'Comments' });
    const title = h('h3', { class: 'c-title' }, 'Comments');
    const topBtn = h('button', { type: 'button', 'aria-pressed': 'true' }, 'Top');
    const newBtn = h('button', { type: 'button', 'aria-pressed': 'false' }, 'New');
    const sorter = h('div', { class: 'seg c-sort', role: 'group', 'aria-label': 'Sort comments' }, topBtn, newBtn);
    const composeSlot = h('div', { class: 'c-compose-slot' });
    const listEl = h('ul', { class: 'c-list' });
    panel.append(h('div', { class: 'c-head' }, title, sorter), composeSlot, listEl);

    const setSort = next => {
      sort = next;
      topBtn.setAttribute('aria-pressed', String(next === 'top'));
      newBtn.setAttribute('aria-pressed', String(next === 'new'));
      paint();
    };
    topBtn.addEventListener('click', () => setSort('top'));
    newBtn.addEventListener('click', () => setSort('new'));

    function composer(opts) {
      if (!data.canInteract()) {
        return h('p', { class: 'c-login' }, 'Log in to join the conversation. ', h('a', { href: `auth.html?next=${encodeURIComponent(`${window.location.pathname.split('/').pop() || 'index.html'}${window.location.search}`)}` }, 'Log in or sign up'));
      }
      const ta = h('textarea', { rows: opts.reply ? '2' : '1', maxlength: '500', placeholder: opts.placeholder, 'aria-label': opts.placeholder });
      const count = h('span', { class: 'c-count' }, '');
      const post_ = h('button', { type: 'button', class: 'btn-sm', disabled: true }, opts.reply ? 'Reply' : 'Comment');
      const row = h('div', { class: 'c-compose-foot' }, count, opts.reply ? h('button', { type: 'button', class: 'text-btn', onclick: () => { replying = null; paint(); } }, 'Cancel') : null, post_);

      const sync = () => {
        const len = ta.value.trim().length;
        post_.disabled = !len;
        count.textContent = ta.value.length > 400 ? `${ta.value.length}/500` : '';
        ta.style.height = 'auto';
        ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
      };
      ta.addEventListener('input', sync);
      const submit = async () => {
        if (post_.disabled) return;
        post_.disabled = true;
        ta.disabled = true;
        try {
          await data.addComment(post.id, ta.value, opts.parentId || null);
          if (opts.parentId) { collapsed.delete(opts.parentId); replying = null; }
          ta.value = '';
          await load(true);
        } catch (e) { fail(e); }
        ta.disabled = false;
        sync();
      };
      post_.addEventListener('click', submit);
      ta.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); submit(); } });
      const box = h('div', { class: `c-compose${opts.reply ? ' is-reply' : ''}` }, ta, row);
      if (opts.focus) queueMicrotask(() => ta.focus({ preventScroll: false }));
      return box;
    }

    async function vote(c, value) {
      if (!data.canInteract()) return fail(Object.assign(new Error('Log in to vote.'), { needsLogin: true }));
      const prev = { score: c.score, myVote: c.myVote };
      const next = c.myVote === value ? 0 : value;
      c.score += next - c.myVote;
      c.myVote = next;
      paint();
      try {
        const r = await data.voteComment(c.id, value);
        c.score = r.score; c.myVote = r.myVote;
      } catch (e) { c.score = prev.score; c.myVote = prev.myVote; fail(e); }
      paint();
    }

    async function remove(c) {
      if (!await window.Hushtrack.confirmDanger(c.parentId ? 'Delete this reply?' : 'Delete this comment and its replies?')) return;
      try { await data.deleteComment(c.id); await load(true); } catch (e) { fail(e); }
    }

    function commentEl(c, replies) {
      const hue = (c.anon * 47) % 360;
      const name = c.username || anonName(c.anon);
      const items = () => {
        const out = [];
        if (c.mine || moderator) out.push({ label: 'Delete', icon: 'trash', danger: true, run: () => remove(c) });
        if (!c.mine) out.push({ label: 'Report', icon: 'flag', run: () => openReport('comment', c.id) });
        return out;
      };
      const up = h('button', { type: 'button', class: `vote${c.myVote === 1 ? ' on' : ''}`, 'aria-label': 'Upvote', 'aria-pressed': String(c.myVote === 1) }, icon('up'));
      const down = h('button', { type: 'button', class: `vote${c.myVote === -1 ? ' on' : ''}`, 'aria-label': 'Downvote', 'aria-pressed': String(c.myVote === -1) }, icon('down'));
      up.addEventListener('click', () => vote(c, 1));
      down.addEventListener('click', () => vote(c, -1));

      const actions = h('div', { class: 'c-actions' },
        h('div', { class: 'votes' }, up, h('span', { class: 'score', 'aria-label': `Score ${c.score}` }, fmt(c.score)), down),
        h('button', { type: 'button', class: 'c-reply-btn', onclick: () => { replying = replying === c.id ? null : c.id; paint(); } }, icon('reply'), 'Reply'));

      const li = h('li', { class: 'cm', 'data-id': c.id },
        h('div', { class: 'cm-row' },
          h('span', { class: 'cm-avatar', style: `--h:${hue}`, 'aria-hidden': 'true' }, name.charAt(0)),
          h('div', { class: 'cm-main' },
            h('div', { class: 'cm-head' },
              h('div', { class: 'cm-who' },
                c.username
                  ? h('a', { class: 'cm-name', href: `profile.html?u=${encodeURIComponent(c.username)}` }, h('strong', {}, name))
                  : h('strong', {}, name),
                c.role ? h('span', { class: `cm-role ${c.role}`, title: c.role === 'owner' ? 'Owner of Anonynote' : 'Admin and moderator' }, c.role === 'owner' ? 'Owner' : 'Admin') : null,
                c.mine ? h('span', { class: 'cm-you' }, 'You') : (c.username && stalkButton ? stalkButton(c.username) : null),
                h('time', { class: 'cm-when', datetime: new Date(c.createdAt).toISOString(), title: new Date(c.createdAt).toLocaleString() }, whenText(c.createdAt))),
              menuButton('Comment options', items)),
            h('p', { class: 'cm-body' }, c.body),
            actions,
            replying === c.id ? composer({ reply: true, parentId: c.id, placeholder: 'Write a reply…', focus: true }) : null)));

      if (replies && replies.length) {
        const isCollapsed = collapsed.has(c.id);
        const toggle = h('button', { type: 'button', class: 'c-toggle', 'aria-expanded': String(!isCollapsed) },
          isCollapsed ? `View ${plural(replies.length, 'reply', 'replies')}` : 'Hide replies');
        toggle.addEventListener('click', () => { if (collapsed.has(c.id)) collapsed.delete(c.id); else collapsed.add(c.id); paint(); });
        li.querySelector('.cm-main').append(toggle);
        if (!isCollapsed) li.querySelector('.cm-main').append(h('ul', { class: 'c-replies' }, replies.map(r => commentEl(r, null))));
      }
      return li;
    }

    function paint() {
      title.textContent = list.length ? `Comments · ${fmt(list.length)}` : 'Comments';
      sorter.hidden = list.filter(c => !c.parentId).length < 2;
      composeSlot.replaceChildren(composer({ placeholder: 'Add a comment…' }));

      const byParent = new Map();
      list.filter(c => c.parentId).forEach(c => { (byParent.get(c.parentId) || byParent.set(c.parentId, []).get(c.parentId)).push(c); });
      const tops = list.filter(c => !c.parentId).sort((a, b) =>
        sort === 'new' ? b.createdAt - a.createdAt : (b.score - a.score) || (a.createdAt - b.createdAt));

      // Keep an unsent reply when the list redraws for a vote.
      const draft = listEl.querySelector('.is-reply textarea');
      const draftText = draft ? draft.value : '';
      if (!tops.length) listEl.replaceChildren(h('li', { class: 'c-empty' }, loaded ? 'No comments yet. Say something kind.' : 'Loading…'));
      else listEl.replaceChildren(...tops.map(c => commentEl(c, byParent.get(c.id))));
      const again = listEl.querySelector('.is-reply textarea');
      if (again && draftText) { again.value = draftText; again.dispatchEvent(new Event('input')); }
    }

    async function load(quiet) {
      try {
        list = await data.comments(post.id);
        loaded = true;
        onCount(list.length);
        paint();
      } catch (e) {
        if (!quiet) listEl.replaceChildren(h('li', { class: 'c-empty' }, 'Couldn’t load comments.'));
        else fail(e);
      }
    }

    paint();
    return { panel, load: () => (loaded ? Promise.resolve() : load()) };
  }

  /* ---------- Mounting on a card ---------- */

  function mount(card, post, opts) {
    const head = card.querySelector('.card-head');
    const sealed = opts.sealed;

    // Three dots: delete (your own note, or anything if you are the admin) and report (everyone else's).
    const items = () => {
      const out = [];
      if (post.mine || moderator) {
        out.push({
          label: 'Delete', icon: 'trash', danger: true,
          run: async () => {
            if (!await window.Hushtrack.confirmDanger('Delete this note?')) return;
            const asAdmin = !post.mine;
            if (opts.onDelete) return opts.onDelete(post, asAdmin);
            data.remove(post, asAdmin)
              .then(() => { const li = card.closest('li'); if (li) li.remove(); else window.location.replace('discover.html'); })
              .catch(e => toast(e.message));
          }
        });
      }
      if (!post.mine && !sealed) out.push({ label: 'Report', icon: 'flag', run: () => openReport('note', post.id) });
      return out;
    };
    if (head && (post.mine || !sealed)) head.append(menuButton('Note options', items));

    if (sealed) return;

    /* Reactions, comments and views */
    let counts = { hearts: 0, likes: 0, comments: 0, views: 0, myHeart: false, myLike: false };
    const heart = h('button', { type: 'button', class: 'react heart', 'aria-pressed': 'false' }, icon('heart'), h('span', { class: 'n' }));
    const like = h('button', { type: 'button', class: 'react like', 'aria-pressed': 'false' }, icon('like'), h('span', { class: 'n' }));
    const talk = h('button', { type: 'button', class: 'react talk', 'aria-expanded': 'false' }, icon('comment'), h('span', { class: 'n' }));
    const seen = h('span', { class: 'views' }, icon('eye'), h('span', { class: 'n' }));
    const bar = h('div', { class: 'engage' }, h('div', { class: 'engage-main' }, heart, like, talk), seen);
    card.append(bar);

    function paint(pop) {
      const set = (btn, n, on, singular, plural_) => {
        btn.querySelector('.n').textContent = fmt(n);
        btn.classList.toggle('on', on);
        if (on !== null) btn.setAttribute('aria-pressed', String(on));
        btn.setAttribute('aria-label', `${on ? 'Remove ' : ''}${singular}, ${plural(n, singular.toLowerCase() === 'heart' ? 'heart' : 'like', plural_)}`);
      };
      set(heart, counts.hearts, counts.myHeart, 'Heart', 'hearts');
      set(like, counts.likes, counts.myLike, 'Like', 'likes');
      talk.querySelector('.n').textContent = counts.comments ? fmt(counts.comments) : '';
      talk.setAttribute('aria-label', `Comments, ${plural(counts.comments, 'comment', 'comments')}`);
      seen.querySelector('.n').textContent = fmt(counts.views);
      seen.setAttribute('title', plural(counts.views, 'view', 'views'));
      seen.setAttribute('aria-label', plural(counts.views, 'view', 'views'));
      if (pop) { const b = pop === 'heart' ? heart : like; b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
    }
    paint();

    let touched = false;
    const busy = new Set();
    // The same note can be on screen twice (in the feed and opened on top), so keep both copies in step.
    document.addEventListener('ht:reacted', e => {
      if (e.detail.id !== String(post.id)) return;
      const { kind, r } = e.detail;
      touched = true;
      counts[kind === 'heart' ? 'myHeart' : 'myLike'] = r.on;
      counts.hearts = r.hearts; counts.likes = r.likes;
      paint();
    });

    async function react(kind) {
      if (!data.canInteract()) return fail(Object.assign(new Error('Log in to react.'), { needsLogin: true }));
      if (busy.has(kind)) return; // still saving the last tap
      busy.add(kind);
      touched = true;
      const mine = kind === 'heart' ? 'myHeart' : 'myLike';
      const total = kind === 'heart' ? 'hearts' : 'likes';
      const prev = { ...counts };
      counts[mine] = !counts[mine];
      counts[total] = Math.max(0, counts[total] + (counts[mine] ? 1 : -1));
      paint(counts[mine] ? kind : null);
      try {
        const r = await data.react(post.id, kind);
        document.dispatchEvent(new CustomEvent('ht:reacted', { detail: { id: String(post.id), kind, r } }));
      } catch (e) { counts = prev; fail(e); }
      busy.delete(kind);
      paint();
    }
    heart.addEventListener('click', () => react('heart'));
    like.addEventListener('click', () => react('like'));

    const thread = buildComments(post, n => { counts.comments = n; paint(); });
    const holder = h('div', { class: 'comments-wrap' }, thread.panel);
    holder.hidden = true;
    card.append(holder);

    function setOpen(open) {
      holder.hidden = !open;
      talk.setAttribute('aria-expanded', String(open));
      talk.classList.toggle('on', open);
      if (open) thread.load();
    }
    talk.addEventListener('click', () => setOpen(holder.hidden));

    data.engagement(post.id).then(c => {
      // A tap made while the counts were loading is newer than what just arrived.
      if (touched) { counts.comments = c.comments; counts.views = c.views; }
      else counts = { ...counts, ...c };
      paint();
    });
    if (opts.full) setOpen(true);

    watchView(card, async () => {
      const total = await data.recordView(post.id);
      if (total != null) { counts.views = Math.max(counts.views, total); paint(); }
    });
  }

  H.engage = { mount, openReport };
})();
