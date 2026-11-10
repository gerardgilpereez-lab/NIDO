export type ExpenseIn = { paid_by: string; amount_cents: number; shares: Array<{ user_id: string; share_cents: number }> };
export type SettlementIn = { from_user: string; to_user: string; amount_cents: number };
export type Transfer = { from: string; to: string; cents: number };

/** Saldo neto por persona en céntimos: positivo = le deben; negativo = debe. */
export function netBalances(expenses: ExpenseIn[], settlements: SettlementIn[]): Map<string, number> {
  const bal = new Map<string, number>();
  const add = (u: string, c: number) => bal.set(u, (bal.get(u) ?? 0) + c);
  for (const e of expenses) {
    add(e.paid_by, e.amount_cents);
    for (const s of e.shares) add(s.user_id, -s.share_cents);
  }
  for (const s of settlements) { add(s.from_user, s.amount_cents); add(s.to_user, -s.amount_cents); }
  return bal;
}

/** Pagos mínimos (voraz) para saldar los saldos. */
export function suggestTransfers(bal: Map<string, number>): Transfer[] {
  const debtors = [...bal].filter(([, v]) => v < 0).map(([u, v]) => ({ u, v: -v })).sort((a, b) => b.v - a.v || a.u.localeCompare(b.u));
  const creditors = [...bal].filter(([, v]) => v > 0).map(([u, v]) => ({ u, v })).sort((a, b) => b.v - a.v || a.u.localeCompare(b.u));
  const out: Transfer[] = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const c = Math.min(debtors[i].v, creditors[j].v);
    if (c > 0) out.push({ from: debtors[i].u, to: creditors[j].u, cents: c });
    debtors[i].v -= c; creditors[j].v -= c;
    if (debtors[i].v === 0) i++;
    if (creditors[j].v === 0) j++;
  }
  return out;
}

/** «12,5» / «12.50» / «1.234,56» → céntimos enteros, o null si no es válido. */
export function parseEuros(input: string): number | null {
  const s = input.trim().replace(/\s|€/g, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(s)) return null;
  const norm = /,/.test(s) ? s.replace(/\./g, '').replace(',', '.') : (/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s);
  const [w, f = ''] = norm.split('.');
  const cents = Number(w) * 100 + Number((f + '00').slice(0, 2));
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 100_000_000 ? cents : null;
}
