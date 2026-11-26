import { describe, expect, it } from 'vitest';
import { minutes, parseDays, PLANS, planKey, weekFor } from '../src/lib/training';

describe('entrenamiento', () => {
  it('un plan desconocido vuelve al de 3 días', () => {
    expect(planKey('nada')).toBe('full3');
    expect(planKey('ppl6')).toBe('ppl6');
  });
  it('acepta los días elegidos si encajan con el plan', () => {
    expect(parseDays('5,1,3', 'full3')).toEqual([1, 3, 5]);
  });
  it('vuelve a los días por defecto si sobran, faltan, se repiten o no son válidos', () => {
    for (const bad of [undefined, '', '1,3', '1,3,5,6', '1,1,3', '1,3,9', 'a,b,c']) {
      expect(parseDays(bad, 'full3'), String(bad)).toEqual([0, 2, 4]);
    }
  });
  it('coloca las sesiones en orden en los días elegidos y el resto es descanso', () => {
    const week = weekFor('full3', [1, 3, 5]);
    expect(week.map((s) => s?.name[0] ?? null)).toEqual([null, 'Cuerpo completo A', null, 'Cuerpo completo B', null, 'Cuerpo completo C', null]);
  });
  it('cada plan tiene tantos días por defecto como sesiones', () => {
    for (const p of Object.values(PLANS)) expect(p.days.length).toBe(p.sessions.length);
  });
  it('la duración es razonable y múltiplo de 5', () => {
    for (const p of Object.values(PLANS)) for (const s of p.sessions) {
      expect(minutes(s) % 5).toBe(0);
      expect(minutes(s)).toBeGreaterThanOrEqual(30);
      expect(minutes(s)).toBeLessThanOrEqual(75);
    }
  });
});
