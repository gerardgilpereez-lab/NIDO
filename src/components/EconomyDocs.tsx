import DocTitleFill from '@/components/DocTitleFill';
import HashDetails from '@/components/HashDetails';
import QuickDate from '@/components/QuickDate';
import SubmitButton from '@/components/SubmitButton';
import { addDays, dayKeyOf } from '@/lib/dates';
import { quickLabels } from '@/lib/quick-labels';
import { ECON_DOC_CATEGORIES } from '@/lib/validation';
import { deleteDocument, uploadDocument } from '@/app/[locale]/hogar/documents-actions';
import type { SupabaseClient } from '@supabase/supabase-js';

type Doc = { id: string; title: string; category: string; visibility: string; expires_on: string | null; uploaded_by: string | null; size_bytes: number };
type T = (key: string, values?: Record<string, string | number>) => string;

/** Pestaña «Seguros y papeles» de Economía: reutiliza el almacén de documentos, solo con categorías económicas. */
export default async function EconomyDocs({ supabase, id, me, locale, tz, t, canCreate, canEdit, canDownload, members }: {
  supabase: SupabaseClient; id: string; me: string; locale: string; tz: string; t: T;
  canCreate: boolean; canEdit: boolean; canDownload: boolean; members: { user_id: string; display_name: string }[];
}) {
  const { data } = await supabase.from('documents')
    .select('id, title, category, visibility, expires_on, uploaded_by, size_bytes')
    .eq('household_id', id).eq('status', 'active').in('category', [...ECON_DOC_CATEGORIES]).order('created_at', { ascending: false });
  const docs = (data ?? []) as Doc[];
  const today = dayKeyOf(new Date(), tz);
  const soon = addDays(today, 30);
  const who = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const insurance = docs.filter((d) => d.category === 'insurance');
  const papers = docs.filter((d) => d.category !== 'insurance');
  const expired = docs.filter((d) => d.expires_on && d.expires_on < today).length;
  const expiring = docs.filter((d) => d.expires_on && d.expires_on >= today && d.expires_on <= soon).length;
  const ql = quickLabels(t as never);

  const row = (d: Doc) => {
    const late = d.expires_on && d.expires_on < today;
    const near = d.expires_on && d.expires_on >= today && d.expires_on <= soon;
    return (
      <li key={d.id} className="plan-item-li">
        <HashDetails id={`d-${d.id}`} className="plan-item">
          <summary className="plan-line">
            <span className="plan-name">{d.title}{d.visibility === 'private' && <small> · {t('docs.private')}</small>}</span>
            {d.expires_on && <span className={`plan-due${late ? ' plan-due-late' : near ? ' plan-due-soon' : ''}`}>{late ? '⚠ ' : near ? '⏰ ' : ''}{d.expires_on}</span>}
          </summary>
          <div className="plan-edit">
            <p><small>{t(`docs.cat.${d.category}`)} · {who(d.uploaded_by)} · {kb(Number(d.size_bytes))}{d.expires_on ? ` · ${late ? t('docs.expired') : t('plan.docs.renews', { date: d.expires_on })}` : ''}</small></p>
            <div className="inline">
              {canDownload && <a className="button small" href={`/${locale}/hogar/${id}/documentos/${d.id}`}>{t('docs.download')}</a>}
              {(d.uploaded_by === me || (canEdit && d.visibility === 'household')) && (
                <form action={deleteDocument}>
                  <input type="hidden" name="household" value={id} /><input type="hidden" name="return" value="economia" /><input type="hidden" name="id" value={d.id} />
                  <button className="plan-delete" type="submit" data-confirm={t('plan.confirmDelete', { name: d.title })}>🗑 {t('docs.delete')}</button>
                </form>
              )}
            </div>
          </div>
        </HashDetails>
      </li>
    );
  };

  return (
    <>
      <section className="plan-kpis">
        <div className="plan-kpi"><small>{t('plan.docs.insurance')}</small><strong>{insurance.length}</strong><small>&nbsp;</small></div>
        <div className="plan-kpi"><small>{t('plan.docs.papers')}</small><strong>{papers.length}</strong><small>&nbsp;</small></div>
        <div className={`plan-kpi${expired > 0 ? ' plan-kpi-bad' : expiring > 0 ? ' plan-kpi-warn' : ' plan-kpi-good'}`}>
          <small>{t('plan.docs.kpiDue')}</small><strong>{expired + expiring}</strong><small>{expired > 0 ? t('docs.expired') : expiring > 0 ? t('docs.expiring') : '✓'}</small>
        </div>
      </section>
      <div className="plan-cols">
        <section className="card">
          <h2>{t('plan.docs.insurance')}</h2>
          {insurance.length === 0 ? <p><small>{t('plan.docs.emptyInsurance')}</small></p> : <ul className="plan-list">{insurance.map(row)}</ul>}
        </section>
        <section className="card">
          <h2>{t('plan.docs.papers')}</h2>
          {papers.length === 0 ? <p><small>{t('plan.docs.emptyPapers')}</small></p> : <ul className="plan-list">{papers.map(row)}</ul>}
        </section>
      </div>
      {canCreate && (
        <section className="card">
          <HashDetails id="nuevo-doc" className="plan-add"><summary>＋ {t('plan.docs.add')}</summary>
            <form action={uploadDocument} className="form">
              <input type="hidden" name="household" value={id} /><input type="hidden" name="return" value="economia" /><DocTitleFill />
              <label>{t('docs.fFile')}<input type="file" name="file" required accept="application/pdf,image/jpeg,image/png,image/webp,.docx" /></label>
              <label>{t('docs.fTitle')}<input name="title" required maxLength={120} /></label>
              <label>{t('docs.fCategory')}
                <select name="category" defaultValue="insurance">{ECON_DOC_CATEGORIES.map((c) => <option key={c} value={c}>{t(`docs.cat.${c}`)}</option>)}</select>
              </label>
              <QuickDate name="expires" direction="expiry" label={t('plan.docs.fRenews')} labels={ql} />
              <label>{t('docs.fVisibility')}
                <select name="visibility" defaultValue="household"><option value="household">{t('docs.vHousehold')}</option><option value="private">{t('docs.vPrivate')}</option></select>
              </label>
              <SubmitButton>{t('docs.upload')}</SubmitButton>
            </form>
          </HashDetails>
        </section>
      )}
    </>
  );
}
