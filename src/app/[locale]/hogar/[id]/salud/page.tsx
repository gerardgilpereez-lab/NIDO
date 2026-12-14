import Toast from '@/components/Toast';
import { InstantChoice } from '@/components/Instant';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import EmptyState from '@/components/EmptyState';
import HouseholdTabs from '@/components/HouseholdTabs';
import TimesPicker from '@/components/TimesPicker';
import { loadHouseholdContext } from '@/lib/context';
import { dayKeyOf } from '@/lib/dates';
import { dosesForDay, type DoseLog, type Level } from '@/lib/health';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { HEALTH_KINDS } from '@/lib/validation';
import { addHealthItem, checkinPerson, grantHealth, logDose, revokeHealth, savePersonCard, setMedStock, stopHealthItem, updateHealthItem } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Item = { id: string; subject_user_id: string | null; subject_managed_id: string | null; kind: string; title: string; detail: string | null; dose: string | null; times: string[]; status: string; stock_units: number | null };
type Card = { subject_user_id: string | null; subject_managed_id: string | null; contacts: string | null; doctor: string | null; insurance: string | null; emergency: string | null };
type Checkin = { subject_user_id: string | null; subject_managed_id: string | null; checked_by: string | null; checked_at: string };
type Grant = { id: string; grantee_id: string; subject_user_id: string | null; subject_managed_id: string | null; level: 'view' | 'log' | 'manage' };
const LV: Record<string, Level> = { view: 1, log: 2, manage: 3 };

