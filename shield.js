/* Anonynote shield: small protections that run on every page.
   - Breaks out of frames so the site can't be clicked through someone else's page.
   - Strips control characters from anything typed or pasted.
   - Adds rel="noopener noreferrer" to every link that opens a new tab.
   - Blocks text selection, long-press menus and dragging everywhere except typing fields,\n     so nothing lights up blue when tapped or held.\n   - Shows a shield badge in the page footer. */

// Letter theme: written into <head> while the page is still being read, so it is there before the first paint.
if (document.readyState === 'loading') document.write('<link rel="stylesheet" href="letter.css?v=14"><link rel="stylesheet" href="mono.css?v=1"><script defer src="fx.js?v=3"></script>');

(() => {
  'use strict';

  // Clickjacking guard
  if (window.top !== window.self) {
    try { window.top.location = window.self.location.href; } catch { /* cross-origin */ }
    document.documentElement.style.display = 'none';
  }

  // Control characters (keeps tab, newline, carriage return)
  const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

  document.addEventListener('input', e => {
    const el = e.target;
    if (!el || !('value' in el) || el.type === 'password' || el.type === 'range' || el.type === 'checkbox') return;
    if (CONTROL.test(el.value)) {
      const pos = el.selectionStart;
      el.value = el.value.replace(CONTROL, '');
      try { el.setSelectionRange(pos, pos); } catch { /* not a text field */ }
    }
    CONTROL.lastIndex = 0;
  }, true);

  // No highlight: nothing can be selected, dragged or long-press-menu'd, except in typing fields.
  const typing = t => {
    const el = t && t.nodeType === 3 ? t.parentElement : t;
    return Boolean(el && el.closest && el.closest('input, textarea, [contenteditable="true"]'));
  };
  ['selectstart', 'dragstart', 'contextmenu'].forEach(type =>
    document.addEventListener(type, e => { if (!typing(e.target)) e.preventDefault(); }, true));
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && !typing(sel.anchorNode)) sel.removeAllRanges();
  });

  function lockLinks(root) {
    root.querySelectorAll('a[target="_blank"]').forEach(a => {
      const rel = new Set((a.getAttribute('rel') || '').split(/\s+/).filter(Boolean));
      rel.add('noopener'); rel.add('noreferrer');
      a.setAttribute('rel', [...rel].join(' '));
    });
  }

  function badge() {
    const svg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>';
    const el = document.createElement('span');
    el.className = 'shield-badge';
    el.innerHTML = `${svg}<span>Shield on</span>`;
    el.title = 'Shield is on: anti-framing, safe links, filtered input';
    const foot = document.querySelector('footer.foot');
    if (foot) { foot.append(el); foot.style.display = 'flex'; foot.style.flexDirection = 'column'; foot.style.alignItems = 'center'; foot.style.gap = '0.5rem'; }
    else { const wrap = document.createElement('div'); wrap.className = 'shield-solo'; wrap.append(el); document.body.append(wrap); }
  }

  document.addEventListener('DOMContentLoaded', () => {
    lockLinks(document);
    badge();
    // Only re-check when something was added, once per frame, instead of rescanning on every change.
    let queued = false;
    new MutationObserver(records => {
      if (queued || !records.some(r => r.addedNodes.length)) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; lockLinks(document); });
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
