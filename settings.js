(() => {
  'use strict';

  const { h, themeMode, setTheme, fontMode, setFont, sizeMode, setSize } = window.Hushtrack;
  const A = window.HTAuth;
  const account = document.getElementById('account');
  const msg = document.getElementById('msg');
  const say = text => { msg.textContent = text; };

  // One row of buttons that sets a value and shows which one is on.
  function options(selector, attr, current, apply) {
    const btns = [...document.querySelectorAll(selector)];
    const sync = () => btns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === current())));
    btns.forEach(b => b.addEventListener('click', () => { apply(b.dataset[attr]); sync(); say(''); }));
    sync();
  }

  options('[data-theme-set]', 'themeSet', themeMode, setTheme);
  options('[data-font-set]', 'fontSet', fontMode, setFont);
  options('[data-size-set]', 'sizeSet', sizeMode, setSize);

  function render() {
    const u = A.user();
    account.replaceChildren(h('h2', {}, 'Account'));

    if (!u) {
      account.append(
        h('p', { class: 'page-sub' }, 'Log in to change your name or password.'),
        h('a', { class: 'btn', href: 'auth.html?next=settings.html' }, 'Log in or sign up')
      );
      return;
    }

    const nameIn = h('input', { id: 'dn', type: 'text', maxlength: '30', value: A.displayName(u), autocomplete: 'nickname' });
    const pwIn = h('input', { id: 'np', type: 'password', minlength: '10', autocomplete: 'new-password', placeholder: 'At least 10 characters' });

    const nameForm = h('form', {
      class: 'field',
      onsubmit: async e => {
        e.preventDefault();
        const name = nameIn.value.trim();
        if (!name) { say('Enter a display name.'); return nameIn.focus(); }
        try { await A.updateName(name); say('Name saved.'); } catch (error) { say(error.message); }
      }
    }, h('label', { for: 'dn' }, 'Display name'),
       h('div', { class: 'row' }, nameIn, h('button', { type: 'submit', class: 'btn-sm' }, 'Save')));

    const pwForm = h('form', {
      class: 'field',
      onsubmit: async e => {
        e.preventDefault();
        if (pwIn.value.length < 10) { say('Use at least 10 characters for your password.'); return pwIn.focus(); }
        try { await A.updatePassword(pwIn.value); pwIn.value = ''; say('Password updated.'); } catch (error) { say(error.message); }
      }
    }, h('label', { for: 'np' }, 'New password'),
       h('div', { class: 'row' }, pwIn, h('button', { type: 'submit', class: 'btn-sm' }, 'Update')));

    account.append(nameForm, pwForm,
      h('p', { class: 'hint' }, 'Your bio, avatar and song live on your ', h('a', { href: 'profile.html' }, 'profile'), '.'),
      h('button', {
        type: 'button', class: 'btn-sm outline',
        onclick: async () => { try { await A.signOut(); } finally { window.location.href = 'index.html'; } }
      }, 'Log out'));
  }

  render();
  A.ready.then(render);
  A.onChange(render);
})();
