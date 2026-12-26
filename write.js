(() => {
  'use strict';

  const { h, data, newId } = window.Hushtrack;

  const form = document.getElementById('composer');
  const toEl = document.getElementById('to');
  const thoughtEl = document.getElementById('thought');
  const songEl = document.getElementById('song');
  const sealEl = document.getElementById('seal');
  const sealOptions = document.getElementById('seal-options');
  const pickerMount = document.getElementById('unlock-picker');
  const counterEl = document.getElementById('counter');
  const errorEl = document.getElementById('error');
  const suggestions = document.getElementById('suggestions');
  const picksEl = document.getElementById('picks');

  let chosen = null;        // song picked from search, with preview and artwork
  let searchTimer = null;
  let searchSeq = 0;
  let audio = null;
  let playingBtn = null;

  const params = new URLSearchParams(window.location.search);
  toEl.value = params.get('to') || '';

  data.names().then(names => suggestions.replaceChildren(...names.map(name => h('option', { value: name }))));

  function updateCounter() {
    counterEl.textContent = `${(thoughtEl.maxLength - thoughtEl.value.length).toLocaleString('en-US')} left`;
  }

  thoughtEl.addEventListener('input', updateCounter);

  /* ---------- Opening date and time: picked right on the page ---------- */

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const MINUTES = [0, 15, 30, 45];

  function createPicker(mount) {
    const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const at9 = d => { const x = new Date(d); x.setHours(9, 0, 0, 0); return x; };
    const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

    const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return at9(d); };
    const inMonth = () => {
      const d = new Date();
      const day = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, last));
      return at9(d);
    };

    let sel = inDays(7);
    let view = new Date(sel.getFullYear(), sel.getMonth(), 1);
    const root = h('div', { class: 'dtp' });
    mount.replaceChildren(root);

    const isOk = () => sel.getTime() > Date.now() + 60000;

    function render() {
      const today = startOfDay(new Date());
      const hour24 = sel.getHours();
      const hour12 = hour24 % 12 || 12;
      const pm = hour24 >= 12;

      const summary = h('p', { class: `dtp-summary${isOk() ? '' : ' bad'}`, 'aria-live': 'polite' },
        isOk()
          ? `Opens ${sel.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
          : 'That time has passed. Pick a later one.');

      // Quick picks
      const presets = [
        ['Tomorrow', inDays(1)],
        ['In a week', inDays(7)],
        ['In a month', inMonth()]
      ];
      const quick = h('div', { class: 'dtp-quick', role: 'group', 'aria-label': 'Quick picks' },
        presets.map(([label, date]) => {
          const b = h('button', { type: 'button', class: `dtp-chip${sel.getTime() === date.getTime() ? ' on' : ''}` }, label);
          b.addEventListener('click', () => { sel = new Date(date); view = new Date(sel.getFullYear(), sel.getMonth(), 1); render(); });
          return b;
        }));

      // Calendar
      const prev = h('button', { type: 'button', class: 'dtp-nav', 'aria-label': 'Previous month' }, '‹');
      const next = h('button', { type: 'button', class: 'dtp-nav', 'aria-label': 'Next month' }, '›');
      const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      prev.disabled = view.getTime() <= thisMonth.getTime();
      prev.addEventListener('click', () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); render(); });
      next.addEventListener('click', () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); render(); });

      const grid = h('div', { class: 'dtp-grid', role: 'grid', 'aria-label': `${MONTHS[view.getMonth()]} ${view.getFullYear()}` },
        DOW.map(d => h('span', { class: 'dtp-dow', 'aria-hidden': 'true' }, d)));
      const blanks = view.getDay();
      for (let i = 0; i < blanks; i++) grid.append(h('span'));
      const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
      for (let n = 1; n <= days; n++) {
        const date = new Date(view.getFullYear(), view.getMonth(), n);
        const on = sameDay(date, sel);
        const b = h('button', {
          type: 'button',
          class: `dtp-day${on ? ' on' : ''}${sameDay(date, today) ? ' today' : ''}`,
          'aria-pressed': String(on),
          'aria-label': date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
        }, String(n));
        b.disabled = date < today;
        b.addEventListener('click', () => { sel.setFullYear(date.getFullYear(), date.getMonth(), date.getDate()); render(); });
        grid.append(b);
      }

      const calendar = h('div', { class: 'dtp-cal' },
        h('div', { class: 'dtp-cal-head' }, prev, h('span', { class: 'dtp-month' }, `${MONTHS[view.getMonth()]} ${view.getFullYear()}`), next),
        grid);

      // Time: hour, minute, AM / PM
      const hourRow = h('div', { class: 'dtp-row', role: 'group', 'aria-label': 'Hour' },
        Array.from({ length: 12 }, (_, i) => i + 1).map(n => {
          const b = h('button', { type: 'button', class: `dtp-opt${n === hour12 ? ' on' : ''}`, 'aria-pressed': String(n === hour12) }, String(n));
          b.addEventListener('click', () => { sel.setHours((n % 12) + (pm ? 12 : 0)); render(); });
          return b;
        }));

      const minuteRow = h('div', { class: 'dtp-row', role: 'group', 'aria-label': 'Minute' },
        MINUTES.map(m => {
          const on = sel.getMinutes() === m;
          const b = h('button', { type: 'button', class: `dtp-opt${on ? ' on' : ''}`, 'aria-pressed': String(on) }, `:${String(m).padStart(2, '0')}`);
          b.addEventListener('click', () => { sel.setMinutes(m); render(); });
          return b;
        }));

      const ampmRow = h('div', { class: 'dtp-row', role: 'group', 'aria-label': 'AM or PM' },
        [['AM', false], ['PM', true]].map(([label, isPm]) => {
          const b = h('button', { type: 'button', class: `dtp-opt${pm === isPm ? ' on' : ''}`, 'aria-pressed': String(pm === isPm) }, label);
          b.addEventListener('click', () => { sel.setHours((hour24 % 12) + (isPm ? 12 : 0)); render(); });
          return b;
        }));

      const time = h('div', { class: 'dtp-time' },
        h('div', { class: 'dtp-block' }, h('p', { class: 'dtp-block-label' }, 'Hour'), hourRow),
        h('div', { class: 'dtp-block' }, h('p', { class: 'dtp-block-label' }, 'Minute'), minuteRow),
        h('div', { class: 'dtp-block' }, h('p', { class: 'dtp-block-label' }, 'AM or PM'), ampmRow));

      root.replaceChildren(summary, quick, calendar, time);
    }

    render();

    return {
      value: () => sel.getTime(),
      valid: isOk,
      focus: () => { const b = root.querySelector('button'); if (b) b.focus(); },
      refresh: () => {
        // If the default time slipped into the past while the page was open, move it ahead.
        if (!isOk()) { sel = inDays(7); view = new Date(sel.getFullYear(), sel.getMonth(), 1); }
        render();
      }
    };
  }

  const picker = createPicker(pickerMount);

  sealEl.addEventListener('change', () => {
    sealOptions.hidden = !sealEl.checked;
    if (sealEl.checked) picker.refresh();
  });

  /* ---------- Song search ---------- */

  function stopPreview() {
    if (audio) audio.pause();
    if (playingBtn) playingBtn.classList.remove('is-open');
    audio = null; playingBtn = null;
  }

  function togglePreview(btn, url) {
    const same = playingBtn === btn;
    stopPreview();
    if (same) return;
    audio = new Audio(url);
    playingBtn = btn;
    btn.classList.add('is-open');
    audio.addEventListener('ended', stopPreview);
    audio.play().catch(stopPreview);
  }

  function renderPicks(list, message) {
    stopPreview();
    picksEl.replaceChildren();
    if (message) picksEl.append(h('li', { class: 'pick-empty' }, message));
    list.forEach(song => {
      const playBtn = h('button', { type: 'button', class: 'play-btn small', 'aria-label': `Preview ${song.title}` });
      playBtn.addEventListener('click', e => { e.stopPropagation(); togglePreview(playBtn, song.preview); });
      const choose = h('button', { type: 'button', class: 'pick-main' },
        h('img', { src: song.art, alt: '', width: '40', height: '40' }),
        h('span', { class: 'song-info' },
          h('span', { class: 'song-title' }, song.title),
          h('span', { class: 'song-source' }, song.artist)));
      choose.addEventListener('click', () => {
        chosen = song;
        songEl.value = `${song.title} – ${song.artist}`;
        picksEl.hidden = true;
      });
      picksEl.append(h('li', { class: 'pick' }, choose, playBtn));
    });
    picksEl.hidden = !picksEl.children.length;
  }

  songEl.addEventListener('input', () => {
    chosen = null;
    clearTimeout(searchTimer);
    const q = songEl.value.trim();
    if (q.length < 2 || /^https?:\/\//i.test(q)) { picksEl.hidden = true; return; }
    searchTimer = setTimeout(async () => {
      const seq = ++searchSeq;
      try {
        const list = await window.HTMusic.search(q);
        if (seq !== searchSeq) return;
        renderPicks(list, list.length ? '' : 'No songs found. You can still type Title – Artist.');
      } catch {
        if (seq === searchSeq) renderPicks([], 'Song search is unavailable. Paste a link or type Title – Artist.');
      }
    }, 400);
  });

  document.addEventListener('click', e => {
    if (!picksEl.contains(e.target) && e.target !== songEl) { picksEl.hidden = true; stopPreview(); }
  });

  function fail(message, field) {
    errorEl.textContent = message;
    if (field && field.focus) field.focus();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    errorEl.textContent = '';

    const to = toEl.value.trim();
    const thought = thoughtEl.value.trim();
    const song = songEl.value.trim();

    if (!to) return fail('Who is this for? Add a name.', toEl);
    if (!thought) return fail('Write your note first.', thoughtEl);
    if (!song) return fail('Add a song. Paste a link or type Title – Artist.', songEl);

    let unlockAt = null;
    if (sealEl.checked) {
      unlockAt = picker.value();
      if (!picker.valid()) {
        return fail('Pick an opening time in the future.', { focus: picker.focus });
      }
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    try {
      await data.add({
        id: newId(),
        to,
        thought,
        song,
        createdAt: Date.now(),
        songMeta: chosen && songEl.value.trim() === `${chosen.title} – ${chosen.artist}` ? chosen : null,
        unlockAt
      });
    } catch (error) {
      submitBtn.disabled = false;
      return fail(error.message || 'Couldn’t post your note. Try again.', thoughtEl);
    }

    window.location.href = `search.html?q=${encodeURIComponent(to)}&posted=1`;
  });

  updateCounter();
})();
