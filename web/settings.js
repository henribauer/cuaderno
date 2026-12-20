// Settings (20261206): keys, password, sign-out, export and account deletion. A key goes to the server once and is never
// read back; the page only ever learns its last four characters.
const json = (method, path, body) => fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) })
  .then(async res => ({ ok: res.ok, body: await res.json().catch(() => ({})) }));
const say = (form, text, error = false) => { const s = form.querySelector('.status'); s.textContent = text; if (error) s.dataset.kind = 'error'; else delete s.dataset.kind; };

function showKeys(keys) {
  for (const form of document.querySelectorAll('.keyrow')) {
    const saved = keys[form.dataset.provider];
    form.querySelector('.saved').textContent = saved ?? 'none';
    form.querySelector('.remove').hidden = !saved;
  }
}

async function load() {
  const res = await fetch('/api/me');
  if (!res.ok) return;
  const me = await res.json();
  document.getElementById('who').textContent = me.email;
  showKeys(me.keys);
  if (me.owner) for (const form of document.querySelectorAll('.keyrow')) {
    if (!me.keys[form.dataset.provider]) form.querySelector('.saved').textContent = 'none (the site’s own key is used)';
  }
  document.getElementById('delete').hidden = me.owner;
}

for (const form of document.querySelectorAll('.keyrow')) {
  const path = `/api/keys/${form.dataset.provider}`;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.key.value.trim()) return say(form, 'Paste a key first.', true);
    say(form, 'Checking the key with the provider…');
    const { ok, body } = await json('PUT', path, { key: form.key.value });
    form.key.value = '';
    if (!ok) return say(form, body.error ?? 'The key could not be saved.', true);
    showKeys(body.keys); say(form, 'Saved.');
  });
  form.querySelector('.remove').addEventListener('click', async () => {
    const { ok, body } = await json('DELETE', path);
    if (!ok) return say(form, body.error ?? 'The key could not be removed.', true);
    showKeys(body.keys); say(form, 'Removed.');
  });
}

const pw = document.getElementById('password');
pw.addEventListener('submit', async event => {
  event.preventDefault();
  const { ok, body } = await json('POST', '/api/account/password', { password: pw.password.value });
  pw.password.value = '';
  say(pw, ok ? 'Password changed.' : body.error ?? 'The password could not be changed.', !ok);
});

const del = document.getElementById('delete');
del.addEventListener('submit', async event => {
  event.preventDefault();
  const { ok, body } = await json('DELETE', '/api/account', { confirm: del.confirm.value });
  if (!ok) return say(del, body.error ?? 'The account could not be deleted.', true);
  location.replace('/login.html');
});

document.getElementById('signout').addEventListener('click', async () => {
  await json('POST', '/api/auth/logout');
  location.replace('/login.html');
});

// 20261208 (Henri, design review): the daily goal, its "after X" cue (an implementation intention) and a calendar reminder.
// Works on the Mac's own site too, where /api/me is a 404.
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const goalForm = document.getElementById('goal');
const CUE = /^(after|before|when|at|on)\b/i;
async function loadGoal() {
  const { ok, body } = await json('GET', '/api/goal');
  if (!ok) return;
  const g = body.goal;
  for (const r of goalForm.answers) r.checked = r.value === String(g?.answers ?? '');
  goalForm.cue.value = (g?.cue ?? '').replace(/^after\s+/i, '');
}
goalForm.addEventListener('submit', async event => {
  event.preventDefault();
  const picked = goalForm.answers.value;
  const typed = goalForm.cue.value.replace(/\s+/g, ' ').trim();
  const cue = typed && !CUE.test(typed) ? `after ${typed}` : typed;
  if (!picked) {
    const { ok, body } = await json('POST', '/api/goal', { answers: null });
    return say(goalForm, ok ? 'No goal. One answer a day keeps the streak.' : body.error ?? 'Could not save.', !ok);
  }
  const { ok, body } = await json('POST', '/api/goal', { answers: Number(picked), cue, tz });
  say(goalForm, ok ? `Saved: ${body.goal.answers} answers a day${body.goal.cue ? `, ${body.goal.cue}` : ''}.` : body.error ?? 'Could not save.', !ok);
});
const at = document.getElementById('remind-at'), remind = document.getElementById('remind');
const setRemind = () => { remind.href = `/api/goal/reminder.ics?time=${encodeURIComponent(at.value || '19:00')}${tz ? `&tz=${encodeURIComponent(tz)}` : ''}`; };
at.addEventListener('input', setRemind);
setRemind();
loadGoal();

load();
