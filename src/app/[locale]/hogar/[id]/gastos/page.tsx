import { getTranslations, setRequestLocale } from 'next-intl/server';
import EconomyDocs from '@/components/EconomyDocs';
import EmptyState from '@/components/EmptyState';
import HashDetails from '@/components/HashDetails';
import HouseholdTabs from '@/components/HouseholdTabs';
import SubmitButton from '@/components/SubmitButton';
import Toast from '@/components/Toast';
import { Link } from '@/i18n/navigation';
import { computePlan, planFromRow, type Method } from '@/lib/budget';
import { loadHouseholdContext } from '@/lib/context';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import { deleteBudgetItem, saveBudgetItem, saveBudgetPlan } from '../../budget-actions';

export const dynamic = 'force-dynamic';

type Item = { id: string; scope: 'personal' | 'household'; kind: 'income' | 'fixed'; owner_id: string | null; name: string; amount_cents: number };

export default async function EconomyPage({ params, searchParams }: {
  params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string; plan?: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ctx = await loadHouseholdContext(locale, id);
  const { supabase, me, members, myRole, overrides } = ctx;
  const err = pick(ERROR_CODES, sp.error); const inf = pick(INFO_CODES, sp.info);
  const canPersonal = can(myRole, 'income', 'view', overrides);
  const canHome = can(myRole, 'expenses', 'view', overrides);
  const canDocs = can(myRole, 'documents', 'view', overrides);
  const wantsDocs = sp.plan === 'docs' && canDocs;
  const wantsHome = sp.plan === 'hogar';
  const scope: 'personal' | 'household' = (wantsHome && canHome) || !canPersonal ? 'household' : 'personal';
  // Importes redondos sin «,00» (1574 €); con céntimos, siempre dos decimales (12,50 €).
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const moneyWhole = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const eur = (c: number) => (c % 100 === 0 ? moneyWhole : money).format(c / 100);
  const name = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const adults = members.filter((m) => ['owner', 'administrator', 'adult'].includes(m.role));
  const planKey = wantsDocs ? 'docs' : scope === 'household' ? 'hogar' : 'personal';
  const views = ([canPersonal && 'personal', canHome && 'hogar', canDocs && 'docs'].filter(Boolean)) as ('personal' | 'hogar' | 'docs')[];

  const head = (
    <>
      <HouseholdTabs id={id} current="gastos" role={myRole} overrides={overrides} />
      <section className="card plan-head">
        <span className="plan-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M14.8 8.6c-.6-.9-1.6-1.3-2.8-1.3-1.7 0-2.8.9-2.8 2.1 0 3 5.8 1.3 5.8 4.4 0 1.2-1.2 2.2-3 2.2-1.3 0-2.4-.5-3-1.5M12 5.5v1.8M12 16.7v1.8"/></svg></span>
        <h1 className="plan-title">{t('plan.title')}</h1>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {views.length > 1 && (
          <nav className="view-switch plan-views" aria-label={t('plan.viewLabel')}>
            {views.map((v) => (
              <Link key={v} href={`/hogar/${id}/gastos${v === 'personal' ? '' : `?plan=${v}`}`}
                className={`chip${planKey === v ? ' chip-active' : ''}`} aria-current={planKey === v ? 'page' : undefined}>{t(`plan.view.${v}`)}</Link>
            ))}
          </nav>
        )}
      </section>
    </>
  );
  if (!canPersonal && !canHome && !canDocs) return <>{head}<EmptyState text={t('plan.noAccess')} /></>;
  if (wantsDocs || (!canPersonal && !canHome)) {
    return (
      <>
        {head}
        <EconomyDocs supabase={supabase} id={id} me={me} locale={locale} tz={ctx.tz} t={t as never} members={members}
          canCreate={can(myRole, 'documents', 'create', overrides)} canEdit={can(myRole, 'documents', 'edit', overrides)} canDownload={can(myRole, 'documents', 'download', overrides)} />
      </>
    );
  }

  const [{ data: ir }, { data: pr }] = await Promise.all([
    supabase.from('budget_items').select('id, scope, kind, owner_id, name, amount_cents').eq('household_id', id).order('created_at'),
    supabase.from('budget_plans').select('*').eq('household_id', id),
  ]);
  const all = ((ir ?? []) as Item[]).map((i) => ({ ...i, amount_cents: Number(i.amount_cents) }));
  const items = all.filter((i) => i.scope === scope);
  const incomes = items.filter((i) => i.kind === 'income');
  const fixeds = items.filter((i) => i.kind === 'fixed');
  // En el plan personal, lo que pongo en la casa cuenta como un gasto fijo mío, sin tener que apuntarlo dos veces.
  const homeShare = scope === 'personal' ? all.filter((i) => i.scope === 'household' && i.kind === 'income' && i.owner_id === me).reduce((a, i) => a + i.amount_cents, 0) : 0;
  const income = incomes.reduce((a, i) => a + i.amount_cents, 0);
  const fixed = fixeds.reduce((a, i) => a + i.amount_cents, 0) + homeShare;
  const row = (pr ?? []).find((p) => p.scope === scope) ?? null;
  const input = planFromRow(row);
  const plan = computePlan({ income, fixed, ...input });
  const canEdit = scope === 'personal' ? can(myRole, 'income', 'create', overrides) : can(myRole, 'expenses', 'create', overrides);
  const buckets = (['fixed', 'daily', 'wants', 'savings', 'cushion'] as const).map((k) => ({ k, cents: plan[k], pct: plan.pctOfIncome[k] }));
  const cushionPct = plan.cushionTarget > 0 ? Math.min(100, Math.round((input.cushionSaved / plan.cushionTarget) * 100)) : 0;

  const itemRow = (i: Item) => (
    <li key={i.id} className="plan-item-li">
      <HashDetails id={`e-${i.id}`} className="plan-item">
        <summary className="plan-line" aria-label={`${t('plan.edit')}: ${i.name}`}>
          <span className="plan-name">{i.name}{scope === 'household' && i.kind === 'income' ? <small> · {name(i.owner_id)}</small> : null}</span>
          <strong>{eur(i.amount_cents)}</strong>
          {canEdit && <span className="plan-pencil" aria-hidden="true">✎</span>}
        </summary>
        {canEdit && (
          <div className="plan-edit">
            <form action={saveBudgetItem} className="form">
              <input type="hidden" name="household" value={id} /><input type="hidden" name="scope" value={scope} />
              <input type="hidden" name="kind" value={i.kind} /><input type="hidden" name="id" value={i.id} />
              {scope === 'household' && i.kind === 'income' && <input type="hidden" name="owner" value={i.owner_id ?? ''} />}
              <label>{t('plan.fName')}<input name="name" defaultValue={i.name} maxLength={80} required /></label>
              <label>{t('plan.fAmount')}<input name="amount" inputMode="decimal" defaultValue={String(i.amount_cents / 100).replace('.', ',')} required /></label>
              <SubmitButton>{t('plan.save')}</SubmitButton>
            </form>
            <form action={deleteBudgetItem}>
              <input type="hidden" name="household" value={id} /><input type="hidden" name="scope" value={scope} /><input type="hidden" name="id" value={i.id} />
              <button className="plan-delete" type="submit" data-confirm={t('plan.confirmDelete', { name: i.name })}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                {t('plan.delete')}
              </button>
            </form>
          </div>
        )}
      </HashDetails>
    </li>
  );

  const addForm = (kind: 'income' | 'fixed') => canEdit && (
    <HashDetails id={kind === 'income' ? 'nuevo-sueldo' : 'nuevo'} className="plan-add"><summary>＋ {t(kind === 'income' ? (scope === 'personal' ? 'plan.addIncome' : 'plan.addContribution') : 'plan.addFixed')}</summary>
      <form action={saveBudgetItem} className="form">
        <input type="hidden" name="household" value={id} /><input type="hidden" name="scope" value={scope} /><input type="hidden" name="kind" value={kind} />
        {scope === 'household' && kind === 'income' && (
          <label>{t('plan.fWho')}
            <select name="owner" defaultValue={me}>{adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
          </label>
        )}
        <label>{t('plan.fName')}<input name="name" maxLength={80} required placeholder={t(kind === 'income' ? (scope === 'personal' ? 'plan.phIncome' : 'plan.phContribution') : 'plan.phFixed')} /></label>
        <label>{t('plan.fAmount')}<input name="amount" inputMode="decimal" required placeholder="0,00" /></label>
        <SubmitButton>{t('plan.add')}</SubmitButton>
      </form>
    </HashDetails>
  );

  const donut = (segs: { key: string; pct: number }[], size: number, stroke: number) => {
    let acc = 0;
    return (
      <svg viewBox="0 0 42 42" width={size} height={size} aria-hidden="true" className="plan-svg">
        <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--line)" strokeWidth={stroke} />
        {segs.filter((s) => s.pct > 0).map((s, n) => {
          const el = <circle key={n} className={`plan-seg plan-seg-${s.key}`} cx="21" cy="21" r="15.9155" fill="none" strokeWidth={stroke}
            strokeDasharray={`${s.pct} ${100 - s.pct}`} strokeDashoffset={25 - acc} />;
          acc += s.pct;
          return el;
        })}
      </svg>
    );
  };
  const free = plan.savings + plan.cushion;

  return (
    <>
      {head}
      {income > 0 ? (
        <>
          <section className="plan-kpis" aria-label={t('plan.splitTitle')}>
            <div className="plan-kpi"><small>{t(scope === 'personal' ? 'plan.incomeTitle' : 'plan.contribTitle')}</small><strong>{eur(income)}</strong><small>{t('plan.perMonth')}</small></div>
            <div className="plan-kpi"><small>{t('plan.bucket.fixed')}</small><strong>{eur(fixed)}</strong><small>{plan.pctOfIncome.fixed}%</small></div>
            <div className="plan-kpi plan-kpi-good"><small>{t('plan.kpiSaved')}</small><strong>{eur(free)}</strong><small>{plan.pctOfIncome.savings + plan.pctOfIncome.cushion}%</small></div>
          </section>

          <section className="card plan-hero" id="reparto">
            {plan.warnings.filter((w) => !(w === 'fixedHeavy' && plan.warnings.includes('fixedOverNeeds'))).map((w) => <p key={w} className="notice notice-warn">{t(`plan.warn.${w}`, { fixed: eur(fixed), income: eur(income) })}</p>)}
            <div className="plan-hero-grid">
              <div className="plan-donut" role="img" aria-label={t('plan.barAria')}>
                {donut(buckets.map((b) => ({ key: b.k, pct: (b.cents / income) * 100 })), 168, 5.5)}
                <div className="plan-donut-center"><strong>{eur(income)}</strong><small>{t('plan.perMonth')}</small></div>
              </div>
              <ul className="plan-legend">
                {buckets.map((b) => (
                  <li key={b.k} title={t(`plan.bucketHint.${b.k}`)}>
                    <span className={`plan-dot plan-dot-${b.k}`} aria-hidden="true" />
                    <span className="plan-lname">{t(`plan.bucket.${b.k}`)}</span>
                    <strong>{eur(b.cents)}</strong>
                    <small>{b.pct}%</small>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </>
      ) : (
        <section className="card"><p>{t('plan.needIncome')}</p></section>
      )}

      <div className="plan-cols">
        {income > 0 && (
        <section className="card plan-cushion plan-area-cush">
          <div className="plan-ring">
            {donut([{ key: 'cushion', pct: cushionPct }], 76, 6)}
            <div className="plan-donut-center"><strong>{cushionPct}%</strong></div>
          </div>
          <div>
            <h2>{t('plan.cushionTitle')}</h2>
            <p>{t('plan.cushionLine', { saved: eur(input.cushionSaved), target: eur(plan.cushionTarget), months: input.cushionMonths })}</p>
            <p><small>
              {plan.cushionMissing === 0 ? t('plan.cushionDone')
                : plan.cushionMonthsToTarget === null ? t('plan.cushionStalled', { missing: eur(plan.cushionMissing) })
                : t('plan.cushionEta', { missing: eur(plan.cushionMissing), months: plan.cushionMonthsToTarget })}
            </small></p>
          </div>
        </section>
        )}
        <section className="card plan-area-inc">
          <h2>{t(scope === 'personal' ? 'plan.incomeTitle' : 'plan.contribTitle')}</h2>
          {incomes.length === 0 ? <p><small>{t(scope === 'personal' ? 'plan.incomeEmpty' : 'plan.contribEmpty')}</small></p> : <ul className="plan-list">{incomes.map(itemRow)}</ul>}
          {addForm('income')}
        </section>

        <section className="card plan-area-fix">
          <h2>{t('plan.fixedTitle')}{fixed > 0 && <small className="plan-sum"> {eur(fixed)} {t('plan.perMonth')}</small>}</h2>
          <ul className="plan-list">
            {homeShare > 0 && <li className="plan-item-li"><div className="plan-line"><span className="plan-name">🏠 {t('plan.homeShare')}</span><strong>{eur(homeShare)}</strong></div></li>}
            {fixeds.map(itemRow)}
          </ul>
          {fixed === 0 && <p><small>{t('plan.fixedEmpty')}</small></p>}
          {addForm('fixed')}
        </section>
      </div>

      {canEdit && (
        <section className="card">
          <HashDetails id="ajustes" className="section"><summary>⚙ {t('plan.settings')}</summary>
            <form action={saveBudgetPlan} className="form">
              <input type="hidden" name="household" value={id} /><input type="hidden" name="scope" value={scope} />
              <fieldset>
                <legend>{t('plan.methodTitle')}</legend>
                {(['classic', 'custom', 'manual'] as Method[]).map((m) => (
                  <label key={m} className="radio-row">
                    <input type="radio" name="method" value={m} defaultChecked={input.method === m} />
                    <span><strong>{t(`plan.method.${m}`)}</strong><br /><small>{t(`plan.methodHint.${m}`)}</small></span>
                  </label>
                ))}
              </fieldset>
              <label>{t('plan.fDaily')}<input name="daily" inputMode="decimal" defaultValue={input.daily ? String(input.daily / 100).replace('.', ',') : ''} placeholder="0,00" /></label>
              <small>{t('plan.fDailyHint')}</small>
              <label>{t('plan.fSaved')}<input name="saved" inputMode="decimal" defaultValue={input.cushionSaved ? String(input.cushionSaved / 100).replace('.', ',') : ''} placeholder="0,00" /></label>
              <label>{t('plan.fMonths')}<input name="months" type="number" min={1} max={24} defaultValue={input.cushionMonths} /></label>
              <fieldset>
                <legend>{t('plan.pctTitle')}</legend>
                <small>{t('plan.pctHint')}</small>
                {(['needs', 'wants', 'savings', 'cushion'] as const).map((k) => (
                  <label key={k}>{t(`plan.pct.${k}`)}<input name={k} type="number" min={0} max={100} defaultValue={input.pcts[k]} /></label>
                ))}
              </fieldset>
              <SubmitButton>{t('plan.save')}</SubmitButton>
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
  return { title: t('tabs.gastos') };
}
