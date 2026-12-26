/* Anonynote profiles.
   profile.html            your own profile (edit it, see who you stalk)
   profile.html?u=maya     anyone's public profile
   A person's name is their username: notes left for that name show on their profile.
   Notes stay anonymous. Only counts are public, never who stalks whom. */
(() => {
  'use strict';

  const { h, norm, data, buildCard, parseSong, songRow, watchCountdowns, toast, avatarEl, stalkButton } = window.Hushtrack;
  const A = window.HTAuth;
  const root = document.getElementById('profile');
  const wanted = norm(new URLSearchParams(window.location.search).get('u'));

  const GLYPHS = ['♪', '☾', '✦', '☼', '✿', '♥', '✧', '☮', '☕',
    '🐱', '🐶', '🐰', '🐻', '🐼', '🦊', '🐸', '🐧', '🦋', '🐝', '🐙', '🐳',
    '🌷', '🌻', '🌸', '🍀', '🍄', '🌵', '🌙', '⭐', '🌈', '🔥', '🌊', '❄️',
    '🍓', '🍑', '🍒', '🍋', '🧋', '🍰', '🎧', '🎸', '💿', '📮', '💌', '🎀', '👻', '👽'];
  const BIO_MAX = 160;

  let shownKey = null;   // what is on screen: stops token refreshes from wiping an open editor
  let seq = 0;

  const short = n => Number(n || 0).toLocaleString('en-US');
  const count = (value, label) => h('div', { class: 'count' }, h('b', {}, short(value)), h('span', {}, label));

  function message(title, text, action) {
    root.replaceChildren(h('h1', { class: 'page-title' }, title), h('p', { class: 'page-sub' }, text), ...(action ? [action] : []));
  }

  async function copyLink(handle) {
    const url = new URL(`profile.html?u=${encodeURIComponent(handle)}`, window.location.href).href;
    try { await navigator.clipboard.writeText(url); toast('Link copied'); }
    catch { toast('Couldn’t copy. Copy the address from your browser.'); }
  }

  /* ---------- Pieces ---------- */

  function anthemCard(p) {
    if (!p.anthem) return null;
    const [row, slot] = songRow(parseSong(p.anthem), p.anthem_meta, false);
    return h('section', { class: 'anthem', 'aria-label': 'On repeat' },
      h('p', { class: 'anthem-label' }, 'On repeat'),
      h('div', { class: 'card anthem-card' }, row, slot));
  }

  function notesSection(p, mine) {
    const list = h('ul', { class: 'feed' });
    const heading = h('h2', { class: 'section-title' }, mine ? 'Notes left for you' : `Notes for @${p.username}`);
    const box = h('section', { class: 'section profile-notes' }, heading);

    if (!mine && p.show_notes === false) {
      box.append(h('p', { class: 'muted-line' }, 'They keep notes off their profile.'));
      return box;
    }
    box.append(list);

    async function fill() {
      let rows;
      try { rows = (await data.list(p.username)).filter(n => norm(n.to) === p.username); }
      catch { list.replaceChildren(h('li', { class: 'empty' }, h('p', {}, 'Couldn’t load notes. Try again in a moment.'))); return; }
      if (!rows.length) {
        list.replaceChildren(h('li', { class: 'empty' },
          h('p', {}, mine ? 'No notes for you yet.' : `Nothing for @${p.username} yet.`),
          mine ? null : h('a', { class: 'btn', href: `write.html?to=${encodeURIComponent(p.username)}` }, 'Leave the first note')));
        return;
      }
      list.replaceChildren(...rows.map((n, i) => buildCard(n, { index: i })));
    }
    fill();
    watchCountdowns(fill);
    return box;
  }

  async function stalkingSection() {
    const box = h('section', { class: 'section' }, h('h2', { class: 'section-title' }, 'Names you stalk'));
    let rows = [];
    try { rows = await data.myStalks(); } catch { /* shown as empty */ }
    if (!rows.length) {
      box.append(h('p', { class: 'muted-line' }, 'No one yet. Find names on Discover and stalk the ones you like.'),
        h('a', { class: 'btn-sm outline', href: 'discover.html' }, 'Go to Discover'));
      return box;
    }
    box.append(h('ul', { class: 'stalk-list' }, rows.map(r => {
      const name = r.label || r.target;
      const href = r.is_account ? `profile.html?u=${encodeURIComponent(r.target)}` : `search.html?q=${encodeURIComponent(name)}`;
      return h('li', { class: 'stalk-row' },
        avatarEl(name, '', 'sm'),
        h('a', { class: 'stalk-name', href }, h('strong', {}, name),
          h('span', {}, `${short(r.notes)} ${Number(r.notes) === 1 ? 'note' : 'notes'}`)),
        stalkButton(name));
    })));
    return box;
  }

  /* ---------- Editor (your own profile) ---------- */

  function editor(p, done) {
    let glyph = p.avatar || '';
    let anthem = p.anthem || '';
    let anthemMeta = p.anthem_meta || null;
    let timer = null, searchSeq = 0;

    const bio = h('textarea', { id: 'pf-bio', rows: '3', maxlength: String(BIO_MAX), placeholder: 'A line about you. Say it with a song, maybe.' });
    bio.value = p.bio || '';
    const counter = h('p', { class: 'counter', 'aria-live': 'polite' });
    const updateCounter = () => { counter.textContent = `${BIO_MAX - bio.value.length} left`; };
    bio.addEventListener('input', updateCounter);
    updateCounter();

    // Avatar symbol: the first letter of your name, or one of these.
    const name = p.display_name || p.username;
    const glyphBtns = [['', name.charAt(0).toUpperCase() || '?'], ...GLYPHS.map(g => [g, g])].map(([value, text]) => {
      const b = h('button', { type: 'button', class: 'glyph-btn', 'aria-pressed': String(value === glyph), 'aria-label': value ? `Use ${text}` : 'Use your initial' }, text);
      b.addEventListener('click', () => { glyph = value; glyphBtns.forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
      return b;
    });

    // On repeat: search a song, paste a link, or type Title – Artist.
    const song = h('input', { id: 'pf-song', type: 'text', maxlength: '500', autocomplete: 'off', placeholder: 'Search a song, or paste a Spotify or YouTube link' });
    song.value = anthem;
    const picks = h('ul', { class: 'picks', hidden: true });
    song.addEventListener('input', () => {
      anthem = song.value.trim();
      anthemMeta = null;
      clearTimeout(timer);
      if (anthem.length < 2 || /^https?:\/\//i.test(anthem) || !window.HTMusic) { picks.hidden = true; return; }
      timer = setTimeout(async () => {
        const mine = ++searchSeq;
        let list = [];
        try { list = await window.HTMusic.search(anthem); } catch { /* offer nothing */ }
        if (mine !== searchSeq) return;
        picks.replaceChildren(...list.map(s => {
          const b = h('button', { type: 'button', class: 'pick-main' },
            h('img', { src: s.art, alt: '', width: '40', height: '40' }),
            h('span', { class: 'song-info' }, h('span', { class: 'song-title' }, s.title), h('span', { class: 'song-source' }, s.artist)));
          b.addEventListener('click', () => {
            anthem = `${s.title} – ${s.artist}`;
            anthemMeta = s;
            song.value = anthem;
            picks.hidden = true;
          });
          return h('li', { class: 'pick' }, b);
        }));
        picks.hidden = !list.length;
      }, 400);
    });

    const showNotes = h('input', { type: 'checkbox', id: 'pf-notes', role: 'switch' });
    showNotes.checked = p.show_notes !== false;

    const err = h('p', { class: 'error', role: 'alert' });
    const save = h('button', { type: 'submit', class: 'btn-sm' }, 'Save profile');
    const cancel = h('button', { type: 'button', class: 'btn-sm outline', onclick: () => done(false) }, 'Cancel');

    const form = h('form', { class: 'editor', autocomplete: 'off', novalidate: true,
      onsubmit: async e => {
        e.preventDefault();
        err.textContent = '';
        save.disabled = true;
        try {
          await data.saveProfile({ bio: bio.value.trim(), avatar: glyph, anthem: song.value.trim(), anthemMeta, showNotes: showNotes.checked });
          toast('Profile saved');
          done(true);
        } catch (error) {
          err.textContent = error.message || 'Couldn’t save. Try again.';
          save.disabled = false;
        }
      } },
      h('h2', { class: 'section-title' }, 'Edit profile'),
      h('div', { class: 'field' }, h('label', {}, 'Avatar'), h('div', { class: 'glyphs' }, glyphBtns)),
      h('div', { class: 'field' }, h('label', { for: 'pf-bio' }, 'Bio'), bio, counter),
      h('div', { class: 'field' }, h('label', { for: 'pf-song' }, 'On repeat'), song, picks,
        h('p', { class: 'hint' }, 'The song people hear first when they open your profile.')),
      h('div', { class: 'field capsule' },
        h('label', { class: 'switch' },
          h('span', { class: 'switch-text' },
            h('span', { class: 'switch-title' }, 'Show notes on my profile'),
            h('span', { class: 'switch-desc' }, 'Notes left for your name appear on this page. They stay on the wall either way.')),
          showNotes, h('span', { class: 'track', 'aria-hidden': 'true' }))),
      err,
      h('div', { class: 'actions' }, save, cancel));
    return form;
  }

  /* ---------- The page ---------- */

  async function paint(p, mine, u) {
    const name = p.display_name || p.username;
    document.title = `Anonynote: ${mine ? 'your profile' : `@${p.username}`}`;

    const top = h('div', { class: 'profile-top' });
    const actions = h('div', { class: 'actions' });

    const draw = () => {
      const bioEl = p.bio
        ? h('p', { class: 'bio' }, p.bio)
        : (mine ? h('p', { class: 'bio empty-bio' }, 'No bio yet. Say something, or pin a song.') : null);
      const since = p.since ? new Date(p.since).toLocaleDateString([], { month: 'short', year: 'numeric' }) : '';
      const stalkersEl = count(p.stalkers, p.stalkers === 1 ? 'Stalker' : 'Stalkers');
      stalkersEl.dataset.stalkers = '';
      const counts = h('div', { class: 'counts' },
        (mine || p.show_notes !== false) ? count(p.notes, mine ? 'Notes for you' : 'Notes for them') : null,
        stalkersEl,
        count(p.stalking, 'Stalking'));

      actions.replaceChildren();
      if (mine) {
        actions.append(
          h('button', { type: 'button', class: 'btn-sm', onclick: edit }, 'Edit profile'),
          h('button', { type: 'button', class: 'btn-sm outline', onclick: () => copyLink(p.username) }, 'Copy link'),
          h('a', { class: 'btn-sm outline', href: 'settings.html' }, 'Settings'));
      } else {
        actions.append(
          stalkButton(p.username, { big: true }),
          h('a', { class: 'btn-sm outline', href: `write.html?to=${encodeURIComponent(p.username)}` }, 'Leave a note'),
          h('button', { type: 'button', class: 'btn-sm outline', onclick: () => copyLink(p.username) }, 'Copy link'));
      }

      top.replaceChildren(
        h('div', { class: 'profile-hero' },
          avatarEl(name, p.avatar, 'xl'),
          h('div', { class: 'profile-id' },
            h('h1', { class: 'page-title' }, name),
            h('p', { class: 'handle' }, `@${p.username}${since ? ` · joined ${since}` : ''}`))),
        ...[bioEl, counts, anthemCard(p), actions].filter(Boolean));   // replaceChildren(null) would print "null"
    };

    const sections = h('div');
    const fillSections = async () => {
      const parts = [notesSection(p, mine)];
      if (mine) {
        const mineNow = await data.mineSummary();
        parts.push(await stalkingSection(),
          h('section', { class: 'section' }, h('h2', { class: 'section-title' }, 'Your activity'),
            h('div', { class: 'stats' },
              h('div', { class: 'stat' }, h('b', {}, short(mineNow.count)), h('span', {}, 'Notes left from this browser')),
              h('div', { class: 'stat' }, h('b', {}, short(mineNow.sealed)), h('span', {}, 'Still sealed')))),
          h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'btn-sm outline',
              onclick: async () => { try { await A.signOut(); } finally { window.location.href = 'index.html'; } } }, 'Log out')));
      }
      sections.replaceChildren(...parts);
    };

    function edit() {
      const form = editor(p, async saved => {
        if (saved) { try { Object.assign(p, await data.ownProfile()); } catch { /* keep the old values */ } }
        draw();
        top.scrollIntoView({ block: 'start' });
      });
      top.replaceChildren(form);
      form.querySelector('textarea').focus({ preventScroll: true });
    }

    // Stalking or unstalking this person changes their count right away.
    const onStalk = e => {
      if (!top.isConnected) { document.removeEventListener('htstalk', onStalk); return; }
      if (mine || e.detail.target !== p.username) return;
      p.stalkers = Math.max(0, Number(p.stalkers || 0) + (e.detail.on ? 1 : -1));
      const el = top.querySelector('[data-stalkers]');
      if (el) { el.querySelector('b').textContent = short(p.stalkers); el.querySelector('span').textContent = p.stalkers === 1 ? 'Stalker' : 'Stalkers'; }
    };
    document.addEventListener('htstalk', onStalk);

    draw();
    root.replaceChildren(top, sections);
    await fillSections();
  }

  async function render() {
    const mine = ++seq;
    await A.ready;
    const u = A.user();
    const myHandle = u ? A.username(u).toLowerCase() : '';
    const isMine = Boolean(u) && (!wanted || wanted === myHandle);
    const key = `${u ? u.id : 'guest'}|${wanted}`;
    if (shownKey === key) return;          // a token refresh: leave the page (and any open editor) alone

    if (!wanted && !u) {
      shownKey = key;
      return message('Profile', 'Log in to see your profile.', h('a', { class: 'btn', href: 'auth.html?next=profile.html' }, 'Log in or sign up'));
    }

    let p;
    try { p = isMine ? await data.ownProfile() : await data.profile(wanted); }
    catch (error) {
      if (mine !== seq) return;
      return message('Couldn’t load this profile', error.message || 'Check your connection and try again.',
        h('a', { class: 'btn', href: window.location.href }, 'Try again'));
    }
    if (mine !== seq) return;
    if (!p || !p.found) {
      shownKey = key;
      return message('No one here', `There’s no @${wanted} on Anonynote.`, h('a', { class: 'btn', href: 'discover.html' }, 'Back to Discover'));
    }
    shownKey = key;
    await paint(p, isMine, u);
  }

  render();
  A.onChange(render);
})();
