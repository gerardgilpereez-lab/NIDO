import { getTranslations } from 'next-intl/server';
import type { loadHouseholdContext } from '@/lib/context';
import { advise, categoryChanges, forecastMonth, monthlyTrend, type InsContract, type InsExpense, type InsIncome } from '@/lib/insights';
import { can } from '@/lib/permissions';

type Ctx = Awaited<ReturnType<typeof loadHouseholdContext>>;

/**
 * Previsión y tendencias (Fase 5): cierre de mes con sus suposiciones a la vista, comparativa con el
 * mes anterior, evolución de seis meses, consejos con las cifras que los justifican y exportación a CSV.
 * Solo usa lo que la persona ya puede ver en la pantalla.
 */
export default async function InsightsSection({ locale, id, ctx, today, view, expenses, incomes }: {
  locale: string; id: string; ctx: Ctx; today: string; view: string; expenses: InsExpense[]; incomes: InsIncome[];
}) {
  const t = await getTranslations();
  const { supabase, myRole, overrides } = ctx;
  if (!can(myRole, 'expenses', 'view', overrides)) return null;

  let contracts: InsContract[] = [];
  if (can(myRole, 'contracts', 'view', overrides) && view !== 'personal') {
    const { data } = await supabase.from('contracts').select('amount_cents, renews_on').eq('household_id', id).eq('status', 'active');
    contracts = ((data ?? []) as InsContract[]).map((c) => ({ ...c, amount_cents: Number(c.amount_cents) }));
  }

  const f = forecastMonth({ today, expenses, incomes, contracts });
  const allChanges = categoryChanges(expenses, f.month);
  const changes = allChanges.filter((c) => c.delta !== 0).slice(0, 4);
  const trend = monthlyTrend(expenses, incomes, f.month, 6);
  const tips = advise(f, allChanges);
  const max = Math.max(1, ...trend.map((p) => Math.max(p.spent, p.income)));
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const mfmt = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const monthLabel = (m: string) => mfmt.format(new Date(`${m}-01T00:00:00Z`));
  const hasData = f.spent > 0 || f.incomeReceived + f.incomePlanned > 0 || trend.some((p) => p.spent > 0);

  const assumption = (a: (typeof f.assumptions)[number]) => t(`insights.assume.${a.code}`, { amount: eur(a.amount ?? 0), days: a.days ?? 0 });
  const tip = (a: (typeof tips)[number]) => {
    switch (a.code) {
      case 'deficit': return t('insights.tip.deficit', { amount: eur(a.amount) });
      case 'categoryUp': return t('insights.tip.categoryUp', { category: t(`exp.cat.${a.category}`), pct: a.pct, amount: eur(a.delta) });
      case 'lowSavings': return t('insights.tip.lowSavings', { pct: Math.max(0, a.pct) });
      case 'fixedHeavy': return t('insights.tip.fixedHeavy', { pct: a.pct });
    }
  };

  return (
    <section className="card" id="prevision">
      <h2>🔮 {t('insights.title')}</h2>
      {!hasData ? <p>{t('insights.empty')}</p> : (
        <>
          <p><small>{t('insights.intro')}</small></p>
          <p className="eco-hero-label">{t('insights.endLabel')} <span className="badge">{t(`insights.confidence.${f.confidence}`)}</span></p>
          <p className="eco-hero-amount">{eur(f.projectedBalance)}</p>
          <ul className="list">
            <li>{t('insights.spentSoFar')}: <strong>{eur(f.spent)}</strong> <small>({t('insights.real')})</small></li>
            <li>{t('insights.contractsLeft')}: <strong>{eur(f.contractsPending)}</strong> <small>({t('insights.forecast')})</small></li>
            <li>{t('insights.variableLeft')}: <strong>{eur(f.variableRemaining)}</strong> <small>({t('insights.forecast')})</small></li>
            <li>{t('insights.incomeIn')}: <strong>{eur(f.incomeReceived + f.incomePlanned)}</strong> <small>({t('insights.incomeSplit', { real: eur(f.incomeReceived), planned: eur(f.incomePlanned) })})</small></li>
          </ul>
          <details>
            <summary>{t('insights.howTitle')}</summary>
            <ul className="list">{f.assumptions.map((a) => <li key={a.code}><small>{assumption(a)}</small></li>)}</ul>
            <p><small>{t('insights.howNote')}</small></p>
          </details>
          {changes.length > 0 && (
            <>
              <h3>{t('insights.vsPrev')}</h3>
              <ul className="list">
                {changes.map((c) => (
                  <li key={c.category}>
                    {t(`exp.cat.${c.category}`)}: <strong>{eur(c.current)}</strong>{' '}
                    <small>{t('insights.was', { amount: eur(c.previous) })}{c.pct !== null ? ` · ${c.pct > 0 ? '+' : ''}${c.pct}%` : ''}</small>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>{t('insights.trend')}</h3>
          <div role="img" aria-label={t('insights.trendAria')} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', height: 96 }}>
            {trend.map((p) => (
              <div key={p.month} style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ display: 'flex', gap: 2, alignItems: 'flex-end', height: 72, justifyContent: 'center' }}>
                  <span style={{ width: 10, height: `${Math.round((p.income / max) * 72)}px`, background: '#3b6fb6', borderRadius: 3 }} />
                  <span style={{ width: 10, height: `${Math.round((p.spent / max) * 72)}px`, background: '#c1714a', borderRadius: 3 }} />
                </div>
                <small>{monthLabel(p.month)}</small>
              </div>
            ))}
          </div>
          <p><small>🟦 {t('insights.legendIncome')} · 🟧 {t('insights.legendSpent')}</small></p>
          <details>
            <summary>{t('insights.trendTable')}</summary>
            <ul className="list">{trend.map((p) => <li key={p.month}><small>{monthLabel(p.month)}: {t('insights.legendIncome')} {eur(p.income)} · {t('insights.legendSpent')} {eur(p.spent)}</small></li>)}</ul>
          </details>
          {tips.length > 0 && (
            <>
              <h3>{t('insights.tipsTitle')}</h3>
              <ul className="list">{tips.map((a) => <li key={a.code}>{tip(a)}</li>)}</ul>
            </>
          )}
        </>
      )}
      <p>
        <a className="button small" href={`/api/economia/export?household=${id}&period=month&locale=${locale}&view=${view}`}>{t('insights.exportMonth')}</a>{' '}
        <a className="button small" href={`/api/economia/export?household=${id}&period=year&locale=${locale}&view=${view}`}>{t('insights.exportYear')}</a>
      </p>
      <p><small>{t('insights.exportNote')}</small></p>
    </section>
  );
}
