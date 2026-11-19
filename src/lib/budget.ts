/**
 * Economía simple: a partir del sueldo y los gastos fijos calcula cuánto destinar a cada cosa.
 * Tres formas de repartir, a elegir:
 *  - classic: regla 50/30/20 (necesidades / ocio / ahorro). Los fijos salen del 50 %; lo que queda
 *    de ese 50 % es para el día a día. Si los fijos lo superan, se avisa y el resto se reparte 3:2.
 *  - custom («a medida»): primero los fijos y el día a día que tú estimas; lo que sobra se reparte según
 *    el colchón: incompleto → 50 % colchón, 20 % ahorro, 30 % ocio; completo → 60 % ahorro, 40 % ocio.
 *  - manual: tus propios porcentajes del sueldo (necesidades, ocio, ahorro y colchón, suman 100).
 * Del ahorro de la regla clásica, mientras el colchón esté incompleto, un 60 % va al colchón.
 * El colchón objetivo son N meses de gastos fijos. Todo en céntimos; los cinco destinos suman el sueldo.
 */
export type Method = 'classic' | 'custom' | 'manual';
export type Pcts = { needs: number; wants: number; savings: number; cushion: number };
export type PlanInput = { income: number; fixed: number; method: Method; pcts: Pcts; cushionMonths: number; cushionSaved: number; daily: number };
export type Warning = 'noIncome' | 'deficit' | 'fixedOverNeeds' | 'fixedHeavy';
export type PlanResult = {
  income: number; fixed: number; daily: number; wants: number; savings: number; cushion: number;
  free: number; cushionTarget: number; cushionMissing: number; cushionMonthsToTarget: number | null;
  warnings: Warning[]; pctOfIncome: { fixed: number; daily: number; wants: number; savings: number; cushion: number };
};

export const CLASSIC: Pcts = { needs: 50, wants: 30, savings: 20, cushion: 0 };
const CUSHION_SHARE_OF_SAVINGS = 0.6;
const FIXED_HEAVY_PCT = 60;
const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export function computePlan(i: PlanInput): PlanResult {
  const { income, fixed } = i;
  const warnings: Warning[] = [];
  const cushionTarget = Math.max(0, Math.round(fixed * i.cushionMonths));
  const cushionMissing = Math.max(0, cushionTarget - i.cushionSaved);
  const empty = { daily: 0, wants: 0, savings: 0, cushion: 0 };
  let b = empty;

  if (income <= 0) warnings.push('noIncome');
  else if (i.method === 'custom') {
    const free = income - fixed - i.daily;
    if (free < 0) warnings.push('deficit');
    else {
      const done = cushionMissing === 0;
      const cushionRaw = done ? 0 : Math.min(Math.round(free * 0.5), cushionMissing);
      const wants = Math.round(free * (done ? 0.4 : 0.3));
      b = { daily: i.daily, wants, cushion: cushionRaw, savings: free - wants - cushionRaw };
    }
  } else {
    const p = i.method === 'classic' ? CLASSIC : i.pcts;
    const needsBudget = Math.round((income * p.needs) / 100);
    if (fixed > income) warnings.push('deficit');
    else {
      let daily = Math.max(0, needsBudget - fixed);
      if (fixed > needsBudget) warnings.push('fixedOverNeeds');
      let wants: number; let cushion: number; let savings: number;
      if (fixed > needsBudget) {
        // Los fijos se comen más de lo previsto para necesidades: lo que queda se reparte en la proporción elegida.
        const rest = income - fixed;
        const w = p.wants; const s = p.savings + p.cushion;
        wants = w + s > 0 ? Math.round((rest * w) / (w + s)) : 0;
        const saveTotal = rest - wants;
        cushion = i.method === 'classic' ? Math.min(Math.round(saveTotal * CUSHION_SHARE_OF_SAVINGS), cushionMissing)
          : (p.savings + p.cushion > 0 ? Math.round((saveTotal * p.cushion) / (p.savings + p.cushion)) : 0);
        savings = saveTotal - cushion; daily = 0;
      } else {
        wants = Math.round((income * p.wants) / 100);
        if (i.method === 'classic') {
          const saveTotal = income - needsBudget - wants;
          cushion = cushionMissing === 0 ? 0 : Math.min(Math.round(saveTotal * CUSHION_SHARE_OF_SAVINGS), cushionMissing);
          savings = saveTotal - cushion;
        } else {
          cushion = Math.round((income * p.cushion) / 100);
          savings = income - fixed - daily - wants - cushion;
        }
      }
      b = { daily, wants, savings, cushion };
    }
  }
  if (income > 0 && pctOf(fixed, income) > FIXED_HEAVY_PCT && !warnings.includes('deficit')) warnings.push('fixedHeavy');
  const free = Math.max(0, income - fixed);
  return {
    income, fixed, ...b, free, cushionTarget, cushionMissing,
    cushionMonthsToTarget: cushionMissing === 0 ? 0 : b.cushion > 0 ? Math.ceil(cushionMissing / b.cushion) : null,
    warnings,
    pctOfIncome: { fixed: pctOf(fixed, income), daily: pctOf(b.daily, income), wants: pctOf(b.wants, income), savings: pctOf(b.savings, income), cushion: pctOf(b.cushion, income) },
  };
}

/** Normaliza lo guardado en la base de datos a la entrada del cálculo. */
export function planFromRow(row: { method?: string; needs_pct?: number; wants_pct?: number; savings_pct?: number; cushion_pct?: number; cushion_months?: number; cushion_saved_cents?: number | string; daily_cents?: number | string } | null | undefined): Omit<PlanInput, 'income' | 'fixed'> {
  const m = row?.method === 'custom' || row?.method === 'manual' ? row.method : 'classic';
  return {
    method: m,
    pcts: { needs: row?.needs_pct ?? 50, wants: row?.wants_pct ?? 30, savings: row?.savings_pct ?? 10, cushion: row?.cushion_pct ?? 10 },
    cushionMonths: row?.cushion_months ?? 3, cushionSaved: Number(row?.cushion_saved_cents ?? 0), daily: Number(row?.daily_cents ?? 0),
  };
}
