/* Song search through the free iTunes Search API (no key). Results carry
   artwork and a 30-second preview. Falls back to JSONP if fetch is blocked. */
(() => {
  'use strict';

  const cache = new Map();

  function jsonp(url) {
    return new Promise((resolve, reject) => {
      const cb = `ht_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
      const s = document.createElement('script');
      const done = () => { delete window[cb]; s.remove(); };
      window[cb] = data => { done(); resolve(data); };
      s.onerror = () => { done(); reject(new Error('Search failed')); };
      s.src = `${url}&callback=${cb}`;
      document.head.append(s);
    });
  }

  async function search(term) {
    const q = term.trim();
    if (q.length < 2) return [];
    const key = q.toLowerCase();
    if (cache.has(key)) return cache.get(key);

    const url = `https://itunes.apple.com/search?media=music&entity=song&limit=8&term=${encodeURIComponent(q)}`;
    let data;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      data = await res.json();
    } catch {
      data = await jsonp(url);
    }

    const list = (data.results || [])
      .filter(r => r.previewUrl && r.trackName)
      .map(r => ({
        title: r.trackName,
        artist: r.artistName,
        art: (r.artworkUrl100 || '').replace('100x100', '120x120'),
        preview: r.previewUrl
      }));
    cache.set(key, list);
    return list;
  }

  window.HTMusic = { search };
})();
