// The daily reminder (20261208, Henri's design review: a cue for the habit loop). A web push needs a service worker, keys
// and a scheduler; a calendar file needs none of them: one repeating event at the learner's own time, in their own zone,
// with the "after X" cue as its note (Gollwitzer 1999: an if-then plan ties the habit to an existing routine). The phone's
// calendar does the reminding. No model call, nothing stored.
import { dayKey } from './streak.js';

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Escapes a TEXT value (RFC 5545 3.3.11). */
const text = s => s.replace(/[\;,]/g, c => `\\${c}`).replace(/\r?\n/g, '\\n');

/** Folds a content line at 74 characters (RFC 5545 3.1); each continuation starts with a space. */
function fold(line) {
  const out = [];
  for (let i = 0; i < line.length; i += 73) out.push((i ? ' ' : '') + line.slice(i, i + 73));
  return out.join('\r\n');
}

/**
 * The .ics text: a 10-minute event every day from today at `time` ('HH:MM') in zone `tz`, with an alarm at its start.
 * `cue` (optional, the goal's) becomes the title's "after …"; `site` is the URL in its note. Throws RangeError on a bad time.
 */
export function ics({ time, tz, cue, site, now }) {
  const m = TIME.exec(time ?? '');
  if (!m) throw new RangeError('Pick a time as HH:MM');
  const day = dayKey(now, tz).replaceAll('-', '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const start = `${day}T${m[1]}${m[2]}00`;
  const summary = cue ? `Cuaderno: practice ${cue}` : 'Cuaderno: daily practice';
  const at = tz ? `;TZID=${tz}` : '';
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cuaderno//daily reminder//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', 'UID:cuaderno-daily-practice', `DTSTAMP:${stamp}`, `DTSTART${at}:${start}`, 'DURATION:PT10M', 'RRULE:FREQ=DAILY',
    `SUMMARY:${text(summary)}`, `DESCRIPTION:${text(`Open Cuaderno for today's reviews. ${site ?? ''}`.trim())}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(summary)}`, 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
