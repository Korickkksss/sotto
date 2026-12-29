(() => {
  'use strict';

  const { h, norm, ago, data, buildCard, isSealed, watchCountdowns, stalkButton } = window.Hushtrack;
  const A = window.HTAuth;

  const form = document.getElementById('search-form');
  const input = document.getElementById('q');
  const suggestions = document.getElementById('suggestions');
  const titleEl = document.getElementById('results-title');
  const summaryEl = document.getElementById('summary');
  const listEl = document.getElementById('results');
  const latestBtn = document.getElementById('latest');
  const wanderLink = document.getElementById('wander');
  const panelEl = document.getElementById('name-panel');
  const toastEl = document.getElementById('toast');

  const params = new URLSearchParams(window.location.search);
  let query = params.get('q') || '';
  const justPosted = params.get('posted') === '1';
  const IDLE_MS = 10000;     // refresh the wall after this much inactivity
  const FIRST_PAINT = 15;    // cards drawn straight away; the rest follow a moment later

  input.value = query;
  data.names().then(names => suggestions.replaceChildren(...names.map(name => h('option', { value: name }))));

  const hasQuery = () => Boolean(norm(query));

  function syncUrl() {
    const next = new URLSearchParams();
    next.set('q', query);
    history.replaceState(null, '', `${window.location.pathname}?${next}`);
  }

  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth; // restart the animation
    toastEl.classList.add('show');
  }

  function emptyState(text, linkText, href) {
    return h('li', { class: 'empty', style: '--i:0' },
      h('p', {}, text),
      h('a', { class: 'btn', href }, linkText)
    );
  }

  /* ---------- Cache: show the last list instantly, then update it ---------- */

  const cacheKey = () => `sotto.wall.${norm(query)}`;
  function readCache() {
    if (!data.isRemote()) return null;
    try {
      const rows = JSON.parse(localStorage.getItem(cacheKey()) || 'null');
      return Array.isArray(rows) && rows.length ? rows : null;
    } catch { return null; }
  }
  function writeCache(list) {
    if (!data.isRemote()) return;
    try { localStorage.setItem(cacheKey(), JSON.stringify(list.slice(0, 40))); } catch { /* full or unavailable */ }
  }
  function dropCache() { try { localStorage.removeItem(cacheKey()); } catch { /* unavailable */ } }

  /* ---------- Drawing ---------- */

  const sig = p => [p.id, isSealed(p) ? 1 : 0, (p.thought || '').length, p.song, p.unlockAt, p.mine ? 1 : 0].join('|');

  const onDelete = (post, asAdmin) => {
    data.remove(post, asAdmin)
      .then(() => { dropCache(); return refresh(); })
      .catch(error => showToast(error.message));
  };

  function makeNode(post, index, quiet) {
    // On a single name's wall every card is for the same name: the header already has the Stalk button.
    const li = buildCard(post, { index, onDelete, stalk: !hasQuery() });
    li.dataset.id = post.id;
    li.dataset.sig = sig(post);
    li.dataset.t = String(post.createdAt);
    if (quiet) li.classList.add('quiet');
    return li;
  }

  function paintMeta(list) {
    titleEl.textContent = hasQuery() ? `Notes for ${query}` : 'Latest notes';
    const sealed = list.filter(isSealed).length;
    if (!list.length) summaryEl.textContent = '';
    else if (!hasQuery()) summaryEl.textContent = 'Search a name above to find the notes left for it.';
    else {
      const count = `${list.length} ${list.length === 1 ? 'note' : 'notes'}`;
      summaryEl.textContent = sealed ? `${count}, ${sealed} still sealed` : count;
    }
  }

  function showEmpty() {
    listEl.replaceChildren(hasQuery()
      ? emptyState(`Nothing for ${query} yet.`, `Leave the first note for ${query}`, `write.html?to=${encodeURIComponent(query)}`)
      : emptyState('No notes yet.', 'Leave a note', 'write.html'));
  }

  function showSkeleton() {
    listEl.replaceChildren(...[0, 1, 2].map(() => h('li', { class: 'skeleton', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'))));
  }

  // Seamless update: keep every card that hasn't changed (open players keep playing, nothing
  // replays its animation), add new ones quietly, and remove the ones that are gone.
  function sync(list) {
    paintMeta(list);
    if (!list.length) return showEmpty();
    const old = new Map();
    for (const li of listEl.children) if (li.dataset && li.dataset.id) old.set(li.dataset.id, li);

    const nodes = list.map(post => {
      const have = old.get(String(post.id));
      if (have && have.dataset.sig === sig(post)) {
        const when = have.querySelector('.when');
        if (when) when.textContent = ago(post.createdAt);
        return have;
      }
      return makeNode(post, 0, true);
    });

    let cursor = listEl.firstElementChild;
    for (const node of nodes) {
      if (node === cursor) { cursor = cursor.nextElementSibling; continue; }
      listEl.insertBefore(node, cursor);
    }
    while (cursor) { const next = cursor.nextElementSibling; cursor.remove(); cursor = next; }
  }

  // First paint of a search: a few cards animate in, the rest are added right after.
  function paintFresh(list) {
    paintMeta(list);
    if (!list.length) return showEmpty();
    listEl.replaceChildren(...list.slice(0, FIRST_PAINT).map((post, i) => makeNode(post, i, false)));
    if (list.length > FIRST_PAINT) {
      const mine = seq;
      setTimeout(() => { if (mine === seq) sync(list); }, 60);
    }
  }

  // Sends this name's link through the phone's share sheet, or copies it.
  async function shareName(name) {
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('q', name);
    const text = `${name}, someone may have left you a note.`;
    try {
      if (navigator.share) await navigator.share({ title: 'Anonynote', text, url: url.href });
      else { await navigator.clipboard.writeText(`${text} ${url.href}`); showToast('Link copied'); }
    } catch (error) {
      if (error.name !== 'AbortError') showToast('Couldn’t share the link');
    }
  }

  /* ---------- Who the name is: stats, profile link, Stalk ---------- */

  let panelFor = '';
  async function paintName() {
    const name = query.trim();
    const key = norm(name);
    if (!key || key === 'everyone' || name.length > 24) { panelFor = ''; panelEl.hidden = true; panelEl.replaceChildren(); return; }
    if (panelFor === key) return;   // already showing this name
    panelFor = key;
    const stats = await data.nameStats(name);
    if (panelFor !== key || !stats) { if (!stats) { panelEl.hidden = true; } return; }
    const parts = [
      `${Number(stats.notes).toLocaleString('en-US')} ${Number(stats.notes) === 1 ? 'note' : 'notes'}`,
      `${Number(stats.stalkers).toLocaleString('en-US')} ${Number(stats.stalkers) === 1 ? 'stalker' : 'stalkers'}`
    ];
    panelEl.replaceChildren(
      h('p', { class: 'name-stats' }, parts.join(' · ')),
      h('div', { class: 'name-actions' },
        stats.is_account ? h('a', { class: 'btn-sm outline', href: `profile.html?u=${encodeURIComponent(key)}` }, 'View profile') : null,
        stalkButton(name, { big: true }),
        h('button', { type: 'button', class: 'btn-sm outline', onclick: () => shareName(name) }, 'Share')));
    panelEl.hidden = false;
  }

  /* ---------- Loading ---------- */

  let seq = 0;

  async function render() {
    const mine = ++seq;
    syncUrl();
    latestBtn.hidden = !hasQuery();
    wanderLink.hidden = hasQuery();
    paintName();

    const cached = readCache();
    if (cached) { summaryEl.textContent = ''; paintFresh(cached); titleEl.textContent = hasQuery() ? `Notes for ${query}` : 'Latest notes'; }
    else if (data.isRemote()) showSkeleton();

    let list;
    try {
      list = await data.list(hasQuery() ? query : '');
    } catch {
      if (mine !== seq || cached) return;
      listEl.replaceChildren(h('li', { class: 'empty', style: '--i:0' }, h('p', {}, 'Couldn’t load notes. Check your connection and try again.')));
      summaryEl.textContent = '';
      return;
    }
    if (mine !== seq) return;
    writeCache(list);
    if (cached) sync(list); else paintFresh(list);
  }

  // Background refresh: same data, no animation, nothing visibly reloads.
  let refreshing = false;
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    const mine = seq;
    try {
      const list = await data.list(hasQuery() ? query : '');
      if (mine === seq) { writeCache(list); sync(list); }
    } catch { /* stay on what's showing */ }
    finally { refreshing = false; }
  }

  /* ---------- Auto refresh after 10 seconds of inactivity ---------- */

  let idle = null;
  function arm() {
    clearTimeout(idle);
    idle = setTimeout(async () => {
      const typing = document.activeElement === input;
      if (!document.hidden && !typing) await refresh();
      arm();   // keeps refreshing every 10 seconds for as long as the person stays idle
    }, IDLE_MS);
  }
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'].forEach(type =>
    window.addEventListener(type, arm, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) arm(); });

  form.addEventListener('submit', event => {
    event.preventDefault();
    query = input.value.trim();
    render();
  });

  latestBtn.addEventListener('click', () => {
    query = '';
    input.value = '';
    render();
    input.focus();
  });

  watchCountdowns(refresh);
  // Notes don't depend on who is signed in, so there's no reason to wait for the session.
  render().then(() => { if (justPosted) showToast('Note posted'); });
  arm();
})();
