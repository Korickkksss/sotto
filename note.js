(() => {
  'use strict';

  const { h, data, buildCard, watchCountdowns, isSealed: isSealedPost } = window.Hushtrack;
  const A = window.HTAuth;
  const root = document.getElementById('note');
  const back = document.getElementById('back');
  const id = new URLSearchParams(window.location.search).get('id') || '';

  // Go back to where the person came from (the wall) when they came from this site.
  back.addEventListener('click', e => {
    let same = false;
    try { same = document.referrer && new URL(document.referrer).origin === window.location.origin; } catch { /* ignore */ }
    if (same && history.length > 1) { e.preventDefault(); history.back(); }
  });

  function message(text, linkText, href) {
    root.replaceChildren(h('div', { class: 'note-missing' }, h('p', {}, text), h('a', { class: 'btn', href }, linkText)));
  }

  const sigOf = p => p ? [p.id, p.thought == null ? 0 : 1, (p.thought || '').length, p.song, p.unlockAt].join('|') : 'gone';
  let shown = '';

  async function render(quiet) {
    if (!/^[\w-]{1,64}$/.test(id)) return message('That note link doesn’t look right.', 'Browse notes', 'search.html');
    let post;
    try {
      post = await data.get(id);
    } catch {
      if (quiet === true) return;
      return message('Couldn’t load this note. Check your connection and try again.', 'Try again', window.location.href);
    }
    if (quiet === true) {
      // Background refresh: only touch the page if the note actually changed.
      if (sigOf(post) === shown) return;
    }
    if (!post) return message('This note isn’t here any more.', 'Browse notes', 'search.html');

    const onDelete = p => data.remove(p).then(() => { window.location.replace('search.html'); })
      .catch(error => { alert(error.message); });
    const card = buildCard(post, { full: true, onDelete, autoplay: quiet !== true });
    if (quiet === true) card.classList.add('quiet');
    shown = sigOf(post);
    root.replaceChildren(card);
    if (window.HTVoice && !isSealedPost(post)) window.HTVoice.mountOnNote(card, post, { onPlay: () => { if (window.HTPlayer) window.HTPlayer.pause(); } });
    document.title = `Anonynote: a note for ${post.to}`;
  }

  // The song belongs to the open note: it stops as soon as the note is closed or left.
  const stopMusic = () => { if (window.HTPlayer) window.HTPlayer.close(); };
  back.addEventListener('click', stopMusic);
  window.addEventListener('pagehide', stopMusic);
  // Coming back to the note from the back/forward cache plays it again.
  window.addEventListener('pageshow', e => { if (e.persisted) render(); });

  watchCountdowns(() => render(true));
  render();

  // Quietly re-check the note after 10 seconds of inactivity (unlocked, edited or removed).
  let idle = null;
  function arm() {
    clearTimeout(idle);
    idle = setTimeout(async () => {
      if (!document.hidden) await render(true);
      arm();
    }, 10000);
  }
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'].forEach(type =>
    window.addEventListener(type, arm, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) arm(); });
  arm();
})();
