/* Anonynote: tapping a note floats it over the page you are on, with a liquid blur behind. */
(() => {
  'use strict';
  let open = null;
  const EASE = 'cubic-bezier(.22,1,.36,1)';
  const time = ms => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : ms);

  // The move that makes `el` sit exactly over `from`.
  function over(el, from) {
    const to = el.getBoundingClientRect();
    return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  }

  function remove() {
    if (!open) return;
    const { layer, last, sheet, source } = open;
    open = null;
    layer.classList.add('closing');
    document.documentElement.classList.remove('reading');
    const home = source.isConnected ? over(sheet, source.getBoundingClientRect()) : 'translateY(30px) scale(.95)';
    sheet.animate([{ transform: 'none', opacity: 1 }, { transform: home, opacity: 0 }], { duration: time(380), easing: EASE, fill: 'forwards' });
    setTimeout(() => layer.remove(), time(400));
    if (last && last.isConnected) last.focus({ preventScroll: true });
  }
  // Closing goes through history so the phone's back button also closes the note.
  const shut = () => { if (open) history.back(); };
  window.addEventListener('popstate', remove);

  async function float(id, link, source) {
    const H = window.Hushtrack;
    const layer = document.createElement('div');
    layer.className = 'reader';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', 'Note');
    const close = H.h('button', { type: 'button', class: 'reader-close', onclick: shut }, 'Close');
    // Start with a copy of the tapped card, so the note seems to lift off the page.
    const copy = source.cloneNode(true);
    copy.querySelectorAll('.engage, .comments-wrap, iframe, audio').forEach(el => el.remove());
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    const sheet = H.h('div', { class: 'reader-sheet' }, copy);
    layer.append(sheet, close);
    layer.addEventListener('click', e => { if (e.target === layer) shut(); });

    open = { layer, last: link, sheet, source };
    history.pushState({ reader: id }, '');
    document.documentElement.classList.add('reading');
    document.body.append(layer);
    close.focus({ preventScroll: true });
    const lift = sheet.animate([{ transform: over(sheet, source.getBoundingClientRect()) }, { transform: 'none' }], { duration: time(520), easing: EASE });

    try {
      const post = await H.data.get(id);
      if (!open || open.layer !== layer) return;
      if (!post) throw new Error('That note is gone.');
      await lift.finished.catch(() => {});
      if (!open || open.layer !== layer) return;
      const before = sheet.getBoundingClientRect();
      const full = H.buildCard(post, { full: true });
      sheet.replaceChildren(full);
      // Unfold: slide from where the short card was and reveal the rest of the letter.
      const after = sheet.getBoundingClientRect();
      const hidden = Math.max(0, after.height - before.height);
      sheet.animate([{ transform: `translateY(${before.top - after.top}px)` }, { transform: 'none' }], { duration: time(550), easing: EASE });
      full.animate([{ clipPath: `inset(0 0 ${hidden}px 0)`, opacity: 0.4 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }], { duration: time(550), easing: EASE });
    } catch (e) {
      sheet.replaceChildren(H.h('p', { class: 'reader-wait' }, (e && e.message) || 'Couldn’t open this note.'));
    }
  }

  // Capture phase: runs before the card's own "go to the note page" handler.
  document.addEventListener('click', e => {
    if (!window.Hushtrack || e.metaKey || e.ctrlKey || e.shiftKey || open && open.layer.contains(e.target)) return;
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
