import { describe, expect, it } from 'vitest';
import { buildIcs, foldLine, icsEscape, type FeedEvent } from '@/lib/ics';

const base: FeedEvent = {
  id: 'e1', title: 'Cena, con; amigos', description: null, location: null,
  start_at: '2026-11-20T19:00:00Z', end_at: '2026-11-20T20:00:00Z', all_day: false, recurrence: null,
  tz: 'Europe/Madrid', household_name: 'Casa', cancelled: [],
};
const now = new Date('2026-11-14T10:00:00Z');

describe('ics', () => {
  it('escapa comas, punto y coma y saltos de línea', () => {
    expect(icsEscape('a,b;c\nd')).toBe('a\\,b\\;c\\nd');
  });
  it('pliega líneas largas a 75 octetos', () => {
    const f = foldLine('X:' + 'a'.repeat(200));
    for (const l of f.split('\r\n')) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
  });
  it('genera un evento puntual en UTC', () => {
    const ics = buildIcs([base], now, 'Casa');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20261120T190000Z');
    expect(ics).toContain('SUMMARY:Cena\\, con\\; amigos');
  });
  it('expande repeticiones y omite las canceladas', () => {
    const ev = { ...base, recurrence: { freq: 'weekly', interval: 1, count: 3 } as const, cancelled: [1] };
    const ics = buildIcs([ev], now);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('UID:e1-0@nido');
    expect(ics).not.toContain('UID:e1-1@nido');
  });
  it('los eventos de todo el día usan fechas con fin exclusivo', () => {
    const ev = { ...base, all_day: true, start_at: '2026-11-19T23:00:00Z', end_at: '2026-11-20T22:59:59Z' };
    const ics = buildIcs([ev], now);
    expect(ics).toContain('DTSTART;VALUE=DATE:20261120');
    expect(ics).toContain('DTEND;VALUE=DATE:20261121');
  });
});
