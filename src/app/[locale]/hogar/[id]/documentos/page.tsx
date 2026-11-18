import Toast from '@/components/Toast';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { FEATURES } from '@/lib/features';
import DocTitleFill from '@/components/DocTitleFill';
import HashDetails from '@/components/HashDetails';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { addDays, dayKeyOf } from '@/lib/dates';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import { CONTRACT_CATEGORIES, DOC_CATEGORIES, INCOME_FREQUENCIES } from '@/lib/validation';
import { deleteDocument, uploadDocument } from '../../documents-actions';
import { cancelContract, createContract, payContract, updateContract } from '../../contracts-actions';

// Icono por categoría de contrato, solo presentación (sección 15 de la especificación).
const CONTRACT_ICON: Record<string, string> = {
  insurance: '🛡️', rent: '🔑', mortgage: '🏠', utility: '💡', subscription: '🔁', other: '📄',
};

export const dynamic = 'force-dynamic';
type Doc = { id: string; title: string; category: string; visibility: string; expires_on: string | null; uploaded_by: string | null; size_bytes: number };
type Contract = {
  id: string; name: string; category: string; provider: string | null; amount_cents: number; frequency: string;
  renews_on: string; notice_days: number | null; document_id: string | null; created_by: string | null;
};

export default async function DocumentsPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string }> }) {
  if (!FEATURES.documents) notFound();
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const { supabase, me, members, myRole, overrides, household, tz } = await loadHouseholdContext(locale, id);
  const canCreate = can(myRole, 'documents', 'create', overrides);
  const canEdit = can(myRole, 'documents', 'edit', overrides);
  const canDownload = can(myRole, 'documents', 'download', overrides);
  const canViewContracts = can(myRole, 'contracts', 'view', overrides);
  const canCreateContracts = can(myRole, 'contracts', 'create', overrides);
  const canEditContracts = can(myRole, 'contracts', 'edit', overrides);
  const canConfirmContracts = can(myRole, 'contracts', 'confirm', overrides);
  const { data } = can(myRole, 'documents', 'view', overrides)
    ? await supabase.from('documents').select('id, title, category, visibility, expires_on, uploaded_by, size_bytes').eq('household_id', id).eq('status', 'active').order('created_at', { ascending: false })
    : { data: [] };
  const docs = (data ?? []) as Doc[];
  const { data: cr } = canViewContracts
    ? await supabase.from('contracts')
      .select('id, name, category, provider, amount_cents, frequency, renews_on, notice_days, document_id, created_by')
      .eq('household_id', id).eq('status', 'active').order('renews_on', { ascending: true })
    : { data: [] };
  const contracts = ((cr ?? []) as Contract[]).map((c) => ({ ...c, amount_cents: Number(c.amount_cents) }));
  const today = dayKeyOf(new Date(), tz);
  const soon = addDays(today, 30);
  const who = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const eur = (c: number) => money.format(c / 100);
  const dfmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const noticeFrom = (renewsOn: string, noticeDays: number | null) => (noticeDays == null ? null : addDays(renewsOn, -noticeDays));
  const hh = <><input type="hidden" name="household" value={id} /></>;

  return (
    <>
      <p className="backlink"><Link href="/panel">← {t('hogar.back')}</Link></p>
      <HouseholdTabs id={id} current="documentos" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('docs.title')}</h1>
        <p className="sub">{household.name}</p>
        <p><small>{t('docs.intro')}</small></p>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {docs.length === 0 ? <p>{t('docs.none')}</p> : (
          <ul className="list">
            {docs.map((d) => (
              <li key={d.id}>
                <div><strong>{d.title}</strong> <span className="badge">{t(`docs.cat.${d.category}`)}</span>{d.visibility === 'private' && <span className="badge">{t('docs.private')}</span>}</div>
                <small>{who(d.uploaded_by)} · {kb(Number(d.size_bytes))}{d.expires_on ? ` · ${t('docs.expires', { date: d.expires_on })}` : ''}</small>
                {d.expires_on && d.expires_on < today && <span className="warn">⚠ {t('docs.expired')}</span>}
                {d.expires_on && d.expires_on >= today && d.expires_on <= soon && <span className="warn">⚠ {t('docs.expiring')}</span>}
                <div className="inline">
                  {canDownload && <a className="button small" href={`/${locale}/hogar/${id}/documentos/${d.id}`}>{t('docs.download')}</a>}
                  {(d.uploaded_by === me || (canEdit && d.visibility === 'household')) && (
                    <form action={deleteDocument} className="inline">{hh}<input type="hidden" name="id" value={d.id} /><button data-confirm={t('confirm.sure')} className="link" type="submit">{t('docs.delete')}</button></form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {canCreate && (
        <section className="card">
          <HashDetails id="nuevo-doc" className="section"><summary>{t('docs.new')}</summary>
          <form action={uploadDocument}>{hh}<DocTitleFill />
            <label>{t('docs.fFile')}<input type="file" name="file" required accept="application/pdf,image/jpeg,image/png,image/webp,.docx" /></label>
            <label>{t('docs.fTitle')}<input name="title" required maxLength={120} /></label>
            <label>{t('docs.fCategory')}
              <select name="category" defaultValue="other">{DOC_CATEGORIES.map((c) => <option key={c} value={c}>{t(`docs.cat.${c}`)}</option>)}</select>
            </label>
            <QuickDate name="expires" direction="expiry" label={t('docs.fExpires')} labels={ql} />
            <details>
              <summary>{t('docs.moreOptions')}</summary>
              <label>{t('docs.fVisibility')}
                <select name="visibility" defaultValue="household"><option value="household">{t('docs.vHousehold')}</option><option value="private">{t('docs.vPrivate')}</option></select>
              </label>
            </details>
            <button className="button" type="submit">{t('docs.upload')}</button>
          </form>
        </HashDetails>
        </section>
      )}

      {canViewContracts && (
        <div className="eco">
        <section className="card">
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
                            <label>{t('contracts.fDocument')}
                              <select name="document" defaultValue={ct.document_id ?? ''}>
                                <option value="">{t('contracts.noDocument')}</option>
                                {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                              </select>
                            </label>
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
                <label>{t('contracts.fDocument')}
                  <select name="document" defaultValue="">
                    <option value="">{t('contracts.noDocument')}</option>
                    {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                </label>
                <button className="button" type="submit">{t('contracts.create')}</button>
              </form>
            </HashDetails>
          )}
        </section>
        </div>
      )}
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('docs.title') };
}
