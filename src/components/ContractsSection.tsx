import { getTranslations } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import type { loadHouseholdContext } from '@/lib/context';
import { addDays, dayKeyOf } from '@/lib/dates';
import { FEATURES } from '@/lib/features';
import { can } from '@/lib/permissions';
import { CONTRACT_CATEGORIES, INCOME_FREQUENCIES } from '@/lib/validation';
import { cancelContract, createContract, payContract, updateContract } from '@/app/[locale]/hogar/contracts-actions';

type Ctx = Awaited<ReturnType<typeof loadHouseholdContext>>;
type Contract = {
  id: string; name: string; category: string; provider: string | null; amount_cents: number; frequency: string;
  renews_on: string; notice_days: number | null; document_id: string | null; created_by: string | null;
};
// Icono por categoría de contrato, solo presentación.
const CONTRACT_ICON: Record<string, string> = {
  insurance: '🛡️', rent: '🔑', mortgage: '🏠', utility: '💡', subscription: '🔁', other: '📄',
};

/**
 * Contratos y seguros (alquiler, luz, seguros, suscripciones…) dentro de Economía: son gastos
 * fijos con fecha de renovación y preaviso. Antes vivían en Documentos, que está oculto.
 * El vínculo con un documento solo se ofrece si el módulo de documentos está activo.
 */
