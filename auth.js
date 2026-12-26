/* Anonynote auth: a thin wrapper around Supabase Auth.
   Exposes window.HTAuth. Works (as "signed out") when Supabase isn't configured. */
(() => {
  'use strict';

  const cfg = window.HUSHTRACK_CONFIG || {};
  const filled = v => v && !/YOUR-/.test(v);
  let client = null;

  if (filled(cfg.supabaseUrl) && filled(cfg.supabaseAnonKey) && window.supabase) {
    try { client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey); } catch { client = null; }
  }

  /* Local dev admin: only works on localhost, never on a deployed site.
     It signs you in without Supabase so you can build and test the app. */
  const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const DEV_ADMIN = { username: 'admin', email: 'admin@sotto.local', password: 'admin1234' };
  const DEV_KEY = 'hushtrack.devadmin';
  const devName = () => { try { return localStorage.getItem(DEV_KEY); } catch { return null; } };
  const devSession = name => ({
    user: { id: 'dev-admin', email: DEV_ADMIN.email, created_at: new Date().toISOString(), user_metadata: { username: name } }
  });

  let session = DEV && devName() ? devSession(devName()) : null;
  const listeners = new Set();
  const notify = event => listeners.forEach(fn => fn(user(), event));

  const ready = client
    ? client.auth.getSession().then(({ data }) => { if (!(DEV && devName())) session = data.session; }).catch(() => {})
    : Promise.resolve();

  if (client) {
    client.auth.onAuthStateChange((event, next) => {
      if (DEV && devName()) return;
      session = next;
      adminFor = null;
      notify(event);
    });
  }

  const user = () => (session && session.user) || null;

  // Accounts are username + password only. Supabase needs an email, so the username
  // becomes a private address that is never shown and never emailed.
  const toEmail = v => `${String(v || '').trim().toLowerCase()}@sotto.app`;
  const username = u => (u ? String(u.email || '').split('@')[0] : '');

  let adminFor = null;   // cache: { id, ok }
  let adminPending = null;   // in-flight check: { id, promise }
  async function isAdmin() {
    const u = user();
    if (!client || !u || (DEV && devName())) return false;
    if (adminFor && adminFor.id === u.id) return adminFor.ok;
    if (adminPending && adminPending.id === u.id) return adminPending.promise;
    const promise = (async () => {
      try {
        const { data, error } = await client.rpc('is_admin');
        adminFor = { id: u.id, ok: !error && data === true };
      } catch { adminFor = { id: u.id, ok: false }; }
      return adminFor.ok;
    })();
    adminPending = { id: u.id, promise };
    try { return await promise; } finally { if (adminPending && adminPending.promise === promise) adminPending = null; }
  }
  const displayName = u => (u ? (u.user_metadata && u.user_metadata.username) || String(u.email || 'You').split('@')[0] : '');

  function need() {
    if (!client) throw new Error('Supabase isn’t connected yet. Add your keys in config.js.');
    return client.auth;
  }

  function friendly(error) {
    const m = String((error && error.message) || error || '');
    if (/captcha/i.test(m)) return 'The security check didn’t pass. Please try again.';
    if (/invalid login credentials/i.test(m)) return 'Username or password is incorrect.';
    if (/email not confirmed/i.test(m)) return 'This account can’t sign in yet. The site owner needs to turn off “Confirm email” in Supabase.';
    if (/already registered|already exists/i.test(m)) return 'That username is taken. Pick another one.';
    if (/is invalid|invalid format|unable to validate email/i.test(m)) return 'That username isn’t allowed. Use letters and numbers, and start and end with one.';
    if (/rate limit|too many/i.test(m)) return 'Too many attempts. Wait a minute and try again.';
    if (/database error/i.test(m)) return 'Sign up hit a database problem. The site owner needs to run the latest supabase.sql in Supabase (SQL Editor), then try again.';
    if (/signups? (are )?(not allowed|disabled)/i.test(m)) return 'New sign ups are switched off in Supabase (Authentication > Sign In / Providers).';
    if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Couldn’t reach the server. Check your connection and try again.';
    if (/password/i.test(m) && /(short|least|weak)/i.test(m)) return 'Choose a longer password (10 characters or more).';
    return m || 'Something went wrong. Try again.';
  }

  const wrap = async fn => {
    try { return await fn(); } catch (error) { throw new Error(friendly(error)); }
  };

    window.HTAuth = {
    configured: Boolean(client),
    client,
    // True for the local dev admin: it has no real Supabase session, so server-side features use local storage.
    isLocal: () => Boolean(DEV && devName()),
    isAdmin,
    username,
    ready,
    user,
    displayName,
    onChange(fn) { listeners.add(fn); },

    devAdmin: DEV ? DEV_ADMIN : null,

    signIn: (name, password, captchaToken) => wrap(async () => {
      if (DEV && String(name).trim().toLowerCase() === DEV_ADMIN.username && password === DEV_ADMIN.password) {
        try { localStorage.setItem(DEV_KEY, 'Admin'); } catch { /* unavailable */ }
        session = devSession('Admin');
        notify('SIGNED_IN');
        return;
      }
      const { error } = await need().signInWithPassword({ email: toEmail(name), password, options: { captchaToken } });
      if (error) throw error;
    }),

    signUp: (name, password, captchaToken) => wrap(async () => {
      const { data, error } = await need().signUp({
        email: toEmail(name), password,
        options: { data: { username: String(name).trim() }, captchaToken }
      });
      if (error) throw error;
      // Supabase hides duplicates by returning a user with no identities.
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        throw new Error('already registered');
      }
      return { needsConfirm: !data.session };
    }),

    signOut: () => wrap(async () => {
      if (DEV && devName()) {
        try { localStorage.removeItem(DEV_KEY); } catch { /* unavailable */ }
        session = null;
        notify('SIGNED_OUT');
        return;
      }
      const { error } = await need().signOut();
      if (error) throw error;
    }),

    updateName: name => wrap(async () => {
      if (DEV && devName()) {
        try { localStorage.setItem(DEV_KEY, name); } catch { /* unavailable */ }
        session = devSession(name);
        notify('USER_UPDATED');
        return;
      }
      const { error } = await need().updateUser({ data: { username: name } });
      if (error) throw error;
    }),

    updatePassword: password => wrap(async () => {
      if (DEV && devName()) throw new Error('The local admin has no password to change.');
      const { error } = await need().updateUser({ password });
      if (error) throw error;
    })
  };
})();
