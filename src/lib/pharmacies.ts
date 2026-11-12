import { dayKeyOf, utcToWall } from './dates';

export const PHARMACY_TZ = 'Europe/Madrid';
/** Los turnos de guardia: día 09:00–22:00 y noche 22:00–09:00 (la noche pertenece al día en que empieza). */
export const DAY_SHIFT_START = 9 * 60;
export const NIGHT_SHIFT_START = 22 * 60;
/** Pasados estos días sin comprobar los datos, la pantalla avisa de que pueden estar desfasados. */
export const STALE_AFTER_DAYS = 7;

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type Hours = Partial<Record<Weekday, Array<[string, string]>>>;
export type Shift = 'day' | 'night';

export type Pharmacy = {
  id: string;
  name: string;
  address: string;
  postal_code: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  is_24h: boolean;
  hours: Hours;
  summer_hours: Hours | null;
  notes: string | null;
  source_url: string;
  last_verified_at: string;
};

export type Duty = {
  id: string;
  pharmacy_id: string;
  shift: Shift;
  date_from: string;
  date_to: string;
  note: string | null;
  source_url: string;
  last_verified_at: string;
};

const WEEKDAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Día de la semana (hora de Madrid) de una clave YYYY-MM-DD. */
export function weekdayOf(dayKey: string): Weekday {
  const [y, m, d] = dayKey.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** ¿Qué turno de guardia está en curso y a qué día de guardia pertenece? Antes de las 9:00 sigue la noche de ayer. */
export function currentShift(now: Date, tz = PHARMACY_TZ): { shift: Shift; dutyDay: string } {
  const w = utcToWall(now, tz);
  const min = w.h * 60 + w.mi;
  const today = dayKeyOf(now, tz);
  if (min >= DAY_SHIFT_START && min < NIGHT_SHIFT_START) return { shift: 'day', dutyDay: today };
  if (min >= NIGHT_SHIFT_START) return { shift: 'night', dutyDay: today };
  return { shift: 'night', dutyDay: dayKeyOf(new Date(now.getTime() - 24 * 3600_000), tz) };
}

/** Guardias que cubren un día concreto (YYYY-MM-DD), con ambos turnos. */
export function dutiesOn(duties: Duty[], dayKey: string): Duty[] {
  return duties.filter((d) => d.date_from <= dayKey && dayKey <= d.date_to);
}

/** Horario aplicable un día: en julio y agosto, el de verano si la farmacia lo tiene. */
export function hoursFor(p: Pick<Pharmacy, 'hours' | 'summer_hours'>, dayKey: string): Hours {
  const month = Number(dayKey.slice(5, 7));
  return (month === 7 || month === 8) && p.summer_hours ? p.summer_hours : p.hours;
}

/** ¿Está abierta en ese instante por su horario normal (o 24 h)? Las guardias se tratan aparte. */
export function isOpenNow(p: Pick<Pharmacy, 'hours' | 'summer_hours' | 'is_24h'>, now: Date, tz = PHARMACY_TZ): boolean {
  if (p.is_24h) return true;
  const w = utcToWall(now, tz);
  const day = dayKeyOf(now, tz);
  const min = w.h * 60 + w.mi;
  const ranges = hoursFor(p, day)[weekdayOf(day)] ?? [];
  return ranges.some(([a, b]) => min >= toMin(a) && min < toMin(b));
}

/** Texto corto del horario de un día, p. ej. «9:00–13:30 · 16:30–20:00», o null si cierra. */
export function hoursText(ranges: Array<[string, string]> | undefined): string | null {
  if (!ranges?.length) return null;
  const f = (s: string) => s.replace(/^0/, '');
  return ranges.map(([a, b]) => `${f(a)}–${f(b)}`).join(' · ');
}

/** Distancia en metros entre dos puntos (fórmula de haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Ordena por distancia al punto dado; las que no tienen coordenadas van al final conservando su orden.
 * Todo ocurre en el navegador: la ubicación no sale del dispositivo.
 */
export function sortByDistance<T extends { latitude: number | null; longitude: number | null }>(
  items: T[],
  from: { lat: number; lng: number },
): Array<T & { distance: number | null }> {
  const withDist = items.map((it, i) => ({
    it, i,
    distance: it.latitude == null || it.longitude == null ? null : distanceMeters(from, { lat: it.latitude, lng: it.longitude }),
  }));
  withDist.sort((x, y) => {
    if (x.distance == null && y.distance == null) return x.i - y.i;
    if (x.distance == null) return 1;
    if (y.distance == null) return -1;
    return x.distance - y.distance || x.i - y.i;
  });
  return withDist.map(({ it, distance }) => ({ ...it, distance }));
}

/** Distancia legible: «350 m» o «1,2 km». */
export function formatDistance(m: number, locale = 'es'): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(m / 1000)} km`;
}

/** ¿Los datos llevan demasiado sin comprobarse? */
export function isStale(lastVerifiedAt: string, now: Date): boolean {
  return now.getTime() - new Date(lastVerifiedAt).getTime() > STALE_AFTER_DAYS * 24 * 3600_000;
}
