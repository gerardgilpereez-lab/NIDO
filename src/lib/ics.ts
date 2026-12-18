import { addDays, dayKeyOf } from './dates';
import { expandOccurrences, type Recurrence } from './recurrence';

export type FeedEvent = {
  id: string; title: string; description: string | null; location: string | null;
  start_at: string; end_at: string; all_day: boolean; recurrence: Recurrence | null;
  tz: string; household_name: string; cancelled: number[] | null;
};

/** Escapa texto según RFC 5545. */
export const icsEscape = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, (m) => `\\${m}`);

/** Parte una línea en trozos de 75 octetos (los siguientes empiezan por un espacio). */
export function foldLine(line: string): string {
  const out: string[] = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dateOnly = (key: string) => key.replace(/-/g, '');

/** Genera el calendario .ics (ocurrencias expandidas desde hace 60 días hasta dentro de un año). */
export function buildIcs(events: FeedEvent[], now = new Date(), name = 'Nido'): string {
  const from = new Date(now.getTime() - 60 * 86400000);
  const to = new Date(now.getTime() + 365 * 86400000);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nido//Calendario//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ];
  const stamp = utc(now);
  for (const e of events) {
    const skip = new Set(e.cancelled ?? []);
    const occs = expandOccurrences(
      { start_at: e.start_at, end_at: e.end_at, recurrence: e.recurrence }, from, to, e.tz,
    ).filter((o) => !skip.has(o.index));
    for (const o of occs) {
      lines.push('BEGIN:VEVENT', `UID:${e.id}-${o.index}@nido`, `DTSTAMP:${stamp}`);
      if (e.all_day) {
        lines.push(`DTSTART;VALUE=DATE:${dateOnly(dayKeyOf(o.start, e.tz))}`,
          `DTEND;VALUE=DATE:${dateOnly(addDays(dayKeyOf(o.end, e.tz), 1))}`);
      } else {
        lines.push(`DTSTART:${utc(o.start)}`, `DTEND:${utc(o.end)}`);
      }
      lines.push(`SUMMARY:${icsEscape(e.title)}`);
      if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
      if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
      lines.push('END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
