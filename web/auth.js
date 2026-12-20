// The hosted site's logins (20261206), loaded first on every page. A 401 from the site's API sends you to sign in, then
// back here. Signed in, the nav gains Settings, and University is left out for everyone but its owner. On the Mac's own
// site (no logins) /api/me is a 404 and nothing changes.
const plain = window.fetch.bind(window);
const own = input => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  return url.origin === location.origin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/grammar/'));
};
window.fetch = async (input, init) => {
  const res = await plain(input, init);
  if (res.status === 401 && own(input) && !location.pathname.startsWith('/login')) {
    location.assign(`/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
  }
  return res;
};

async function nav() {
  let me;
  try { const res = await plain('/api/me', { headers: { accept: 'application/json' } }); if (!res.ok) return; me = await res.json(); } catch { return; }
  for (const bar of document.querySelectorAll('nav[aria-label="Sections"]')) {
    if (!me.owner) bar.querySelectorAll('a[href="/university.html"]').forEach(a => a.remove());
    if (!bar.querySelector('a[href="/settings.html"]')) {
      const a = document.createElement('a');
      a.href = '/settings.html'; a.textContent = 'Settings';
      if (location.pathname === '/settings.html') a.setAttribute('aria-current', 'page');
      bar.append(a);
    }
  }
  document.documentElement.dataset.ai = me.ai ? 'on' : 'off';   // pages may hide what needs a key
}
const ready = new Promise(r => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', r) : r()));
ready.then(nav).finally(tabbar);

// 20261206 (Henri): the language picked on Today ('lang' in localStorage) shows its own tabs only: Characters with 中文,
// University with Español. With no language picked yet, every tab shows.
function byLang() {
  let lang = null;
  try { lang = localStorage.getItem('lang'); } catch { /* private mode: show all */ }
  const only = { '/chars.html': 'zh', '/university.html': 'es' };
  for (const a of document.querySelectorAll('nav[aria-label="Sections"] a')) {
    const want = only[a.getAttribute('href')];
    if (want) a.hidden = Boolean(lang) && lang !== want && !a.hasAttribute('aria-current');   // never hide the page you are on
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', byLang); else byLang();
document.addEventListener('lang-change', byLang);

// 20261208 (Henri, design review): on a phone the header's eight links push Today's Start below the fold. A bar at the
// bottom holds the four daily places and "More" for the rest (the header nav, as it is after nav() and byLang());
// base.css shows it under 720px only and then hides the header nav. Question pages (practice, review, the reading pile,
// a character review) keep the whole screen for the card and keep the header nav.
const MAIN = [['/', 'Today'], ['/lessons.html', 'Lessons'], ['/words.html', 'Words'], ['/chat.html', 'Chat']];
function tabbar() {
  const p = location.pathname, sections = document.querySelector('header.top nav[aria-label="Sections"]');
  if (!sections || /^\/(practice|review|read|login)\.html$/.test(p) || new URLSearchParams(location.search).has('review')) return;
  const here = p === '/index.html' ? '/' : p;
  const bar = document.createElement('nav');
  bar.className = 'tabbar';
  bar.setAttribute('aria-label', 'Main');
  for (const [href, text] of MAIN) {
    const a = document.createElement('a');
    a.href = href; a.textContent = text;
    if (href === here) a.setAttribute('aria-current', 'page');
    bar.append(a);
  }
  const more = document.createElement('button');
  more.type = 'button'; more.textContent = 'More';
  more.setAttribute('aria-expanded', 'false');
  more.setAttribute('aria-controls', 'tabbar-more');
  const sheet = document.createElement('div');
  sheet.className = 'tabbar__more'; sheet.id = 'tabbar-more'; sheet.hidden = true;
  const fill = () => sheet.replaceChildren(...[...sections.querySelectorAll('a')].filter(a => !a.hidden && !MAIN.some(([h]) => h === a.getAttribute('href'))).map(a => a.cloneNode(true)));
  if ([...sections.querySelectorAll('a')].some(a => a.hasAttribute('aria-current') && !MAIN.some(([h]) => h === a.getAttribute('href')))) more.setAttribute('aria-current', 'page');
  const close = () => { sheet.hidden = true; more.setAttribute('aria-expanded', 'false'); };
  more.addEventListener('click', () => { if (sheet.hidden) { fill(); sheet.hidden = false; more.setAttribute('aria-expanded', 'true'); } else close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) { close(); more.focus(); } });
  document.addEventListener('click', e => { if (!sheet.hidden && !bar.contains(e.target)) close(); });
  bar.append(more, sheet);
  document.body.append(bar);
  document.documentElement.classList.add('has-tabbar');
}

// 20261206: Bob, the companion, in the header of every page that loads this file (web/buddy.js).
import('/buddy.js').catch(() => { /* the page works without him */ });
