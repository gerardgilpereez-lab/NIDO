import { describe, expect, it } from 'vitest';
import { dosesForDay, parseSubject } from '@/lib/health';

describe('dosesForDay', () => {
  const logs = [{ item_id: 'a', dose_date: '2026-11-10', slot: '08:00', status: 'given' as const }];
  it('marca tomadas y pendientes', () => {
    expect(dosesForDay({ id: 'a', times: ['08:00', '20:00'] }, '2026-11-10', logs).map((d) => d.state)).toEqual(['given', 'pending']);
  });
  it('otro día o medicamento no cuenta', () => {
    expect(dosesForDay({ id: 'a', times: ['08:00'] }, '2026-11-11', logs)[0].state).toBe('pending');
    expect(dosesForDay({ id: 'b', times: ['08:00'] }, '2026-11-10', logs)[0].state).toBe('pending');
  });
  it('sin horario no hay franjas', () => expect(dosesForDay({ id: 'a', times: [] }, '2026-11-10', logs)).toEqual([]));
});
describe('parseSubject', () => {
  const id = '11111111-1111-1111-1111-111111111111';
  it('usuario y gestionado', () => {
    expect(parseSubject(`u:${id}`)).toEqual({ user: id, managed: null });
    expect(parseSubject(`m:${id}`)).toEqual({ user: null, managed: id });
  });
  it('rechaza basura', () => { expect(parseSubject('x:1')).toBeNull(); expect(parseSubject(`u:${id}x`)).toBeNull(); });
});
