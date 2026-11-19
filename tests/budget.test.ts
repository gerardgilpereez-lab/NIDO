import { describe, expect, it } from 'vitest';
import { computePlan, planFromRow, type PlanInput } from '../src/lib/budget';

const base: PlanInput = { income: 200000, fixed: 90000, method: 'classic', pcts: { needs: 50, wants: 30, savings: 10, cushion: 10 }, cushionMonths: 3, cushionSaved: 0, daily: 0 };
const total = (r: ReturnType<typeof computePlan>) => r.fixed + r.daily + r.wants + r.savings + r.cushion;

describe('regla clásica 50/30/20', () => {
  it('reparte 50/30/20 y el día a día es lo que queda del 50 % tras los fijos', () => {
    const r = computePlan({ ...base, fixed: 70000 });
    expect(r.daily).toBe(30000); // 100000 de necesidades − 70000 fijos
    expect(r.wants).toBe(60000);
    expect(r.savings + r.cushion).toBe(40000);
    expect(r.cushion).toBe(24000); // 60 % del ahorro mientras el colchón está incompleto
    expect(total(r)).toBe(200000);
  });
  it('con el colchón completo todo el ahorro va a ahorro libre', () => {
    const r = computePlan({ ...base, fixed: 70000, cushionSaved: 210000 });
    expect(r.cushion).toBe(0);
    expect(r.savings).toBe(40000);
    expect(r.cushionMonthsToTarget).toBe(0);
  });
  it('avisa si los fijos pasan del 50 % y reparte el resto 3:2', () => {
    const r = computePlan({ ...base, fixed: 110000 }); // fijos 1100 € de 2000 €
    expect(r.warnings).toContain('fixedOverNeeds');
    expect(r.daily).toBe(0);
    expect(r.wants + r.savings + r.cushion).toBe(90000);
    expect(r.wants).toBe(54000);
    expect(total(r)).toBe(200000);
  });
});

describe('a medida', () => {
  it('fijos y día a día primero; el resto según el colchón', () => {
    const r = computePlan({ ...base, method: 'custom', daily: 30000 });
    const free = 200000 - 90000 - 30000;
    expect(r.wants).toBe(Math.round(free * 0.3));
    expect(r.cushion).toBe(Math.round(free * 0.5));
    expect(total(r)).toBe(200000);
    expect(r.cushionTarget).toBe(270000);
    expect(r.cushionMonthsToTarget).toBe(Math.ceil(270000 / r.cushion));
  });
  it('el colchón no recibe más de lo que le falta', () => {
    const r = computePlan({ ...base, method: 'custom', fixed: 50000, cushionSaved: 149000 });
    expect(r.cushion).toBe(1000);
    expect(total(r)).toBe(200000);
  });
  it('sin dinero suficiente da déficit y no reparte', () => {
    const r = computePlan({ ...base, method: 'custom', daily: 120000 });
    expect(r.warnings).toContain('deficit');
    expect(r.wants + r.savings + r.cushion).toBe(0);
  });
});

describe('personalizado', () => {
  it('aplica tus porcentajes y siempre suma el sueldo', () => {
    const r = computePlan({ ...base, fixed: 60000, method: 'manual', pcts: { needs: 40, wants: 25, savings: 20, cushion: 15 } });
    expect(r.wants).toBe(50000);
    expect(r.cushion).toBe(30000);
    expect(r.daily).toBe(20000);
    expect(total(r)).toBe(200000);
  });
  it('sin sueldo solo avisa', () => {
    const r = computePlan({ ...base, income: 0 });
    expect(r.warnings).toContain('noIncome');
    expect(r.wants).toBe(0);
  });
  it('lee la fila guardada con valores por defecto', () => {
    expect(planFromRow(null)).toMatchObject({ method: 'classic', cushionMonths: 3, cushionSaved: 0 });
    expect(planFromRow({ method: 'custom', cushion_saved_cents: '5000' }).cushionSaved).toBe(5000);
  });
});