export default async function HealthPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const { supabase, me, members, myRole, overrides, tz } = await loadHouseholdContext(locale, id);
  const isAdmin = myRole === 'owner' || myRole === 'administrator';
  const today = dayKeyOf(new Date(), tz);
  // Todo lo de la página se pide a la vez; los registros de hoy se acotan en la propia consulta (PERF-03).
  const [
    { data: mr }, { data: ir }, { data: gr }, { data: cr }, { data: kr }, { data: lr },
  ] = await Promise.all([
    supabase.from('managed_profiles').select('id, name').eq('household_id', id).is('archived_at', null),
    supabase.from('health_items').select('id, subject_user_id, subject_managed_id, kind, title, detail, dose, times, status, stock_units')
      .eq('household_id', id).order('created_at'),
    supabase.from('health_grants').select('id, grantee_id, subject_user_id, subject_managed_id, level').eq('household_id', id),
    supabase.from('person_cards').select('subject_user_id, subject_managed_id, contacts, doctor, insurance, emergency').eq('household_id', id),
    supabase.from('care_checkins').select('subject_user_id, subject_managed_id, checked_by, checked_at').eq('household_id', id).order('checked_at', { ascending: false }).limit(60),
    supabase.from('medication_logs').select('item_id, dose_date, slot, status')
      .eq('household_id', id).eq('dose_date', today).limit(2000),
  ]);
  const managed = (mr ?? []) as Array<{ id: string; name: string }>;
  const items = (ir ?? []) as Item[];
  const grants = (gr ?? []) as Grant[];
  const cards = (cr ?? []) as Card[];
  const checkins = (kr ?? []) as Checkin[];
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
  const fmtSeen = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: tz });
  const fmtSeenDay = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz });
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
      <HouseholdTabs id={id} current="salud" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('health.title')}</h1>
        <details className="section compact">
          <summary>{t('health.whoSees')}</summary>
          <p><small>{t('health.intro')}</small></p>
          <p><a className="button small ghost" href={`/api/health/export?household=${id}`}>{t('health.export')}</a></p>
        </details>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {visible.length === 0 && <p>{t('health.noAccess')}</p>}
      </section>

      {(() => {
        const activeMeds = items.filter((i) => i.kind === 'medication' && i.status === 'active');
        const slots = activeMeds.reduce((n, i) => n + i.times.length, 0);
        // Solo las franjas programadas de hoy: 0 es un 0 real, sin mínimo artificial.
        const given = activeMeds.reduce(
          (n, i) => n + dosesForDay(i, today, logs).filter((d) => d.state === 'given').length, 0,
        );
        if (!slots) return null;
        const pct = Math.min(100, Math.round((given / slots) * 20) * 5);
        return (
          <section className="card">
            <h2>{t('health.adherence')}</h2>
            <p><small>{t('health.adherenceHelp', { given, total: slots })}</small></p>
            <div className="meter" aria-hidden="true"><span className={`w${pct}`} /></div>
          </section>
        );
      })()}

      {visible.map((s) => {
        const mine = items.filter((i) => i.subject_user_id === s.user && i.subject_managed_id === s.managed);
        const meds = mine.filter((i) => i.kind === 'medication');
        const activeMeds = meds.filter((i) => i.status !== 'stopped');
        const stoppedMeds = meds.filter((i) => i.status === 'stopped');
        const medItem = (i: Item) => {
                const slots = dosesForDay(i, today, logs);
                return (
                  <li key={i.id} className={i.status === 'stopped' ? 'done' : undefined}>
                    <div><strong>{i.title}</strong>{i.dose ? ` · ${i.dose}` : ''} {i.status === 'stopped' && <span className="badge">{t('health.stopped')}</span>}</div>
                    {i.detail && <small>{i.detail}</small>}
                    {i.status === 'active' && i.times.length === 0 && <small>{t('health.asNeeded')}</small>}
                    {i.status === 'active' && i.stock_units !== null && (() => {
                      const days = i.times.length ? Math.floor(i.stock_units / i.times.length) : null;
                      return <div><span className={`badge${days !== null && days <= 5 ? ' warn' : ''}`}>{days === null ? t('health.stockLeft', { n: i.stock_units }) : t('health.stockDays', { n: i.stock_units, days })}</span></div>;
                    })()}
                    {i.status === 'active' && slots.map((d) => (
                      <div className="inline" key={d.slot}>
                        <span>{d.slot}</span>
                        {d.state === 'pending' ? (s.level >= 2 ? (
                          <InstantChoice action={logDose} name="status" choices={[
                            { value: 'given', label: t('health.give'), done: t('health.given') },
                            { value: 'skipped', label: t('health.skip'), done: t('health.skipped'), className: 'button small danger' },
                          ]}>{h(i.id)}<input type="hidden" name="slot" value={d.slot} /><input type="hidden" name="date" value={today} /></InstantChoice>
                        ) : <span className="badge">{t('health.pending')}</span>) : <span className="badge">{t(`health.${d.state}`)}</span>}
                      </div>
                    ))}
                    {i.status === 'active' && i.times.length === 0 && s.level >= 2 && (
                      <InstantChoice action={logDose} name="status" choices={[{ value: 'given', label: t('health.give'), done: t('health.given') }]}>
                        {h(i.id)}<input type="hidden" name="slot" value="prn" /><input type="hidden" name="date" value={today} />
                      </InstantChoice>
                    )}
                    {i.status === 'active' && s.level >= 2 && (
                      <details className="section compact">
                        <summary>{t('health.moreOptions')}</summary>
                        <form action={setMedStock} className="inline">{h(i.id)}
                          {i.stock_units === null && <small>{t('health.stockHint')}</small>}
                          <label>{t('health.stockLabel')} <input name="units" type="number" inputMode="numeric" min={0} max={10000} placeholder="0" defaultValue={i.stock_units ?? ''} className="w-narrow-lg" /></label>
                          <button className="button small" type="submit">{t('health.stockSave')}</button>
                        </form>
                        {s.level >= 3 && editForm(i)}
                        {s.level >= 3 && (
                          <form action={stopHealthItem} className="inline">{h(i.id)}<button data-confirm={t('confirm.sure')} className="link" type="submit">{t('health.stop')}</button></form>
                        )}
                      </details>
                    )}
                  </li>
                );
        };
        const others = mine.filter((i) => i.kind !== 'medication');
        return (
          <section className="card person-card" key={s.key}>
            <div className="person-head">
              <span className="avatar" aria-hidden="true">{s.name.trim().split(/\s+/).map((w) => w[0] ?? '').slice(0, 2).join('').toUpperCase() || '·'}</span>
              <h2>{s.user === me ? t('health.selfLabel', { name: s.name }) : s.name}</h2>
            </div>
            {(() => {
              const card = cards.find((c) => c.subject_user_id === s.user && c.subject_managed_id === s.managed);
              const seen = checkins.find((c) => c.subject_user_id === s.user && c.subject_managed_id === s.managed);
              const seenToday = seen && dayKeyOf(seen.checked_at, tz) === today;
              const has = card && (card.contacts || card.doctor || card.insurance || card.emergency);
              return (
                <>
                  <div className="inline">
                    {seen && s.user !== me && (
                      <span className={`seen-line${seenToday ? ' ok' : ''}`}>
                        {seenToday
                          ? t('health.seenToday', { name: seen.checked_by ? uname(seen.checked_by) : '—', time: fmtSeen.format(new Date(seen.checked_at)) })
                          : t('health.seenLast', { name: seen.checked_by ? uname(seen.checked_by) : '—', when: fmtSeenDay.format(new Date(seen.checked_at)) })}
                      </span>
                    )}
                    {!seen && s.level >= 2 && s.user !== me && <small>{t('health.neverSeen')}</small>}
                    {s.level >= 2 && s.user !== me && (
                      <form action={checkinPerson} className="inline">{h()}
                        <input type="hidden" name="subject" value={s.key} />
                        <button className="button small checkin-btn" type="submit">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 12.5 4 4L18 8" /></svg>
                          {t('health.checkin')}
                        </button>
                      </form>
                    )}
                  </div>
                  {(has || s.level >= 3) && (
                    <details>
                      <summary>{t('health.card')}</summary>
                      {has && (
                        <dl className="card-facts">
                          {card!.emergency && <><dt>{t('health.cardEmergency')}</dt><dd>{card!.emergency}</dd></>}
                          {card!.contacts && <><dt>{t('health.cardContacts')}</dt><dd>{card!.contacts}</dd></>}
                          {card!.doctor && <><dt>{t('health.cardDoctor')}</dt><dd>{card!.doctor}</dd></>}
                          {card!.insurance && <><dt>{t('health.cardInsurance')}</dt><dd>{card!.insurance}</dd></>}
                        </dl>
                      )}
                      {s.level >= 3 && (
                        <details>
                          <summary>{t('health.cardEdit')}</summary>
                          <form action={savePersonCard}>{h()}
                            <input type="hidden" name="subject" value={s.key} />
                            <label>{t('health.cardEmergency')}<textarea name="emergency" rows={2} maxLength={1000} defaultValue={card?.emergency ?? ''} placeholder={t('health.cardEmergencyHint')} /></label>
                            <label>{t('health.cardContacts')}<textarea name="contacts" rows={3} maxLength={1000} defaultValue={card?.contacts ?? ''} placeholder={t('health.cardContactsHint')} /></label>
                            <label>{t('health.cardDoctor')}<input name="doctor" maxLength={300} defaultValue={card?.doctor ?? ''} /></label>
                            <label>{t('health.cardInsurance')}<input name="insurance" maxLength={300} defaultValue={card?.insurance ?? ''} /></label>
                            <button className="button small" type="submit">{t('health.saveChanges')}</button>
                          </form>
                        </details>
                      )}
                    </details>
                  )}
                </>
              );
            })()}
            {mine.length === 0 && <EmptyState text={t('health.none')} kind="health" />}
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
            {activeMeds.length > 0 && <h3>{t('health.meds')}</h3>}
            <ul className="list">
              {activeMeds.map(medItem)}
            </ul>
            {stoppedMeds.length > 0 && (
              <details className="stopped-meds">
                <summary>{t('health.stoppedGroup', { n: stoppedMeds.length })}</summary>
                <ul className="list">{stoppedMeds.map(medItem)}</ul>
              </details>
            )}
          </section>
        );
      })}

      {manageable.length > 0 && (
        <section className="card">
          <HashDetails id="nuevo-dato" className="section"><summary>{t('health.add')}</summary>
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
        </HashDetails>
        </section>
      )}

      {isAdmin && (
        <section className="card">
          <HashDetails id="acceso" className="section"><summary>{t('health.access')}</summary>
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
        </HashDetails>
        </section>
      )}
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('health.title') };
}
