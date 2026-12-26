/* Anonynote mini-player: one sticky bar that keeps playing while the reader scrolls.
   Cards call HTPlayer.toggle({ key, src, title, artist, art }). */
(() => {
  'use strict';

  const { h } = window.Hushtrack;
  const audio = new Audio();
  audio.preload = 'none';
  audio.loop = true;   // the 30-second preview repeats until someone pauses or closes it
  let track = null;

  const art = h('img', { class: 'art', alt: '', width: '44', height: '44' });
  const title = h('strong');
  const artist = h('span');
  const seek = h('input', { type: 'range', class: 'mp-seek', min: '0', max: '1000', value: '0', 'aria-label': 'Seek' });
  const playBtn = h('button', { type: 'button', class: 'play-btn', 'aria-label': 'Pause' });
  const closeBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close player' }, '×');
  const bar = h('div', { class: 'miniplayer', role: 'region', 'aria-label': 'Now playing', hidden: true },
    seek,
    h('div', { class: 'mp-row' }, art, h('div', { class: 'mp-info' }, title, artist), playBtn, closeBtn));
  document.body.append(bar);

  const playing = () => Boolean(track) && !audio.paused;
  const emit = () => document.dispatchEvent(new Event('htplayer'));

  function paint() {
    const on = playing();
    if (on && track) artist.textContent = track.artist;
    playBtn.classList.toggle('is-open', on);
    playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play');
    emit();
  }

  function fail(err) {
    // Closing or switching songs cancels a pending play(). That isn't an error.
    if (!track || (err && err.name === 'AbortError')) return;
    const code = audio.error ? audio.error.code : 0;
    const why = code === 4 ? 'this browser or network blocked the audio' : code === 2 ? 'the network dropped' : err && err.name === 'NotAllowedError' ? 'tap play again' : 'unknown reason';
    artist.textContent = `Couldn’t play this (${why}). Try the Open button.`;
    if (window.Hushtrack && window.Hushtrack.toast) window.Hushtrack.toast(artist.textContent);
    paint();
  }

  function start(t, soft) {
    disarm();
    track = t;
    title.textContent = t.title;
    artist.textContent = t.artist;
    art.hidden = !t.art;
    if (t.art) art.src = t.art;
    seek.value = '0';
    seek.style.setProperty('--p', '0%');
    audio.src = t.src;
    audio.loop = true;
    bar.hidden = false;
    document.body.classList.add('has-player');
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: t.title, artist: t.artist, artwork: t.art ? [{ src: t.art }] : []
        });
        navigator.mediaSession.setActionHandler('play', () => audio.play());
        navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      } catch { /* optional */ }
    }
    audio.play().catch(err => {
      // Browsers can refuse sound before the first tap. Wait for one tap, then play.
      if (soft && err && err.name === 'NotAllowedError') waitForTap(); else fail(err);
    });
  }

  const TAP_EVENTS = ['pointerdown', 'touchstart', 'keydown'];
  function onTap(e) {
    disarm();
    // A play button handles its own tap; playing here too would pause it again straight away.
    if (e.target.closest && e.target.closest('.play-btn, .record')) return;
    if (track) audio.play().catch(fail);
  }
  function disarm() { TAP_EVENTS.forEach(type => document.removeEventListener(type, onTap, true)); }
  function waitForTap() {
    artist.textContent = 'Tap anywhere to play';
    paint();
    disarm();
    TAP_EVENTS.forEach(type => document.addEventListener(type, onTap, true));
  }

  function close() {
    disarm();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    track = null;
    bar.hidden = true;
    document.body.classList.remove('has-player');
    paint();
  }

  function toggle(t) {
    if (track && track.key === t.key) {
      if (audio.paused) audio.play().catch(fail); else audio.pause();
    } else {
      start(t);
    }
  }

  playBtn.addEventListener('click', () => { if (track) toggle(track); });
  closeBtn.addEventListener('click', close);

  audio.addEventListener('play', paint);
  audio.addEventListener('pause', paint);
  audio.addEventListener('error', () => { if (track) fail(); });
  // With loop on this rarely fires, but if a browser ignores it, start the preview over.
  audio.addEventListener('ended', () => { audio.currentTime = 0; audio.play().catch(paint); });
  audio.addEventListener('timeupdate', () => {
    if (!audio.duration || !Number.isFinite(audio.duration)) return;
    const p = (audio.currentTime / audio.duration) * 1000;
    seek.value = String(p);
    seek.style.setProperty('--p', `${p / 10}%`);
  });
  seek.addEventListener('input', () => {
    if (audio.duration && Number.isFinite(audio.duration)) audio.currentTime = (Number(seek.value) / 1000) * audio.duration;
  });

  // Start a song on its own (when a note is opened). Keeps playing if it's already this song.
  function autoplay(t) {
    // A slow song lookup can finish after the floating note was closed: stay quiet then.
    if (window.htNoteShut) return;
    if (track && track.key === t.key && !audio.paused) return;
    start(t, true);
  }

  window.HTPlayer = { toggle, close, autoplay, isPlaying: key => playing() && track.key === key };
})();
