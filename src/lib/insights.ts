/**
 * Economía · Fase 5: inteligencia económica. Funciones puras (sin base de datos) que convierten
 * movimientos reales en una previsión de cierre de mes, comparativas, tendencias y consejos.
 * Todo es explicable: cada cifra sale de una suposición que se devuelve junto al resultado, y
 * lo previsto nunca se mezcla con lo ya ocurrido (regla de la especificación).
 */

export type InsExpense = { amount_cents: number; category: string; spent_on: string; kind: string };
export type InsIncome = { amount_cents: number; expected_on: string; status: string };
export type InsContract = { amount_cents: number; renews_on: string };

export type Confidence = 'low' | 'medium' | 'high';
export type Assumption = { code: 'variableRunRate' | 'variablePrevMonth' | 'noVariableData' | 'contractsPending' | 'incomePlanned'; amount?: number; days?: number };

export type MonthForecast = {
  month: string;
  daysInMonth: number;
  daysElapsed: number;
  spent: number;
  spentFixed: number;
  spentVariable: number;
  contractsPending: number;
  variableRemaining: number;
  projectedSpend: number;
  incomeReceived: number;
  incomePlanned: number;
  projectedBalance: number;
  confidence: Confidence;
  assumptions: Assumption[];
};

export const monthOf = (date: string) => date.slice(0, 7);

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function previousMonth(month: string, back = 1): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Previsión de cierre del mes de «today» (AAAA-MM-DD):
 *   gastado hasta hoy + contratos que aún se renuevan este mes + gasto variable estimado de los días que faltan.
 * El gasto variable se estima con el ritmo diario del mes; en los primeros 7 días, con poca información,
 * se usa el ritmo del mes anterior si existe. «Fijo» = gastos marcados como fijos; el resto es variable.
 */
export function forecastMonth(p: { today: string; expenses: InsExpense[]; incomes: InsIncome[]; contracts: InsContract[] }): MonthForecast {
  const month = monthOf(p.today);
  const total = daysInMonth(month);
  const elapsed = Number(p.today.slice(8, 10));
  const remaining = Math.max(0, total - elapsed);
  const now = p.expenses.filter((e) => monthOf(e.spent_on) === month);
  const spentFixed = sum(now.filter((e) => e.kind === 'fixed').map((e) => e.amount_cents));
  const spentVariable = sum(now.filter((e) => e.kind !== 'fixed').map((e) => e.amount_cents));
  const spent = spentFixed + spentVariable;

  const monthEnd = `${month}-${String(total).padStart(2, '0')}`;
  const contractsPending = sum(p.contracts.filter((c) => c.renews_on > p.today && c.renews_on <= monthEnd).map((c) => c.amount_cents));

  const prev = previousMonth(month);
  const prevVariable = sum(p.expenses.filter((e) => monthOf(e.spent_on) === prev && e.kind !== 'fixed').map((e) => e.amount_cents));
  const assumptions: Assumption[] = [];
  let daily = 0;
  if (elapsed >= 7 || (prevVariable === 0 && spentVariable > 0)) {
    daily = spentVariable / elapsed;
    assumptions.push({ code: 'variableRunRate', amount: Math.round(daily), days: elapsed });
  } else if (prevVariable > 0) {
    daily = prevVariable / daysInMonth(prev);
    assumptions.push({ code: 'variablePrevMonth', amount: Math.round(daily) });
  } else {
    assumptions.push({ code: 'noVariableData' });
  }
  const variableRemaining = Math.round(daily * remaining);
  if (contractsPending > 0) assumptions.push({ code: 'contractsPending', amount: contractsPending });

  const inMonth = p.incomes.filter((i) => monthOf(i.expected_on) === month);
  const incomeReceived = sum(inMonth.filter((i) => i.status === 'recibido').map((i) => i.amount_cents));
  const incomePlanned = sum(inMonth.filter((i) => i.status === 'previsto').map((i) => i.amount_cents));
  if (incomePlanned > 0) assumptions.push({ code: 'incomePlanned', amount: incomePlanned });

  const projectedSpend = spent + contractsPending + variableRemaining;
  const confidence: Confidence = elapsed < 7 ? 'low' : elapsed < 15 ? 'medium' : 'high';
  return {
    month, daysInMonth: total, daysElapsed: elapsed, spent, spentFixed, spentVariable, contractsPending, variableRemaining,
    projectedSpend, incomeReceived, incomePlanned, projectedBalance: incomeReceived + incomePlanned - projectedSpend, confidence, assumptions,
  };
}

export type CategoryChange = { category: string; current: number; previous: number; delta: number; pct: number | null };

