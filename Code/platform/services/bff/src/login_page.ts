/**
 * The sign-in page.
 *
 * The interface ships its own login screen wired to a token flow that predates our
 * cookie sessions, and its auth state machine logs a valid session out. Rather than
 * patch that machine, we serve our own page: it posts to /api/session/login, and the
 * session it creates is the same one every other route already trusts.
 *
 * Their SPA never runs here, so it cannot log us out of a session it did not create.
 */

export interface LoginPageOptions {
  tenant: string;
  /** Development only: a one-click session so the screens can be exercised. */
  demo: boolean;
}

const escape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function loginPage({ tenant, demo }: LoginPageOptions): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sign in — Nelabs</title>
<link rel="icon" href="/assets/nelabs-favicon.svg" />
<style>
  :root {
    --primary: #006DF9; --primary-hover: #0860dd;
    --ink: #222530; --muted: #606B85; --faint: #99A0AE;
    --border: #E1E4EA; --surface: #FCFCFD;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    background: #0E121B; background-image: radial-gradient(1200px 600px at 50% -10%, #16233a 0%, #0E121B 60%);
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; color: var(--ink);
  }
  .card {
    width: 380px; background: #fff; border-radius: 12px; padding: 28px;
    box-shadow: 0 24px 60px rgba(0,0,0,.35);
  }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 22px; }
  .brand img { width: 128px; height: 32px; }
  h1 { font-size: 20px; font-weight: 650; margin: 0 0 4px; letter-spacing: -.01em; }
  p.sub { margin: 0 0 20px; color: var(--muted); font-size: 13px; }
  label { display: block; font-size: 12.5px; font-weight: 550; color: var(--ink); margin: 14px 0 6px; }
  input {
    width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--border);
    border-radius: 8px; font: inherit; font-size: 14px; color: var(--ink); background: #fff;
  }
  input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px rgba(0,109,249,.12); }
  button {
    width: 100%; height: 40px; margin-top: 20px; border: 0; border-radius: 8px;
    background: var(--primary); color: #fff; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
  }
  button:hover { background: var(--primary-hover); }
  button:disabled { opacity: .6; cursor: default; }
  .demo { background: #fff; color: var(--ink); border: 1px solid var(--border); margin-top: 10px; }
  .demo:hover { background: var(--surface); }
  .msg { margin-top: 14px; font-size: 13px; min-height: 18px; }
  .msg.error { color: #A8342A; }
  .msg.info { color: var(--muted); }
  .foot { margin-top: 18px; font-size: 11.5px; color: var(--faint); text-align: center; }
</style>
</head>
<body>
  <main class="card">
    <div class="brand"><img src="/assets/nelabs-logo.svg" alt="Nelabs" /></div>
    <h1>Sign in</h1>
    <p class="sub">Use the six-digit code from your authenticator app.</p>

    <form id="f" novalidate>
      <label for="email">Work email</label>
      <input id="email" type="email" autocomplete="username" required value="" placeholder="you@company.com" />
      <label for="code">Six-digit code</label>
      <input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="123456" />
      <button id="go" type="submit">Continue</button>
    </form>

    ${demo ? `<button id="demo" class="demo" type="button">Continue in demo mode</button>` : ""}
    <div id="msg" class="msg" role="status" aria-live="polite"></div>
    <div class="foot">Nelabs Payment Orchestration · ${escape(tenant)}</div>
  </main>

<script>
  var msg = document.getElementById('msg');
  var say = function (text, kind) { msg.textContent = text; msg.className = 'msg ' + (kind || ''); };

  function enter() {
    // The interface reads its signed-in state from storage; the marker cookie is
    // mirrored there by the shell it is about to load. Nothing is trusted from here.
    window.location.replace('/dashboard');
  }

  document.getElementById('f').addEventListener('submit', async function (e) {
    e.preventDefault();
    var email = document.getElementById('email').value.trim();
    var code = document.getElementById('code').value.trim();
    if (!email || !/^[0-9]{6}$/.test(code)) { say('Enter your email and the six-digit code.', 'error'); return; }
    var btn = document.getElementById('go');
    btn.disabled = true; say('Checking…', 'info');
    try {
      var res = await fetch('/api/session/login', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tenantId: ${JSON.stringify(tenant)}, email: email, code: code })
      });
      if (res.ok) { enter(); return; }
      if (res.status === 401) { say('That email and code did not match.', 'error'); }
      else if (res.status === 503) { say('We could not check that code just now. Try again.', 'error'); }
      else { say('Sign-in failed. Try again.', 'error'); }
    } catch (err) {
      say('Network problem reaching the server.', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  var demoBtn = document.getElementById('demo');
  if (demoBtn) demoBtn.addEventListener('click', async function () {
    say('Opening a development session…', 'info');
    var res = await fetch('/api/_dev/session', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: ${JSON.stringify(tenant)}, actor: 'operator@localhost', roles: ['admin'] })
    });
    if (res.ok) enter(); else say('Could not open a development session.', 'error');
  });
</script>
</body>
</html>`;
}
