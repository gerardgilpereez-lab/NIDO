import Toast from '@/components/Toast';
import EmptyState from '@/components/EmptyState';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import { Link } from '@/i18n/navigation';
import { netBalances, suggestTransfers } from '@/lib/balances';
import { loadHouseholdContext } from '@/lib/context';
import { dayKeyOf } from '@/lib/dates';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import { EXPENSE_CATEGORIES } from '@/lib/validation';
import { createExpense, createSettlement, deleteExpense, updateExpense } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Exp = { id: string; description: string; amount_cents: number; category: string; spent_on: string; paid_by: string; created_by: string | null };
type Share = { expense_id: string; user_id: string; share_cents: number };
type Set = { from_user: string; to_user: string; amount_cents: number };

export default async function ExpensesPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const { supabase, me, members, myRole, overrides, household, tz } = await loadHouseholdContext(locale, id);
  const canView = can(myRole, 'expenses', 'view', overrides);
  const canCreate = can(myRole, 'expenses', 'create', overrides);
  const canEdit = can(myRole, 'expenses', 'edit', overrides);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const adults = members.filter((m) => ['owner', 'administrator', 'adult'].includes(m.role));
  const name = (u: string) => members.find((m) => m.user_id === u)?.display_name ?? '—';

  const { data: er } = canView ? await supabase.from('expenses').select('id, description, amount_cents, category, spent_on, paid_by, created_by')
    .eq('household_id', id).eq('status', 'active').order('spent_on', { ascending: false }).order('created_at', { ascending: false }).limit(500) : { data: [] };
  const expenses = ((er ?? []) as Exp[]).map((e) => ({ ...e, amount_cents: Number(e.amount_cents) }));
  const ids = expenses.map((e) => e.id);
  const { data: sr } = ids.length ? await supabase.from('expense_shares').select('expense_id, user_id, share_cents').in('expense_id', ids) : { data: [] };
  const shares = ((sr ?? []) as Share[]).map((s) => ({ ...s, share_cents: Number(s.share_cents) }));
  const { data: setr } = canView ? await supabase.from('settlements').select('from_user, to_user, amount_cents').eq('household_id', id) : { data: [] };
  const settlements = ((setr ?? []) as Set[]).map((s) => ({ ...s, amount_cents: Number(s.amount_cents) }));

  const bal = netBalances(expenses.map((e) => ({ paid_by: e.paid_by, amount_cents: e.amount_cents, shares: shares.filter((s) => s.expense_id === e.id) })), settlements);
  const transfers = suggestTransfers(bal);
  const today = dayKeyOf(new Date(), tz);
  const monthTotal = expenses.filter((e) => e.spent_on.slice(0, 7) === today.slice(0, 7)).reduce((a, e) => a + e.amount_cents, 0);
  const prevMonth = (() => { const [y, m] = today.slice(0, 7).split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  const prevTotal = expenses.filter((e) => e.spent_on.slice(0, 7) === prevMonth).reduce((a, e) => a + e.amount_cents, 0);
  const monthExpenses = expenses.filter((e) => e.spent_on.slice(0, 7) === today.slice(0, 7));
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ c, total: monthExpenses.filter((e) => e.category === c).reduce((a, e) => a + e.amount_cents, 0) }))
    .filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
  const byPayer = adults.map((m) => ({ id: m.user_id, total: monthExpenses.filter((e) => e.paid_by === m.user_id).reduce((a, e) => a + e.amount_cents, 0) }))
    .filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const h = (rid?: string) => (
    <>
      <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="gastos" />
      {rid && <input type="hidden" name="id" value={rid} />}
    </>
  );
  const dfmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });

  return (
    <>
      <p className="backlink"><Link href="/panel">← {t('hogar.back')}</Link></p>
      <HouseholdTabs id={id} current="gastos" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('exp.title')}</h1>
        <p className="sub">{household.name}</p>
        <p><small>{t('exp.intro')}</small></p>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        <p>{t('exp.month', { amount: eur(monthTotal) })}</p>
        {prevTotal > 0 && <p><small>{t('exp.prevMonth', { amount: eur(prevTotal) })}</small></p>}
      </section>

      {monthTotal > 0 && (
        <section className="card">
          <h2>{t('exp.summary')}</h2>
          <ul className="list">
            {byCat.map((x) => {
              const pct = Math.round((x.total / monthTotal) * 100);
              // Pasos de 5 en 5 (clases CSS fijas): evita el style inline, que requeriría
              // 'unsafe-inline' en la CSP para el estilo (ver globals.css, .meter > span.wN).
              const step = Math.min(100, Math.max(5, Math.round(pct / 5) * 5));
              return (
                <li key={x.c}>
                  <div><strong>{t(`exp.cat.${x.c}`)}</strong> · {eur(x.total)} <small>({pct} %)</small></div>
                  <div className="meter" role="img" aria-label={`${pct} %`}><span className={`w${step}`} /></div>
                </li>
              );
            })}
          </ul>
          <h3>{t('exp.paidBy')}</h3>
          <ul className="list">
            {byPayer.map((x) => <li key={x.id}><strong>{name(x.id)}</strong> · {eur(x.total)}</li>)}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>{t('exp.balances')}</h2>
        <ul className="list">
          {adults.map((m) => {
            const b = bal.get(m.user_id) ?? 0;
            return <li key={m.user_id}><strong>{m.display_name}</strong> <span className={b < 0 ? 'warn' : 'badge'}>{b > 0 ? t('exp.owed', { amount: eur(b) }) : b < 0 ? t('exp.owe', { amount: eur(-b) }) : t('exp.even')}</span></li>;
          })}
        </ul>
        {transfers.length === 0 ? <p>{t('exp.settled')}</p> : (
          <ul className="list">
            {transfers.map((x) => (
              <li key={`${x.from}-${x.to}`}>
                <div>{t('exp.owes', { from: name(x.from), to: name(x.to), amount: eur(x.cents) })}</div>
                {canCreate && (x.from === me || x.to === me) && (
                  <form action={createSettlement} className="inline">{h()}
                    <input type="hidden" name="from" value={x.from} /><input type="hidden" name="to" value={x.to} />
                    <input type="hidden" name="amount" value={(x.cents / 100).toFixed(2).replace('.', ',')} />
                    <button className="button small" type="submit">{t('exp.markPaid')}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>{t('exp.recent')}</h2>
        {expenses.length === 0 ? <EmptyState text={t('exp.none')}>{canCreate && <a href="#nuevo" className="button">+ {t('exp.firstCta')}</a>}</EmptyState> : (
          <ul className="list">
            {expenses.slice(0, 50).map((e) => (
              <li key={e.id}>
                <div><strong>{e.description}</strong> <span className="badge">{t(`exp.cat.${e.category}`)}</span> · {eur(e.amount_cents)}</div>
                <small>{dfmt.format(new Date(`${e.spent_on}T12:00:00Z`))} · {t('exp.paidBy', { name: name(e.paid_by) })} · {t('exp.splitIn', { n: shares.filter((s) => s.expense_id === e.id).length })}</small>
                {(e.created_by === me || canEdit) && (
                  <>
                    <details>
                      <summary>{t('exp.edit')}</summary>
                      <form action={updateExpense}>{h(e.id)}
                        <label>{t('exp.fDesc')}<input name="description" defaultValue={e.description} required maxLength={120} /></label>
                        <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" defaultValue={(e.amount_cents / 100).toFixed(2).replace('.', ',')} required maxLength={20} /></label>
                        <label>{t('exp.fCategory')}
                          <select name="category" defaultValue={e.category}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`exp.cat.${c}`)}</option>)}</select>
                        </label>
                        <label>{t('exp.fDate')}<input type="date" name="date" defaultValue={e.spent_on} max={today} required /></label>
                        <label>{t('exp.fPaidBy')}
                          <select name="paidBy" defaultValue={e.paid_by}>{adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                        </label>
                        <fieldset><legend>{t('exp.fSplit')}</legend>
                          {adults.map((m) => (
                            <label key={m.user_id} className="check">
                              <input type="checkbox" name="participants" value={m.user_id}
                                defaultChecked={shares.some((s) => s.expense_id === e.id && s.user_id === m.user_id)} />{m.display_name}
                            </label>
                          ))}
                        </fieldset>
                        <button className="button small" type="submit">{t('exp.save')}</button>
                      </form>
                    </details>
                    <form action={deleteExpense} className="inline">{h(e.id)}<button data-confirm={t('confirm.sure')} className="link" type="submit">{t('exp.delete')}</button></form>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canCreate && (
        <section className="card">
          <HashDetails id="nuevo" className="section"><summary>{t('exp.new')}</summary>
          <form action={createExpense}>{h()}
            <label>{t('exp.fDesc')}<input name="description" required maxLength={120} /></label>
            <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" required maxLength={20} placeholder="12,50" /></label>
            <label>{t('exp.fCategory')}
              <select name="category" defaultValue="food">{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`exp.cat.${c}`)}</option>)}</select>
            </label>
            <QuickDate name="date" direction="past" label={t('exp.fDate')} labels={ql} defaultValue={today} max={today} required />
            <label>{t('exp.fPaidBy')}
              <select name="paidBy" defaultValue={me}>{adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
            </label>
            <fieldset><legend>{t('exp.fSplit')}</legend>
              {adults.map((m) => <label key={m.user_id} className="check"><input type="checkbox" name="participants" value={m.user_id} defaultChecked />{m.display_name}</label>)}
            </fieldset>
            <button className="button" type="submit">{t('exp.create')}</button>
          </form>
        </HashDetails>
        </section>
      )}
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('exp.title') };
}
