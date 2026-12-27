/* Anonynote: tapping a note floats it over the page you are on, with a liquid blur behind. */
(() => {
  'use strict';
  let open = null;
  const EASE = 'cubic-bezier(.22,1,.36,1)';
  const time = ms => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : ms);

  // The move that makes `el` sit exactly over `from`.
  function over(el, from) {
    const to = el.getBoundingClientRect();
    // One scale for both axes, so the text never looks squashed or stretched.
    return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
  }

  // Keeps the mini-player visible and tappable above the floating note.
  function raisePlayer(on) {
    const bar = document.querySelector('.miniplayer');
    if (bar) bar.style.zIndex = on ? '1002' : '';
  }

  function remove() {
    if (!open) return;
    const { layer, last, sheet, source, song } = open;
    // The song belongs to the open note, so it stops when the note closes.
    window.htNoteShut = true;
    raisePlayer(false);
    if (song && window.HTPlayer) window.HTPlayer.close();
    open = null;
    // If closed mid-animation, start from where the sheet is now, but measure it at rest.
    const now = getComputedStyle(sheet).transform;
    sheet.getAnimations().forEach(a => a.cancel());
    layer.classList.add('closing');
    document.documentElement.classList.remove('reading');
    const home = source.isConnected ? over(sheet, source.getBoundingClientRect()) : 'translateY(30px) scale(.95)';
    sheet.animate([{ transform: now, opacity: 1 }, { transform: home, opacity: 0 }], { duration: time(260), easing: EASE, fill: 'forwards' });
    setTimeout(() => layer.remove(), time(280));
    behind().forEach(el => { el.inert = false; });
    if (last && last.isConnected) last.focus({ preventScroll: true });
  }
  // Closing goes through history so the phone's back button also closes the note.
  // The flag stops a double tap or double Escape from going back two pages.
  const shut = () => { if (open && !open.closing) { open.closing = true; history.back(); } };
  // Page content behind the note; made inert so Tab stays inside the note.
  const behind = () => document.querySelectorAll('body > header, body > nav, body > main, body > footer');
  window.addEventListener('popstate', remove);

  // The flap opens, the letter slides up out of it, and the envelope drops away.
  function envelope(layer, sheet) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !sheet.animate) return;
    const part = name => Object.assign(document.createElement('i'), { className: name });
    const env = part('envelope');
    const flap = part('env-flap');
    const paper = part('env-letter');
    env.setAttribute('aria-hidden', 'true');
    env.append(flap, paper, part('env-pocket'));
    layer.append(env);
    flap.animate([
      { transform: 'rotateX(0deg)', zIndex: 2 }, { zIndex: 2, offset: .45 },
      { zIndex: 0, offset: .5 }, { transform: 'rotateX(180deg)', zIndex: 0 }
    ], { duration: 220, delay: 90, easing: 'ease-in-out', fill: 'forwards' });
    // The letter lifts out from behind the front pocket...
    paper.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-70%)' }],
      { duration: 220, delay: 270, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    env.animate([
      { opacity: 0, transform: 'translate(-50%, -50%) scale(.85)' },
      { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: .14 },
      { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: .62 },
      { opacity: 0, transform: 'translate(-50%, 50%) scale(.9)' }
    ], { duration: 800, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => env.remove();
    // ...then springs forward into the full note, a touch past its size before settling.
    sheet.animate([
      { opacity: 0, transform: 'translateY(-4vh) scale(.6)' },
      { opacity: 1, transform: 'translateY(-1vh) scale(1.05)', offset: .6 },
      { transform: 'scale(.985)', offset: .8 },
      { opacity: 1, transform: 'none' }
    ], { duration: 420, delay: 470, easing: 'ease-out', fill: 'backwards' });
  }

  async function float(id, link, source) {
    const H = window.Hushtrack;
    const layer = document.createElement('div');
    layer.className = 'reader';
    layer.style.paddingBottom = '7rem';   // room for the mini-player
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', 'Note');
    const close = H.h('button', { type: 'button', class: 'reader-close', onclick: shut }, 'Close');
    // Start with a copy of the tapped card, so the note seems to lift off the page.
    const copy = source.cloneNode(true);
    copy.querySelectorAll('.comments-wrap, iframe, audio').forEach(el => el.remove());
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    const sheet = H.h('div', { class: 'reader-sheet' }, copy);
    layer.append(sheet, close);
    layer.addEventListener('click', e => { if (e.target === layer) shut(); });

    window.htNoteShut = false;
    open = { layer, last: link, sheet, source };
    history.pushState({ reader: id }, '');
    document.documentElement.classList.add('reading');
    document.body.append(layer);
    behind().forEach(el => { el.inert = true; });
    close.focus({ preventScroll: true });
    envelope(layer, sheet);

    try {
      const post = await (early.get(id) || H.data.get(id));
      if (!open || open.layer !== layer) return;
      if (!post) throw new Error('That note is gone.');
      open.song = Boolean(post.song) && !H.isSealed(post);
      // Stop whatever was playing, so two songs never overlap.
      if (open.song && window.HTPlayer) window.HTPlayer.close();
      const full = H.buildCard(post, { full: true, autoplay: true });
      sheet.replaceChildren(full);
      raisePlayer(true);
    } catch (e) {
      if (!open || open.layer !== layer) return;
      sheet.replaceChildren(H.h('p', { class: 'reader-wait' }, (e && e.message) || 'Couldn’t open this note.'));
    }
  }

  // Start fetching as the finger lands, so the note is often ready by the time it pops up.
  const early = new Map();
  document.addEventListener('pointerdown', e => {
    const card = e.target.closest && e.target.closest('.card');
    const link = card && card.querySelector('a.read-more');
    if (!link || !window.Hushtrack || (open && open.layer.contains(card))) return;
    const id = new URL(link.href, window.location.href).searchParams.get('id');
    if (!id || early.has(id)) return;
    const wait = window.Hushtrack.data.get(id);
    wait.catch(() => {});
    early.set(id, wait);
    setTimeout(() => early.delete(id), 8000);
  }, true);

  // Capture phase: runs before the card's own "go to the note page" handler.
  document.addEventListener('click', e => {
    if (!window.Hushtrack || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || open && open.layer.contains(e.target)) return;
    const card = e.target.closest && e.target.closest('.card');
    if (!card) return;
    const link = card.querySelector('a.read-more');
    if (!link) return;
    const hit = e.target.closest('a, button');
    if (hit ? hit !== link : !e.target.closest('.card-body')) return;
    const id = new URL(link.href, window.location.href).searchParams.get('id');
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    if (!open) float(id, link, card);
  }, true);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && open && !document.querySelector('.pop, dialog[open]')) shut();
  });
})();

