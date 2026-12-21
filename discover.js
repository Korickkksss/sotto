/* Anonynote Discover: the most popular notes, a random shuffle, and the names you stalk.
   "Popular" ranks notes by reactions, comments and views. "For you" is a shuffle that stays fixed
   while you scroll (so nothing repeats). "Stalking" is the newest notes for every name you stalk.
   Notes stay anonymous: you stalk names, not authors. */
(() => {
  'use strict';

  const { h, norm, data, buildCard, watchCountdowns, toast, stalkButton } = window.Hushtrack;
  const A = window.HTAuth;

  const PAGE = 12;
  const tabs = { popular: document.getElementById('tab-popular'), stalking: document.getElementById('tab-stalking') };
  const feedEl = document.getElementById('feed');
  const noteEl = document.getElementById('feed-note');
  const endEl = document.getElementById('feed-end');
  const sentinel = document.getElementById('sentinel');
  const shuffleBtn = document.getElementById('shuffle');
  const peopleBox = document.getElementById('people');
  const peopleList = document.getElementById('people-list');

  const params = new URLSearchParams(window.location.search);
  const TAB_NAMES = ['popular', 'foryou', 'stalking'];
  let tab = TAB_NAMES.includes(params.get('tab')) ? params.get('tab') : 'popular';
  const tabNote = () => (tab === 'stalking' ? 'Newest notes for the names you stalk.' : tab === 'popular' ? 'Ranked by reactions, comments and views.' : 'A random mix. Shuffle again for a new order, or tap Popular to go back.');
  // "Shuffle" is a mode of the Popular tab, so only two tabs are shown.
  const paintTabs = () => Object.entries(tabs).forEach(([key, btn]) => btn.setAttribute('aria-selected', String(key === (tab === 'stalking' ? 'stalking' : 'popular'))));
  let seed = Math.random().toString(36).slice(2, 10);
  let offset = 0;
  let done = false;
  let loading = false;
  let run = 0;                 // bumps whenever the feed restarts, so late answers are ignored
  const seen = new Set();

  /* ---------- Small pieces ---------- */

  function empty(text, ...actions) {
    return h('li', { class: 'empty', style: '--i:0' }, h('p', {}, text), ...actions);
  }

  const onDelete = (post, asAdmin) => {
    data.remove(post, asAdmin).then(() => {
      const li = feedEl.querySelector(`[data-id="${CSS.escape(String(post.id))}"]`);
      if (li) li.remove();
      seen.delete(String(post.id));
      if (!feedEl.children.length) showEnd();
    }).catch(error => toast(error.message));
  };

  function makeNode(post, index) {
    const li = buildCard(post, { index, onDelete, stalk: true });
    li.dataset.id = post.id;
    return li;
  }

  function showEnd(text) {
    endEl.replaceChildren();
    if (text) endEl.append(h('p', {}, text));
    endEl.hidden = !text;
  }

  /* ---------- Who to stalk ---------- */

  async function loadPeople() {
    const list = await data.popularNames(10);
    if (!list.length) return;
    peopleList.replaceChildren(...list.map(p => {
      const name = String(p.to_name);
      const link = p.is_account
        ? h('a', { class: 'chip-name', href: `profile.html?u=${encodeURIComponent(norm(name))}` }, name)
        : h('a', { class: 'chip-name', href: `search.html?q=${encodeURIComponent(name)}` }, name);
      const meta = `${p.notes} ${Number(p.notes) === 1 ? 'note' : 'notes'}`;
      return h('li', { class: 'chip' },
        h('div', { class: 'chip-text' }, link, h('span', { class: 'chip-meta' }, meta)),
        stalkButton(name));
    }));
    peopleBox.hidden = false;
  }

  /* ---------- The feed ---------- */

  async function fetchPage() {
    if (tab === 'stalking') return data.stalkingFeed(offset, PAGE);
    if (tab === 'popular') return data.popular(offset, PAGE);
    return data.discover(seed, offset, PAGE);
  }

  async function loadMore() {
    if (loading || done) return;
    loading = true;
    const mine = run;
    showEnd();
    if (!feedEl.children.length) {
      feedEl.replaceChildren(...[0, 1, 2].map(() => h('li', { class: 'skeleton', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'))));
    }
    let rows;
    try {
      rows = await fetchPage();
    } catch (error) {
      if (mine !== run) return;
      loading = false;
      if (feedEl.querySelector('.skeleton')) feedEl.replaceChildren();
      if (!feedEl.children.length) feedEl.replaceChildren(empty('Couldn’t load notes. Check your connection and try again.',
        h('button', { type: 'button', class: 'btn', onclick: () => { feedEl.replaceChildren(); loadMore(); } }, 'Try again')));
      else toast(error.message);
      return;
    }
    if (mine !== run) return;
    loading = false;
    feedEl.querySelectorAll('.skeleton').forEach(el => el.remove());

    offset += rows.length;
    if (rows.length < PAGE) done = true;
    const fresh = rows.filter(p => !seen.has(String(p.id)));
    fresh.forEach(p => seen.add(String(p.id)));
    fresh.forEach((p, i) => feedEl.append(makeNode(p, Math.min(i, 8))));

    if (!feedEl.children.length) return showTabEmpty();
    if (done) showEnd(tab === 'foryou' ? 'You’ve seen every note. Shuffle for a new order.' : 'That’s everything for now.');
    // A short page can leave the sentinel in view, and the observer only fires on a change:
    // keep going until the screen is full.
    else requestAnimationFrame(checkSentinel);
  }

  function showTabEmpty() {
    if (tab === 'stalking') {
      const u = A && A.user();
      feedEl.replaceChildren(u
        ? empty('You’re not stalking anyone yet, or nothing new has been left for them.', h('button', { type: 'button', class: 'btn', onclick: () => setTab('foryou') }, 'Shuffle to find names'))
        : empty('Log in to stalk names and see their notes here.', h('a', { class: 'btn', href: 'auth.html?next=discover.html%3Ftab%3Dstalking' }, 'Log in or sign up')));
    } else {
      feedEl.replaceChildren(empty('No notes yet. Be the first.', h('a', { class: 'btn', href: 'write.html' }, 'Leave a note')));
    }
  }

  function restart() {
    run += 1;
    offset = 0; done = false; loading = false;
    seen.clear();
    feedEl.replaceChildren();
    showEnd();
    noteEl.textContent = tabNote();
    shuffleBtn.hidden = tab === 'stalking';
    return start();
  }

  async function start() {
    if (tab === 'stalking') {
      if (A) await A.ready;
      if (!(A && A.user())) return showTabEmpty();
    }
    return loadMore();
  }

  function setTab(next) {
    tab = next;
    paintTabs();
    const q = new URLSearchParams();
    if (tab === 'stalking') q.set('tab', tab);
    history.replaceState(null, '', `${window.location.pathname}${q.toString() ? `?${q}` : ''}`);
    window.scrollTo({ top: 0 });
    restart();
  }

  Object.entries(tabs).forEach(([key, btn]) => btn.addEventListener('click', () => { if (key !== tab) setTab(key); }));   // Popular also leaves a shuffle

  shuffleBtn.addEventListener('click', () => {
    seed = Math.random().toString(36).slice(2, 10);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tab !== 'foryou') { tab = 'foryou'; paintTabs(); history.replaceState(null, '', window.location.pathname); }
    restart();
  });

  /* ---------- Endless scrolling ---------- */

  let io = null;
  function checkSentinel() {
    const r = sentinel.getBoundingClientRect();
    if (r.top < window.innerHeight + 600) loadMore();
  }
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) loadMore(); }, { rootMargin: '600px 0px' });
    io.observe(sentinel);
  } else {
    window.addEventListener('scroll', checkSentinel, { passive: true });
  }

  /* ---------- Sealed notes that open while you watch ---------- */

  watchCountdowns(async () => {
    const stale = [...feedEl.querySelectorAll('li[data-id]')].filter(li => {
      const el = li.querySelector('[data-unlock]');
      return el && Number(el.dataset.unlock) <= Date.now();
    });
    for (const li of stale) {
      try {
        const post = await data.get(li.dataset.id);
        if (post && li.isConnected) li.replaceWith(Object.assign(makeNode(post, 0), {}));
      } catch { /* try again on the next tick */ }
    }
  });

  // Signing in or out changes who you stalk.
  if (A) A.onChange(() => { loadPeople(); if (tab === 'stalking') restart(); });

  /* ---------- Go ---------- */

  paintTabs();
  shuffleBtn.hidden = tab === 'stalking';
  noteEl.textContent = tabNote();
  loadPeople();
  start();
})();
