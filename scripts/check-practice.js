// Lists usage rules that Henri's guide notes no longer contain. Run after a guide import. Exit 1 when any are stale.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { quoted, usages } from '../lib/lesson-kit.js';

const SELF = fileURLToPath(import.meta.url);
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Every practice/<lang>/*.json (not *.gate.json) under root, as {lang, f}. */
function usageFiles(root) {
  const base = join(root, 'practice');
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory()).flatMap(d =>
    readdirSync(join(base, d.name)).filter(f => f.endsWith('.json') && !f.endsWith('.gate.json')).sort().map(f => ({ lang: d.name, f })));
}

/** Problem strings for every usage file under root. */
export function check(root = ROOT) {
  const problems = [];
  for (const { lang, f } of usageFiles(root)) {
    const rel = `practice/${lang}/${f}`;
    let list;
    try { list = usages(JSON.parse(readFileSync(join(root, rel), 'utf8')), { lang }); }
    catch (err) { problems.push(`${rel}: ${err.message}`); continue; }
    const noteRel = `grammar/${lang}/guide/${f.replace(/\.json$/, '.md')}`;
    const notePath = join(root, noteRel);
    if (!existsSync(notePath)) { problems.push(`${rel}: note not found: ${noteRel}`); continue; }
    const note = readFileSync(notePath, 'utf8');
    for (const u of list) if (!quoted(u.rule, note)) problems.push(`${rel}: usage "${u.id}": rule not found in ${noteRel}`);
  }
  return problems;
}

if (process.argv[1] && realpathSync(process.argv[1]) === SELF) {
  const { values } = parseArgs({ options: { root: { type: 'string' } } });
  const root = values.root ?? ROOT;
  const problems = check(root);
  if (problems.length) { console.log(problems.join('\n')); process.exitCode = 1; }
  else console.log(`${usageFiles(root).length} usage files, every rule found.`);
}
