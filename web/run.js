// Start today (20261206): Spanish's work for the day as one run of steps, exam material first. Today starts it; each step's
// done screen offers the next step instead of "Back", and the last one leads home. The run lives in this tab only
// (sessionStorage) and only for today; any other page leaves it alone.
const KEY = 'today-run';
const day = () => new Date().toDateString();
const here = () => location.pathname + location.search;

/** Stores the steps and goes to the first one. */
export function start(steps) {
  if (!steps.length) return;
  sessionStorage.setItem(KEY, JSON.stringify({ day: day(), steps, at: 0 }));
  location.assign(steps[0].href);
}

/** The run when this page is its current step, else null. */
function current() {
  let run;
  try { run = JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; }
  if (!run || run.day !== day() || !Array.isArray(run.steps) || run.steps[run.at]?.href !== here()) return null;
  return run;
}

/** On a step's done screen: the Back button becomes "Next: …" (or "Finish" on the last step). Returns whether it did. */
export function onDone(back) {
  const run = current();
  if (!run || !back) return false;
  const next = run.steps[run.at + 1];
  const face = back.querySelector('.btn__face');
  const text = next ? `Next: ${next.label} ` : 'Finish for today ';
  if (face?.firstChild?.nodeType === Node.TEXT_NODE) face.firstChild.textContent = text; else back.textContent = text.trim();
  back.href = next ? next.href : '/';
  back.addEventListener('click', () => {
    if (next) sessionStorage.setItem(KEY, JSON.stringify({ ...run, at: run.at + 1 })); else sessionStorage.removeItem(KEY);
  }, { once: true });
  return true;
}

/** "Step 2 of 4" for this page, or ''. */
export function stepLabel() {
  const run = current();
  return run && run.steps.length > 1 ? `Step ${run.at + 1} of ${run.steps.length}` : '';
}
