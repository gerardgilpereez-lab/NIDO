'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { parseEuros } from '@/lib/balances';
import { errorCode } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { contractSchema, contractUpdateSchema, idSchema, payContractSchema } from '@/lib/validation';

async function back(household: string, query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  return redirect({ href: { pathname: `/hogar/${household}/documentos`, query }, locale });
}

export async function createContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = contractSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const v = parsed.data;
  const cents = parseEuros(v.amount);
  if (cents === null) return back(v.household, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('create_contract', {
    p_household: v.household, p_name: v.name, p_category: v.category, p_provider: v.provider || null,
    p_amount_cents: cents, p_frequency: v.frequency, p_renews_on: v.renewsOn,
    p_notice_days: v.noticeDays ?? null, p_document: v.document || null,
  });
  if (error) return back(v.household, { error: errorCode(error.message) });
  return back(v.household, { info: 'contract_created' });
}

export async function updateContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = contractUpdateSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const v = parsed.data;
  const cents = parseEuros(v.amount);
  if (cents === null) return back(v.household, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('update_contract', {
    p_contract: v.id, p_name: v.name, p_category: v.category, p_provider: v.provider || null,
    p_amount_cents: cents, p_frequency: v.frequency, p_renews_on: v.renewsOn,
    p_notice_days: v.noticeDays ?? null, p_document: v.document || null,
  });
  if (error) return back(v.household, { error: errorCode(error.message) });
  return back(v.household, { info: 'contract_updated' });
}

export async function cancelContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = idSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_contract', { p_contract: parsed.data.id });
  if (error) return back(parsed.data.household, { error: errorCode(error.message) });
  return back(parsed.data.household, { info: 'contract_cancelled' });
}

export async function payContract(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const parsed = payContractSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return back(household, { error: 'invalid' });
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('pay_contract', { p_contract: v.id, p_record_expense: v.recordExpense === 'yes' });
  if (error) return back(v.household, { error: errorCode(error.message) });
  return back(v.household, { info: 'contract_paid' });
}
