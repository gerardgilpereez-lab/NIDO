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
import { DOC_CATEGORIES } from '@/lib/validation';
import { deleteDocument, uploadDocument } from '../../documents-actions';

export const dynamic = 'force-dynamic';
type Doc = { id: string; title: string; category: string; visibility: string; expires_on: string | null; uploaded_by: string | null; size_bytes: number };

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
  const { data } = can(myRole, 'documents', 'view', overrides)
    ? await supabase.from('documents').select('id, title, category, visibility, expires_on, uploaded_by, size_bytes').eq('household_id', id).eq('status', 'active').order('created_at', { ascending: false })
    : { data: [] };
  const docs = (data ?? []) as Doc[];
  const today = dayKeyOf(new Date(), tz);
  const soon = addDays(today, 30);
  const who = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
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
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('docs.title') };
}
