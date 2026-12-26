/* Anonynote: tap a note to read it on its own, over a liquid blur. */
(() => {
  'use strict';
  const CONTROLS = 'a, button, input, textarea, select, label, audio, iframe, summary, .engage, .comments-wrap, dialog';

  document.addEventListener('click', e => {
    const card = e.target.closest && e.target.closest('.card');
    if (!card || e.target.closest(CONTROLS) || !card.querySelector('.thought')) return;

    const copy = card.cloneNode(true);
    copy.querySelectorAll('.engage, .comments-wrap, button, iframe, audio').forEach(el => el.remove());
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));

    const reader = document.createElement('dialog');
    if (!reader.showModal) return;
    reader.className = 'reader';
    reader.setAttribute('aria-label', 'Note');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'reader-close';
    close.textContent = 'Close';
    reader.append(copy, close);

    const shut = () => {
      reader.classList.add('closing');
      setTimeout(() => { reader.close(); reader.remove(); }, 250);
    };
    close.addEventListener('click', shut);
    reader.addEventListener('click', ev => { if (ev.target === reader) shut(); });
    reader.addEventListener('cancel', ev => { ev.preventDefault(); shut(); });

    document.body.append(reader);
    reader.showModal();
  });
})();
