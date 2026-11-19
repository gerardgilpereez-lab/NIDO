import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getBalances, getTransactions, signedCents, type BankBalance, type BankTransaction, type BankingEnv } from './enable-banking';

const BALANCE_PREFERENCE = ['CLBD', 'ITBD', 'XPCD', 'CLAV', 'ITAV'];
/** Primera sincronización: últimos 90 días (lo habitual sin autenticación reforzada). */
const HISTORY_DAYS = 90;

export function pickBalanceCents(balances: BankBalance[]): number | null {
  const chosen = BALANCE_PREFERENCE.map((t) => balances.find((b) => b.balance_type === t)).find(Boolean) ?? balances[0];
  return chosen ? Math.round(Number(chosen.balance_amount.amount) * 100) : null;
}

/** Id estable del movimiento: el del banco si existe; si no, una huella de fecha + importe + texto. */
export function transactionKey(t: BankTransaction): string {
  const own = t.entry_reference ?? t.transaction_id;
  if (own) return own;
  const raw = [t.booking_date ?? t.value_date, t.transaction_amount.amount, t.credit_debit_indicator, (t.remittance_information ?? []).join(' ')].join('|');
  return `h-${createHash('sha256').update(raw).digest('hex').slice(0, 32)}`;
}

export function toRpcTransactions(list: BankTransaction[]) {
  return list
    .filter((t) => (t.status === undefined || t.status === 'BOOK') && (t.booking_date ?? t.value_date))
    .map((t) => ({
      id: transactionKey(t),
      date: (t.booking_date ?? t.value_date) as string,
      cents: signedCents(t),
      desc: (t.remittance_information ?? []).join(' ').trim() || null,
      counterparty: (t.credit_debit_indicator === 'DBIT' ? t.creditor?.name : t.debtor?.name) ?? null,
    }));
}

/** Sincroniza saldo y movimientos de todas las cuentas de una conexión. Devuelve cuántas fallaron. */
export async function syncConnection(supabase: SupabaseClient, env: BankingEnv, connectionId: string): Promise<{ failed: number }> {
  const { data: accounts } = await supabase.from('bank_accounts').select('id, external_id').eq('connection_id', connectionId);
  const since = new Date(Date.now() - HISTORY_DAYS * 86400_000).toISOString().slice(0, 10);
  let failed = 0;
  for (const acc of accounts ?? []) {
    try {
      const [balances, txs] = await Promise.all([getBalances(env, acc.external_id), getTransactions(env, acc.external_id, since)]);
      const { error } = await supabase.rpc('bank_sync_account', {
        p_account: acc.id, p_balance_cents: pickBalanceCents(balances), p_transactions: toRpcTransactions(txs),
      });
      if (error) failed += 1;
    } catch {
      failed += 1;
    }
  }
  return { failed };
}
