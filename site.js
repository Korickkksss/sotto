/* Anonynote site controls: reads the settings the admin panel saves (announcement banner,
   maintenance mode, posting on/off) and applies them on every page. Exposes window.HTSite. */
(() => {
  'use strict';

  const A = window.HTAuth;
  const here = window.location.pathname.split('/').pop() || 'index.html';
  const EXEMPT = ['admin.html', 'auth.html', 'welcome.html', 'get-started.html'];
  const DEFAULTS = { announcement: '', announcement_on: false, maintenance: false, posting_enabled: true };
  let settings = { ...DEFAULTS };

  async function load() {
    if (!A || !A.client) return settings;
    try {
      const { data, error } = await A.client.rpc('get_site_settings');
      if (!error && data) settings = { ...DEFAULTS, ...data };
    } catch { /* keep defaults */ }
    return settings;
  }

  function banner(text) {
    const el = document.createElement('div');
    el.className = 'site-banner';
    el.setAttribute('role', 'status');
    el.textContent = text;
    document.body.prepend(el);
  }

  function maintenance() {
    const main = document.querySelector('main');
    if (!main) return;
    const box = document.createElement('main');
    box.className = 'page';
    const h1 = document.createElement('h1');
    h1.className = 'page-title';
    h1.textContent = 'Back soon';
    const p = document.createElement('p');
    p.className = 'page-sub';
    p.textContent = 'Anonynote is down for a short break. Please check again in a little while.';
    box.append(h1, p);
    main.replaceWith(box);
  }

  async function apply() {
    await A.ready;
    await load();
    if (settings.announcement_on && settings.announcement && !document.querySelector('.site-banner')) banner(settings.announcement);
    if (settings.maintenance && !EXEMPT.includes(here) && !(await A.isAdmin())) maintenance();
    if (!settings.posting_enabled && here === 'write.html') {
      banner('Posting is paused right now. You can still read notes.');
      document.querySelectorAll('#composer button[type="submit"]').forEach(b => { b.disabled = true; });
    }
  }

  window.HTSite = { load, get: () => settings };
  if (A) apply();
})();
