import Toast from '@/components/Toast';
import EmptyState from '@/components/EmptyState';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import ExpenseTable from '@/components/ExpenseTable';
import IncomeTable from '@/components/IncomeTable';
import ContractsSection from '@/components/ContractsSection';
import BankSection from '@/components/BankSection';
import InsightsSection from '@/components/InsightsSection';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import { Link } from '@/i18n/navigation';
import { netBalances, suggestTransfers } from '@/lib/balances';
import { potSummary, type PotMovement, type PotPlan } from '@/lib/pot';
import { loadHouseholdContext } from '@/lib/context';
import { dayKeyOf } from '@/lib/dates';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import { EXPENSE_CATEGORIES, EXPENSE_KINDS, EXPENSE_SCOPES, INCOME_FREQUENCIES } from '@/lib/validation';
import {
  addPotMovement, createExpense, createIncome, createSettlement, deleteExpense, deleteIncome, deletePotMovement, setIncomeStatus, setPotPlan, updateExpense, updateIncome,
} from '../../planner-actions';

// Iconos y colores por categoría, solo para la presentación visual (sección 15 de la
// especificación): ningún valor viaja a la base de datos, es puramente de pintado.
const CAT_ICON: Record<string, string> = {
  food: '🍽️', home: '🏠', bills: '💡', rent: '🔑', health: '💊', leisure: '🎉', transport: '🚗', kids: '🧸', other: '📦',
};
const CAT_COLOR: Record<string, string> = {
  food: '#6f8f66', home: '#a9c49e', bills: '#d8b355', rent: '#8a6d3b', health: '#c1714a',
  leisure: '#7a93c4', transport: '#b06ab3', kids: '#e08e45', other: '#9a958a',
};

export const dynamic = 'force-dynamic';
type Exp = {
  id: string; description: string; amount_cents: number; category: string; spent_on: string; paid_by: string; created_by: string | null;
  scope: 'shared' | 'personal'; kind: 'one_off' | 'fixed'; paid_from: 'member' | 'pot';
};
type Share = { expense_id: string; user_id: string; share_cents: number };
type Set = { from_user: string; to_user: string; amount_cents: number };
type Inc = {
  id: string; name: string; amount_cents: number; scope: 'shared' | 'personal'; frequency: string;
  expected_on: string; status: 'previsto' | 'recibido' | 'cancelado'; owner_id: string; created_by: string | null;
};

