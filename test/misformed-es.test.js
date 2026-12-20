// The form check (20261102): a verb form that doesn't exist, or a participle that agrees after he/has/ha/hemos/habéis/han, is
// wrong before any model call. The verbs are the verbos-wide fixture (13 of Jehle's files); the model is a stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formsEs } from '../lib/forms-es.js';
import { HASH, formCheck, hashOf, judge } from '../lib/own-sentence.js';

const forms = formsEs(fileURLToPath(new URL('./fixtures/verbos-wide', import.meta.url)));
const bad = text => forms.misformed(text);
const PRET = { mood: 'indicativo', tense: 'preterito' };
const USAGE = { name: 'Name', hint: 'Hint?', why: 'Why.', rule: 'The rule.' };
const ITEM = { lesson: 16, prompt: 'Say what happened.', needs: [PRET] };
const noModel = async () => assert.fail('the model must not be called');

test('forms that do not exist are found: the nine the grader let through on 20261102', () => {
  const found = [
    ['Anoche mis primos llegaron a casa y comeron con nosotros.', 'comeron', 'comer'],
    ['Hoy he escribido tres correos, pero todavía no he terminado el informe.', 'escribido', 'escribir'],
    ['Yo en tu lugar habría abrido la ventana, con tanto calor.', 'abrido', 'abrir'],
    ['Ayer sacé la basura y llegué tarde al trabajo.', 'sacé', 'sacar'],
    ['A veces piensamos en salir, pero mi padre prefiere quedarse en casa.', 'piensamos', 'pensar'],
    ['Mi empresa construye puentes y nosotros incluyimos un seguro en cada contrato.', 'incluyimos', 'incluir'],
    ['Me encantaría vivir en Londres, pero sintiría mucha nostalgia de mi familia.', 'sintiría', 'sentir'],
    ['Pidid algo de beber en la próxima parada y no hagáis ruido.', 'pidid', 'pedir'],
  ];
  for (const [sentence, word, verb] of found) assert.deepEqual(bad(sentence), { word, verb }, sentence);
});

test('forms that exist are left alone, spelt right, in any case, with the accent combining or not', () => {
  for (const ok of ['Anoche comieron con nosotros.', 'Hoy he escrito tres correos.', 'Habría abierto la ventana.', 'Ayer saqué la basura.',
    'Pensamos en salir.', 'Incluimos un seguro.', 'Sentiría nostalgia.', 'Pedid algo de beber.', 'Vení a casa y viví tranquilo.',
    'Ellos vieron lo que veo, he visto y vi.', 'ANOCHE COMIERON CON NOSOTROS.']) assert.equal(bad(ok), null, ok);
  assert.deepEqual(bad('SACÉ la basura.'), { word: 'sacé', verb: 'sacar' });
  assert.deepEqual(bad('COMERON.'), { word: 'comeron', verb: 'comer' });
});

test('a short plain ending is no evidence: esto, esta, este are no forms of estar, and not wrong', () => {
  assert.equal(bad('Esto es para este señor y esta señora, que está en casa.'), null);
  assert.equal(bad('Eso no es verdad, pero esto sí.'), null);
});

test('a real word that a verb file would make into a form is on the short list', () => {
  assert.equal(bad('La fruta estaba podrida y el pescado podrido.'), null);
  assert.equal(bad('Sus andares eran elegantes.'), null, 'andares is a noun; andar would make it the subjunctive future');
  assert.deepEqual(bad('Mis padres andaron mucho.'), { word: 'andaron', verb: 'andar' }, 'a word that is not on the list is still found');
});

test('a participle that agrees after he, has, ha, hemos, habéis or han is found, with the word before it', () => {
  assert.deepEqual(bad('Esa película la he vista tres veces y siempre me hace llorar.'), { word: 'vista', aux: 'he' });
  assert.deepEqual(bad('Las hemos vistas todas.'), { word: 'vistas', aux: 'hemos' });
  assert.deepEqual(bad('Ya los han vistos.'), { word: 'vistos', aux: 'han' });
  assert.deepEqual(bad('LA HAS VISTA?'), { word: 'vista', aux: 'has' });
});

test('a participle that stays, a noun that looks like one, and a word after a pause are not found', () => {
  assert.equal(bad('La he visto y no la he olvidado.'), null);
  assert.equal(bad('Tengo vista de águila, y ayer había vista al mar.'), null, 'tengo and había are no he/has/ha');
  assert.equal(bad('No lo he, vista la hora, dicho.'), null, 'a comma between');
  assert.equal(bad('Ha sido bonita y han estado contentas.'), null);
});