/* Seal date: a calendar on the page instead of the browser's pop-up picker. */
(() => {
  'use strict';
  const input = document.getElementById('unlock');
  const seal = document.getElementById('seal');
  const H = window.Hushtrack;
  if (!input || !seal || !H) return;
  const { h, toLocalInput } = H;
  const box = h('div', { class: 'cal', role: 'group', 'aria-label': 'Opening date and time' });
  input.type = 'hidden';
  input.after(box);
  let view = new Date();   // month on screen

  const value = () => new Date(input.value || Date.now() + 7 * 86400000);
  function pick(d) { input.value = toLocalInput(d); view = new Date(d); draw(); }
  const btn = (text, act, props = {}) => h('button', { type: 'button', onclick: act, ...props }, text);

  function draw() {
    const v = value();
    const y = view.getFullYear();
    const m = view.getMonth();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const at = (days, months = 0) => { const d = new Date(); d.setMonth(d.getMonth() + months); d.setDate(d.getDate() + days); return d; };
    const turn = n => () => { view = new Date(y, m + n, 1); draw(); };
    const shift = mins => () => { const d = new Date(v); d.setMinutes(d.getMinutes() + mins); pick(d); };
    const setTime = hour => () => { const d = new Date(v); d.setHours(hour, 0, 0, 0); pick(d); };

    const cells = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(n => h('span', {}, n));
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) cells.push(h('span'));
    for (let n = 1; n <= new Date(y, m + 1, 0).getDate(); n++) {
      const day = new Date(y, m, n, v.getHours(), v.getMinutes());
      cells.push(btn(String(n), () => pick(day), {
        disabled: new Date(y, m, n) < today,
        'aria-pressed': String(day.toDateString() === v.toDateString()),
        'aria-label': day.toDateString()
      }));
    }

    box.replaceChildren(
      h('div', { class: 'cal-row' },
        btn('Tomorrow', () => pick(at(1))), btn('1 week', () => pick(at(7))),
        btn('1 month', () => pick(at(0, 1))), btn('1 year', () => pick(at(0, 12)))),
      h('div', { class: 'cal-row' },
        btn('‹', turn(-1), { 'aria-label': 'Previous month', disabled: new Date(y, m, 1) <= today }),
        h('strong', {}, view.toLocaleDateString([], { month: 'long', year: 'numeric' })),
        btn('›', turn(1), { 'aria-label': 'Next month' })),
      h('div', { class: 'cal-grid' }, ...cells),
      h('div', { class: 'cal-row' },
        btn('Morning', setTime(9)), btn('Noon', setTime(12)), btn('Evening', setTime(18))),
      h('div', { class: 'cal-row' },
        btn('−15 min', shift(-15)),
        h('strong', {}, v.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
        btn('+15 min', shift(15))),
      h('p', { class: 'cal-out', 'aria-live': 'polite' },
        v <= new Date() ? 'That time has passed. Pick a later one.' : `Opens ${H.formatDate(v.getTime())}, ${v.getFullYear()}`));
  }

  // Runs after write.js has filled in its default date.
  seal.addEventListener('change', () => setTimeout(() => { view = value(); draw(); }, 0));
  view = value();
  draw();
})();

/* Buttons squish when tapped, and the page steps back when you leave it. */
(() => {
  'use strict';
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const PRESS = '.btn, .btn-sm, .text-link, .fab, .menu-btn, .icon-btn, .drawer-link, .stalk-btn, .text-btn, .seg > *, .dtp-chip, .reader-close';
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest && e.target.closest(PRESS);
    if (!el || calm.matches || !el.animate) return;
    el.animate([{ scale: 1 }, { scale: .9, offset: .4 }, { scale: 1 }], { duration: 260, easing: 'ease-out' });
  }, true);
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank' || a.hasAttribute('download')) return;
    const to = new URL(a.href, location.href);
    if (to.origin !== location.origin || to.pathname === location.pathname) return;
    document.documentElement.classList.add('leaving');
  });
  window.addEventListener('pageshow', () => document.documentElement.classList.remove('leaving'));
})();
