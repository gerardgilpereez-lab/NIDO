import { getTranslations, setRequestLocale } from 'next-intl/server';
import PrintButton from '@/components/PrintButton';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { dayKeyOf } from '@/lib/dates';
import { forecastMonth, monthOf } from '@/lib/insights';
import { can } from '@/lib/permissions';

export const dynamic = 'force-dynamic';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Informe mensual para imprimir o guardar como PDF desde el navegador. Solo contiene lo que la
 * persona ya puede ver (la lectura va con su sesión, así que los permisos y la privacidad aplican igual).
 */
export default async function ReportPage({ params, searchParams }: {
  params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ month?: string; view?: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ctx = await loadHouseholdContext(locale, id);
  const { supabase, myRole, overrides, tz } = ctx;
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const today = dayKeyOf(new Date(), tz);
  const month = sp.month && MONTH.test(sp.month) ? sp.month : monthOf(today);
  const view = sp.view === 'personal' || sp.view === 'shared' ? sp.view : 'global';
  if (!can(myRole, 'expenses', 'view', overrides)) return <section className="card"><p>{t('insights.report.noAccess')}</p></section>;

  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  let eq = supabase.from('expenses').select('description, amount_cents, category, spent_on, scope, kind')
    .eq('household_id', id).eq('status', 'active').gte('spent_on', from).lt('spent_on', next).order('spent_on').limit(1000);
  if (view !== 'global') eq = eq.eq('scope', view);
  const canIncome = can(myRole, 'income', 'view', overrides);
  let iq = supabase.from('incomes').select('name, amount_cents, scope, expected_on, status')
    .eq('household_id', id).neq('status', 'cancelado').gte('expected_on', from).lt('expected_on', next).order('expected_on').limit(1000);
  if (view !== 'global') iq = iq.eq('scope', view);
  const [{ data: er }, { data: ir }] = await Promise.all([eq, canIncome ? iq : Promise.resolve({ data: [] })]);
  const expenses = (er ?? []).map((e) => ({ ...e, amount_cents: Number(e.amount_cents) }));
  const incomes = ((ir ?? []) as Array<{ name: string; amount_cents: number; scope: string; expected_on: string; status: string }>).map((i) => ({ ...i, amount_cents: Number(i.amount_cents) }));

  const spent = expenses.reduce((a, e) => a + e.amount_cents, 0);
  const received = incomes.filter((i) => i.status === 'recibido').reduce((a, i) => a + i.amount_cents, 0);
  const planned = incomes.filter((i) => i.status === 'previsto').reduce((a, i) => a + i.amount_cents, 0);
  const cats = [...new Set(expenses.map((e) => e.category))]
    .map((c) => ({ c, total: expenses.filter((e) => e.category === c).reduce((a, e) => a + e.amount_cents, 0) })).sort((a, b) => b.total - a.total);
  const isCurrent = month === monthOf(today);
  const f = isCurrent ? forecastMonth({ today, expenses: expenses.map((e) => ({ ...e })), incomes: incomes.map((i) => ({ ...i })), contracts: [] }) : null;
  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

  return (
    <section className="card report">
      <style>{'@media print { header, nav, footer, .no-print { display: none !important; } .card { box-shadow: none !important; border: 0 !important; } }'}</style>
      <p className="no-print">
        <Link href={{ pathname: `/hogar/${id}/gastos`, query: view === 'global' ? {} : { view } }}>← {t('insights.report.back')}</Link>{' '}
        <PrintButton label={t('insights.report.print')} />
      </p>
      <h1>{t('insights.report.title', { month: monthName })}</h1>
      <p><small>{t(`insights.report.view.${view}`)} · {t('insights.report.generated', { date: today })}</small></p>
      <h2>{t('insights.report.summary')}</h2>
      <ul className="list">
        {canIncome && <li>{t('insights.report.incomeReceived')}: <strong>{eur(received)}</strong></li>}
        {canIncome && <li>{t('insights.report.incomePlanned')}: <strong>{eur(planned)}</strong> <small>({t('insights.forecast')})</small></li>}
        <li>{t('insights.report.spent')}: <strong>{eur(spent)}</strong> <small>({t('insights.real')})</small></li>
        {canIncome && <li>{t('insights.report.balanceReal')}: <strong>{eur(received - spent)}</strong></li>}
      </ul>
      {f && (
        <>
          <h2>{t('insights.report.forecast')}</h2>
          <p>{t('insights.endLabel')}: <strong>{eur(f.projectedBalance)}</strong> <small>({t(`insights.confidence.${f.confidence}`)})</small></p>
          <ul className="list">{f.assumptions.filter((a) => a.code !== 'contractsPending').map((a) => <li key={a.code}><small>{t(`insights.assume.${a.code}`, { amount: eur(a.amount ?? 0), days: a.days ?? 0 })}</small></li>)}</ul>
          <p><small>{t('insights.report.forecastNote')}</small></p>
        </>
      )}
      <h2>{t('insights.report.byCategory')}</h2>
      {cats.length === 0 ? <p>{t('insights.report.none')}</p> : (
        <ul className="list">{cats.map((x) => <li key={x.c}>{t(`exp.cat.${x.c}`)}: <strong>{eur(x.total)}</strong> <small>({spent > 0 ? Math.round((x.total / spent) * 100) : 0} %)</small></li>)}</ul>
      )}
      <h2>{t('insights.report.expenses')}</h2>
      <table className="table">
        <thead><tr><th>{t('insights.csv.date')}</th><th>{t('insights.csv.concept')}</th><th>{t('insights.csv.category')}</th><th>{t('insights.csv.amount')}</th></tr></thead>
        <tbody>{expenses.map((e, i) => <tr key={i}><td>{e.spent_on}</td><td>{e.description}</td><td>{t(`exp.cat.${e.category}`)}</td><td>{eur(e.amount_cents)}</td></tr>)}</tbody>
      </table>
      {canIncome && incomes.length > 0 && (
        <>
          <h2>{t('insights.report.incomes')}</h2>
          <table className="table">
            <thead><tr><th>{t('insights.csv.date')}</th><th>{t('insights.csv.concept')}</th><th>{t('insights.report.status')}</th><th>{t('insights.csv.amount')}</th></tr></thead>
            <tbody>{incomes.map((i, k) => <tr key={k}><td>{i.expected_on}</td><td>{i.name}</td><td>{t(`inc.status.${i.status}`)}</td><td>{eur(i.amount_cents)}</td></tr>)}</tbody>
          </table>
        </>
      )}
    </section>
  );
}
