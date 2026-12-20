(() => {
  'use strict';

  const { h, data, toLocalInput, newId } = window.Hushtrack;

  const form = document.getElementById('composer');
  const toEl = document.getElementById('to');
  const thoughtEl = document.getElementById('thought');
  const songEl = document.getElementById('song');
  const sealEl = document.getElementById('seal');
  const sealOptions = document.getElementById('seal-options');
  const unlockEl = document.getElementById('unlock');
  const counterEl = document.getElementById('counter');
  const errorEl = document.getElementById('error');
  const suggestions = document.getElementById('suggestions');
  const picksEl = document.getElementById('picks');

  const voice = window.HTVoice ? window.HTVoice.mountRecorder(document.getElementById('voice-slot')) : null;
  let posted = null;        // set once the note is saved, so a failed voice upload can be retried alone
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

  sealEl.addEventListener('change', () => {
    sealOptions.hidden = !sealEl.checked;
    if (sealEl.checked) {
      unlockEl.min = toLocalInput(new Date(Date.now() + 60000));
      if (!unlockEl.value) {
        unlockEl.value = toLocalInput(new Date(Date.now() + 7 * 86400000));
      }
    }
  });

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
    field.focus();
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
      unlockAt = unlockEl.value ? new Date(unlockEl.value).getTime() : NaN;
      if (!Number.isFinite(unlockAt) || unlockAt <= Date.now()) {
        return fail('Pick an opening date in the future.', unlockEl);
      }
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    const rec = voice && voice.result();
    if (!posted) {
      const id = newId();
      try {
        await data.add({
          id,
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
      posted = { id, to };
    }

    // Optional voice message: the note is already saved, so a failure here never loses the note.
    if (rec && window.HTVoice) {
      submitBtn.textContent = 'Uploading voice message…';
      try {
        await window.HTVoice.upload({ noteId: posted.id, deleteKey: data.mineKey(posted.id), blob: rec.blob, durationMs: rec.durationMs });
      } catch (error) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Try the voice upload again';
        if (!document.getElementById('skip-voice')) {
          const skip = h('button', { type: 'button', id: 'skip-voice', class: 'text-btn' }, 'Continue without the voice message');
          skip.addEventListener('click', () => { window.location.href = `search.html?q=${encodeURIComponent(posted.to)}&posted=1`; });
          submitBtn.after(skip);
        }
        errorEl.textContent = `Your note was posted, but the voice message didn’t upload: ${error.message}`;
        return;
      }
    }

    window.location.href = `search.html?q=${encodeURIComponent(posted.to)}&posted=1`;
  });

  updateCounter();
})();
