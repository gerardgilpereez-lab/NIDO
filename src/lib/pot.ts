/**
 * Cuenta común del hogar: cada miembro aporta una cantidad fija al mes (desde un mes de inicio),
 * más aportaciones extra; los meses marcados como «no hecha» restan esa aportación. Los gastos
 * pagados desde la cuenta común la reducen. Todo en céntimos y con fechas YYYY-MM-DD.
 */
export type PotPlan = { member_id: string; monthly_cents: number; starts_on: string };
export type PotMovement = { member_id: string; amount_cents: number; kind: 'extra' | 'missed'; on_date: string };
export type PotExpense = { amount_cents: number; spent_on: string };

/** Meses contados desde el mes de `start` hasta el de `end`, ambos incluidos (0 si start > end). */
export function monthsInclusive(start: string, end: string): number {
  const [ys, ms] = start.slice(0, 7).split('-').map(Number);
  const [ye, me] = end.slice(0, 7).split('-').map(Number);
  return Math.max(0, (ye - ys) * 12 + (me - ms) + 1);
}

export function potSummary(plans: PotPlan[], movements: PotMovement[], expenses: PotExpense[], today: string) {
  const month = today.slice(0, 7);
  const inMonth = (d: string) => d.slice(0, 7) === month;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const members = [...new Set([...plans.map((p) => p.member_id), ...movements.map((m) => m.member_id)])];

  const byMember = members.map((id) => {
    const plan = plans.find((p) => p.member_id === id);
    const mine = movements.filter((m) => m.member_id === id);
    const fixedTotal = plan ? plan.monthly_cents * monthsInclusive(plan.starts_on, today) : 0;
    const fixedThisMonth = plan && plan.starts_on.slice(0, 7) <= month ? plan.monthly_cents : 0;
    const extra = sum(mine.filter((m) => m.kind === 'extra').map((m) => m.amount_cents));
    const missed = sum(mine.filter((m) => m.kind === 'missed').map((m) => m.amount_cents));
    const extraMonth = sum(mine.filter((m) => m.kind === 'extra' && inMonth(m.on_date)).map((m) => m.amount_cents));
    const missedMonth = sum(mine.filter((m) => m.kind === 'missed' && inMonth(m.on_date)).map((m) => m.amount_cents));
    return {
      member_id: id,
      monthly: plan?.monthly_cents ?? 0,
      total: fixedTotal + extra - missed,
      month: Math.max(0, fixedThisMonth - missedMonth) + extraMonth,
      missedThisMonth: missedMonth > 0,
    };
  });

  const contributed = sum(byMember.map((m) => m.total));
  const spent = sum(expenses.map((e) => e.amount_cents));
  return {
    balance: contributed - spent,
    contributed,
    spent,
    monthContributed: sum(byMember.map((m) => m.month)),
    monthSpent: sum(expenses.filter((e) => inMonth(e.spent_on)).map((e) => e.amount_cents)),
    byMember,
  };
}
