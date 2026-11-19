import { getTranslations, setRequestLocale } from 'next-intl/server';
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
const BUCKET_COLOR = { fixed: '#8a6d3b', daily: '#d8b355', wants: '#7a93c4', savings: '#6f8f66', cushion: '#c1714a' } as const;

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
  const wantsHome = sp.plan === 'hogar';
  const scope: 'personal' | 'household' = (wantsHome && canHome) || !canPersonal ? 'household' : 'personal';
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const name = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const adults = members.filter((m) => ['owner', 'administrator', 'adult'].includes(m.role));
  const planKey = scope === 'household' ? 'hogar' : 'personal';

  const head = (
    <>
      <HouseholdTabs id={id} current="gastos" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('plan.title')}</h1>
        <p><small>{t('plan.intro')}</small></p>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {canPersonal && canHome && (
          <nav className="view-switch" aria-label={t('plan.viewLabel')}>
            {(['personal', 'hogar'] as const).map((v) => (
              <Link key={v} href={`/hogar/${id}/gastos${v === 'personal' ? '' : '?plan=hogar'}`}
                className={`chip${planKey === v ? ' chip-active' : ''}`} aria-current={planKey === v ? 'page' : undefined}>{t(`plan.view.${v}`)}</Link>
            ))}
          </nav>
        )}
      </section>
    </>
  );
  if (!canPersonal && !canHome) return <div className="eco">{head}<EmptyState text={t('plan.noAccess')} /></div>;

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
    <li key={i.id} className="plan-row">
      <span>{i.name}{scope === 'household' && i.kind === 'income' ? ` · ${name(i.owner_id)}` : ''}</span>
      <strong>{eur(i.amount_cents)}</strong>
      {canEdit && (
        <>
          <HashDetails id={`e-${i.id}`} className="inline-edit"><summary>{t('plan.edit')}</summary>
            <form action={saveBudgetItem} className="form">
              <input type="hidden" name="household" value={id} /><input type="hidden" name="scope" value={scope} />
              <input type="hidden" name="kind" value={i.kind} /><input type="hidden" name="id" value={i.id} />
              {scope === 'household' && i.kind === 'income' && <input type="hidden" name="owner" value={i.owner_id ?? ''} />}
              <label>{t('plan.fName')}<input name="name" defaultValue={i.name} maxLength={80} required /></label>
              <label>{t('plan.fAmount')}<input name="amount" inputMode="decimal" defaultValue={String(i.amount_cents / 100).replace('.', ',')} required /></label>
              <SubmitButton>{t('plan.save')}</SubmitButton>
            </form>
          </HashDetails>
          <form action={deleteBudgetItem}>
            <input type="hidden" name="household" value={id} /><input type="hidden" name="scope" value={scope} /><input type="hidden" name="id" value={i.id} />
            <button className="link-danger" type="submit" data-confirm={t('plan.confirmDelete', { name: i.name })} aria-label={t('plan.delete')}>×</button>
          </form>
        </>
      )}
    </li>
  );

  const addForm = (kind: 'income' | 'fixed') => canEdit && (
    <HashDetails id={kind === 'income' ? 'nuevo-sueldo' : 'nuevo'} className="section"><summary>{t(kind === 'income' ? (scope === 'personal' ? 'plan.addIncome' : 'plan.addContribution') : 'plan.addFixed')}</summary>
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

  return (
    <div className="eco">
      {head}
      <section className="card">
        <h2>{t(scope === 'personal' ? 'plan.incomeTitle' : 'plan.contribTitle')}</h2>
        <p><small>{t(scope === 'personal' ? 'plan.incomeHint' : 'plan.contribHint')}</small></p>
        {incomes.length === 0 ? <p>{t(scope === 'personal' ? 'plan.incomeEmpty' : 'plan.contribEmpty')}</p> : <ul className="list">{incomes.map(itemRow)}</ul>}
        {incomes.length > 0 && <p><strong>{t('plan.total')}: {eur(income)}</strong> <small>{t('plan.perMonth')}</small></p>}
        {addForm('income')}
      </section>

      <section className="card">
        <h2>{t('plan.fixedTitle')}</h2>
        <p><small>{t('plan.fixedHint')}</small></p>
        <ul className="list">
          {homeShare > 0 && <li className="plan-row"><span>🏠 {t('plan.homeShare')}</span><strong>{eur(homeShare)}</strong></li>}
          {fixeds.map(itemRow)}
        </ul>
        {fixed === 0 && <p>{t('plan.fixedEmpty')}</p>}
        {fixed > 0 && <p><strong>{t('plan.total')}: {eur(fixed)}</strong> <small>{t('plan.perMonth')}{income > 0 ? ` · ${t('plan.ofIncome', { pct: plan.pctOfIncome.fixed })}` : ''}</small></p>}
        {addForm('fixed')}
      </section>

      <section className="card" id="reparto">
        <h2>{t('plan.splitTitle')}</h2>
        {income <= 0 ? <p>{t('plan.needIncome')}</p> : (
          <>
            {plan.warnings.map((w) => <p key={w} className="notice">⚠️ {t(`plan.warn.${w}`, { fixed: eur(fixed), income: eur(income) })}</p>)}
            <div role="img" aria-label={t('plan.barAria')} style={{ display: 'flex', height: 18, borderRadius: 9, overflow: 'hidden', background: 'var(--line)' }}>
              {buckets.filter((b) => b.cents > 0).map((b) => <span key={b.k} style={{ width: `${(b.cents / income) * 100}%`, background: BUCKET_COLOR[b.k] }} />)}
            </div>
            <ul className="list">
              {buckets.map((b) => (
                <li key={b.k} className="plan-row">
                  <span><span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: BUCKET_COLOR[b.k], marginRight: 6 }} />{t(`plan.bucket.${b.k}`)}<br /><small>{t(`plan.bucketHint.${b.k}`)}</small></span>
                  <strong>{eur(b.cents)} <small>({b.pct}%)</small></strong>
                </li>
              ))}
            </ul>
            <p><small>{t('plan.perMonthNote')}</small></p>

            <h3>{t('plan.cushionTitle')}</h3>
            <p>{t('plan.cushionLine', { saved: eur(input.cushionSaved), target: eur(plan.cushionTarget), months: input.cushionMonths })}</p>
            <div role="img" aria-label={t('plan.cushionAria', { pct: cushionPct })} style={{ height: 10, borderRadius: 5, background: 'var(--line)' }}>
              <div style={{ width: `${cushionPct}%`, height: '100%', borderRadius: 5, background: BUCKET_COLOR.cushion }} />
            </div>
            <p><small>
              {plan.cushionMissing === 0 ? t('plan.cushionDone')
                : plan.cushionMonthsToTarget === null ? t('plan.cushionStalled', { missing: eur(plan.cushionMissing) })
                : t('plan.cushionEta', { missing: eur(plan.cushionMissing), months: plan.cushionMonthsToTarget })}
            </small></p>
          </>
        )}
        {canEdit && (
          <HashDetails id="ajustes" className="section"><summary>{t('plan.settings')}</summary>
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
        )}
      </section>
    </div>
  );
}
