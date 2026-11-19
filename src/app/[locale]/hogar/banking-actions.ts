'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getBankingEnv, listBanks, startAuth } from '@/lib/banking/enable-banking';
import { syncConnection } from '@/lib/banking/sync';
import { FEATURES } from '@/lib/features';
import { errorCode } from '@/lib/errors';
import { siteOrigin } from '@/lib/site-url';
import { createClient } from '@/lib/supabase/server';

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const COUNTRY = 'ES';
/** El consentimiento de lectura que se pide al banco; el banco puede acortarlo. */
const CONSENT_DAYS = 90;

async function back(household: string, query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  revalidatePath('/', 'layout');
  return redirect({ href: { pathname: `/hogar/${household}/gastos`, query }, locale });
}

/** Empieza la vinculación: crea la conexión pendiente y envía a la persona al banco. */
export async function connectBank(fd: FormData) {
  if (!FEATURES.banking) return back(String(fd.get('household') ?? ''), { error: 'forbidden' });
  const household = String(fd.get('household') ?? '');
  const bank = String(fd.get('bank') ?? '').trim();
  if (!isUuid(household) || !bank) return back(household, { error: 'invalid' });
  const supabase = await createClient();
  const origin = await siteOrigin();
  if (!origin) return back(household, { error: 'generic' });
  let url: string;
  try {
    const env = getBankingEnv();
    const validUntil = new Date(Date.now() + CONSENT_DAYS * 86400_000);
    const { data: connection, error } = await supabase.rpc('bank_start', {
      p_household: household, p_bank: bank, p_country: COUNTRY, p_valid_until: validUntil.toISOString(),
    });
    if (error || !connection) return back(household, { error: errorCode(error?.message) });
    try {
      // Comprueba que el banco existe en la lista y arranca la autorización.
      const banks = await listBanks(env, COUNTRY);
      if (!banks.some((b) => b.name === bank)) throw new Error('unknown bank');
      const auth = await startAuth(env, {
        bankName: bank, country: COUNTRY, redirectUrl: `${origin}/api/banca/callback`, state: String(connection), validUntil,
      });
      url = auth.url;
    } catch {
      await supabase.rpc('bank_disconnect', { p_connection: connection });
      return back(household, { error: 'bank_failed' });
    }
  } catch {
    return back(household, { error: 'bank_failed' });
  }
  return redirect({ href: url, locale: await getLocale() });
}

/** Vuelve a descargar saldo y movimientos de una conexión. */
export async function syncBank(fd: FormData) {
  if (!FEATURES.banking) return back(String(fd.get('household') ?? ''), { error: 'forbidden' });
  const household = String(fd.get('household') ?? '');
  const connection = String(fd.get('connection') ?? '');
  if (!isUuid(household) || !isUuid(connection)) return back(household, { error: 'invalid' });
  const supabase = await createClient();
  try {
    const { failed } = await syncConnection(supabase, getBankingEnv(), connection);
    return back(household, failed ? { error: 'bank_failed' } : { info: 'bank_synced' });
  } catch {
    return back(household, { error: 'bank_failed' });
  }
}

export async function disconnectBank(fd: FormData) {
  if (!FEATURES.banking) return back(String(fd.get('household') ?? ''), { error: 'forbidden' });
  const household = String(fd.get('household') ?? '');
  const connection = String(fd.get('connection') ?? '');
  if (!isUuid(household) || !isUuid(connection)) return back(household, { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('bank_disconnect', { p_connection: connection });
  if (error) return back(household, { error: errorCode(error.message) });
  return back(household, { info: 'bank_disconnected' });
}
