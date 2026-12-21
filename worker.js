// Anonynote note storage: a Cloudflare Worker with a D1 database.
// Supabase still handles accounts, reactions, comments and the admin check.
// This Worker holds the text, song and delete key of every note, and keeps sealed notes sealed.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function corsHeaders(req, env) {
  const origin = req.headers.get('origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
  const any = allowed.includes('*');
  return {
    'access-control-allow-origin': any ? '*' : (allowed.includes(origin) ? origin : 'null'),
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization, x-delete-key',
    'access-control-max-age': '86400',
    vary: 'origin'
  };
}

const json = (data, status, headers) =>
  new Response(JSON.stringify(data), { status: status || 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function readJson(req) {
  if (Number(req.headers.get('content-length') || 0) > 65536) throw new HttpError(413, 'That is too large.');
  try { return await req.json(); } catch { throw new HttpError(400, 'Bad request.'); }
}

const bearer = req => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
const cleanIds = (ids, max) => [...new Set(Array.isArray(ids) ? ids : [])].filter(id => typeof id === 'string' && UUID.test(id)).slice(0, max);
const marks = n => Array.from({ length: n }, () => '?').join(',');

// Ask Supabase (public anon key) about a note's index row. Returns the row or null.
async function supabaseNote(env, id) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/get_note`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ note_id: id })
  });
  if (!res.ok) throw new HttpError(502, 'Couldn’t check your note. Try again.');
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] || null : null;
}

// Only accounts listed as admins in Supabase pass. Their own login token is checked by Supabase itself.
async function requireAdmin(env, req) {
  const token = bearer(req);
  if (!token) throw new HttpError(403, 'Not allowed.');
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{}'
  });
  if (!res.ok || (await res.json()) !== true) throw new HttpError(403, 'Not allowed.');
}

const parseMeta = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

async function fetchNotes(env, ids, { includeSealed }) {
  const out = {};
  if (!ids.length) return out;
  const { results } = await env.DB
    .prepare(`select id, thought, song, song_meta, unlock_at from notes where id in (${marks(ids.length)})`)
    .bind(...ids).all();
  const now = Date.now();
  for (const r of results || []) {
    if (!includeSealed && r.unlock_at && r.unlock_at > now) out[r.id] = { sealed: true };
    else out[r.id] = { thought: r.thought, song: r.song, song_meta: parseMeta(r.song_meta) };
  }
  return out;
}

async function route(req, env) {
  const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';

  if (req.method === 'GET' && path === '/') return { ok: true };

  // Save a new note. Supabase must already know the note (so its rules, bans and the posting switch apply).
  if (req.method === 'POST' && path === '/notes') {
    const b = await readJson(req);
    const id = typeof b.id === 'string' ? b.id.toLowerCase() : '';
    const thought = typeof b.thought === 'string' ? b.thought.trim() : '';
    const song = typeof b.song === 'string' ? b.song.trim() : '';
    const key = typeof b.delete_key === 'string' ? b.delete_key : '';
    const meta = b.song_meta && typeof b.song_meta === 'object' ? JSON.stringify(b.song_meta) : null;
    if (!UUID.test(id)) throw new HttpError(400, 'Bad note id.');
    if (!thought || thought.length > 10000) throw new HttpError(400, 'A note is 1 to 10,000 characters.');
    if (!song || song.length > 500) throw new HttpError(400, 'The song is 1 to 500 characters.');
    if (meta && meta.length > 2000) throw new HttpError(400, 'Song details are too large.');
    if (key.length < 16 || key.length > 128) throw new HttpError(400, 'Bad delete key.');

    const row = await supabaseNote(env, id);
    if (!row) throw new HttpError(403, 'That note isn’t registered.');
    if (Date.now() - Date.parse(row.created_at) > 5 * 60 * 1000) throw new HttpError(403, 'That note is too old to add text to.');
    const unlockAt = row.unlock_at ? Date.parse(row.unlock_at) : null;   // Supabase decides, never the browser

    const taken = await env.DB.prepare('select 1 as x from notes where id = ?').bind(id).first();
    if (taken) throw new HttpError(409, 'That note already has its text.');
    await env.DB
      .prepare('insert into notes (id, thought, song, song_meta, unlock_at, delete_key_hash, created_at) values (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, thought, song, meta, unlockAt, await sha256(key), Date.parse(row.created_at) || Date.now())
      .run();
    return { ok: true };
  }

  // Text and song for a list of notes. Sealed notes stay sealed here too.
  if (req.method === 'POST' && path === '/notes/batch') {
    const b = await readJson(req);
    return { notes: await fetchNotes(env, cleanIds(b.ids, 50), { includeSealed: false }) };
  }

  // Admin only: everything, sealed or not.
  if (req.method === 'POST' && path === '/admin/notes') {
    await requireAdmin(env, req);
    const b = await readJson(req);
    return { notes: await fetchNotes(env, cleanIds(b.ids, 50), { includeSealed: true }) };
  }

  // Admin only: delete several notes.
  if (req.method === 'POST' && path === '/notes/delete') {
    await requireAdmin(env, req);
    const ids = cleanIds((await readJson(req)).ids, 200);
    let deleted = 0;
    for (let i = 0; i < ids.length; i += 50) {
      const part = ids.slice(i, i + 50);
      const r = await env.DB.prepare(`delete from notes where id in (${marks(part.length)})`).bind(...part).run();
      deleted += (r.meta && r.meta.changes) || 0;
    }
    return { deleted };
  }

  // Delete one note: the author's secret key, or an admin login.
  const one = path.match(/^\/notes\/([^/]+)$/);
  if (req.method === 'DELETE' && one) {
    const id = one[1].toLowerCase();
    if (!UUID.test(id)) throw new HttpError(400, 'Bad note id.');
    let r;
    if (bearer(req)) {
      await requireAdmin(env, req);
      r = await env.DB.prepare('delete from notes where id = ?').bind(id).run();
    } else {
      const key = req.headers.get('x-delete-key') || '';
      if (key.length < 16 || key.length > 128) throw new HttpError(403, 'Not allowed.');
      r = await env.DB.prepare('delete from notes where id = ? and delete_key_hash = ?').bind(id, await sha256(key)).run();
    }
    return { deleted: (r.meta && r.meta.changes) || 0 };
  }

  throw new HttpError(404, 'Not found.');
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      return json(await route(req, env), 200, cors);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      return json({ error: status === 500 ? 'Something went wrong. Try again.' : e.message }, status, cors);
    }
  }
};
