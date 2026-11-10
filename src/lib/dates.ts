function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - utcMs;
}

export type Wall = { y: number; m: number; d: number; h: number; mi: number; s: number };

/** Instante UTC (ms) de una hora «de reloj» en la zona horaria indicada. */
export function wallToUtcMs(w: Wall, tz: string): number {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  const off1 = tzOffsetMs(guess, tz);
  let utc = guess - off1;
  const off2 = tzOffsetMs(utc, tz);
  if (off2 !== off1) utc = guess - off2;
  return utc;
}

/** Hora «de reloj» de un instante en la zona horaria indicada. */
export function utcToWall(d: Date | string | number, tz: string): Wall {
  const ms = new Date(d).getTime();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms));
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour'), mi: g('minute'), s: g('second') };
}

const p2 = (n: number) => String(n).padStart(2, '0');
export const dayKey = (w: Pick<Wall, 'y' | 'm' | 'd'>) => `${w.y}-${p2(w.m)}-${p2(w.d)}`;
/** Clave de día (YYYY-MM-DD) de un instante en la zona indicada. */
export const dayKeyOf = (d: Date | string | number, tz: string) => dayKey(utcToWall(d, tz));

/** «YYYY-MM-DDTHH:mm» (valor de input datetime-local, en hora de la zona) → ISO UTC. */
export function localInputToUtcISO(value: string, tz = 'Europe/Madrid'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) throw new Error('invalid datetime');
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return new Date(wallToUtcMs({ y, m: mo, d, h, mi, s: 0 }, tz)).toISOString();
}

/** ISO UTC → valor para un input datetime-local en la zona indicada. */
export function utcToLocalInput(iso: string | Date, tz = 'Europe/Madrid'): string {
  const w = utcToWall(iso, tz);
  return `${dayKey(w)}T${p2(w.h)}:${p2(w.mi)}`;
}

/** Instante (ISO, UTC) del final del día `YYYY-MM-DD` en la zona horaria indicada. */
export function endOfDayInTimezone(date: string, tz = 'Europe/Madrid'): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(wallToUtcMs({ y, m, d, h: 23, mi: 59, s: 59 }, tz)).toISOString();
}

/** Inicio del día (ISO, UTC). */
export function startOfDayInTimezone(date: string, tz = 'Europe/Madrid'): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(wallToUtcMs({ y, m, d, h: 0, mi: 0, s: 0 }, tz)).toISOString();
}

/** Suma días a una fecha YYYY-MM-DD (calendario, sin zonas). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`;
}
export const isDateKey = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Instante actual (aislado aquí para páginas de servidor; la regla de pureza de React no analiza este módulo). */
export const nowMs = () => Date.now();