test('formsEs keeps its forms as they were and adds the check to the map it returns', () => {
  assert.equal(typeof forms.misformed, 'function');
  assert.deepEqual(forms.get('comieron'), [{ verb: 'comer', mood: 'indicativo', tense: 'preterito', person: '3p' }]);
  assert.equal(forms.has('comeron'), false);
  assert.equal(forms.has('escrito'), false, 'participles are not forms of a tense');
});

test('formCheck: the hint names the word and what is wrong, and gives no answer away', () => {
  assert.equal(formCheck('Anoche comeron conmigo.', forms), '“comeron” is not a form of comer.');
  assert.equal(formCheck('Hoy he escribido tres correos.', forms), '“escribido” is not a form of escribir.');
  assert.equal(formCheck('La he vista.', forms), '“vista” should not agree: a participle after he never changes for gender or number.');
  assert.equal(formCheck('Anoche comieron conmigo.', forms), null);
  assert.equal(formCheck('Anoche comeron conmigo.', new Map()), null, 'a map made by hand has no check, and no verbos means none');
});

test('judge: a form that does not exist is a miss with the hint and no model call; on a retry it is final', async () => {
  const hint = '“comeron” is not a form of comer.';
  assert.deepEqual(await judge(ITEM, 'Anoche comeron conmigo.', USAGE, { forms, ask: noModel, retry: false }), { verdict: 'wrong', done: false, hint });
  assert.deepEqual(await judge(ITEM, 'Anoche comeron conmigo.', USAGE, { forms, ask: noModel, retry: true }), { verdict: 'wrong', done: true, reason: hint });
});

test('judge: the form comes before the missing tense, which it may be the only try at', async () => {
  const out = await judge(ITEM, 'Hoy escribido el informe.', USAGE, { forms, ask: noModel, retry: false });
  assert.equal(out.hint, '“escribido” is not a form of escribir.');
});

test('judge: a sentence the check lets by goes to the model once, as before; so does any sentence when the map has no check', async () => {
  const calls = [];
  const ask = async request => { calls.push(request); return { verdict: 'correct', corrected: 'Anoche comieron conmigo.', why: 'One event.' }; };
  assert.equal((await judge(ITEM, 'Anoche comieron conmigo.', USAGE, { forms, ask, retry: false })).verdict, 'correct');
  assert.equal((await judge({ ...ITEM, needs: [] }, 'Anoche comeron conmigo.', USAGE, { forms: new Map(), ask, retry: false })).verdict, 'correct');
  assert.equal(calls.length, 2);
});

test('the grader\'s hashes are the ones the gates were measured on: the check changes neither prompt, schema, model nor layout', () => {
  assert.equal(HASH, 'bae79082610d68142045d4baa0854a645bd54b03bf1ec85f3416278d6a84ba31');
  assert.equal(hashOf('es/16'), HASH);
  assert.equal(hashOf('es/33'), '75900ebabb3b3efd6b7f6ad4c3f6497ef517c9921e14eb41ea265c254cd61075');
});

test('check-misformed: a correct sentence the check stops is a false alarm, a wrong one it stops is caught', async () => {
  const { check } = await import('../scripts/check-misformed.js');
  const root = mkdtempSync(join(tmpdir(), 'lang-misformed-'));
  mkdirSync(join(root, 'practice', 'es'), { recursive: true });
  writeFileSync(join(root, 'practice', 'es', '12-x.gate.json'), JSON.stringify([
    { expected: 'correct', sentence: 'Anoche comieron conmigo.' },
    { expected: 'wrong', sentence: 'Anoche comeron conmigo.' },
    { expected: 'acceptable', sentence: 'Hoy he escribido tres correos.' },
    { expected: 'wrong', sentence: 'Hablo mucho ayer.' },
  ]));
  const out = check({ root, verbosDir: fileURLToPath(new URL('./fixtures/verbos-wide', import.meta.url)) });
  assert.deepEqual(out.caught, ['practice/es/12-x.gate.json: Anoche comeron conmigo. (“comeron” is not a form of comer.)']);
  assert.deepEqual(out.stopped, ['practice/es/12-x.gate.json: Hoy he escribido tres correos. (“escribido” is not a form of escribir.)']);
});
