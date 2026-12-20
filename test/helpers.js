import { cpSync, mkdtempSync, mkdirSync, writeFileSync, chmodSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A stand-in for the CLI: a script that records how it was called and prints what the test wants. */
export function fake(script) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-cli-'));
  const bin = join(dir, 'claude');
  writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\ncat > "${dir}/stdin"\n${script}\n`);
  chmodSync(bin, 0o755);
  return { bin, cwd: join(dir, 'cwd'), dir };
}
export const ok = output => `echo '${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: output })}'`;
/** Ticket 67 (L10): createServer's practice paths in an empty temp folder, so a server test never reads the real pool, verbos or gate. */
export function noPractice() {
  const dir = mkdtempSync(join(tmpdir(), 'lang-practice-'));
  return { practiceDir: join(dir, 'practice'), practiceFile: join(dir, 'practice-es.json'), verbosDir: join(dir, 'verbs'), gateFile: join(dir, 'grader-gate.json'), subtlexFile: join(dir, 'no-subtlex'), textsDir: join(dir, 'texts'), universityDir: join(dir, 'university') };
}
/** Ticket 69: lesson 16 has working practice, and no other: a copy of the repo's usage file, a temp (empty but valid) pool, the verbos fixture and a temp gate. Nothing real is read. */
export function withPractice() {
  const dir = mkdtempSync(join(tmpdir(), 'lang-practice-'));
  const practiceFile = join(dir, 'practice-es.json'), usageFile = '16-preterite-vs-imperfect.json', practiceDir = join(dir, 'practice');
  writeFileSync(practiceFile, JSON.stringify({ items: [], seen: {} }));
  mkdirSync(join(practiceDir, 'es'), { recursive: true });
  cpSync(fileURLToPath(new URL(`../practice/es/${usageFile}`, import.meta.url)), join(practiceDir, 'es', usageFile));
  return { practiceDir, practiceFile, verbosDir: fileURLToPath(new URL('./fixtures/verbos', import.meta.url)), gateFile: join(dir, 'grader-gate.json'), subtlexFile: join(dir, 'no-subtlex'), textsDir: join(dir, 'texts'), universityDir: join(dir, 'university') };
}

// The practice seed's stand-ins (tickets 65, 66, 75).
const reply = output => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: output });
/** A stand-in CLI that prints one fixed answer, written with a heredoc so apostrophes survive (T6). */
export const answers = output => fake(`cat <<'EOF'\n${reply(output)}\nEOF`);
/** A stand-in CLI that answers each sentence it is asked from `table` (id → row; ids not in it go unanswered), keeping each request as asked<N>. */
export const sortScript = table => `d=$(dirname "$0"); n=$(ls "$d" | grep -c '^asked'); cp "$d/stdin" "$d/asked$n"
"${process.execPath}" - "$d/stdin" <<'EOF'
const table = ${JSON.stringify(table)};
const asked = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8')).sentences;
const sentences = asked.filter(s => table[s.id]).map(s => ({ id: s.id, ...table[s.id] }));
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { sentences } }));
EOF`;
export const sorter = table => fake(sortScript(table));
export const requests = cli => readdirSync(cli.dir).filter(f => f.startsWith('asked')).sort().map(f => JSON.parse(readFileSync(join(cli.dir, f), 'utf8')));
/** A stand-in CLI that answers each kind it is asked for from `byKind` (a kind missing there gets no usable answer), keeping each request as asked<N> and argv<N>. */
export const writer = byKind => fake(`d=$(dirname "$0"); n=$(ls "$d" | grep -c '^asked'); cp "$d/stdin" "$d/asked$n"; cp "$d/args" "$d/argv$n"
"${process.execPath}" - "$d/args" <<'EOF'
const byKind = ${JSON.stringify(byKind)};
const args = require('fs').readFileSync(process.argv[2], 'utf8');
const kind = Object.keys(byKind).find(k => args.includes('"kind":{"enum":["' + k + '"]}'));
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: byKind[kind] }));
EOF`);
export const asks = cli => readdirSync(cli.dir).filter(f => f.startsWith('asked')).sort().map(f => ({
  stdin: readFileSync(join(cli.dir, f), 'utf8'), args: readFileSync(join(cli.dir, f.replace('asked', 'argv')), 'utf8') }));
