import { getTranslations, setRequestLocale } from 'next-intl/server';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import { Link } from '@/i18n/navigation';
import { ASSIGNABLE_ROLES, loadHouseholdContext } from '@/lib/context';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import { createResponsibility, updateResponsibility } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Resp = { id: string; title: string; notes: string | null; owner_id: string; backup_id: string | null; frequency: string; next_review: string | null; weekdays: number[] };
const FREQS = ['ongoing', 'daily', 'weekly', 'monthly', 'yearly'] as const;

export default async function ResponsibilitiesPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const { supabase, members, myRole, overrides, household } = await loadHouseholdContext(locale, id);
  const canCreate = can(myRole, 'tasks', 'create', overrides);
  const canEdit = can(myRole, 'tasks', 'edit', overrides);
  const { data } = await supabase.from('responsibilities')
    .select('id, title, notes, owner_id, backup_id, frequency, next_review, weekdays').eq('household_id', id).eq('status', 'active').order('title');
  const list = (data ?? []) as Resp[];
  const assignable = members.filter((m) => ASSIGNABLE_ROLES.includes(m.role));
  const name = (uid: string | null) => members.find((m) => m.user_id === uid)?.display_name ?? '—';
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const h = (rid?: string) => (
    <>
      <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="responsabilidades" />
      {rid && <input type="hidden" name="id" value={rid} />}
    </>
  );
  const today = new Date().toISOString().slice(0, 10);
  // 1 = lunes ... 7 = domingo (el 1 de enero de 2024 fue lunes)
  const dayName = (n: number, style: 'short' | 'long') => new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, n)));
  const dayBoxes = (selected: number[]) => (
    <fieldset><legend>{t('resp.weekdays')}</legend>
      {[1, 2, 3, 4, 5, 6, 7].map((n) => (
        <label key={n} className="check"><input type="checkbox" name="weekdays" value={n} defaultChecked={selected.includes(n)} />{dayName(n, 'short')}</label>
      ))}
    </fieldset>
  );

  return (
    <>
      <p><Link href="/panel">← {t('hogar.back')}</Link></p>
      <HouseholdTabs id={id} current="responsabilidades" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('resp.title')}</h1>
        <p className="sub">{household.name}</p>
        <p><small>{t('resp.intro')}</small></p>
        {err && <p role="alert" className="error">{t(`errors.${err}`)}</p>}
        {inf && <p role="status" className="info">{t(`messages.${inf}`)}</p>}
        {list.length === 0 ? <p>{t('resp.none')}</p> : (
          <ul className="list">
            {list.map((r) => (
              <li key={r.id}>
                <div><strong>{r.title}</strong> <span className="badge">{r.weekdays.length ? r.weekdays.map((n) => dayName(n, 'long')).join(', ') : t(`resp.freq.${r.frequency}`)}</span></div>
                <small>{t('resp.owner')}: {name(r.owner_id)}{r.backup_id ? ` · ${t('resp.backup')}: ${name(r.backup_id)}` : ` · ${t('resp.noBackup')}`}{r.next_review ? ` · ${t('resp.review')}: ${r.next_review}` : ''}</small>
                {!r.backup_id && <span className="warn">⚠ {t('resp.noBackup')}</span>}
                {r.next_review && r.next_review < today && <span className="warn">⚠ {t('resp.reviewDue')}</span>}
                {r.notes && <p>{r.notes}</p>}
                {canEdit && (
                  <details>
                    <summary>{t('tasks.manage')}</summary>
                    <form action={updateResponsibility}>{h(r.id)}
                      <label>{t('resp.owner')}
                        <select name="owner" defaultValue={r.owner_id}>{assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                      </label>
                      <label>{t('resp.backup')}
                        <select name="backup" defaultValue={r.backup_id ?? ''}><option value="">—</option>{assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                      </label>
                      {dayBoxes(r.weekdays)}
                      <label>{t('resp.review')}<input type="date" name="nextReview" defaultValue={r.next_review ?? ''} /></label>
                      <label className="check"><input type="checkbox" name="archived" />{t('resp.archive')}</label>
                      <button className="button small" type="submit">{t('cal.save')}</button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {canCreate && (
        <section className="card">
          <h2>{t('resp.new')}</h2>
          <form action={createResponsibility}>{h()}
            <label>{t('tasks.fTitle')}<input name="title" required maxLength={120} /></label>
            <label>{t('tasks.fNotes')}<input name="notes" maxLength={2000} /></label>
            <label>{t('resp.owner')}
              <select name="owner" required defaultValue="">{<option value="" disabled>—</option>}{assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
            </label>
            <label>{t('resp.fFreq')}
              <select name="frequency" defaultValue="ongoing">{FREQS.map((f) => <option key={f} value={f}>{t(`resp.freq.${f}`)}</option>)}</select>
            </label>
            {dayBoxes([])}
            <details>
              <summary>{t('resp.moreOptions')}</summary>
              <label>{t('resp.backup')}
                <select name="backup" defaultValue=""><option value="">—</option>{assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
              </label>
              <QuickDate name="nextReview" direction="expiry" label={t('resp.review')} labels={ql} />
            </details>
            <button className="button" type="submit">{t('resp.create')}</button>
          </form>
        </section>
      )}
    </>
  );
}
