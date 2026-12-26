(() => {
  'use strict';

  const A = window.HTAuth;
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(window.location.search);
  const dest = /^[\w-]+\.html(\?[\w%=&.-]*)?$/.test(params.get('next') || '') ? params.get('next') : 'index.html';

  try { localStorage.setItem('hushtrack.welcomed', '1'); } catch { /* unavailable */ }

  const form = $('auth-form'), msg = $('msg'), submit = $('submit');
  const userEl = $('username'), pwEl = $('password');
  let mode = params.get('mode') === 'signup' ? 'signup' : 'login';

  const COPY = {
    login: { title: 'Welcome back', sub: 'Log in with your username.', cta: 'Log in', auto: 'current-password' },
    signup: { title: 'Create your account', sub: 'Pick a username and password. Your notes stay anonymous.', cta: 'Create account', auto: 'new-password' }
  };

  function setMode(next) {
    mode = next;
    const c = COPY[mode];
    $('title').textContent = c.title;
    $('sub').textContent = c.sub;
    submit.textContent = c.cta;
    pwEl.autocomplete = c.auto;
    $('un-hint').hidden = mode !== 'signup';
    $('pw-hint').hidden = mode !== 'signup';
    ['login', 'signup'].forEach(m => $(`tab-${m}`).setAttribute('aria-selected', String(m === mode)));
    msg.textContent = '';
  }

  $('tab-login').addEventListener('click', () => setMode('login'));
  $('tab-signup').addEventListener('click', () => setMode('signup'));

  $('pw-toggle').addEventListener('click', e => {
    const show = pwEl.type === 'password';
    pwEl.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  });

  $('setup').hidden = A.configured && !A.devAdmin;
  if (A.devAdmin) {
    $('setup').hidden = false;
    $('setup').textContent = `Local admin (this computer only): ${A.devAdmin.username} / ${A.devAdmin.password}`;
  }

  // Welcome flash: a full-screen hello (the three bars, then the name), then on to the site.
  // replace() keeps the login page out of the back button, and the fallback link covers any
  // browser that blocks the automatic redirect.
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let flashing = false;
  function go(name, isNew) {
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text || '' });
    const flash = el('div', 'flash');
    flash.setAttribute('role', 'status');
    const mark = el('div', 'flash-mark');
    mark.setAttribute('aria-hidden', 'true');
    mark.append(el('i'), el('i'), el('i'));
    flash.append(mark, el('p', 'flash-hi', isNew ? 'Welcome to Anonynote' : 'Welcome back'), el('p', 'flash-name', name));
    document.body.append(flash);
    document.body.classList.add('flashing');
    flashing = true;

    // Warm up the next page while the hello plays, so it paints fast once we get there.
    try {
      const pre = document.createElement('link');
      pre.rel = 'prefetch';
      pre.href = dest;
      document.head.append(pre);
    } catch { /* optional */ }

    // The hello stays fully opaque all the way until the next page takes over,
    // so the login form never shows through in between.
    setTimeout(() => window.location.replace(dest), reduce ? 700 : 2100);
    setTimeout(() => {
      flash.append(Object.assign(el('a', 'flash-skip', 'Tap here to continue'), { href: dest }));
    }, 4500);
  }

  const fail = (text, field) => { msg.textContent = text; if (field) field.focus(); };
  // Becomes the part before @sotto.app, so it must be a valid email name:
  // starts and ends with a letter or number, and never has two dots in a row.
  const validName = v => /^[A-Za-z0-9][A-Za-z0-9._-]{1,28}[A-Za-z0-9]$/.test(v) && !v.includes('..');

  /* ---------- Cloudflare Turnstile (bot check) ---------- */

  let captchaToken, captchaId;
  const resetCaptcha = () => {
    captchaToken = undefined;
    if (captchaId !== undefined) window.turnstile.reset(captchaId);
  };
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onload = () => {
    captchaId = window.turnstile.render('#captcha', {
      sitekey: '0x4AAAAAAHCEAlWb9NwY-XYg',
      callback: token => { captchaToken = token; },
      'expired-callback': () => { captchaToken = undefined; }
    });
  };
  script.onerror = () => { msg.textContent = 'The security check couldn’t load. Check your connection and reload the page.'; };
  document.head.append(script);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    msg.textContent = '';
    const name = userEl.value.trim(), password = pwEl.value;

    if (!validName(name)) {
      return fail(mode === 'signup'
        ? 'Username must be 3 to 30 letters, numbers, dots, dashes or underscores, starting and ending with a letter or number.'
        : 'Enter your username.', userEl);
    }
    if (!password) return fail('Enter your password.', pwEl);
    if (mode === 'signup' && password.length < 10) return fail('Use at least 10 characters for your password.', pwEl);

    if (captchaId !== undefined && !captchaToken) return fail('Please wait for the security check to finish.');

    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = mode === 'signup' ? 'Creating account…' : 'Logging in…';
    try {
      if (mode === 'login') {
        await A.signIn(name, password, captchaToken);
        go(name, false);
      } else {
        const { needsConfirm } = await A.signUp(name, password, captchaToken);
        if (needsConfirm) {
          setMode('login');
          msg.textContent = 'Account created, but sign-in is switched off until the site owner turns off “Confirm email” in Supabase.';
        } else {
          go(name, true);
        }
      }
    } catch (error) {
      fail(error.message);
    } finally {
      resetCaptcha();
      submit.disabled = false;
      submit.textContent = COPY[mode].cta;
    }
  });

  setMode(mode);
  A.ready.then(() => { if (A.user() && !flashing) window.location.replace(dest); });
})();
