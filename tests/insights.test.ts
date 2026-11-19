import { describe, expect, it } from 'vitest';
import { DEFAULT_ALERTS, advise, categoryChanges, csvCell, daysInMonth, eurosCsv, forecastMonth, monthlyTrend, previousMonth } from '../src/lib/insights';

const ex = (spent_on: string, amount_cents: number, category = 'food', kind = 'one_off') => ({ spent_on, amount_cents, category, kind });

describe('previsión de cierre de mes', () => {
  it('suma lo gastado, los contratos pendientes y el ritmo variable de los días que faltan', () => {
    const f = forecastMonth({
      today: '2026-11-10',
      expenses: [ex('2026-11-02', 20000, 'rent', 'fixed'), ex('2026-11-05', 10000), ex('2026-11-09', 20000)],
      incomes: [{ amount_cents: 200000, expected_on: '2026-11-01', status: 'recibido' }, { amount_cents: 50000, expected_on: '2026-11-25', status: 'previsto' }],
      contracts: [{ amount_cents: 6000, renews_on: '2026-11-20' }, { amount_cents: 9000, renews_on: '2026-12-01' }, { amount_cents: 1000, renews_on: '2026-11-03' }],
    });
    expect(f.spent).toBe(50000);
    expect(f.contractsPending).toBe(6000); // solo el que se renueva más adelante este mes
    expect(f.variableRemaining).toBe(Math.round((30000 / 10) * 20)); // 3000 €/día × 20 días = 600 €
    expect(f.projectedSpend).toBe(50000 + 6000 + 60000);
    expect(f.projectedBalance).toBe(250000 - 116000);
    expect(f.confidence).toBe('medium');
    expect(f.assumptions.map((a) => a.code)).toEqual(['variableRunRate', 'contractsPending', 'incomePlanned']);
  });

  it('con pocos días usa el ritmo del mes anterior y baja la confianza', () => {
    const f = forecastMonth({ today: '2026-11-03', expenses: [ex('2026-10-10', 31000), ex('2026-11-02', 100)], incomes: [], contracts: [] });
    expect(f.confidence).toBe('low');
    expect(f.assumptions[0].code).toBe('variablePrevMonth');
    expect(f.variableRemaining).toBe(Math.round((31000 / 31) * 27));
  });

  it('sin datos no inventa gasto', () => {
    const f = forecastMonth({ today: '2026-11-03', expenses: [], incomes: [], contracts: [] });
    expect(f.projectedSpend).toBe(0);
    expect(f.assumptions[0].code).toBe('noVariableData');
  });
});

describe('comparativas, tendencia y consejos', () => {
  it('calcula meses y variaciones por categoría', () => {
    expect(daysInMonth('2026-02')).toBe(28);
    expect(previousMonth('2026-01')).toBe('2025-12');
    const ch = categoryChanges([ex('2026-10-05', 10000, 'food'), ex('2026-11-05', 16000, 'food'), ex('2026-11-06', 3000, 'leisure')], '2026-11');
    expect(ch[0]).toMatchObject({ category: 'food', delta: 6000, pct: 60 });
    expect(ch.find((c) => c.category === 'leisure')).toMatchObject({ previous: 0, pct: null });
  });

  it('la tendencia devuelve n meses ordenados', () => {
    const t = monthlyTrend([ex('2026-11-01', 100)], [{ amount_cents: 500, expected_on: '2026-11-02', status: 'recibido' }, { amount_cents: 900, expected_on: '2026-11-02', status: 'previsto' }], '2026-11', 3);
    expect(t.map((p) => p.month)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(t[2]).toEqual({ month: '2026-11', spent: 100, income: 500 });
  });

  it('avisa de déficit y de subidas fuertes, con cifras', () => {
    const f = forecastMonth({ today: '2026-11-20', expenses: [ex('2026-11-05', 300000)], incomes: [{ amount_cents: 100000, expected_on: '2026-11-01', status: 'recibido' }], contracts: [] });
    const a = advise(f, categoryChanges([ex('2026-10-05', 10000, 'food'), ex('2026-11-05', 300000, 'food')], '2026-11'));
    expect(a[0].code).toBe('deficit');
    expect(a.some((x) => x.code === 'categoryUp')).toBe(true);
    expect(a.length).toBeLessThanOrEqual(3);
  });
});

describe('alertas configurables', () => {
  const f = forecastMonth({ today: '2026-11-20', expenses: [ex('2026-11-05', 90000)], incomes: [{ amount_cents: 500000, expected_on: '2026-11-01', status: 'recibido' }], contracts: [] });
  it('avisa al acercarse al presupuesto y al superarlo', () => {
    expect(advise(f, [], { ...DEFAULT_ALERTS, budgetCents: 100000, budgetPct: 80 })[0]).toMatchObject({ code: 'budgetNear' });
    expect(advise(f, [], { ...DEFAULT_ALERTS, budgetCents: 50000, budgetPct: 80 })[0]).toMatchObject({ code: 'budgetOver', amount: 40000 });
    expect(advise(f, [], { ...DEFAULT_ALERTS, budgetCents: 1000000, budgetPct: 80 }).some((a) => a.code.startsWith('budget'))).toBe(false);
  });
  it('respeta desactivar el déficit y la categoría', () => {
    const neg = forecastMonth({ today: '2026-11-20', expenses: [ex('2026-11-05', 300000)], incomes: [{ amount_cents: 100000, expected_on: '2026-11-01', status: 'recibido' }], contracts: [] });
    const ch = categoryChanges([ex('2026-10-05', 10000, 'food'), ex('2026-11-05', 300000, 'food')], '2026-11');
    const off = advise(neg, ch, { ...DEFAULT_ALERTS, alertDeficit: false, categoryPct: null });
    expect(off.some((a) => a.code === 'deficit' || a.code === 'categoryUp')).toBe(false);
    expect(advise(neg, ch, { ...DEFAULT_ALERTS, categoryPct: 5000 }).some((a) => a.code === 'categoryUp')).toBe(false);
  });
});

describe('CSV', () => {
  it('escapa comillas y neutraliza fórmulas', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('di "hola"')).toBe('"di ""hola"""');
    expect(csvCell('=SUMA(A1)')).toBe("'=SUMA(A1)");
    expect(csvCell(-5)).toBe('-5');
    expect(eurosCsv(-1234)).toBe('-12,34');
    expect(csvCell('-12,34')).toBe('-12,34'); // un importe negativo no es una fórmula
    expect(csvCell('-1+2')).toBe("'-1+2");
  });
});
