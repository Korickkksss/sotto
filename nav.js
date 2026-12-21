/* Anonynote menu: hamburger button (top left) + sidebar over a blurred page. */
(() => {
  'use strict';

  const { h } = window.Hushtrack;
  const A = window.HTAuth;

  // Site controls (announcement banner, maintenance mode) load on every page that has the menu.
  const js = document.createElement('script');
  js.src = 'site.js';
  document.head.append(js);

  /* Leave a note: a round pencil button at the bottom right. Hold it to see what it does. */
  const writeLink = document.querySelector('.nav-right a[href="write.html"]');
  if (writeLink) {
    writeLink.remove();
    const NS = 'http://www.w3.org/2000/svg';
    const pencil = document.createElementNS(NS, 'svg');
    pencil.setAttribute('viewBox', '0 0 24 24');
    pencil.setAttribute('aria-hidden', 'true');
    ['M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z', 'M14.5 6.5l3 3'].forEach(d => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      pencil.append(p);
    });
    const tip = h('span', { class: 'fab-tip', role: 'tooltip' }, 'Leave a note');
    const fab = h('a', { class: 'fab', href: 'write.html', 'aria-label': 'Leave a note' }, pencil, tip);
    let holdTimer = null, hideTimer = null, held = false;
    const show = () => { clearTimeout(hideTimer); fab.classList.add('tip-on'); };
    const hide = delay => { clearTimeout(hideTimer); hideTimer = setTimeout(() => fab.classList.remove('tip-on'), delay); };
    fab.addEventListener('pointerdown', () => {
      held = false;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => { held = true; show(); }, 380);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => fab.addEventListener(type, () => {
      clearTimeout(holdTimer);
      if (held) hide(1400);
    }));
    // A long press shows the label; it must not also open the page.
    fab.addEventListener('click', e => { if (held) { e.preventDefault(); held = false; } });
    fab.addEventListener('focus', () => { if (fab.matches(':focus-visible')) show(); });
    fab.addEventListener('blur', () => hide(0));
    document.body.append(fab);
    document.body.classList.add('has-fab');
  }

  const navLeft = document.querySelector('.nav-left');
  if (!navLeft) return;

  const root = document.documentElement;
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    wall: '<path d="M4 5h16M4 10h16M4 15h10M4 20h7"/>',
    sliders: '<path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h11M20 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'
  };
  const LINKS = [['Home', 'index.html', 'home'], ['Discover', 'discover.html', 'compass'], ['Wall', 'search.html', 'wall'], ['Profile', 'profile.html', 'user'], ['Settings', 'settings.html', 'sliders']];
  const here = window.location.pathname.split('/').pop() || 'index.html';

  const menuBtn = h('button', {
    type: 'button', class: 'menu-btn', 'aria-label': 'Open menu',
    'aria-expanded': 'false', 'aria-controls': 'drawer'
  }, h('i'), h('i'), h('i'));
  navLeft.prepend(menuBtn);

  const closeBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close menu' }, '×');
  const userSlot = h('div');
  const footSlot = h('div', { class: 'drawer-foot' });
  const links = h('nav', { 'aria-label': 'Main' });

  LINKS.forEach(([label, href, icon]) => {
    const a = h('a', { class: 'drawer-link', href });
    a.innerHTML = svg(ICONS[icon]);
    a.append(label);
    if (href === here) a.setAttribute('aria-current', 'page');
    links.append(a);
  });

  const drawer = h('aside', { class: 'drawer', id: 'drawer', 'aria-label': 'Menu', inert: true },
    h('div', { class: 'drawer-top' }, h('span', { class: 'wordmark' }, 'Anonynote'), closeBtn),
    userSlot, links, footSlot);
  const scrim = h('div', { class: 'scrim', 'aria-hidden': 'true' });
  document.body.append(scrim, drawer);

  const behind = () => [...document.body.children].filter(el => el !== drawer && el !== scrim && el.tagName !== 'SCRIPT');

  function setOpen(open) {
    root.classList.toggle('menu-open', open);
    drawer.inert = !open;
    behind().forEach(el => { el.inert = open; });
    menuBtn.setAttribute('aria-expanded', String(open));
    (open ? closeBtn : menuBtn).focus({ preventScroll: true });
  }

  menuBtn.addEventListener('click', () => setOpen(true));
  closeBtn.addEventListener('click', () => setOpen(false));
  scrim.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && root.classList.contains('menu-open')) setOpen(false);
  });

  function renderUser() {
    const u = A && A.user();
    userSlot.replaceChildren();
    footSlot.replaceChildren();

    if (u) {
      const name = A.displayName(u);
      userSlot.append(h('a', { class: 'drawer-user', href: 'profile.html', 'aria-label': 'Your profile' },
        h('span', { class: 'avatar' }, name.charAt(0).toUpperCase()),
        h('div', { class: 'drawer-user-text' }, h('strong', {}, name), h('span', {}, `@${A.username(u)}`))));
      footSlot.append(h('button', {
        type: 'button', class: 'drawer-link',
        onclick: async () => { try { await A.signOut(); } finally { window.location.href = 'index.html'; } }
      }, 'Log out'));
    } else {
      userSlot.append(h('div', { class: 'drawer-user' },
        h('div', { class: 'drawer-user-text' },
          h('strong', {}, 'Browsing as a guest'),
          h('span', {}, 'Log in to keep your account.'))));
      footSlot.append(h('a', { class: 'btn', href: 'auth.html' }, 'Log in or sign up'));
    }
  }

  function addAdminLink() {
    if (!A || !A.user() || links.querySelector('[data-admin]')) return;
    A.isAdmin().then(ok => {
      if (!ok || links.querySelector('[data-admin]')) return;
      const a = h('a', { class: 'drawer-link', href: 'admin.html', 'data-admin': '' });
      a.innerHTML = svg(ICONS.shield);
      a.append('Admin panel');
      if (here === 'admin.html') a.setAttribute('aria-current', 'page');
      links.append(a);
    });
  }

  function removeAdminLink() {
    const el = links.querySelector('[data-admin]');
    if (el) el.remove();
  }

  const renderAll = () => { renderUser(); removeAdminLink(); addAdminLink(); };

  renderAll();
  if (A) { A.ready.then(renderAll); A.onChange(renderAll); }
})();
