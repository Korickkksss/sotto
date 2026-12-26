/* Anonynote: tapping a note floats it over the page you are on, with a liquid blur behind. */
(() => {
  'use strict';
  let open = null;

  function remove() {
    if (!open) return;
    const { layer, last } = open;
    open = null;
    layer.classList.add('closing');
    document.documentElement.classList.remove('reading');
    setTimeout(() => layer.remove(), 300);
    if (last && last.isConnected) last.focus({ preventScroll: true });
  }
  // Closing goes through history so the phone's back button also closes the note.
  const shut = () => { if (open) history.back(); };
  window.addEventListener('popstate', remove);

  async function float(id, link) {
    const H = window.Hushtrack;
    const layer = document.createElement('div');
    layer.className = 'reader';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', 'Note');
    const close = H.h('button', { type: 'button', class: 'reader-close', onclick: shut }, 'Close');
    const sheet = H.h('div', { class: 'reader-sheet' }, H.h('p', { class: 'reader-wait' }, 'Unfolding…'));
    layer.append(sheet, close);
    layer.addEventListener('click', e => { if (e.target === layer) shut(); });

    open = { layer, last: link };
    history.pushState({ reader: id }, '');
    document.documentElement.classList.add('reading');
    document.body.append(layer);
    close.focus({ preventScroll: true });

    try {
      const post = await H.data.get(id);
      if (!open || open.layer !== layer) return;
      if (!post) throw new Error('That note is gone.');
      sheet.replaceChildren(H.buildCard(post, { full: true }));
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
    if (!open) float(id, link);
  }, true);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && open && !document.querySelector('.pop, dialog[open]')) shut();
  });
})();
