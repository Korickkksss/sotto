/* Anonynote voice messages: recorder (write page), player (note page) and the calls to the
   voice-* Edge Functions. Exposes window.HTVoice.
   The browser never sees any R2 credential: it only receives short-lived signed URLs. */
(() => {
  'use strict';

  const { h, data } = window.Hushtrack;
  const A = window.HTAuth;
  const cfg = window.HUSHTRACK_CONFIG || {};

  const MAX_MS = 60000;      // keep in sync with LIMITS.maxDurationMs in the Edge Functions
  const MIN_MS = 800;
  const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

  const canRecord = () => Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  const pickMime = () => MIMES.find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
  const baseMime = m => String(m || '').split(';')[0].trim().toLowerCase();

  function fmt(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /* ---------- Edge Function calls ---------- */

  async function call(name, body) {
    if (!A || !A.configured) throw new Error('Voice messages need Supabase to be connected.');
    let token = null;
    try { token = ((await A.client.auth.getSession()).data.session || {}).access_token || null; } catch { /* signed out */ }
    let res;
    try {
      res = await fetch(`${cfg.supabaseUrl}/functions/v1/${name}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.supabaseAnonKey,
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(body)
      });
    } catch {
      throw new Error('Couldn’t reach the server. Check your connection and try again.');
    }
    let out = {};
    try { out = await res.json(); } catch { /* empty body */ }
    if (!res.ok) {
      const err = new Error(out.error || 'Something went wrong. Try again.');
      err.status = res.status;
      throw err;
    }
    return out;
  }

  // Upload a recording for a note that was just posted. Three steps: authorise, send to R2, confirm.
  async function upload({ noteId, deleteKey, blob, durationMs }) {
    const mime = baseMime(blob.type);
    const auth = await call('voice-upload', {
      note_id: noteId, delete_key: deleteKey, content_type: mime, size: blob.size, duration_ms: durationMs
    });
    let put;
    try {
      put = await fetch(auth.upload_url, { method: 'PUT', headers: { 'Content-Type': auth.content_type }, body: blob });
    } catch {
      throw new Error('The recording couldn’t be sent. Check your connection and try again.');
    }
    if (!put.ok) throw new Error('The recording couldn’t be stored. Try again.');
    await call('voice-complete', { attachment_id: auth.attachment_id });
  }

  const playUrl = noteId => call('voice-play', { note_id: noteId });

  async function remove(noteId, deleteKey) {
    await call('voice-delete', { note_id: noteId, delete_key: deleteKey || undefined });
  }

  /* ---------- Player ---------- */

  // getUrl() resolves { url }. The URL is requested on first play, and once more if it has expired.
  function buildPlayer({ getUrl, durationMs, source, label = 'Voice message', onPlay }) {
    const audio = new Audio();
    audio.preload = 'none';
    let loaded = false, retried = false, busy = false;

    const playBtn = h('button', { type: 'button', class: 'play-btn small', 'aria-label': `Play ${label.toLowerCase()}` });
    const seek = h('input', { type: 'range', class: 'mp-seek voice-seek', min: '0', max: '1000', value: '0', 'aria-label': 'Seek' });
    const time = h('span', { class: 'voice-time', 'aria-hidden': 'true' }, `0:00 / ${fmt((durationMs || 0) / 1000)}`);
    const status = h('span', { class: 'voice-status', role: 'status', 'aria-live': 'polite' });
    const el = h('div', { class: 'voice-player' }, playBtn, h('div', { class: 'voice-track' }, seek, h('div', { class: 'voice-meta' }, time, status)));

    // MediaRecorder files often report an infinite length; fall back to the length we recorded.
    const total = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (durationMs || 0) / 1000);
    const setStatus = t => { status.textContent = t; };

    function paint() {
      const playing = !audio.paused;
      playBtn.classList.toggle('is-open', playing);
      playBtn.setAttribute('aria-label', `${playing ? 'Pause' : 'Play'} ${label.toLowerCase()}`);
    }
    function progress() {
      const t = total();
      const p = t ? Math.min(1000, (audio.currentTime / t) * 1000) : 0;
      seek.value = String(p);
      seek.style.setProperty('--p', `${p / 10}%`);
      time.textContent = `${fmt(audio.currentTime)} / ${fmt(t)}`;
    }

    async function load() {
      busy = true; setStatus('Loading…');
      try {
        const got = source ? { url: source } : await getUrl();
        audio.src = got.url;
        loaded = true; setStatus('');
      } finally { busy = false; }
    }

    async function toggle() {
      if (busy) return;
      try {
        if (!loaded) await load();
        if (audio.paused) {
          if (onPlay) onPlay();
          await audio.play();
        } else audio.pause();
      } catch (e) {
        if (e && e.name === 'NotAllowedError') setStatus('Tap play again.');
        else setStatus(e && e.message ? e.message : 'This recording couldn’t be played.');
      }
    }

    playBtn.addEventListener('click', toggle);
    audio.addEventListener('play', paint);
    audio.addEventListener('pause', paint);
    audio.addEventListener('timeupdate', progress);
    audio.addEventListener('ended', () => { audio.currentTime = 0; paint(); progress(); });
    audio.addEventListener('error', async () => {
      if (!loaded) return;
      // A signed link lasts only a few minutes: fetch a fresh one once, then give up.
      if (!source && !retried) {
        retried = true; loaded = false;
        try { await load(); await audio.play(); return; } catch { /* fall through */ }
      }
      loaded = false;
      setStatus('This voice message couldn’t be played.');
      paint();
    });
    seek.addEventListener('input', () => {
      const t = total();
      if (loaded && t) audio.currentTime = (Number(seek.value) / 1000) * t;
    });

    return { el, pause: () => audio.pause(), destroy() { loaded = false; audio.pause(); audio.removeAttribute('src'); audio.load(); } };
  }

  /* ---------- Note page: show the voice message of an opened note ---------- */

  async function mountOnNote(card, post, { onPlay } = {}) {
    if (!A || !A.configured || post.thought == null) return;
    if (card.querySelector('.voice-block')) return;
    let row;
    try {
      const { data: rows, error } = await A.client.rpc('note_voice', { note_id: post.id });
      if (error) return;      // migration not installed yet: behave like a note without voice
      row = Array.isArray(rows) ? rows[0] : rows;
    } catch { return; }
    if (!row) return;

    const player = buildPlayer({ getUrl: () => playUrl(post.id), durationMs: row.duration_ms, onPlay });
    const block = h('div', { class: 'voice-block' }, h('span', { class: 'voice-label' }, 'Voice message'), player.el);

    const key = data.mineKey(post.id);
    if (key) {
      const rm = h('button', { type: 'button', class: 'text-btn danger' }, 'Remove voice message');
      rm.addEventListener('click', async () => {
        if (!await window.Hushtrack.confirmDanger('Remove this voice message? The written note stays.', 'Remove')) return;
        rm.disabled = true;
        try { await remove(post.id, key); player.destroy(); block.remove(); }
        catch (e) { rm.disabled = false; alert(e.message); }
      });
      block.append(rm);
    }
    const body = card.querySelector('.card-body');
    if (body) body.after(block); else card.append(block);
  }

  /* ---------- Write page: the recorder ---------- */

  function mountRecorder(slot) {
    let state = 'idle';           // idle | recording | review
    let result = null;            // { blob, durationMs }
    let stream = null, recorder = null, chunks = [], startedAt = 0, tick = null, stopTimer = null;
    let previewUrl = null, preview = null;
    const note = h('p', { class: 'hint voice-note' });
    const status = h('p', { class: 'voice-status', role: 'status', 'aria-live': 'polite' });
    const body = h('div', { class: 'voice-body' });
    slot.replaceChildren(body, status, note);

    const say = t => { status.textContent = t; };

    function releaseMic() {
      clearInterval(tick); clearTimeout(stopTimer);
      if (stream) stream.getTracks().forEach(t => t.stop());
      stream = null;
    }
    function dropPreview() {
      if (preview) preview.destroy();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      preview = null; previewUrl = null;
    }

    function render() {
      body.replaceChildren();
      note.textContent = '';
      const user = A && A.user();

      if (!A || !A.configured) { body.append(h('p', { class: 'hint' }, 'Voice messages need the site to be connected to Supabase.')); return; }
      if (!canRecord()) { body.append(h('p', { class: 'hint' }, 'Your browser can’t record audio. Try a recent Chrome, Edge, Firefox or Safari.')); return; }
      if (!user) {
        body.append(h('p', { class: 'hint' }, h('a', { href: `auth.html?next=${encodeURIComponent('write.html')}` }, 'Log in'), ' to add an optional voice message (up to 60 seconds).'));
        return;
      }

      if (state === 'idle') {
        const rec = h('button', { type: 'button', class: 'btn-sm outline voice-rec' }, h('span', { class: 'voice-dot', 'aria-hidden': 'true' }), 'Record voice message');
        rec.addEventListener('click', start);
        body.append(rec);
        note.textContent = 'Optional, up to 60 seconds. Only people who can open the note can hear it. Your account is linked to the recording privately so you can remove it and so limits can be enforced. It is never shown.';
      } else if (state === 'recording') {
        const timer = h('span', { class: 'voice-timer', 'aria-hidden': 'true' }, `0:00 / ${fmt(MAX_MS / 1000)}`);
        const stop = h('button', { type: 'button', class: 'btn-sm' }, 'Stop');
        stop.addEventListener('click', () => finish(true));
        body.append(h('div', { class: 'voice-live' }, h('span', { class: 'voice-dot live', 'aria-hidden': 'true' }), timer, stop));
        tick = setInterval(() => { timer.textContent = `${fmt((performance.now() - startedAt) / 1000)} / ${fmt(MAX_MS / 1000)}`; }, 200);
      } else if (state === 'review' && result) {
        dropPreview();
        previewUrl = URL.createObjectURL(result.blob);
        preview = buildPlayer({ source: previewUrl, durationMs: result.durationMs, label: 'Recording preview' });
        const again = h('button', { type: 'button', class: 'text-btn' }, 'Re-record');
        const del = h('button', { type: 'button', class: 'text-btn danger' }, 'Delete');
        again.addEventListener('click', () => { clear(); start(); });
        del.addEventListener('click', () => { clear(); say('Recording deleted.'); });
        body.append(preview.el, h('div', { class: 'voice-actions' }, again, del));
        note.textContent = 'This recording will be attached when you post the note.';
      }
    }

    async function start() {
      say('Asking for microphone access…');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e) {
        const name = e && e.name;
        say(name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Microphone access is blocked. Allow it for this site in your browser settings, then try again.'
          : name === 'NotFoundError' ? 'No microphone was found on this device.'
          : 'The microphone couldn’t be started.');
        return;
      }
      const mime = pickMime();
      try { recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : { audioBitsPerSecond: 48000 }); }
      catch { releaseMic(); say('This browser couldn’t start recording.'); return; }
      chunks = [];
      recorder.addEventListener('dataavailable', e => { if (e.data && e.data.size) chunks.push(e.data); });
      recorder.addEventListener('stop', onStopped);
      recorder.start(1000);
      startedAt = performance.now();
      state = 'recording';
      render();
      say('Recording. Press Stop when you are done.');
      stopTimer = setTimeout(() => finish(true), MAX_MS);
    }

    let keep = true;
    function finish(save) {
      keep = save;
      clearInterval(tick); clearTimeout(stopTimer);
      if (recorder && recorder.state !== 'inactive') recorder.stop(); else onStopped();
    }

    function onStopped() {
      const elapsed = Math.min(MAX_MS, Math.round(performance.now() - startedAt));
      const type = baseMime((recorder && recorder.mimeType) || (chunks[0] && chunks[0].type));
      releaseMic();
      recorder = null;
      if (!keep || !chunks.length) { state = 'idle'; render(); return; }
      if (elapsed < MIN_MS) { state = 'idle'; render(); say('That was too short. Hold on a little longer.'); return; }
      const blob = new Blob(chunks, { type });
      chunks = [];
      if (!['audio/webm', 'audio/ogg', 'audio/mp4'].includes(type)) { state = 'idle'; render(); say('This browser records in a format Anonynote doesn’t accept yet.'); return; }
      result = { blob, durationMs: elapsed };
      state = 'review';
      render();
      say(`Recording ready, ${fmt(elapsed / 1000)}.`);
    }

    function clear() {
      dropPreview();
      result = null; chunks = []; state = 'idle';
      render();
    }

    // Never leave the microphone on if the person leaves the page.
    window.addEventListener('pagehide', () => { keep = false; releaseMic(); });
    if (A && A.onChange) A.onChange(() => { if (state === 'idle') render(); });
    if (A && A.ready) A.ready.then(() => { if (state === 'idle') render(); });
    render();

    return {
      result: () => (result ? { blob: result.blob, durationMs: result.durationMs } : null),
      clear
    };
  }

  window.HTVoice = { canRecord, upload, remove, buildPlayer, mountOnNote, mountRecorder, fmt };
})();
