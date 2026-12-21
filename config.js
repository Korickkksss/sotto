// Supabase project settings. Find both values in your Supabase dashboard
// under Project Settings > API. The publishable key is safe to ship in the browser.
// Never put the secret / service_role key or any password in this file.
window.HUSHTRACK_CONFIG = {
  supabaseUrl: 'https://flranbgbvraijokiqdmr.supabase.co',
  supabaseAnonKey: 'sb_publishable_F3DXO3oUpZ06UdrupbpTtQ_pVlhzgKH',
  // Cloudflare Worker that stores the text, song and song details of every note.
  // Remove this line to keep notes in Supabase only.
  notesApi: 'https://anonynote-notes.sotto-notes.workers.dev'
};
