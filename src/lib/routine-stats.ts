import { addDays, dayKeyOf } from './dates';

type Rec = { freq?: string; interval?: number } | null;

/** Lunes de la semana (YYYY-MM-DD) del día dado. */
export function weekStart(day: string): string {
  const dow = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}

/** Clave del periodo de una rutina: día, semana (lunes), mes o año. Null si no tiene periodo (continua) o repite cada n>1. */
export function periodKey(day: string, rec: Rec, weekdays: number[]): string | null {
  if (weekdays.length > 0) return weekStart(day);
  if ((rec?.interval ?? 1) !== 1) return null;
  switch (rec?.freq) {
    case 'daily': return day;
    case 'weekly': return weekStart(day);
    case 'monthly': return day.slice(0, 7);
    case 'yearly': return day.slice(0, 4);
    default: return null;
  }
}

function prevPeriod(day: string, rec: Rec, weekdays: number[]): string {
  if (weekdays.length > 0 || rec?.freq === 'weekly') return addDays(weekStart(day), -7);
  if (rec?.freq === 'daily') return addDays(day, -1);
  if (rec?.freq === 'monthly') {
    const [y, m] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
  }
  return `${Number(day.slice(0, 4)) - 1}-06-15`;
}

/** Periodos consecutivos con al menos una vez hecha; el periodo en curso no rompe la racha si aún no se ha hecho. */
export function streak(completedAt: string[], rec: Rec, weekdays: number[], today: string, tz: string): number {
  if (periodKey(today, rec, weekdays) === null) return 0;
  const done = new Set(completedAt.map((c) => periodKey(dayKeyOf(new Date(c), tz), rec, weekdays)));
  let day = today, n = 0;
  if (!done.has(periodKey(day, rec, weekdays))) day = prevPeriod(day, rec, weekdays);
  while (done.has(periodKey(day, rec, weekdays))) { n++; day = prevPeriod(day, rec, weekdays); }
  return n;
}
