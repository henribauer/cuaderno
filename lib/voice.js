// ElevenLabs text to speech, after kern/lib/voice.js and kern/lib/clips.js (speak only). This is the one place that
// holds the key: it is read from its file when a clip is made, put into one header, and goes nowhere else. It is not
// returned, not logged and not part of any error; a VoiceError says only what kind of thing went wrong. No redirect
// is followed, since that would carry the key to another address.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** One fixed voice and model per language (D5): es is Henri's pick in Kern, ja is Haru (Calm & Friendly), zh is Stacy (standard Mandarin, G5 from the F4 clips). */
export const VOICES = { es: 'n4GNpJP6Y2Nd09pDtetA', ja: 'a0MsDWokG5Xsuji8g8er', zh: 'hkfHEbBvdQFNX4uWHqRF' };
/** A second voice for a dialogue's other speaker (ticket 106, G12): male, for the text's second speaker. */
export const SECOND = { es: 'htFfPSZGJwjBv1CL0aMD' };
export const MODELS = { es: 'eleven_v4', ja: 'eleven_v4', zh: 'eleven_v4' };
/** Models that refuse a language_code (F4: eleven_multilingual_v2 reads the language from the text). */
const NO_LANGUAGE = new Set(['eleven_multilingual_v2']);
/** The browser's own voice for each language, when no clip can be made (S3). */
export const SPEECH = { es: 'es-ES', ja: 'ja-JP', zh: 'zh-CN' };
/** The student account's key, for every language (Henri, 20261022): mode 600, outside iCloud and git, as the F4 run left it. */
export const KEY_FILE = join(homedir(), 'claude-local', 'language-site', '.elevenlabs-key');
export const AUDIO_DIR = join(homedir(), 'claude-local', 'language-site', 'audio');
/** A clip's name: the first 32 hex of its sha256, so the same text in the same voice is made once. */
export const CLIP = /^[0-9a-f]{32}$/;
const BASE = 'https://api.elevenlabs.io';
const TIMEOUT = 30_000, TEXT_MOST = 500, CLIP_MOST = 5_000_000, KEY = /^[\x21-\x7e]{10,200}$/;

/** Speaking failed. Its message is one fixed word ('key', 'away', 'refused', 'sound', …) and safe to log. */
export class VoiceError extends Error {}

export const clipName = (lang, text, voice = VOICES[lang]) => createHash('sha256').update([MODELS[lang], voice, lang, text].join('\n')).digest('hex').slice(0, 32);

async function speak(lang, text, voice, { fetch, keyFile, key: given }) {
  let key = given?.trim() ?? '';   // hosted: ELEVENLABS_API_KEY, handed in by api/index.js
  if (!key) try { key = readFileSync(keyFile, 'utf8').trim(); } catch { /* no file: no key */ }
  if (!KEY.test(key)) throw new VoiceError('key');
  let res;
  try {
    res = await fetch(`${BASE}/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'xi-api-key': key },
      body: JSON.stringify({ text, model_id: MODELS[lang], ...(!NO_LANGUAGE.has(MODELS[lang]) && { language_code: lang }) }),
      redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  } catch { throw new VoiceError('away'); }
  if (!res.ok) throw new VoiceError([401, 402, 403].includes(res.status) ? 'refused' : res.status === 429 ? 'busy' : 'sound');
  if (!(res.headers.get('content-type') ?? '').startsWith('audio/')) throw new VoiceError('sound');
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of res.body ?? []) {
      if ((size += chunk.length) > CLIP_MOST) throw new VoiceError('sound');   // stops reading at the cap, which cancels the rest
      chunks.push(chunk);
    }
  } catch { throw new VoiceError('sound'); }
  if (!size) throw new VoiceError('sound');
  return Buffer.concat(chunks);
}

/** Writes a clip beside its place and moves it in, so a clip on disk is always whole. */
export function keepClip(audioDir, name, bytes) {
  mkdirSync(audioDir, { recursive: true });
  const part = join(audioDir, `.${name}.${process.pid}.part`);
  writeFileSync(part, bytes);
  renameSync(part, join(audioDir, `${name}.mp3`));
}

const making = new Map();   // a clip being made, so a second press while the first is out pays nothing

/** The name of the clip for a text, made once: a clip already in `audioDir` asks ElevenLabs nothing. */
/**
 * `remote` (hosted): `{get(name), put(name, bytes)}` on a Storage bucket, since the instance's disk is gone after a while.
 * A clip there is copied into `audioDir` and costs no ElevenLabs call; a new clip goes to both. A bucket that fails is
 * never a reason to fail the clip: it is made, or served from disk, as on the Mac.
 */
export async function clip(lang, text, { fetch = globalThis.fetch, keyFile = KEY_FILE, key, audioDir = AUDIO_DIR, second = false, remote = null } = {}) {
  const voice = second ? SECOND[lang] : VOICES[lang];
  if (!voice || typeof text !== 'string' || !text.trim() || text.length > TEXT_MOST) throw new VoiceError('asked');
  const name = clipName(lang, text, voice), file = join(audioDir, `${name}.mp3`);
  if (existsSync(file)) return name;
  if (!making.has(file)) {
    making.set(file, (async () => {
      let bytes = remote ? await remote.get(`${name}.mp3`).catch(() => null) : null;
      if (!bytes) {
        bytes = await speak(lang, text, voice, { fetch, keyFile, key });
        if (remote) await remote.put(`${name}.mp3`, bytes).catch(() => {});
      }
      keepClip(audioDir, name, bytes);
    })().finally(() => making.delete(file)));
  }
  await making.get(file);
  return name;
}
