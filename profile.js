(() => {
  'use strict';

  const { h, data, isSealed } = window.Hushtrack;
  const A = window.HTAuth;
  const root = document.getElementById('profile');

  async function render() {
    const u = A.user();

    if (!u) {
      root.replaceChildren(
        h('h1', { class: 'page-title' }, 'Profile'),
        h('p', { class: 'page-sub' }, 'Log in to see your profile.'),
        h('a', { class: 'btn', href: 'auth.html?next=profile.html' }, 'Log in or sign up')
      );
      return;
    }

    const name = A.displayName(u);
    const mine = await data.mineSummary();
    const since = new Date(u.created_at || Date.now()).toLocaleDateString([], { month: 'short', year: 'numeric' });
    const stat = (value, label) => h('div', { class: 'stat' }, h('b', {}, String(value)), h('span', {}, label));

    root.replaceChildren(
      h('div', { class: 'profile-head' },
        h('span', { class: 'avatar lg' }, name.charAt(0).toUpperCase()),
        h('div', {}, h('h1', { class: 'page-title' }, name), h('p', {}, `@${A.username(u)}`))),
      h('div', { class: 'stats' },
        stat(mine.count, 'Notes left from this browser'),
        stat(mine.sealed, 'Still sealed'),
        stat(since, 'Member since')),
      h('div', { class: 'actions' },
        h('a', { class: 'btn-sm', href: 'settings.html' }, 'Edit in settings'),
        h('button', {
          type: 'button', class: 'btn-sm outline',
          onclick: async () => { try { await A.signOut(); } finally { window.location.href = 'index.html'; } }
        }, 'Log out'))
    );
  }

  render();
  A.ready.then(render);
  A.onChange(render);
})();
