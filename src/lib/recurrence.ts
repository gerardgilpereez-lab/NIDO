import { dayKey, utcToWall, wallToUtcMs, type Wall } from './dates';

export type Recurrence = {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval?: number;
  until?: string; // YYYY-MM-DD
  count?: number;
};
export type EventLike = { start_at: string; end_at: string; recurrence: Recurrence | null };
export type Occurrence = { start: Date; end: Date; index: number };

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

const DAY_MS = 86400000;

/**
 * Índice aproximado de la primera ocurrencia que puede solaparse con la ventana. Se calcula por
 * aritmética (días o meses) y se afina después con dos pasos de margen: el cambio de hora puede
 * desplazar una hora la hora UTC y, en mensual/anual, el recorte del día (31 → 28/30) puede
 * desviar el cálculo un paso.
 */
function approxIndex(base: Wall, r: Recurrence, thresholdMs: number, tz: string): number {
  const interval = r.interval ?? 1;
  if (r.freq === 'daily' || r.freq === 'weekly') {
    const stepMs = (r.freq === 'weekly' ? 7 : 1) * interval * DAY_MS;
    return Math.floor((thresholdMs - wallToUtcMs(base, tz)) / stepMs);
  }
  const target = utcToWall(thresholdMs, tz);
  const months = (target.y - base.y) * 12 + (target.m - base.m);
  return Math.floor(months / (r.freq === 'monthly' ? interval : 12 * interval));
}

/** Primer índice cuya ocurrencia ya alcanza el umbral (las anteriores no pueden solaparse). */
function firstRelevantIndex(base: Wall, r: Recurrence, thresholdMs: number, tz: string): number {
  let i = Math.max(0, approxIndex(base, r, thresholdMs, tz) - 2);
  while (i > 0 && wallToUtcMs(nthWall(base, r, i - 1), tz) >= thresholdMs) i--;
  while (i < 20000 && wallToUtcMs(nthWall(base, r, i), tz) < thresholdMs) i++;
  return i;
}

/** Ocurrencias de un evento (con o sin recurrencia) que se solapan con [from, to). */
export function expandOccurrences(ev: EventLike, from: Date, to: Date, tz: string): Occurrence[] {
  const start = new Date(ev.start_at);
  const duration = new Date(ev.end_at).getTime() - start.getTime();
  const overlaps = (s: number) => s < to.getTime() && s + duration >= from.getTime() && !(duration === 0 && s < from.getTime());

  if (!ev.recurrence) {
    return overlaps(start.getTime()) ? [{ start, end: new Date(ev.end_at), index: 0 }] : [];
  }
  const r = ev.recurrence;
  const base = utcToWall(start, tz);
  const out: Occurrence[] = [];
  // Una ocurrencia de duración d solapa si empieza en [from - d, to); con d = 0, en [from, to).
  // Saltar hasta el primer índice de ese umbral evita recorrer años de historial.
  const threshold = duration > 0 ? from.getTime() - duration : from.getTime();
  const first = firstRelevantIndex(base, r, threshold, tz);
  for (let i = first; i < 20000; i++) {
    if (r.count !== undefined && i >= r.count) break;
    const w = nthWall(base, r, i);
    if (r.until && dayKey(w) > r.until) break;
    const s = wallToUtcMs(w, tz);
    if (s >= to.getTime()) break;
    if (overlaps(s)) out.push({ start: new Date(s), end: new Date(s + duration), index: i });
  }
  return out;
}
