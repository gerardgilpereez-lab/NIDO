'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { errorCode } from '@/lib/errors';
import { parseEuros } from '@/lib/balances';
import { createClient } from '@/lib/supabase/server';

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const intOrNull = (v: FormDataEntryValue | null) => { const n = Number(String(v ?? '').trim()); return String(v ?? '').trim() !== '' && Number.isInteger(n) ? n : null; };

/** Guarda el presupuesto mensual y los avisos de la previsión (la base de datos valida permisos y rangos). */
export async function saveAlertSettings(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const locale = await getLocale();
  const go = (query: Record<string, string>) => { revalidatePath('/', 'layout'); return redirect({ href: { pathname: `/hogar/${household}/gastos`, query: { ...query }}, locale }); };
  if (!isUuid(household)) return go({ error: 'invalid' });
  const raw = String(fd.get('budget') ?? '').trim();
  const budget = raw === '' ? null : parseEuros(raw);
  if (raw !== '' && (budget === null || budget <= 0)) return go({ error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_alert_settings', {
    p_household: household, p_budget_cents: budget, p_alert_deficit: fd.get('deficit') === 'on',
    p_category_pct: fd.get('category') === 'on' ? (intOrNull(fd.get('category_pct')) ?? 30) : null,
    p_budget_pct: budget ? (intOrNull(fd.get('budget_pct')) ?? 80) : null,
  });
  if (error) return go({ error: errorCode(error.message) });
  return go({ info: 'alerts_saved' });
}
