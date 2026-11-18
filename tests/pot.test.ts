import { describe, it, expect } from 'vitest';
import { monthsInclusive, potSummary } from '../src/lib/pot';

describe('cuenta común', () => {
  it('cuenta los meses incluidos', () => {
    expect(monthsInclusive('2026-11-01', '2026-11-18')).toBe(1);
    expect(monthsInclusive('2026-09-01', '2026-11-18')).toBe(3);
    expect(monthsInclusive('2025-12-01', '2026-01-05')).toBe(2);
    expect(monthsInclusive('2026-12-01', '2026-11-18')).toBe(0);
  });

  it('700 € cada uno y alquiler de 1400 € desde la cuenta: saldo cero, nadie debe a nadie', () => {
    const s = potSummary(
      [{ member_id: 'g', monthly_cents: 70000, starts_on: '2026-11-01' }, { member_id: 'a', monthly_cents: 70000, starts_on: '2026-11-01' }],
      [], [{ amount_cents: 140000, spent_on: '2026-11-01' }], '2026-11-18',
    );
    expect(s.balance).toBe(0);
    expect(s.monthContributed).toBe(140000);
    expect(s.monthSpent).toBe(140000);
  });

  it('suma extras y resta meses no aportados', () => {
    const s = potSummary(
      [{ member_id: 'g', monthly_cents: 70000, starts_on: '2026-10-01' }],
      [{ member_id: 'g', amount_cents: 5000, kind: 'extra', on_date: '2026-11-03' }, { member_id: 'g', amount_cents: 70000, kind: 'missed', on_date: '2026-10-15' }],
      [], '2026-11-18',
    );
    expect(s.contributed).toBe(70000 * 2 + 5000 - 70000);
    expect(s.byMember[0].month).toBe(75000);
    expect(s.byMember[0].missedThisMonth).toBe(false);
  });

  it('una aportación que empieza el mes que viene aún no cuenta', () => {
    const s = potSummary([{ member_id: 'g', monthly_cents: 70000, starts_on: '2026-12-01' }], [], [], '2026-11-18');
    expect(s.contributed).toBe(0);
    expect(s.monthContributed).toBe(0);
  });
});
