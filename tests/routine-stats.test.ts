import { describe, expect, it } from 'vitest';
import { streak, weekStart } from '@/lib/routine-stats';

const TZ = 'Europe/Madrid';
describe('rachas de rutinas', () => {
  it('lunes de la semana', () => { expect(weekStart('2026-11-12')).toBe('2026-11-09'); expect(weekStart('2026-11-15')).toBe('2026-11-09'); });
  it('diaria: días seguidos; el día en curso sin hacer no rompe la racha', () => {
    const done = ['2026-11-11T10:00:00Z', '2026-11-10T10:00:00Z', '2026-11-09T10:00:00Z'];
    expect(streak(done, { freq: 'daily' }, [], '2026-11-12', TZ)).toBe(3);
    expect(streak([...done, '2026-11-12T08:00:00Z'], { freq: 'daily' }, [], '2026-11-12', TZ)).toBe(4);
  });
  it('un hueco corta la racha', () => {
    expect(streak(['2026-11-12T08:00:00Z', '2026-11-10T08:00:00Z'], { freq: 'daily' }, [], '2026-11-12', TZ)).toBe(1);
  });
  it('semanal y mensual cuentan periodos', () => {
    expect(streak(['2026-11-07T10:00:00Z', '2026-10-31T10:00:00Z'], { freq: 'weekly' }, [], '2026-11-12', TZ)).toBe(2);
    expect(streak(['2026-10-15T10:00:00Z', '2026-09-15T10:00:00Z'], { freq: 'monthly' }, [], '2026-11-12', TZ)).toBe(2);
  });
  it('continuas o con intervalo >1 no tienen racha', () => {
    expect(streak(['2026-11-12T08:00:00Z'], null, [], '2026-11-12', TZ)).toBe(0);
    expect(streak(['2026-11-12T08:00:00Z'], { freq: 'weekly', interval: 2 }, [], '2026-11-12', TZ)).toBe(0);
  });
});
