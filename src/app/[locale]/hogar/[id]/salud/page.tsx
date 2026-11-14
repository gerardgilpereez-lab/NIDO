import { getTranslations, setRequestLocale } from 'next-intl/server';
import HouseholdTabs from '@/components/HouseholdTabs';
import TimesPicker from '@/components/TimesPicker';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { dayKeyOf } from '@/lib/dates';
import { dosesForDay, type DoseLog, type Level } from '@/lib/health';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { HEALTH_KINDS } from '@/lib/validation';
import { addHealthItem, grantHealth, logDose, revokeHealth, stopHealthItem, updateHealthItem } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Item = { id: string; subject_user_id: string | null; subject_managed_id: string | null; kind: string; title: string; detail: string | null; dose: string | null; times: string[]; status: string };
type Grant = { id: string; grantee_id: string; subject_user_id: string | null; subject_managed_id: string | null; level: 'view' | 'log' | 'manage' };
const LV: Record<string, Level> = { view: 1, log: 2, manage: 3 };

export default async function HealthPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const { supabase, me, members, myRole, overrides, household, tz } = await loadHouseholdContext(locale, id);
  const isAdmin = myRole === 'owner' || myRole === 'administrator';
  const { data: mr } = await supabase.from('managed_profiles').select('id, name').eq('household_id', id).is('archived_at', null);
  const managed = (mr ?? []) as Array<{ id: string; name: string }>;
  const { data: ir } = await supabase.from('health_items').select('id, subject_user_id, subject_managed_id, kind, title, detail, dose, times, status')
    .eq('household_id', id).order('created_at');
  const items = (ir ?? []) as Item[];
  const { data: gr } = await supabase.from('health_grants').select('id, grantee_id, subject_user_id, subject_managed_id, level').eq('household_id', id);
  const grants = (gr ?? []) as Grant[];
  const itemIds = items.map((i) => i.id);
  const today = dayKeyOf(new Date(), tz);
  const { data: lr } = itemIds.length ? await supabase.from('medication_logs').select('item_id, dose_date, slot, status').in('item_id', itemIds).gte('dose_date', today) : { data: [] };
  const logs = (lr ?? []) as DoseLog[];

  const subjects = [
    ...members.filter((m) => ['owner', 'administrator', 'adult', 'teen'].includes(m.role)).map((m) => ({ key: `u:${m.user_id}`, user: m.user_id, managed: null as string | null, name: m.display_name })),
    ...managed.map((m) => ({ key: `m:${m.id}`, user: null as string | null, managed: m.id, name: m.name })),
  ];
  const levelOf = (s: { user: string | null; managed: string | null }): Level => {
    if (isAdmin) return 3;
    if (s.user === me && (myRole === 'adult' || myRole === 'teen')) return 3;
    const g = grants.find((x) => x.grantee_id === me && x.subject_user_id === s.user && x.subject_managed_id === s.managed);
    const granted: Level = g ? LV[g.level] : 0;
    // Los adultos se ven entre sí (solo lectura); una concesión mayor prevalece.
    const adultView = myRole === 'adult'
      && (s.managed !== null || ['owner', 'administrator', 'adult'].includes(members.find((m) => m.user_id === s.user)?.role ?? ''));
    return Math.max(granted, adultView ? 1 : 0) as Level;
  };
  const visible = subjects.map((s) => ({ ...s, level: levelOf(s) })).filter((s) => s.level >= 1);
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const uname = (u: string) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const subjName = (g: Grant) => g.subject_user_id ? uname(g.subject_user_id) : managed.find((m) => m.id === g.subject_managed_id)?.name ?? '—';
  const h = (rid?: string) => (
    <>
      <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="salud" />
      {rid && <input type="hidden" name="id" value={rid} />}
    </>
  );
  const manageable = visible.filter((s) => s.level >= 3);
  const editForm = (i: Item) => (
    <details>
      <summary>{t('health.edit')}</summary>
      <form action={updateHealthItem}>{h(i.id)}
        <label>{t('health.fTitle')}<input name="title" defaultValue={i.title} required maxLength={120} /></label>
        <label>{t('health.fDetail')}<input name="detail" defaultValue={i.detail ?? ''} maxLength={1000} /></label>
        {i.kind === 'medication' && (
          <>
            <label>{t('health.fDose')}<input name="dose" defaultValue={i.dose ?? ''} maxLength={80} /></label>
            <label>{t('health.fTimes')}<input name="times" defaultValue={i.times.join(', ')} maxLength={80} placeholder="08:00, 20:00" /></label>
          </>
        )}
        <button className="button small" type="submit">{t('health.saveChanges')}</button>
      </form>
    </details>
  );

  return (
    <>
      <p><Link href="/panel">← {t('hogar.back')}</Link></p>
      <HouseholdTabs id={id} current="salud" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('health.title')}</h1>
        <p className="sub">{household.name}</p>
        <p><small>{t('health.intro')}</small></p>
        {err && <p role="alert" className="error">{t(`errors.${err}`)}</p>}
        {inf && <p role="status" className="info">{t(`messages.${inf}`)}</p>}
        {visible.length === 0 && <p>{t('health.noAccess')}</p>}
      </section>

      {visible.map((s) => {
        const mine = items.filter((i) => i.subject_user_id === s.user && i.subject_managed_id === s.managed);
        const meds = mine.filter((i) => i.kind === 'medication');
        const others = mine.filter((i) => i.kind !== 'medication');
        return (
          <section className="card" key={s.key}>
            <h2>{s.user === me ? t('health.selfLabel', { name: s.name }) : s.name}</h2>
            {mine.length === 0 && <p><small>{t('health.none')}</small></p>}
            {others.length > 0 && (
              <ul className="list">
                {others.map((i) => (
                  <li key={i.id}>
                    <div><span className="badge">{t(`health.kind.${i.kind}`)}</span> <strong>{i.title}</strong></div>
                    {i.detail && <small>{i.detail}</small>}
                    {i.status === 'active' && s.level >= 3 && editForm(i)}
                  </li>
                ))}
              </ul>
            )}
            {meds.length > 0 && <h3>{t('health.meds')}</h3>}
            <ul className="list">
              {meds.map((i) => {
                const slots = dosesForDay(i, today, logs);
                return (
                  <li key={i.id} className={i.status === 'stopped' ? 'done' : undefined}>
                    <div><strong>{i.title}</strong>{i.dose ? ` · ${i.dose}` : ''} {i.status === 'stopped' && <span className="badge">{t('health.stopped')}</span>}</div>
                    {i.detail && <small>{i.detail}</small>}
                    {i.status === 'active' && i.times.length === 0 && <small>{t('health.asNeeded')}</small>}
                    {i.status === 'active' && slots.map((d) => (
                      <div className="inline" key={d.slot}>
                        <span>{d.slot}</span>
                        {d.state === 'pending' ? (s.level >= 2 ? (
                          <form action={logDose} className="inline">{h(i.id)}
                            <input type="hidden" name="slot" value={d.slot} /><input type="hidden" name="date" value={today} />
                            <button className="button small" name="status" value="given" type="submit">{t('health.give')}</button>
                            <button className="button small danger" name="status" value="skipped" type="submit">{t('health.skip')}</button>
                          </form>
                        ) : <span className="badge">{t('health.pending')}</span>) : <span className="badge">{t(`health.${d.state}`)}</span>}
                      </div>
                    ))}
                    {i.status === 'active' && i.times.length === 0 && s.level >= 2 && (
                      <form action={logDose} className="inline">{h(i.id)}
                        <input type="hidden" name="slot" value="prn" /><input type="hidden" name="date" value={today} />
                        <button className="button small" name="status" value="given" type="submit">{t('health.give')}</button>
                      </form>
                    )}
                    {i.status === 'active' && s.level >= 3 && editForm(i)}
                    {i.status === 'active' && s.level >= 3 && (
                      <form action={stopHealthItem} className="inline">{h(i.id)}<button data-confirm={t('confirm.sure')} className="link" type="submit">{t('health.stop')}</button></form>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {manageable.length > 0 && (
        <section className="card">
          <h2>{t('health.add')}</h2>
          <form action={addHealthItem}>{h()}
            <label>{t('health.fSubject')}
              <select name="subject" defaultValue={manageable[0].key}>{manageable.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select>
            </label>
            <label>{t('health.fKind')}
              <select name="kind" defaultValue="medication">{HEALTH_KINDS.map((k) => <option key={k} value={k}>{t(`health.kind.${k}`)}</option>)}</select>
            </label>
            <label>{t('health.fTitle')}<input name="title" required maxLength={120} /></label>
            <div className="med-only">
              <label>{t('health.fDose')}<input name="dose" maxLength={80} /></label>
              <TimesPicker name="times" label={t('health.fTimes')} addLabel={t('health.addTime')} />
            </div>
            <details>
              <summary>{t('health.moreOptions')}</summary>
              <label>{t('health.fDetail')}<input name="detail" maxLength={1000} /></label>
            </details>
            <button className="button" type="submit">{t('health.save')}</button>
          </form>
        </section>
      )}

      {isAdmin && (
        <section className="card">
          <h2>{t('health.access')}</h2>
          <p><small>{t('health.accessIntro')}</small></p>
          {grants.length === 0 ? <p>{t('health.noGrants')}</p> : (
            <ul className="list">
              {grants.map((g) => (
                <li key={g.id}>
                  <div><strong>{uname(g.grantee_id)}</strong> → {subjName(g)} <span className="badge">{t(`health.lv.${g.level}`)}</span></div>
                  <form action={revokeHealth} className="inline">{h(g.id)}<button data-confirm={t('confirm.sure')} className="link" type="submit">{t('health.revoke')}</button></form>
                </li>
              ))}
            </ul>
          )}
          <form action={grantHealth}>{h()}
            <label>{t('health.grantee')}
              <select name="grantee" required>{members.filter((m) => m.user_id !== me).map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
            </label>
            <label>{t('health.fSubject')}
              <select name="subject">{subjects.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select>
            </label>
            <label>{t('health.level')}
              <select name="level" defaultValue="log">{(['view', 'log', 'manage'] as const).map((l) => <option key={l} value={l}>{t(`health.lv.${l}`)}</option>)}</select>
            </label>
            <button className="button" type="submit">{t('health.grant')}</button>
          </form>
        </section>
      )}
    </>
  );
}
