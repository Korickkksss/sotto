(() => {
  'use strict';

  const { formatDate } = window.Hushtrack;
  const $ = id => document.getElementById(id);
  const slides = [...document.querySelectorAll('.slide')];
  const segs = [...document.querySelectorAll('.progress i')];
  const track = $('slides'), nextBtn = $('next'), backBtn = $('back');
  const typed = $('typed'), count = $('count'), opens = $('opens');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NOTE = 'Thank you for staying up with me that night.';
  const last = slides.length - 1;
  let index = 0, typeTimer = null, tick = null;

  opens.textContent = formatDate(Date.now() + 7 * 86400000);

  function typeNote() {
    typed.textContent = '';
    if (reduce) { typed.textContent = NOTE; return; }
    let n = 0;
    const step = () => {
      typed.textContent = NOTE.slice(0, ++n);
      if (n < NOTE.length) typeTimer = setTimeout(step, 35 + Math.random() * 55);
    };
    typeTimer = setTimeout(step, 700);
  }

  function runCountdown() {
    let left = 7 * 86400 - 2;
    const fmt = s => `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h ${Math.floor(s % 3600 / 60)}m ${s % 60}s`;
    count.textContent = fmt(left);
    if (!reduce) tick = setInterval(() => { count.textContent = fmt(--left); }, 1000);
  }

  function go(n) {
    index = Math.max(0, Math.min(last, n));
    clearTimeout(typeTimer);
    clearInterval(tick);
    track.style.transform = `translateX(${-index * 100}%)`;
    slides.forEach((s, k) => {
      s.classList.toggle('on', k === index);
      s.inert = k !== index;
      s.setAttribute('aria-hidden', String(k !== index));
    });
    segs.forEach((s, k) => s.classList.toggle('done', k <= index));
    backBtn.style.visibility = index === 0 ? 'hidden' : 'visible';
    nextBtn.textContent = index === last ? 'Create account' : 'Next';
    if (index === 0) typeNote();
    if (index === last) runCountdown();
  }

  const advance = () => {
    if (index === last) window.location.href = 'auth.html?mode=signup';
    else go(index + 1);
  };

  nextBtn.addEventListener('click', advance);
  backBtn.addEventListener('click', () => go(index - 1));

  document.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') advance();
    if (e.key === 'ArrowLeft') go(index - 1);
  });

  let startX = null;
  const stage = $('stage');
  stage.addEventListener('touchstart', e => { startX = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (startX == null) return;
    const dx = e.changedTouches[0].clientX - startX;
    startX = null;
    if (Math.abs(dx) > 50) (dx < 0 ? advance() : go(index - 1));
  }, { passive: true });

  go(0);
})();
