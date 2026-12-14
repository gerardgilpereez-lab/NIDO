import { describe, expect, it } from 'vitest';
import { findConflicts } from '../src/lib/conflicts';
import { addDays, dayKeyOf, localInputToUtcISO, utcToLocalInput, startOfDayInTimezone } from '../src/lib/dates';
import { expandOccurrences } from '../src/lib/recurrence';

const TZ = 'Europe/Madrid';
const D = (s: string) => new Date(s);

describe('zonas horarias', () => {
  it('convierte hora local de Madrid a UTC en invierno y en verano', () => {
    expect(localInputToUtcISO('2026-11-10T09:30', TZ)).toBe('2026-11-10T08:30:00.000Z');
    expect(localInputToUtcISO('2026-07-10T09:30', TZ)).toBe('2026-07-10T07:30:00.000Z');
  });
  it('ida y vuelta sin perder la hora', () => {
    for (const v of ['2026-03-28T23:30', '2026-10-25T01:30', '2027-01-01T00:00']) {
      expect(utcToLocalInput(localInputToUtcISO(v, TZ), TZ)).toBe(v);
    }
  });
  it('clave de día respeta la zona (23:30 UTC ya es el día siguiente en Madrid)', () => {
    expect(dayKeyOf('2026-11-10T23:30:00Z', TZ)).toBe('2026-11-11');
    expect(startOfDayInTimezone('2026-11-11', TZ)).toBe('2026-11-10T23:00:00.000Z');
  });
  it('suma días entre meses y años', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('recurrencia', () => {
  const base = (rec: object | null) => ({
    start_at: localInputToUtcISO('2026-03-20T18:00', TZ), end_at: localInputToUtcISO('2026-03-20T19:00', TZ), recurrence: rec as never,
  });
  const win = (a: string, b: string) => [D(localInputToUtcISO(`${a}T00:00`, TZ)), D(localInputToUtcISO(`${b}T00:00`, TZ))] as const;

  it('evento simple: solo aparece si cae en la ventana', () => {
    expect(expandOccurrences(base(null), ...win('2026-03-20', '2026-03-21'), TZ)).toHaveLength(1);
    expect(expandOccurrences(base(null), ...win('2026-03-21', '2026-03-22'), TZ)).toHaveLength(0);
  });
  it('diario con intervalo', () => {
    expect(expandOccurrences(base({ freq: 'daily', interval: 2 }), ...win('2026-03-20', '2026-03-30'), TZ)).toHaveLength(5);
  });
  it('semanal mantiene la hora local al cambiar el horario de verano (29/03/2026)', () => {
    const occ = expandOccurrences(base({ freq: 'weekly' }), ...win('2026-03-20', '2026-04-10'), TZ);
    expect(occ.map((o) => utcToLocalInput(o.start, TZ))).toEqual(['2026-03-20T18:00', '2026-03-27T18:00', '2026-04-03T18:00']);
    expect(occ[1].start.toISOString()).toBe('2026-03-27T17:00:00.000Z');
    const after = expandOccurrences(base({ freq: 'weekly' }), ...win('2026-04-03', '2026-04-04'), TZ);
    expect(after[0].start.toISOString()).toBe('2026-04-03T16:00:00.000Z');
  });
  it('mensual el día 31 se ajusta al último día del mes sin desviarse', () => {
    const ev = { start_at: localInputToUtcISO('2026-01-31T10:00', TZ), end_at: localInputToUtcISO('2026-01-31T11:00', TZ), recurrence: { freq: 'monthly' } as never };
    const occ = expandOccurrences(ev, ...win('2026-01-01', '2026-05-01'), TZ);
    expect(occ.map((o) => utcToLocalInput(o.start, TZ).slice(0, 10))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
  it('anual el 29 de febrero', () => {
    const ev = { start_at: localInputToUtcISO('2028-02-29T10:00', TZ), end_at: localInputToUtcISO('2028-02-29T11:00', TZ), recurrence: { freq: 'yearly' } as never };
    const occ = expandOccurrences(ev, ...win('2028-01-01', '2030-01-01'), TZ);
    expect(occ.map((o) => utcToLocalInput(o.start, TZ).slice(0, 10))).toEqual(['2028-02-29', '2029-02-28']);
  });
  it('respeta count y until', () => {
    expect(expandOccurrences(base({ freq: 'daily', count: 3 }), ...win('2026-03-01', '2027-01-01'), TZ)).toHaveLength(3);
    expect(expandOccurrences(base({ freq: 'daily', until: '2026-03-22' }), ...win('2026-03-01', '2027-01-01'), TZ)).toHaveLength(3);
  });
  it('una ocurrencia que empezó antes de la ventana pero sigue en curso se incluye', () => {
    const ev = { start_at: localInputToUtcISO('2026-03-20T22:00', TZ), end_at: localInputToUtcISO('2026-03-21T02:00', TZ), recurrence: null };
    expect(expandOccurrences(ev, ...win('2026-03-21', '2026-03-22'), TZ)).toHaveLength(1);
  });
  it('no se queda en bucle con rangos enormes', () => {
    // Determinista: el tope de iteraciones acota el resultado; no se mide tiempo de pared (era frágil en CI).
    const out = expandOccurrences(base({ freq: 'daily' }), D('2026-01-01'), D('2080-01-01'), TZ);
    expect(out.length).toBeLessThanOrEqual(20000);
  });
});

describe('conflictos', () => {
  const it_ = (key: string, s: string, e: string, people: string[]) => ({ key, start: D(s), end: D(e), people });
  it('se detectan solo cuando se solapan Y comparten persona', () => {
    const c = findConflicts([
      it_('a', '2026-03-20T10:00Z', '2026-03-20T11:00Z', ['user:1', 'managed:9']),
      it_('b', '2026-03-20T10:30Z', '2026-03-20T11:30Z', ['managed:9']),
      it_('c', '2026-03-20T10:30Z', '2026-03-20T11:30Z', ['user:2']),
      it_('d', '2026-03-20T11:00Z', '2026-03-20T12:00Z', ['user:1']),
    ]);
    expect(c.get('a')).toEqual(['b']);
    expect(c.get('b')).toEqual(['a']);
    expect(c.has('c')).toBe(false);
    expect(c.has('d')).toBe(false); // empieza justo cuando acaba: no es conflicto
  });
  it('eventos sin participantes no generan conflicto', () => {
    expect(findConflicts([it_('a', '2026-03-20T10:00Z', '2026-03-20T11:00Z', []), it_('b', '2026-03-20T10:00Z', '2026-03-20T11:00Z', [])]).size).toBe(0);
  });
});
