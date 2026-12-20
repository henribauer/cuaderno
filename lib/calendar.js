/** Ticket 99 (W8, W13): the days practised, all languages together, from the log. An entry counts when it carries a rating or is a zh/read or es/text entry; flags and story opens don't. Local dates, so local midnight ends a day. */
const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** @returns {{date: string, count: number}[]} the last `weeks` × 7 days, ending today. */
export function practiceDays(data, now, weeks = 13) {
  const counts = new Map();
  for (const e of data.log) {
    if (e.rating == null && e.point !== 'zh/read' && e.point !== 'es/text' && !(Number.isInteger(e.right) && e.point?.startsWith('exam/'))) continue;   // a finished exam set counts (20261206)
    const k = day(new Date(e.at));
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const k = day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (weeks * 7 - 1 - i)));
    return { date: k, count: counts.get(k) ?? 0 };
  });
}