/** Gasto por categoría del mes frente al anterior, ordenado por la variación absoluta. */
export function categoryChanges(expenses: InsExpense[], month: string): CategoryChange[] {
  const prev = previousMonth(month);
  const by = (m: string) => {
    const map = new Map<string, number>();
    for (const e of expenses) if (monthOf(e.spent_on) === m) map.set(e.category, (map.get(e.category) ?? 0) + e.amount_cents);
    return map;
  };
  const cur = by(month); const old = by(prev);
  const cats = new Set([...cur.keys(), ...old.keys()]);
  return [...cats].map((category) => {
    const current = cur.get(category) ?? 0; const previous = old.get(category) ?? 0;
    return { category, current, previous, delta: current - previous, pct: previous > 0 ? Math.round(((current - previous) / previous) * 100) : null };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

export type MonthPoint = { month: string; spent: number; income: number };

/** Gastos e ingresos recibidos de los últimos n meses (el actual incluido), del más antiguo al más reciente. */
export function monthlyTrend(expenses: InsExpense[], incomes: InsIncome[], month: string, n = 6): MonthPoint[] {
  return Array.from({ length: n }, (_, i) => previousMonth(month, n - 1 - i)).map((m) => ({
    month: m,
    spent: sum(expenses.filter((e) => monthOf(e.spent_on) === m).map((e) => e.amount_cents)),
    income: sum(incomes.filter((i) => i.status === 'recibido' && monthOf(i.expected_on) === m).map((i) => i.amount_cents)),
  }));
}

export type AlertSettings = { budgetCents: number | null; alertDeficit: boolean; categoryPct: number | null; budgetPct: number | null };
export const DEFAULT_ALERTS: AlertSettings = { budgetCents: null, alertDeficit: true, categoryPct: 30, budgetPct: 80 };

export type Advice =
  | { code: 'budgetOver'; amount: number }
  | { code: 'budgetNear'; pct: number; budget: number }
  | { code: 'deficit'; amount: number }
  | { code: 'categoryUp'; category: string; pct: number; delta: number }
  | { code: 'lowSavings'; pct: number }
  | { code: 'fixedHeavy'; pct: number };

const CATEGORY_UP_MIN_CENTS = 5000;
const LOW_SAVINGS_PCT = 10;
const FIXED_HEAVY_PCT = 60;

/** Consejos basados solo en datos reales, cada uno con las cifras que lo justifican (máximo 3). */
export function advise(f: MonthForecast, changes: CategoryChange[], a: AlertSettings = DEFAULT_ALERTS): Advice[] {
  const out: Advice[] = [];
  if (a.budgetCents && a.budgetPct !== null) {
    if (f.spent > a.budgetCents) out.push({ code: 'budgetOver', amount: f.spent - a.budgetCents });
    else if (f.projectedSpend >= (a.budgetCents * a.budgetPct) / 100) out.push({ code: 'budgetNear', pct: Math.round((f.projectedSpend / a.budgetCents) * 100), budget: a.budgetCents });
  }
  if (a.alertDeficit && f.projectedBalance < 0 && (f.incomeReceived + f.incomePlanned > 0 || f.spent > 0)) out.push({ code: 'deficit', amount: -f.projectedBalance });
  const up = a.categoryPct === null ? undefined : changes.find((c) => c.pct !== null && c.pct >= (a.categoryPct as number) && c.delta >= CATEGORY_UP_MIN_CENTS);
  if (up) out.push({ code: 'categoryUp', category: up.category, pct: up.pct as number, delta: up.delta });
  const income = f.incomeReceived + f.incomePlanned;
  if (income > 0 && f.projectedBalance >= 0) {
    const saved = Math.round((f.projectedBalance / income) * 100);
    if (saved < LOW_SAVINGS_PCT) out.push({ code: 'lowSavings', pct: saved });
  }
  if (f.spent > 0 && Math.round((f.spentFixed / f.spent) * 100) > FIXED_HEAVY_PCT && f.daysElapsed >= 15) {
    out.push({ code: 'fixedHeavy', pct: Math.round((f.spentFixed / f.spent) * 100) });
  }
  return out.slice(0, 4);
}

/** Celda de CSV segura: comillas dobles escapadas y sin que Excel interprete fórmulas (=, +, -, @). */
export function csvCell(value: string | number | null | undefined): string {
  let s = value == null ? '' : String(value);
  const isNumeric = typeof value === 'number' || /^-?\d+([.,]\d+)?$/.test(s);
  if (!isNumeric && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Importe en euros con coma decimal (formato de Excel en español). */
export const eurosCsv = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
