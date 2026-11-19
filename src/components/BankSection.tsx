import { getTranslations } from 'next-intl/server';
import type { loadHouseholdContext } from '@/lib/context';
import { getBankingEnv, listBanks } from '@/lib/banking/enable-banking';
import { FEATURES } from '@/lib/features';
import { can } from '@/lib/permissions';
import { connectBank, disconnectBank, syncBank } from '@/app/[locale]/hogar/banking-actions';

type Ctx = Awaited<ReturnType<typeof loadHouseholdContext>>;
type Connection = { id: string; institution_name: string; status: string; valid_until: string | null };
type Account = { id: string; connection_id: string; name: string | null; iban_masked: string | null; currency: string; balance_cents: number | null; last_synced_at: string | null };
type Tx = { id: string; account_id: string; booked_on: string; amount_cents: number; description: string | null; counterparty: string | null };

/**
 * Cuentas bancarias (Open Banking, solo lectura) dentro de Economía. Nido nunca mueve dinero:
 * solo lee saldo y movimientos, y la conexión caduca y se renueva con el banco.
 * La lista de bancos solo se pide a Enable Banking cuando se abre «Conectar un banco».
 */
export default async function BankSection({ locale, id, ctx, connect }: { locale: string; id: string; ctx: Ctx; connect: boolean }) {
  if (!FEATURES.banking) return null;
  const t = await getTranslations();
  const { supabase, myRole, overrides } = ctx;
  if (!can(myRole, 'expenses', 'view', overrides)) return null;
  const canManage = can(myRole, 'expenses', 'create', overrides);

  const { data: cs } = await supabase.from('bank_connections').select('id, institution_name, status, valid_until')
    .eq('household_id', id).eq('status', 'linked').order('created_at');
  const connections = (cs ?? []) as Connection[];
  const { data: as } = await supabase.from('bank_accounts')
    .select('id, connection_id, name, iban_masked, currency, balance_cents, last_synced_at').eq('household_id', id);
  const accounts = ((as ?? []) as Account[]).map((a) => ({ ...a, balance_cents: a.balance_cents == null ? null : Number(a.balance_cents) }));
  const { data: ts } = await supabase.from('bank_transactions')
    .select('id, account_id, booked_on, amount_cents, description, counterparty')
    .eq('household_id', id).order('booked_on', { ascending: false }).limit(15);
  const txs = ((ts ?? []) as Tx[]).map((x) => ({ ...x, amount_cents: Number(x.amount_cents) }));

  let banks: string[] = [];
  let configured = true;
  if (connect && canManage) {
    try { banks = (await listBanks(getBankingEnv(), 'ES')).map((b) => b.name).sort((a, b) => a.localeCompare(b, locale)); }
    catch { configured = false; }
  }

  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const dfmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const hh = <input type="hidden" name="household" value={id} />;

  return (
    <section className="card" id="bancos">
      <h2>🏦 {t('bank.title')}</h2>
      <p><small>{t('bank.intro')}</small></p>
      {connections.length === 0 && <p>{t('bank.none')}</p>}
      {connections.map((c) => (
        <div key={c.id} className="eco-contract">
          <strong>{c.institution_name}</strong>
          {c.valid_until && <> <span className="badge">{t('bank.validUntil', { date: dfmt.format(new Date(c.valid_until)) })}</span></>}
          <ul className="list">
            {accounts.filter((a) => a.connection_id === c.id).map((a) => (
              <li key={a.id}>
                {a.name ?? t('bank.account')} {a.iban_masked && <small>{a.iban_masked}</small>}{' · '}
                <strong>{a.balance_cents == null ? '—' : eur(a.balance_cents)}</strong>
              </li>
            ))}
          </ul>
          {canManage && (
            <div className="row">
              <form action={syncBank}>{hh}<input type="hidden" name="connection" value={c.id} />
                <button className="button small" type="submit">{t('bank.sync')}</button></form>
              <form action={disconnectBank}>{hh}<input type="hidden" name="connection" value={c.id} />
                <button className="button small" type="submit">{t('bank.disconnect')}</button></form>
            </div>
          )}
        </div>
      ))}
      {txs.length > 0 && (
        <>
          <h3>{t('bank.recent')}</h3>
          <ul className="list">
            {txs.map((x) => (
              <li key={x.id}>
                <small>{dfmt.format(new Date(`${x.booked_on}T00:00:00Z`))}</small>{' '}
                {x.counterparty || x.description || t('bank.movement')}{' · '}
                <strong>{eur(x.amount_cents)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {canManage && !connect && <p><a className="button" href="?conectar=1#bancos">+ {t('bank.connect')}</a></p>}
      {canManage && connect && (configured ? (
        <form action={connectBank} className="stack">
          {hh}
          <label>{t('bank.chooseBank')}
            <select name="bank" required defaultValue="">
              <option value="" disabled>—</option>
              {banks.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <p><small>{t('bank.consent')}</small></p>
          <button className="button" type="submit">{t('bank.go')}</button>
        </form>
      ) : <p>{t('bank.unavailable')}</p>)}
    </section>
  );
}