export default async function ContractsSection({ locale, id, ctx }: { locale: string; id: string; ctx: Ctx }) {
  const t = await getTranslations();
  const { supabase, me, myRole, overrides, tz } = ctx;
  const canViewContracts = can(myRole, 'contracts', 'view', overrides);
  if (!canViewContracts) return null;
  const canCreateContracts = can(myRole, 'contracts', 'create', overrides);
  const canEditContracts = can(myRole, 'contracts', 'edit', overrides);
  const canConfirmContracts = can(myRole, 'contracts', 'confirm', overrides);
  const { data: cr } = await supabase.from('contracts')
    .select('id, name, category, provider, amount_cents, frequency, renews_on, notice_days, document_id, created_by')
    .eq('household_id', id).eq('status', 'active').order('renews_on', { ascending: true });
  const contracts = ((cr ?? []) as Contract[]).map((c) => ({ ...c, amount_cents: Number(c.amount_cents) }));
  const { data: dr } = FEATURES.documents && can(myRole, 'documents', 'view', overrides)
    ? await supabase.from('documents').select('id, title').eq('household_id', id).eq('status', 'active').order('created_at', { ascending: false })
    : { data: [] };
  const docs = (dr ?? []) as Array<{ id: string; title: string }>;
  const today = dayKeyOf(new Date(), tz);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const dfmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const noticeFrom = (renewsOn: string, noticeDays: number | null) => (noticeDays == null ? null : addDays(renewsOn, -noticeDays));
  const hh = <><input type="hidden" name="household" value={id} /></>;

  return (
        <section className="card" id="contratos">
          <h2>{t('contracts.title')}</h2>
          <p><small>{t('contracts.intro')}</small></p>
          {contracts.length === 0 ? (
            <p>{t('contracts.none')}</p>
          ) : (
            <ul className="list">
              {contracts.map((ct) => {
                const noticeOn = noticeFrom(ct.renews_on, ct.notice_days);
                const overdue = ct.renews_on < today;
                return (
                  <li key={ct.id} className={`eco-contract${overdue ? ' eco-contract-due' : ''}`}>
                    <div>
                      <span aria-hidden="true">{CONTRACT_ICON[ct.category]}</span>{' '}
                      <strong>{ct.name}</strong> <span className="badge">{t(`contracts.cat.${ct.category}`)}</span>{' '}
                      <span className="badge">{t(`inc.freq.${ct.frequency}`)}</span>{' · '}
                      <span className="money-out">{eur(ct.amount_cents)}</span>
                    </div>
                    <small>
                      {ct.provider ? `${ct.provider} · ` : ''}{t('contracts.renewsOn', { date: dfmt.format(new Date(`${ct.renews_on}T12:00:00Z`)) })}
                      {ct.document_id && ` · ${t('contracts.hasDocument')}`}
                    </small>
                    {ct.renews_on < today && <span className="warn">⚠ {t('contracts.due')}</span>}
                    {ct.renews_on >= today && noticeOn !== null && noticeOn <= today && (
                      <span className="warn">⚠ {t('contracts.noticeWindow')}</span>
                    )}
                    {(ct.created_by === me || canEditContracts || canConfirmContracts) && (
                      <div className="inline">
                        {canConfirmContracts && (
                          <form action={payContract} className="inline">{hh}<input type="hidden" name="id" value={ct.id} /><input type="hidden" name="recordExpense" value="yes" />
                            <button className="button small" type="submit">{t('contracts.markPaid')}</button>
                          </form>
                        )}
                        <details>
                          <summary>{t('exp.edit')}</summary>
                          <form action={updateContract}>{hh}<input type="hidden" name="id" value={ct.id} />
                            <label>{t('contracts.fName')}<input name="name" defaultValue={ct.name} required maxLength={120} /></label>
                            <label>{t('contracts.fProvider')}<input name="provider" defaultValue={ct.provider ?? ''} maxLength={120} /></label>
                            <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" defaultValue={(ct.amount_cents / 100).toFixed(2).replace('.', ',')} required maxLength={20} /></label>
                            <label>{t('contracts.fCategory')}
                              <select name="category" defaultValue={ct.category}>{CONTRACT_CATEGORIES.map((cg) => <option key={cg} value={cg}>{t(`contracts.cat.${cg}`)}</option>)}</select>
                            </label>
                            <label>{t('inc.fFreq')}
                              <select name="frequency" defaultValue={ct.frequency}>{INCOME_FREQUENCIES.map((f) => <option key={f} value={f}>{t(`inc.freq.${f}`)}</option>)}</select>
                            </label>
                            <label>{t('contracts.fRenewsOn')}<input type="date" name="renewsOn" defaultValue={ct.renews_on} required /></label>
                            <label>{t('contracts.fNoticeDays')}<input type="number" name="noticeDays" min={0} max={365} defaultValue={ct.notice_days ?? ''} /></label>
                            {docs.length > 0 ? (
                              <label>{t('contracts.fDocument')}
                                <select name="document" defaultValue={ct.document_id ?? ''}>
                                  <option value="">{t('contracts.noDocument')}</option>
                                  {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                                </select>
                              </label>
                            ) : <input type="hidden" name="document" value={ct.document_id ?? ''} />}
                            <button className="button small" type="submit">{t('exp.save')}</button>
                          </form>
                        </details>
                        <form action={cancelContract} className="inline">{hh}<input type="hidden" name="id" value={ct.id} />
                          <button data-confirm={t('confirm.sure')} className="link" type="submit">{t('contracts.cancel')}</button>
                        </form>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {canCreateContracts && (
            <HashDetails id="nuevo-contrato" className="section"><summary>{t('contracts.new')}</summary>
              <form action={createContract}>{hh}
                <label>{t('contracts.fName')}<input name="name" required maxLength={120} placeholder={t('contracts.fNamePlaceholder')} /></label>
                <label>{t('contracts.fProvider')}<input name="provider" maxLength={120} /></label>
                <label>{t('exp.fAmount')}<input name="amount" inputMode="decimal" required maxLength={20} placeholder="35,00" /></label>
                <label>{t('contracts.fCategory')}
                  <select name="category" defaultValue="insurance">{CONTRACT_CATEGORIES.map((cg) => <option key={cg} value={cg}>{t(`contracts.cat.${cg}`)}</option>)}</select>
                </label>
                <label>{t('inc.fFreq')}
                  <select name="frequency" defaultValue="monthly">{INCOME_FREQUENCIES.map((f) => <option key={f} value={f}>{t(`inc.freq.${f}`)}</option>)}</select>
                </label>
                <label>{t('contracts.fRenewsOn')}<input type="date" name="renewsOn" required /></label>
                <label>{t('contracts.fNoticeDays')}<input type="number" name="noticeDays" min={0} max={365} placeholder="30" /></label>
                {docs.length > 0 && (
                  <label>{t('contracts.fDocument')}
                    <select name="document" defaultValue="">
                      <option value="">{t('contracts.noDocument')}</option>
                      {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                    </select>
                  </label>
                )}
                <button className="button" type="submit">{t('contracts.create')}</button>
              </form>
            </HashDetails>
          )}
        </section>
  );
}