export default async function ExpensesPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string; view?: string; conectar?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const ctx = await loadHouseholdContext(locale, id);
  const { supabase, me, members, myRole, overrides, tz } = ctx;
  const canView = can(myRole, 'expenses', 'view', overrides);
  const canCreate = can(myRole, 'expenses', 'create', overrides);
  const canEdit = can(myRole, 'expenses', 'edit', overrides);
  const canViewIncome = can(myRole, 'income', 'view', overrides);
  const canCreateIncome = can(myRole, 'income', 'create', overrides);
  const canEditIncome = can(myRole, 'income', 'edit', overrides);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const adults = members.filter((m) => ['owner', 'administrator', 'adult'].includes(m.role));
  const name = (u: string) => members.find((m) => m.user_id === u)?.display_name ?? '—';

  const { data: ir } = canViewIncome ? await supabase.from('incomes')
    .select('id, name, amount_cents, scope, frequency, expected_on, status, owner_id, created_by')
    .eq('household_id', id).neq('status', 'cancelado').order('expected_on', { ascending: false }).limit(200) : { data: [] };
  const incomes = ((ir ?? []) as Inc[]).map((i) => ({ ...i, amount_cents: Number(i.amount_cents) }));

  const { data: er } = canView ? await supabase.from('expenses').select('id, description, amount_cents, category, spent_on, paid_by, created_by, scope, kind, paid_from')
    .eq('household_id', id).eq('status', 'active').order('spent_on', { ascending: false }).order('created_at', { ascending: false }).limit(500) : { data: [] };
  const expenses = ((er ?? []) as Exp[]).map((e) => ({ ...e, amount_cents: Number(e.amount_cents) }));
  const ids = expenses.map((e) => e.id);
  const { data: sr } = ids.length ? await supabase.from('expense_shares').select('expense_id, user_id, share_cents').in('expense_id', ids) : { data: [] };
  const shares = ((sr ?? []) as Share[]).map((s) => ({ ...s, share_cents: Number(s.share_cents) }));
  const { data: setr } = canView ? await supabase.from('settlements').select('from_user, to_user, amount_cents').eq('household_id', id) : { data: [] };
  const settlements = ((setr ?? []) as Set[]).map((s) => ({ ...s, amount_cents: Number(s.amount_cents) }));

  // Lo pagado desde la cuenta común no genera deudas entre miembros: sale del fondo que todos aportan.
  const { data: ppr } = canView ? await supabase.from('pot_plans').select('member_id, monthly_cents, starts_on').eq('household_id', id) : { data: [] };
  const { data: pmr } = canView ? await supabase.from('pot_movements').select('id, member_id, amount_cents, kind, on_date, note, created_by')
    .eq('household_id', id).order('on_date', { ascending: false }).limit(200) : { data: [] };
  const potPlans = ((ppr ?? []) as PotPlan[]).map((p) => ({ ...p, monthly_cents: Number(p.monthly_cents) }));
  const potMoves = ((pmr ?? []) as Array<PotMovement & { id: string; note: string | null; created_by: string | null }>).map((m) => ({ ...m, amount_cents: Number(m.amount_cents) }));
  const potExpenses = expenses.filter((e) => e.paid_from === 'pot');
  const pot = potSummary(potPlans, potMoves, potExpenses, dayKeyOf(new Date(), tz));
  // No todos los hogares tienen cuenta común (p. ej. compañeros de piso: cada uno paga y luego se
  // ajusta). Se considera que la usan en cuanto hay una aportación fija, un movimiento o un gasto
  // pagado desde ella; si no, la app funciona como reparto de gastos entre personas.
  const usesPot = potPlans.some((p) => p.monthly_cents > 0) || potMoves.length > 0 || potExpenses.length > 0;
  const bal = netBalances(expenses.filter((e) => e.paid_from !== 'pot').map((e) => ({ paid_by: e.paid_by, amount_cents: e.amount_cents, shares: shares.filter((s) => s.expense_id === e.id) })), settlements);
  const transfers = suggestTransfers(bal);
  const today = dayKeyOf(new Date(), tz);
  // Vistas de la Fase 3: personal (solo lo tuyo privado), hogar (solo lo compartido) o global
  // (todo). Las deudas/saldos de abajo no dependen de la vista — son dinero real, siempre completo.
  const view = sp.view === 'personal' || sp.view === 'shared' ? sp.view : 'global';
  const visibleExpenses = view === 'global' ? expenses : expenses.filter((e) => e.scope === view);
  const visibleIncomes = view === 'global' ? incomes : incomes.filter((i) => i.scope === view);
  const monthTotal = visibleExpenses.filter((e) => e.spent_on.slice(0, 7) === today.slice(0, 7)).reduce((a, e) => a + e.amount_cents, 0);
  const prevMonth = (() => { const [y, m] = today.slice(0, 7).split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  const prevTotal = visibleExpenses.filter((e) => e.spent_on.slice(0, 7) === prevMonth).reduce((a, e) => a + e.amount_cents, 0);
  const incomesThisMonth = visibleIncomes.filter((i) => i.expected_on.slice(0, 7) === today.slice(0, 7));
  const incomeReal = incomesThisMonth.filter((i) => i.status === 'recibido').reduce((a, i) => a + i.amount_cents, 0);
  const incomeForecast = incomesThisMonth.filter((i) => i.status === 'previsto').reduce((a, i) => a + i.amount_cents, 0);
  const available = incomeReal + incomeForecast - monthTotal;
  const monthExpenses = visibleExpenses.filter((e) => e.spent_on.slice(0, 7) === today.slice(0, 7));
  // Con cuenta común, la vista del hogar (y la global) mide el mes con lo que entra y sale de ella,
  // no con las nóminas, que son personales y no pagan los gastos del hogar directamente.
  const potMode = usesPot && view !== 'personal';
  const potMonthLeft = pot.monthContributed - pot.monthSpent;
  // Las aportaciones fijas de cada mes, vistas como «entradas» de la cuenta común para la previsión.
  const potAsIncomes = Array.from({ length: 6 }, (_, i) => {
    const [yy, mm] = today.slice(0, 7).split('-').map(Number);
    const d = new Date(Date.UTC(yy, mm - 1 - (5 - i), 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return { amount_cents: potPlans.filter((pl) => pl.starts_on.slice(0, 7) <= key).reduce((a, pl) => a + pl.monthly_cents, 0), expected_on: `${key}-01`, status: 'recibido' };
  });
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ c, total: monthExpenses.filter((e) => e.category === c).reduce((a, e) => a + e.amount_cents, 0) }))
    .filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
  const byPayer = adults.map((m) => ({ id: m.user_id, total: monthExpenses.filter((e) => e.paid_from !== 'pot' && e.paid_by === m.user_id).reduce((a, e) => a + e.amount_cents, 0) }))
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
      <HouseholdTabs id={id} current="gastos" role={myRole} overrides={overrides} />
      <div className="eco">
      <section className="card">
        <h1>{t('exp.title')}</h1>
        <p><small>{t('exp.intro')}</small></p>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        <nav className="view-switch" aria-label={t('exp.viewLabel')}>
          {(['global', 'personal', 'shared'] as const).map((v) => (
            <Link key={v} href={`/hogar/${id}/gastos${v === 'global' ? '' : `?view=${v}`}`}
              className={`chip${view === v ? ' chip-active' : ''}`} aria-current={view === v ? 'page' : undefined}>
              {t(`exp.view.${v}`)}
            </Link>
          ))}
        </nav>
        {(() => {
          // Anillo del balance del mes: % de disponible sobre lo ingresado (si hay ingresos),
          // meramente decorativo — los números reales están en las pastillas de abajo.
          const incomeTotal = incomeReal + incomeForecast;
          const ringPct = potMode ? (pot.monthContributed > 0 ? Math.max(0, Math.min(100, Math.round((potMonthLeft / pot.monthContributed) * 100))) : 0)
            : incomeTotal > 0 ? Math.max(0, Math.min(100, Math.round((available / incomeTotal) * 100))) : 0;
          const r = 40; const circ = 2 * Math.PI * r; const dash = (circ * ringPct) / 100;
          return (
            <div className="eco-hero">
              <svg viewBox="0 0 100 100" width="104" height="104" aria-hidden="true">
                <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" strokeWidth="12" />
                <circle cx="50" cy="50" r={r} fill="none" stroke="var(--action)" strokeWidth="12" strokeLinecap="round"
                  strokeDasharray={`${dash} ${circ - dash}`} transform="rotate(-90 50 50)" />
              </svg>
              <div className="eco-hero-figures">
                <p className="eco-hero-label">{potMode ? t('resumen.potLabel') : t('resumen.availableLabel')}</p>
                <p className="eco-hero-amount">{eur(potMode ? potMonthLeft : available)}</p>
                <div className="eco-hero-pills">
                  <span className="eco-pill eco-pill-in"><span className="sr-only">{t('resumen.incomeReal', { amount: '' })}</span>{potMode ? (pot.monthContributed > 0 ? '+' : '') + eur(pot.monthContributed) : (incomeReal > 0 ? '+' : '') + eur(incomeReal)}</span>
                  <span className="eco-pill eco-pill-out"><span className="sr-only">{t('resumen.expenseReal', { amount: '' })}</span>{potMode ? (pot.monthSpent > 0 ? '−' : '') + eur(pot.monthSpent) : (monthTotal > 0 ? '−' : '') + eur(monthTotal)}</span>
                </div>
                {potMode && <p className="eco-hero-note"><small>{t('resumen.potBalance', { amount: eur(pot.balance) })}</small></p>}
                {view === 'global' && !potMode && (() => {
                  // Las dos cuentas por separado: lo personal de cada uno y lo común del
                  // hogar, aunque el anillo de arriba siga sumando las dos para el disponible.
                  const personal = monthExpenses.filter((e) => e.scope === 'personal').reduce((a, e) => a + e.amount_cents, 0);
                  const shared = monthExpenses.filter((e) => e.scope === 'shared').reduce((a, e) => a + e.amount_cents, 0);
                  return (
                    <p className="eco-hero-split"><small>
                      🙋 {t('exp.scope.personal')}: {eur(personal)} · 🏠 {t('exp.scope.shared')}: {eur(shared)}
                    </small></p>
                  );
                })()}
                {incomeForecast > 0 && <p className="eco-hero-note"><small>{t('resumen.incomeForecast', { amount: eur(incomeForecast) })}</small></p>}
              </div>
            </div>
          );
        })()}
        {prevTotal > 0 && <p><small>{t('exp.prevMonth', { amount: eur(prevTotal) })}</small></p>}
        <p><small>{t('resumen.note')}</small></p>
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
            <label>{t('exp.fScope')}
              <select name="scope" defaultValue="shared">{EXPENSE_SCOPES.map((s) => <option key={s} value={s}>{t(`exp.scope.${s}`)}</option>)}</select>
            </label>
            <label>{t('exp.fKind')}
              <select name="kind" defaultValue="one_off">{EXPENSE_KINDS.map((k) => <option key={k} value={k}>{t(`exp.kind.${k}`)}</option>)}</select>
            </label>
            <QuickDate name="date" direction="past" label={t('exp.fDate')} labels={ql} defaultValue={today} max={today} required />
            <label>{t('exp.fPaidBy')}
              <select name="paidBy" defaultValue={usesPot ? 'pot' : me}>
                {usesPot && <option value="pot">🏦 {t('pot.title')}</option>}
                {adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
              </select>
            </label>
            <fieldset><legend>{t('exp.fSplit')}</legend>
              <p><small>{t('exp.fSplitHint')}</small></p>
              {adults.map((m) => <label key={m.user_id} className="check"><input type="checkbox" name="participants" value={m.user_id} defaultChecked />{m.display_name}</label>)}
            </fieldset>
            <label>{t('exp.fSplitMode')}
              <select name="splitMode" defaultValue="equal">
                <option value="equal">{t('exp.splitEqual')}</option>
                <option value="custom">{t('exp.splitCustom')}</option>
              </select>
            </label>
            <details className="section"><summary>{t('exp.splitCustomDetails')}</summary>
              <p><small>{t('exp.splitCustomHint')}</small></p>
              {adults.map((m) => (
                <label key={m.user_id}>{m.display_name}<input name={`share_${m.user_id}`} inputMode="decimal" maxLength={20} /></label>
              ))}
            </details>
            <button className="button" type="submit">{t('exp.create')}</button>
          </form>
        </HashDetails>
        </section>
      )}

      {monthTotal > 0 && (
        <section className="card">
          <h2>📊 {t('exp.summary')}</h2>
          <div className="eco-donut-row">
            <svg viewBox="0 0 100 100" width="132" height="132" aria-hidden="true" className="eco-donut">
              {(() => {
                const r = 42; const circ = 2 * Math.PI * r; let acc = 0;
                return byCat.filter((x) => x.total > 0).map((x) => {
                  const pct = x.total / monthTotal;
                  const len = circ * pct;
                  const offset = -acc;
                  acc += len;
                  return (
                    <circle key={x.c} cx="50" cy="50" r={r} fill="none" stroke={CAT_COLOR[x.c]} strokeWidth="16"
                      strokeDasharray={`${len} ${circ - len}`} strokeDashoffset={offset} transform="rotate(-90 50 50)" />
                  );
                });
              })()}
            </svg>
            <ul className="list eco-legend">
              {byCat.filter((x) => x.total > 0).map((x) => {
                const pct = Math.round((x.total / monthTotal) * 100);
                return (
                  <li key={x.c}>
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="eco-dot">
                      <circle cx="5" cy="5" r="5" fill={CAT_COLOR[x.c]} />
                    </svg>
                    {' '}{CAT_ICON[x.c]} <strong>{t(`exp.cat.${x.c}`)}</strong> · {eur(x.total)} <small>({pct} %)</small>
                  </li>
                );
              })}
            </ul>
          </div>
          <h3>👛 {t('exp.paidBy')}</h3>
          <ul className="list">
            {byPayer.map((x) => <li key={x.id}><strong>{name(x.id)}</strong> · {eur(x.total)}</li>)}
          </ul>
        </section>
      )}

      {view !== 'personal' && (
        <section className="card pot-card" id="cuenta-comun">
          <h2>🏦 {t('pot.title')}</h2>
          {usesPot ? (
            <>
          <p className="pot-balance">
            <span>{t('pot.balance')}</span>
            <strong className={pot.balance < 0 ? 'money-out' : 'money-in'}>{eur(pot.balance)}</strong>
          </p>
          <p className="pot-month"><small>{t('pot.monthLine', { inAmount: eur(pot.monthContributed), outAmount: eur(pot.monthSpent) })}</small></p>
          {potPlans.length === 0 ? <p><small>{t('pot.empty')}</small></p> : (
            <ul className="list pot-members">
              {adults.map((m) => {
                const pm = pot.byMember.find((x) => x.member_id === m.user_id);
                return (
                  <li key={m.user_id}>
                    <div className="pot-row">
                      <strong>{m.display_name}</strong>
                      <span>{pm && pm.monthly > 0 ? t('pot.perMonth', { amount: eur(pm.monthly) }) : t('pot.noPlan')}</span>
                    </div>
                    <small>{t('pot.thisMonth', { amount: eur(pm?.month ?? 0) })}{pm?.missedThisMonth ? ` · ${t('pot.missedBadge')}` : ''}</small>
                  </li>
                );
              })}
            </ul>
          )}
          {transfers.length === 0 && <p className="pot-settled">✓ {t('exp.settled')}</p>}
            </>
          ) : <p><small>{t('pot.optional')}</small></p>}
          {canCreate && (
            <details className="section compact">
              <summary>{usesPot ? t('pot.setup') : t('pot.enable')}</summary>
              <p><small>{t('pot.setupHint')}</small></p>
              {adults.filter((m) => m.user_id === me || canEdit).map((m) => {
                const plan = potPlans.find((p) => p.member_id === m.user_id);
                return (
                  <form key={m.user_id} action={setPotPlan} className="pot-plan-form">{h()}
                    <input type="hidden" name="member" value={m.user_id} />
                    <input type="hidden" name="start" value={plan?.starts_on ?? `${today.slice(0, 7)}-01`} />
                    <label>{m.display_name}
                      <input name="amount" inputMode="decimal" maxLength={20} placeholder="700,00"
                        defaultValue={plan ? (plan.monthly_cents / 100).toFixed(2).replace('.', ',') : ''} />
                    </label>
                    <button className="button small" type="submit">{t('pot.save')}</button>
                  </form>
                );
              })}
            </details>
          )}
          {canCreate && usesPot && (
            <details className="section compact">
              <summary>{t('pot.addMove')}</summary>
              <form action={addPotMovement}>{h()}
                <label>{t('pot.fKind')}
                  <select name="kind" defaultValue="extra">
                    <option value="extra">{t('pot.kind.extra')}</option>
                    <option value="missed">{t('pot.kind.missed')}</option>
                  </select>
                </label>
                <label>{t('pot.fMember')}
                  <select name="member" defaultValue={me}>{adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                </label>
                <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" required maxLength={20} placeholder="50,00" /></label>
                <label>{t('exp.fDate')}<input type="date" name="date" defaultValue={today} required /></label>
                <label>{t('pot.fNote')}<input name="note" maxLength={120} /></label>
                <button className="button small" type="submit">{t('pot.addMoveSave')}</button>
              </form>
            </details>
          )}
          {potMoves.length > 0 && (
            <details className="section compact">
              <summary>{t('pot.moves', { n: potMoves.length })}</summary>
              <ul className="list">
                {potMoves.slice(0, 30).map((mv) => (
                  <li key={mv.id}>
                    <div className="pot-row">
                      <span>{dfmt.format(new Date(`${mv.on_date}T12:00:00Z`))} · {name(mv.member_id)} · {t(`pot.kind.${mv.kind}`)}</span>
                      <strong className={mv.kind === 'extra' ? 'money-in' : 'money-out'}>{mv.kind === 'extra' ? '+' : '−'}{eur(mv.amount_cents)}</strong>
                    </div>
                    {mv.note && <small>{mv.note}</small>}
                    {(mv.created_by === me || canEdit) && (
                      <form action={deletePotMovement}>{h(mv.id)}
                        <button className="link" type="submit" data-confirm={t('confirm.sure')}>{t('exp.delete')}</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {(transfers.length > 0 || !usesPot) && (
      <section className="card">
        <h2>🤝 {t('exp.balances')}</h2>
        <p><small>{usesPot ? t('pot.debtsHint') : t('pot.debtsHintNoPot')}</small></p>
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
                    <button className="button small" type="submit" aria-label={t('exp.markPaidFor', { from: name(x.from), to: name(x.to), amount: eur(x.cents) })}>{t('exp.markPaid')}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      <InsightsSection locale={locale} id={id} ctx={ctx} today={today} view={view}
        potMode={potMode}
        expenses={potMode ? visibleExpenses.filter((e) => e.paid_from === 'pot') : visibleExpenses}
        incomes={potMode ? potAsIncomes : visibleIncomes.filter((i) => i.status !== 'cancelado')} />

      <section className="card">
        <h2>🧾 {t('exp.recent')}</h2>
        {visibleExpenses.length === 0 ? <EmptyState text={t('exp.none')}>{canCreate && <a href="#nuevo" className="button">+ {t('exp.firstCta')}</a>}</EmptyState> : (
          <ExpenseTable
            items={(() => {
              // En la vista global, se agrupan primero los del hogar y luego los personales
              // (en vez de mezclados con solo una etiqueta), para llevar las dos cuentas por
              // separado de un vistazo; en las vistas filtradas (Personal/Hogar) no hace falta.
              const ordered = view === 'global'
                ? [...visibleExpenses].sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'shared' ? -1 : 1))
                : visibleExpenses;
              let lastScope: 'shared' | 'personal' | null = null;
              const out: Array<
                { kind: 'header'; key: string; label: string }
                | { kind: 'row'; row: {
                  id: string; dateLabel: string; spentOn: string; icon: string; description: string; categoryLabel: string;
                  amountLabel: string; amountCents: number; category: string; scope: 'shared' | 'personal'; kind: 'one_off' | 'fixed';
                  paidBy: string; paidByLabel: string; splitLabel: string | null; participantIds: string[]; shareCents: Record<string, number>;
                  canEdit: boolean; deleteLabel: string; personalBadge: boolean; fixedBadge: boolean;
                } }
              > = [];
              ordered.slice(0, 50).forEach((e) => {
                if (view === 'global' && e.scope !== lastScope) {
                  out.push({ kind: 'header', key: `g-${e.scope}`, label: e.scope === 'shared' ? `🏠 ${t('exp.scope.shared')}` : `🙋 ${t('exp.scope.personal')}` });
                }
                lastScope = e.scope;
                const expShares = shares.filter((s) => s.expense_id === e.id);
                out.push({
                  kind: 'row',
                  row: {
                    id: e.id,
                    dateLabel: dfmt.format(new Date(`${e.spent_on}T12:00:00Z`)),
                    spentOn: e.spent_on,
                    icon: CAT_ICON[e.category],
                    description: e.description,
                    categoryLabel: t(`exp.cat.${e.category}`),
                    amountLabel: eur(e.amount_cents),
                    amountCents: e.amount_cents,
                    category: e.category,
                    scope: e.scope,
                    kind: e.kind,
                    paidBy: e.paid_from === 'pot' ? 'pot' : e.paid_by,
                    paidByLabel: e.paid_from === 'pot' ? `🏦 ${t('pot.title')}` : e.scope === 'shared' ? name(e.paid_by) : '—',
                    splitLabel: e.scope === 'shared' && e.paid_from !== 'pot' ? t('exp.splitIn', { n: expShares.length }) : null,
                    participantIds: expShares.map((s) => s.user_id),
                    shareCents: Object.fromEntries(expShares.map((s) => [s.user_id, s.share_cents])),
                    canEdit: e.created_by === me || canEdit,
                    deleteLabel: t('exp.deleteFor', { name: e.description }),
                    personalBadge: e.scope === 'personal',
                    fixedBadge: e.kind === 'fixed',
                  },
                });
              });
              return out;
            })()}
            adults={adults.map((m) => ({ id: m.user_id, name: m.display_name }))}
            categories={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: t(`exp.cat.${c}`) }))}
            scopes={EXPENSE_SCOPES.map((s) => ({ value: s, label: t(`exp.scope.${s}`) }))}
            kinds={EXPENSE_KINDS.map((k) => ({ value: k, label: t(`exp.kind.${k}`) }))}
            labels={{
              colDate: t('exp.fDate'), colDesc: t('exp.fDesc'), colAmount: t('exp.fAmount'), colPaidBy: t('exp.fPaidBy'),
              fDesc: t('exp.fDesc'), fAmount: t('exp.fAmount'), fCategory: t('exp.fCategory'), fScope: t('exp.fScope'), fKind: t('exp.fKind'),
              fDate: t('exp.fDate'), fPaidBy: t('exp.fPaidBy'), fSplit: t('exp.fSplit'), fSplitHint: t('exp.fSplitHint'), fSplitMode: t('exp.fSplitMode'),
              splitEqual: t('exp.splitEqual'), splitCustom: t('exp.splitCustom'), splitCustomDetails: t('exp.splitCustomDetails'), splitCustomHint: t('exp.splitCustomHint'),
              save: t('exp.save'), cancel: t('exp.cancel'), edit: t('exp.edit'), editTitle: t('exp.editTitle'),
              confirmSure: t('confirm.sure'), confirmYes: t('exp.confirmYes'),
              personalLabel: t('exp.scope.personal'), fixedLabel: t('exp.kind.fixed'), potLabel: usesPot ? `🏦 ${t('pot.title')}` : '',
            }}
            today={today}
            householdId={id}
            updateAction={updateExpense}
            deleteAction={deleteExpense}
          />
        )}
      </section>

      <ContractsSection locale={locale} id={id} ctx={ctx} />

      <BankSection locale={locale} id={id} ctx={ctx} connect={sp.conectar === '1'} />

      {(canViewIncome || canCreateIncome) && (
        <section className="card">
          <h2>💶 {t('inc.title')}</h2>
          <p><small>{t('inc.intro')}</small></p>
          {visibleIncomes.length === 0 ? (
            <EmptyState text={t('inc.none')}>{canCreateIncome && <a href="#nuevo-ingreso" className="button">+ {t('inc.firstCta')}</a>}</EmptyState>
          ) : (
            <IncomeTable
              rows={visibleIncomes.map((i) => ({
                id: i.id,
                dateLabel: dfmt.format(new Date(`${i.expected_on}T12:00:00Z`)),
                expectedOn: i.expected_on,
                name: i.name,
                amountLabel: eur(i.amount_cents),
                amountCents: i.amount_cents,
                scope: i.scope,
                frequency: i.frequency,
                status: i.status,
                statusLabel: t(`inc.status.${i.status}`),
                frequencyLabel: t(`inc.freq.${i.frequency}`),
                ownerLabel: i.scope === 'shared' ? name(i.owner_id) : null,
                canEdit: i.created_by === me || i.owner_id === me || canEditIncome,
              }))}
              scopes={EXPENSE_SCOPES.map((s) => ({ value: s, label: t(`exp.scope.${s}`) }))}
              frequencies={INCOME_FREQUENCIES.map((f) => ({ value: f, label: t(`inc.freq.${f}`) }))}
              labels={{
                colDate: t('inc.fDate'), colName: t('inc.fName'), colAmount: t('exp.fAmount'), colStatus: t('inc.colStatus'),
                shared: t('exp.scope.shared'), fName: t('inc.fName'), fAmount: t('exp.fAmount'), fScope: t('exp.fScope'),
                fFreq: t('inc.fFreq'), fDate: t('inc.fDate'), markReceived: t('inc.markReceived'), save: t('exp.save'),
                cancel: t('exp.cancel'), edit: t('exp.edit'), editTitle: t('inc.editTitle'), del: t('exp.delete'),
                confirmSure: t('confirm.sure'), confirmYes: t('exp.confirmYes'),
              }}
              householdId={id}
              updateAction={updateIncome}
              deleteAction={deleteIncome}
              statusAction={setIncomeStatus}
            />
          )}
          {canCreateIncome && (
            <HashDetails id="nuevo-ingreso" className="section"><summary>{t('inc.new')}</summary>
              <form action={createIncome}>{h()}
                <label>{t('inc.fName')}<input name="name" required maxLength={120} placeholder={t('inc.fNamePlaceholder')} /></label>
                <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" required maxLength={20} placeholder="1.500,00" /></label>
                <label>{t('exp.fScope')}
                  <select name="scope" defaultValue="personal">{EXPENSE_SCOPES.map((s) => <option key={s} value={s}>{t(`exp.scope.${s}`)}</option>)}</select>
                </label>
                <label>{t('inc.fOwner')}
                  <select name="owner" defaultValue={me}>{adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                </label>
                <label>{t('inc.fFreq')}
                  <select name="frequency" defaultValue="monthly">{INCOME_FREQUENCIES.map((f) => <option key={f} value={f}>{t(`inc.freq.${f}`)}</option>)}</select>
                </label>
                <QuickDate name="date" direction="future" label={t('inc.fDate')} labels={ql} defaultValue={today} required />
                <button className="button" type="submit">{t('inc.create')}</button>
              </form>
            </HashDetails>
          )}
        </section>
      )}
      </div>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('exp.title') };
}
