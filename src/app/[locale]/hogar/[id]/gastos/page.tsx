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
import { EXPENSE_CATEGORIES, EXPENSE_KINDS, EXPENSE_SCOPES, INCOME_FREQUENCIES } from '@/lib/validation';
import {
  createExpense, createIncome, createSettlement, deleteExpense, deleteIncome, setIncomeStatus, updateExpense, updateIncome,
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
  scope: 'shared' | 'personal'; kind: 'one_off' | 'fixed';
};
type Share = { expense_id: string; user_id: string; share_cents: number };
type Set = { from_user: string; to_user: string; amount_cents: number };
type Inc = {
  id: string; name: string; amount_cents: number; scope: 'shared' | 'personal'; frequency: string;
  expected_on: string; status: 'previsto' | 'recibido' | 'cancelado'; owner_id: string; created_by: string | null;
};

export default async function ExpensesPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string; view?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const { supabase, me, members, myRole, overrides, household, tz } = await loadHouseholdContext(locale, id);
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

  const { data: er } = canView ? await supabase.from('expenses').select('id, description, amount_cents, category, spent_on, paid_by, created_by, scope, kind')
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
      <div className="eco">
      <section className="card">
        <h1>{t('exp.title')}</h1>
        <p className="sub">{household.name}</p>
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
          const ringPct = incomeTotal > 0 ? Math.max(0, Math.min(100, Math.round((available / incomeTotal) * 100))) : 0;
          const r = 40; const circ = 2 * Math.PI * r; const dash = (circ * ringPct) / 100;
          return (
            <div className="eco-hero">
              <svg viewBox="0 0 100 100" width="104" height="104" aria-hidden="true">
                <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" strokeWidth="12" />
                <circle cx="50" cy="50" r={r} fill="none" stroke="var(--action)" strokeWidth="12" strokeLinecap="round"
                  strokeDasharray={`${dash} ${circ - dash}`} transform="rotate(-90 50 50)" />
              </svg>
              <div className="eco-hero-figures">
                <p className="eco-hero-label">{t('resumen.availableLabel')}</p>
                <p className="eco-hero-amount">{eur(available)}</p>
                <div className="eco-hero-pills">
                  <span className="eco-pill eco-pill-in">+{eur(incomeReal)}</span>
                  <span className="eco-pill eco-pill-out">-{eur(monthTotal)}</span>
                </div>
                {view === 'global' && (() => {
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
              <select name="paidBy" defaultValue={me}>{adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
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

      <section className="card">
        <h2>🤝 {t('exp.balances')}</h2>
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

      <section className="card">
        <h2>🧾 {t('exp.recent')}</h2>
        {visibleExpenses.length === 0 ? <EmptyState text={t('exp.none')}>{canCreate && <a href="#nuevo" className="button">+ {t('exp.firstCta')}</a>}</EmptyState> : (
          <ul className="list">
            {(() => {
              // En la vista global, se agrupan primero los del hogar y luego los personales
              // (en vez de mezclados con solo una etiqueta), para llevar las dos cuentas por
              // separado de un vistazo; en las vistas filtradas (Personal/Hogar) no hace falta.
              const ordered = view === 'global'
                ? [...visibleExpenses].sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'shared' ? -1 : 1))
                : visibleExpenses;
              let lastScope: 'shared' | 'personal' | null = null;
              return ordered.slice(0, 50).map((e) => {
                const groupHeader = view === 'global' && e.scope !== lastScope ? (
                  <li key={`g-${e.scope}`} className="eco-group-header">
                    {e.scope === 'shared' ? `🏠 ${t('exp.scope.shared')}` : `🙋 ${t('exp.scope.personal')}`}
                  </li>
                ) : null;
                lastScope = e.scope;
                return [
                  groupHeader,
                  <li key={e.id}>
                <div>
                  <span aria-hidden="true">{CAT_ICON[e.category]}</span> <strong>{e.description}</strong> <span className="badge">{t(`exp.cat.${e.category}`)}</span>
                  {e.scope === 'personal' && <span className="badge">{t('exp.scope.personal')}</span>}
                  {e.kind === 'fixed' && <span className="badge">{t('exp.kind.fixed')}</span>}
                  {' · '}{eur(e.amount_cents)}
                </div>
                <small>
                  {dfmt.format(new Date(`${e.spent_on}T12:00:00Z`))}
                  {e.scope === 'shared'
                    ? <> · {t('exp.paidBy', { name: name(e.paid_by) })} · {t('exp.splitIn', { n: shares.filter((s) => s.expense_id === e.id).length })}</>
                    : null}
                </small>
                {(e.created_by === me || canEdit) && (
                  <>
                    <details>
                      <summary aria-label={t('exp.editFor', { name: e.description })}>{t('exp.edit')}</summary>
                      <form action={updateExpense}>{h(e.id)}
                        <label>{t('exp.fDesc')}<input name="description" defaultValue={e.description} required maxLength={120} /></label>
                        <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" defaultValue={(e.amount_cents / 100).toFixed(2).replace('.', ',')} required maxLength={20} /></label>
                        <label>{t('exp.fCategory')}
                          <select name="category" defaultValue={e.category}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`exp.cat.${c}`)}</option>)}</select>
                        </label>
                        <label>{t('exp.fScope')}
                          <select name="scope" defaultValue={e.scope}>{EXPENSE_SCOPES.map((s) => <option key={s} value={s}>{t(`exp.scope.${s}`)}</option>)}</select>
                        </label>
                        <label>{t('exp.fKind')}
                          <select name="kind" defaultValue={e.kind}>{EXPENSE_KINDS.map((k) => <option key={k} value={k}>{t(`exp.kind.${k}`)}</option>)}</select>
                        </label>
                        <label>{t('exp.fDate')}<input type="date" name="date" defaultValue={e.spent_on} max={today} required /></label>
                        <label>{t('exp.fPaidBy')}
                          <select name="paidBy" defaultValue={e.paid_by}>{adults.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                        </label>
                        <fieldset><legend>{t('exp.fSplit')}</legend>
                          <p><small>{t('exp.fSplitHint')}</small></p>
                          {adults.map((m) => (
                            <label key={m.user_id} className="check">
                              <input type="checkbox" name="participants" value={m.user_id}
                                defaultChecked={shares.some((s) => s.expense_id === e.id && s.user_id === m.user_id)} />{m.display_name}
                            </label>
                          ))}
                        </fieldset>
                        <label>{t('exp.fSplitMode')}
                          <select name="splitMode" defaultValue="equal">
                            <option value="equal">{t('exp.splitEqual')}</option>
                            <option value="custom">{t('exp.splitCustom')}</option>
                          </select>
                        </label>
                        <details className="section"><summary>{t('exp.splitCustomDetails')}</summary>
                          <p><small>{t('exp.splitCustomHint')}</small></p>
                          {adults.map((m) => {
                            const sh = shares.find((s) => s.expense_id === e.id && s.user_id === m.user_id);
                            return (
                              <label key={m.user_id}>{m.display_name}
                                <input name={`share_${m.user_id}`} inputMode="decimal" maxLength={20}
                                  defaultValue={sh ? (sh.share_cents / 100).toFixed(2).replace('.', ',') : ''} />
                              </label>
                            );
                          })}
                        </details>
                        <button className="button small" type="submit">{t('exp.save')}</button>
                      </form>
                    </details>
                    <form action={deleteExpense} className="inline">{h(e.id)}<button data-confirm={t('confirm.sure')} className="link" type="submit" aria-label={t('exp.deleteFor', { name: e.description })}>{t('exp.delete')}</button></form>
                  </>
                )}
                  </li>,
                ];
              });
            })()}
          </ul>
        )}
      </section>


      {(canViewIncome || canCreateIncome) && (
        <section className="card">
          <h2>💶 {t('inc.title')}</h2>
          <p><small>{t('inc.intro')}</small></p>
          {visibleIncomes.length === 0 ? (
            <EmptyState text={t('inc.none')}>{canCreateIncome && <a href="#nuevo-ingreso" className="button">+ {t('inc.firstCta')}</a>}</EmptyState>
          ) : (
            <ul className="list">
              {visibleIncomes.map((i) => (
                <li key={i.id}>
                  <div>
                    <strong>{i.name}</strong>{' '}
                    <span className="badge">{t(`inc.status.${i.status}`)}</span>{' '}
                    <span className="badge">{t(`inc.freq.${i.frequency}`)}</span>
                    {i.scope === 'shared' && <span className="badge">{t('exp.scope.shared')}</span>}
                    {' · '}<span className="money-in">{eur(i.amount_cents)}</span>
                  </div>
                  <small>{dfmt.format(new Date(`${i.expected_on}T12:00:00Z`))}{i.scope === 'shared' ? <> · {name(i.owner_id)}</> : null}</small>
                  {(i.created_by === me || i.owner_id === me || canEditIncome) && (
                    <>
                      {i.status !== 'recibido' && (
                        <form action={setIncomeStatus} className="inline">{h()}
                          <input type="hidden" name="id" value={i.id} /><input type="hidden" name="status" value="recibido" />
                          <button className="button small" type="submit" aria-label={t('inc.markReceivedFor', { name: i.name })}>{t('inc.markReceived')}</button>
                        </form>
                      )}
                      <details>
                        <summary aria-label={t('exp.editFor', { name: i.name })}>{t('exp.edit')}</summary>
                        <form action={updateIncome}>{h()}
                          <input type="hidden" name="id" value={i.id} />
                          <label>{t('inc.fName')}<input name="name" defaultValue={i.name} required maxLength={120} /></label>
                          <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" defaultValue={(i.amount_cents / 100).toFixed(2).replace('.', ',')} required maxLength={20} /></label>
                          <label>{t('exp.fScope')}
                            <select name="scope" defaultValue={i.scope}>{EXPENSE_SCOPES.map((s) => <option key={s} value={s}>{t(`exp.scope.${s}`)}</option>)}</select>
                          </label>
                          <label>{t('inc.fFreq')}
                            <select name="frequency" defaultValue={i.frequency}>{INCOME_FREQUENCIES.map((f) => <option key={f} value={f}>{t(`inc.freq.${f}`)}</option>)}</select>
                          </label>
                          <label>{t('inc.fDate')}<input type="date" name="date" defaultValue={i.expected_on} required /></label>
                          <button className="button small" type="submit">{t('exp.save')}</button>
                        </form>
                      </details>
                      <form action={deleteIncome} className="inline">{h(i.id)}<button data-confirm={t('confirm.sure')} className="link" type="submit" aria-label={t('exp.deleteFor', { name: i.name })}>{t('exp.delete')}</button></form>
                    </>
                  )}
                </li>
              ))}
            </ul>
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
