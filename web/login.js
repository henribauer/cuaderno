// Sign-in and sign-up (20261206). The page's CSP allows no form posts, so the forms are sent with fetch; the session comes
// back as HttpOnly cookies this script never sees.
const signin = document.getElementById('signin'), signup = document.getElementById('signup');
/** Only a path on this site: never another origin, never a protocol-relative //host. */
const next = (() => { const n = new URLSearchParams(location.search).get('next') ?? '/'; return /^\/(?![/\\])/.test(n) ? n : '/'; })();

function show(form) {
  signin.hidden = form !== signin; signup.hidden = form !== signup;
  document.getElementById('forgot').hidden = form === signup;
  form.email.focus();
}
document.getElementById('to-signup').addEventListener('click', () => show(signup));
document.getElementById('to-signin').addEventListener('click', () => show(signin));
if (location.hash === '#signup') show(signup);

function send(form, path, busy, fallback) {
  const status = form.querySelector('.status');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    button.disabled = true; status.textContent = busy; delete status.dataset.kind;
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: form.email.value, password: form.password.value }) });
      if (res.ok) return location.replace(next);
      const body = await res.json().catch(() => ({}));
      status.textContent = body.error ?? fallback; status.dataset.kind = 'error';
    } catch { status.textContent = 'The site can’t be reached. Check your connection.'; status.dataset.kind = 'error'; }
    button.disabled = false;
    form.password.select();
  });
}
send(signin, '/api/auth/login', 'Signing in…', 'Sign-in failed.');
send(signup, '/api/auth/signup', 'Creating your account…', 'The account could not be made.');
