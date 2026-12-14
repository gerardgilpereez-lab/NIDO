import { describe, expect, it } from 'vitest';
import { dayKey, utcToWall, wallToUtcMs, type Wall } from '@/lib/dates';
import { expandOccurrences, type EventLike, type Occurrence, type Recurrence } from '@/lib/recurrence';

const DAY = 86400000;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function nthWall(base: Wall, r: Recurrence, i: number): Wall {
  const n = (r.interval ?? 1) * i;
  switch (r.freq) {
    case 'daily':
    case 'weekly': {
      const t = new Date(Date.UTC(base.y, base.m - 1, base.d + (r.freq === 'weekly' ? 7 : 1) * n));
      return { ...base, y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
    }
    case 'monthly': {
      const total = base.m - 1 + n;
      const y = base.y + Math.floor(total / 12);
      const m = (total % 12) + 1;
      return { ...base, y, m, d: Math.min(base.d, daysInMonth(y, m)) };
    }
    default: {
      const y = base.y + n;
      return { ...base, y, d: Math.min(base.d, daysInMonth(y, base.m)) };
    }
  }
}

/** Implementación ingenua de referencia: la versión anterior de expandOccurrences, copiada. */
function naive(ev: EventLike, from: Date, to: Date, tz: string): Occurrence[] {
  const start = new Date(ev.start_at);
  const duration = new Date(ev.end_at).getTime() - start.getTime();
  const overlaps = (s: number) => s < to.getTime() && s + duration >= from.getTime() && !(duration === 0 && s < from.getTime());
  if (!ev.recurrence) {
    return overlaps(start.getTime()) ? [{ start, end: new Date(ev.end_at), index: 0 }] : [];
  }
  const r = ev.recurrence;
  const base = utcToWall(start, tz);
  const out: Occurrence[] = [];
  for (let i = 0; i < 20000; i++) {
    if (r.count !== undefined && i >= r.count) break;
    const w = nthWall(base, r, i);
    if (r.until && dayKey(w) > r.until) break;
    const s = wallToUtcMs(w, tz);
    if (s >= to.getTime()) break;
    if (overlaps(s)) out.push({ start: new Date(s), end: new Date(s + duration), index: i });
  }
  return out;
}

const iso = (occ: Occurrence[]) => occ.map((o) => ({ index: o.index, start: o.start.toISOString(), end: o.end.toISOString() }));

function check(ev: EventLike, from: Date, to: Date, tz: string) {
  expect(iso(expandOccurrences(ev, from, to, tz))).toEqual(iso(naive(ev, from, to, tz)));
}

const TZS = ['Europe/Madrid', 'UTC', 'America/New_York', 'Asia/Tokyo', 'Australia/Lord_Howe'];
const local = (s: string, tz: string) => new Date(wallToUtcMs(wallOf(s), tz));
const wallOf = (s: string): Wall => {
  const [date, time = '00:00'] = s.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return { y, m, d, h, mi, s: 0 };
};

describe('recurrencia optimizada', () => {
  it('coincide con la versión ingenua en casos de calendario y cambios de hora', () => {
    const bases = ['2026-03-20T18:00', '2026-10-24T02:30', '2026-01-31T10:00', '2028-02-29T23:15', '2024-12-31T09:00'];
    const freqs: Recurrence['freq'][] = ['daily', 'weekly', 'monthly', 'yearly'];
    for (const tz of TZS) {
      for (const b of bases) {
        for (const freq of freqs) {
          for (const interval of [1, 2, 5]) {
            const start = local(b, tz);
            const duration = [0, 30 * 60000, 2 * 3600000, 3 * DAY][(interval + freq.length) % 4];
            const ev: EventLike = {
              start_at: start.toISOString(),
              end_at: new Date(start.getTime() + duration).toISOString(),
              recurrence: { freq, interval },
            };
            for (const [a, z] of [
              [local('2026-01-01', tz), local('2026-04-01', tz)],
              [local('2026-03-25', tz), local('2026-04-05', tz)],
              [local('2026-10-20', tz), local('2026-11-01', tz)],
              [local('2025-01-01', tz), local('2026-01-01', tz)],
              [local('2029-01-01', tz), local('2029-03-01', tz)],
              [local('2026-03-21', tz), local('2026-03-21T01:00', tz)],
            ]) check(ev, a, z, tz);
          }
        }
      }
    }
  });

  it('respeta hasta dónde empieza y acaba la ventana aunque la ocurrencia venga de antes', () => {
    const tz = 'Europe/Madrid';
    const ev: EventLike = {
      start_at: local('2026-03-20T22:00', tz).toISOString(),
      end_at: local('2026-03-21T02:00', tz).toISOString(),
      recurrence: { freq: 'weekly' },
    };
    check(ev, local('2026-04-04T23:00', tz), local('2026-04-05T01:00', tz), tz);
  });

  it('coincide con casos aleatorios deterministas (frecuencias, intervalos, count, until y duraciones)', () => {
    let seed = 0x9e3779b9;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    const freq = ['daily', 'weekly', 'monthly', 'yearly'] as const;
    for (let n = 0; n < 300; n++) {
      const tz = pick(TZS);
      const sy = 2024 + Math.floor(rnd() * 7);
      const sm = 1 + Math.floor(rnd() * 12);
      const sd = 1 + Math.floor(rnd() * 28);
      const start = new Date(Date.UTC(sy, sm - 1, sd, Math.floor(rnd() * 24), Math.floor(rnd() * 60)));
      const duration = pick([0, 15 * 60000, 3600000, 12 * 3600000, 2 * DAY, 10 * DAY]);
      const f = pick(freq);
      const rec: Recurrence = {
        freq: f,
        interval: 1 + Math.floor(rnd() * 6),
      };
      if (rnd() < 0.5) rec.count = 1 + Math.floor(rnd() * 400);
      if (rnd() < 0.5) rec.until = dayKey(utcToWall(start.getTime() + Math.floor(rnd() * 1200) * DAY, tz));
      const ev: EventLike = {
        start_at: start.toISOString(),
        end_at: new Date(start.getTime() + duration).toISOString(),
        recurrence: rec,
      };
      const from = start.getTime() + Math.floor((rnd() - 0.55) * 900) * DAY;
      const to = from + Math.floor(rnd() * 80) * DAY + Math.floor(rnd() * DAY);
      check(ev, new Date(from), new Date(to), tz);
    }
  });

  it('conserva el tope de seguridad con rangos enormes', () => {
    const tz = 'Europe/Madrid';
    const ev: EventLike = {
      start_at: local('2020-01-01T09:00', tz).toISOString(),
      end_at: local('2020-01-01T10:00', tz).toISOString(),
      recurrence: { freq: 'daily' },
    };
    expect(expandOccurrences(ev, new Date('2020-01-01'), new Date('2080-01-01'), tz).length).toBe(20000);
    expect(iso(expandOccurrences(ev, new Date('2020-01-01'), new Date('2080-01-01'), tz))).toEqual(
      iso(naive(ev, new Date('2020-01-01'), new Date('2080-01-01'), tz)),
    );
  });
});
