'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { parseEuros } from '@/lib/balances';
import { errorCode } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const SCOPES = ['personal', 'household'] as const;
/** Importe en euros que admite 0 y vacío (como 0). */
const eurosOrZero = (v: string) => (v === '' || /^0+([.,]0+)?$/.test(v) ? 0 : parseEuros(v));
const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const whole = (fd: FormData, k: string, fallback: number) => { const v = text(fd, k); const n = Number(v); return v !== '' && Number.isInteger(n) ? n : fallback; };

async function back(household: string, scope: string, query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  revalidatePath('/', 'layout');
  return redirect({ href: { pathname: `/hogar/${household}/gastos`, query: { plan: scope === 'household' ? 'hogar' : 'personal', ...query } }, locale });
}

/** Añade o cambia una línea del plan: sueldo/aportación o gasto fijo. */
export async function saveBudgetItem(fd: FormData) {
  const household = text(fd, 'household'); const scope = text(fd, 'scope'); const kind = text(fd, 'kind');
  if (!isUuid(household) || !(SCOPES as readonly string[]).includes(scope) || (kind !== 'income' && kind !== 'fixed')) return back(household, scope, { error: 'invalid' });
  const id = text(fd, 'id'); const owner = text(fd, 'owner');
  const cents = parseEuros(text(fd, 'amount'));
  if (cents === null || cents <= 0 || (id && !isUuid(id)) || (owner && !isUuid(owner))) return back(household, scope, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('save_budget_item', {
    p_household: household, p_id: id || null, p_scope: scope, p_kind: kind, p_name: text(fd, 'name'), p_amount: cents, p_owner: owner || null,
  });
  if (error) return back(household, scope, { error: errorCode(error.message) });
  return back(household, scope, { info: 'budget_saved' });
}

export async function deleteBudgetItem(fd: FormData) {
  const household = text(fd, 'household'); const scope = text(fd, 'scope'); const id = text(fd, 'id');
  if (!isUuid(household) || !isUuid(id)) return back(household, scope, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_budget_item', { p_item: id });
  if (error) return back(household, scope, { error: errorCode(error.message) });
  return back(household, scope, { info: 'budget_deleted' });
}

/** Guarda cómo se reparte: método (clásica, a medida, personalizada), colchón, día a día y porcentajes. */
export async function saveBudgetPlan(fd: FormData) {
  const household = text(fd, 'household'); const scope = text(fd, 'scope'); const method = text(fd, 'method');
  if (!isUuid(household) || !(SCOPES as readonly string[]).includes(scope)) return back(household, scope, { error: 'invalid' });
  const saved = eurosOrZero(text(fd, 'saved'));
  const daily = eurosOrZero(text(fd, 'daily'));
  if (saved === null || daily === null) return back(household, scope, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('save_budget_plan', {
    p_household: household, p_scope: scope, p_method: method,
    p_needs: whole(fd, 'needs', 50), p_wants: whole(fd, 'wants', 30), p_savings: whole(fd, 'savings', 10), p_cushion: whole(fd, 'cushion', 10),
    p_months: whole(fd, 'months', 3), p_saved: saved, p_daily: daily,
  });
  if (error) return back(household, scope, { error: errorCode(error.message) });
  return back(household, scope, { info: 'budget_saved' });
}
