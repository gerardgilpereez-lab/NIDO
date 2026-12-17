import SwipeNav from '@/components/SwipeNav';
import Toast from '@/components/Toast';
import { siteOrigin } from '@/lib/site-url';
import CopyButton from '@/components/CopyButton';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import { InstantCreate } from '@/components/Instant';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import ReminderPicker from '@/components/ReminderPicker';
import { quickLabels } from '@/lib/quick-labels';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { addDays, dayKeyOf, isDateKey, startOfDayInTimezone, utcToLocalInput } from '@/lib/dates';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import { loadOccurrences, type Occ } from '@/lib/planner-data';
import { CUSTOM_COLORS, EVENT_CATEGORIES, resolveCategory, type CustomCategory } from '@/lib/event-categories';
import { cancelEvent, setEventShared, cancelOccurrence, createEvent, createCalendarFeed, revokeCalendarFeed, restoreOccurrence, respondEvent, updateEvent, inviteLinkedEvent, respondLinkedEvent, createEventCategory, deleteEventCategory, saveHiddenCategories } from '../../planner-actions';

export const dynamic = 'force-dynamic';
const VIEWS = ['dia', 'semana', 'mes'] as const;
type View = (typeof VIEWS)[number];

function range(view: View, date: string): { first: string; days: number; start: string } {
  if (view === 'dia') return { first: date, days: 1, start: date };
  const [y, m, d] = date.split('-').map(Number);
  if (view === 'semana') {
    const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // lunes = 0
    const first = addDays(date, -dow);
    return { first, days: 7, start: first };
  }
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const dow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const total = Math.ceil((dow + dim) / 7) * 7;
  return { first, days: total, start: addDays(first, -dow) };
}

export default async function CalendarPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string; vista?: string; fecha?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const ctx = await loadHouseholdContext(locale, id);
  const { supabase, me, members, myRole, overrides, tz } = ctx;
  const view: View = (VIEWS as readonly string[]).includes(sp.vista ?? '') ? (sp.vista as View) : 'mes';
  const date = isDateKey(sp.fecha) ? sp.fecha : dayKeyOf(new Date(), tz);
  const r = range(view, date);
  const from = new Date(startOfDayInTimezone(r.start, tz));
  const to = new Date(startOfDayInTimezone(addDays(r.start, r.days), tz));
  const canView = can(myRole, 'calendar', 'view', overrides);
  const canCreate = can(myRole, 'calendar', 'create', overrides);
  const canEdit = can(myRole, 'calendar', 'edit', overrides);
  type Linked = { id: string; title: string; location: string | null; start_at: string; all_day: boolean; category: string; host_name: string; my_response: string | null; my_guests: number | null };
  type Resp = { household_name: string; response: string; guests: number };
  // Todo lo que no depende entre sí va a la vez (antes eran ~10 consultas una detrás de otra).
  const [allOccs, { data: managedRaw }, sharedPart, { data: linkedRows }, { data: customRaw }, { data: hh }, { data: feedToken }, originResolved] = await Promise.all([
    canView ? loadOccurrences(supabase, id, from, to, tz, { includeCancelled: canEdit }) : Promise.resolve([] as Occ[]),
    supabase.from('managed_profiles').select('id, name').eq('household_id', id).is('archived_at', null),
    // Eventos compartidos con otros hogares y lo que ha respondido cada uno.
    (async () => {
      if (!canEdit) return { ids: new Set<string>(), responses: new Map<string, Resp[]>() };
      const { data: sharedRows } = await supabase.from('events').select('id').eq('household_id', id).eq('shared', true).eq('status', 'active');
      const ids = new Set(((sharedRows ?? []) as Array<{ id: string }>).map((x) => x.id));
      const responses = new Map<string, Resp[]>();
      if (ids.size) {
        // Una sola llamada para todos los eventos compartidos (antes, un RPC por evento).
        const { data } = await supabase.rpc('event_responses_many', { p_events: [...ids] });
        for (const row of (data ?? []) as Array<{ event_id: string; household_name: string; response: string; guests: number }>) {
          const list = responses.get(row.event_id) ?? [];
          list.push({ household_name: row.household_name, response: row.response, guests: row.guests });
          responses.set(row.event_id, list);
        }
      }
      return { ids, responses };
    })(),
    canView ? supabase.rpc('linked_events', { p_household: id }) : Promise.resolve({ data: [] }),
    canView ? supabase.from('event_categories').select('id, name, color').eq('household_id', id).order('created_at') : Promise.resolve({ data: [] }),
    supabase.from('households').select('hidden_categories').eq('id', id).maybeSingle(),
    supabase.rpc('my_calendar_feed', { p_household: id }),
    siteOrigin(),
  ]);
  // El feed se muestra con el origen real (incluye http y puerto en local); webcal solo cambia el esquema.
  const feedUrl = typeof feedToken === 'string' ? `${originResolved ?? 'http://localhost:3000'}/api/calendario/${feedToken}.ics` : null;
  const webcalUrl = feedUrl ? feedUrl.replace(/^https?:\/\//, 'webcal://') : null;
  const managed = (managedRaw ?? []) as Array<{ id: string; name: string }>;
  const mName = (mid: string) => managed.find((m) => m.id === mid)?.name ?? '—';
  const uName = (uid: string) => members.find((m) => m.user_id === uid)?.display_name ?? '—';

  const byDay = new Map<string, Occ[]>();
  for (const o of allOccs) {
    const k = dayKeyOf(o.start, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), o]);
  }
  const fmtTime = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: tz });
  const fmtDay = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' });
  const fmtShort = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  const fmtMonth = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const utcNoon = (k: string) => new Date(`${k}T12:00:00Z`);
  const step = view === 'dia' ? 1 : view === 'semana' ? 7 : 0;
  const monthShift = (d: string, n: number) => {
    const [yy, mm] = d.split('-').map(Number);
    return new Date(Date.UTC(yy, mm - 1 + n, 1)).toISOString().slice(0, 10);
  };
  const prev = view === 'mes' ? monthShift(date, -1) : addDays(date, -step);
  const next = view === 'mes' ? monthShift(date, 1) : addDays(date, step);
  const fmtWd = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const dayList = byDay.get(date) ?? [];
  const nav = (f: string, v: View = view) => `/hogar/${id}/calendario?vista=${v}&fecha=${f}`;
  const title = view === 'mes' ? fmtMonth.format(utcNoon(date)) : view === 'dia' ? fmtDay.format(utcNoon(date)) : `${fmtShort.format(utcNoon(r.first))} – ${fmtShort.format(utcNoon(addDays(r.first, 6)))}`;
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const keep = `vista=${view}&fecha=${date}`;
  const today = dayKeyOf(new Date(), tz);

  const sharedIds = sharedPart.ids;
  const linked = (linkedRows ?? []) as Linked[];
  const responses = sharedPart.responses;
  const customCats = (customRaw ?? []) as CustomCategory[];
  const hiddenCats = ((hh?.hidden_categories ?? []) as string[]);
  const shownDefaults = EVENT_CATEGORIES.filter((c) => !hiddenCats.includes(c));
  const cat = (c: string) => resolveCategory(c, customCats).cls;
  const catLabel = (c: string) => { const r = resolveCategory(c, customCats); return r.custom ? r.custom.name : t(`cal.cat.${r.cls}`); };
  const catOptions = (current?: string) => (
    <>
      {EVENT_CATEGORIES.filter((c) => !hiddenCats.includes(c) || c === current).map((c) => <option key={c} value={c}>{t(`cal.cat.${c}`)}</option>)}
      {customCats.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}
    </>
  );
  const fmtLinked = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz });
  const hidden = (extra?: string) => (
    <>
      <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="calendario" />
      <input type="hidden" name="keep" value={keep} />{extra && <input type="hidden" name="id" value={extra} />}
    </>
  );

  const monthAgenda = Array.from({ length: r.days }, (_, i) => addDays(r.start, i))
    .filter((k) => k.slice(0, 7) === date.slice(0, 7))
    .map((k) => [k, (byDay.get(k) ?? []).filter((o) => !o.cancelled)] as const)
    .filter(([, l]) => l.length > 0);

  const eventItem = (o: Occ) => {
    if (o.cancelled) {
      return (
        <li key={o.key} className="cancelled">
          <div>
            <s>{o.ev.title}</s>{' '}
            <small>{o.ev.all_day ? t('cal.allDay') : fmtTime.format(o.start)} · {t('cal.cancelledOne')}</small>
          </div>
          <form action={restoreOccurrence} className="inline">
            {hidden(o.ev.id)}<input type="hidden" name="index" value={o.key.split(':')[1]} />
            <button className="button small" type="submit">{t('cal.restore')}</button>
          </form>
        </li>
      );
    }
    const mine = o.participants.find((p) => p.user_id === me);
    const e = o.ev;
    return (
      <li key={o.key} className={`cat-${cat(e.category)}${o.conflicts.length ? ' conflict' : ''}`}>
        <div>
          <span className={`dot cat-${cat(e.category)}`} aria-hidden="true" /> <strong>{e.title}</strong>{' '}
          {e.category !== 'other' && <span className="badge">{catLabel(e.category)}</span>}
          <small>{e.all_day ? t('cal.allDay') : `${fmtTime.format(o.start)}–${fmtTime.format(o.end)}`}{e.location ? ` · ${e.location}` : ''}</small>
          {e.visibility === 'private' && <span className="badge">{t('cal.private')}</span>}
          {e.recurrence && <span className="badge">{t('cal.repeats')}</span>}
        </div>
        {(o.participants.length > 0 || o.managed.length > 0) && (
          <>
            <small aria-hidden="true">{[...o.participants.map((p) => `${uName(p.user_id)}${p.response === 'declined' ? ' ✗' : p.response === 'accepted' ? ' ✓' : ' ?'}`), ...o.managed.map(mName)].join(', ')}</small>
            <span className="sr-only">
              {[
                ...o.participants.map((p) => `${uName(p.user_id)}: ${p.response === 'declined' ? t('cal.decline') : p.response === 'accepted' ? t('cal.accept') : t('cal.pendingResponse')}`),
                ...o.managed.map(mName),
              ].join(', ')}
            </span>
          </>
        )}
        {o.conflicts.length > 0 && <span className="warn">{t('cal.conflict')}</span>}
        {mine && (
          <form action={respondEvent} className="inline">
            {hidden(e.id)}
            <button className="button small" name="response" value="accepted" type="submit">{t('cal.accept')}</button>
            <button className="button small danger" name="response" value="declined" type="submit">{t('cal.decline')}</button>
          </form>
        )}
        {canEdit && (
          <details>
            <summary>{t('cal.edit')}</summary>
            <form action={updateEvent}>
              {hidden(e.id)}
              <label>{t('cal.fTitle')}<input name="title" defaultValue={e.title} required maxLength={120} /></label>
              <QuickDate name="start" mode={e.all_day ? 'date' : 'datetime'} label={t('cal.fStart')} labels={ql} required defaultValue={utcToLocalInput(e.start_at, tz).slice(0, e.all_day ? 10 : 16)} />
              <QuickDate name="end" mode={e.all_day ? 'date' : 'datetime'} label={t('cal.fEnd')} labels={ql} defaultValue={utcToLocalInput(e.end_at, tz).slice(0, e.all_day ? 10 : 16)} />
              <label>{t('cal.fLocation')}<input name="location" defaultValue={e.location ?? ''} maxLength={200} /></label>
              <label>{t('cal.category')}<select name="category" defaultValue={resolveCategory(e.category, customCats).custom ? e.category : cat(e.category)}>{catOptions(e.category)}</select></label>
              {e.all_day && <input type="hidden" name="allDay" value="on" />}
              {e.recurrence && <small>{t('cal.editSeries')}</small>}
              <button className="button small" type="submit">{t('cal.save')}</button>
            </form>
            {e.recurrence && (
              <form action={cancelOccurrence} className="inline">
                {hidden(e.id)}<input type="hidden" name="index" value={o.key.split(':')[1]} />
                <button data-confirm={t('confirm.sure')} className="button small danger" type="submit">{t('cal.cancelOne')}</button>
              </form>
            )}
            {!e.recurrence && e.visibility === 'household' && (
              <form action={setEventShared} className="inline">
                {hidden(e.id)}
                <button className="button small" name="shared" value={sharedIds.has(e.id) ? 'false' : 'true'} type="submit">
                  {sharedIds.has(e.id) ? t('links.unshare') : t('links.share')}
                </button>
              </form>
            )}
            {sharedIds.has(e.id) && (
              <>
                <form action={inviteLinkedEvent} className="inline">
                  {hidden(e.id)}
                  <button className="button small" type="submit">{t('cal.inviteLinked')}</button>
                </form>
                <small>{t('cal.responses')}: {(responses.get(e.id) ?? []).length === 0 ? t('cal.noResponses')
                  : (responses.get(e.id) ?? []).map((x) => `${x.household_name} ${x.response === 'accepted' ? `✓ (${x.guests})` : '✗'}`).join(', ')}</small>
              </>
            )}
            <form action={cancelEvent} className="inline">
              {hidden(e.id)}
              <button data-confirm={t('confirm.sure')} className="button small danger" type="submit">{e.recurrence ? t('cal.cancelAll') : t('cal.cancelEvent')}</button>
            </form>
          </details>
        )}
      </li>
    );
  };

  const createForm = () => (
    <InstantCreate action={createEvent} pendingInto="pending-events" savingLabel={t('app.saving')}>
      {hidden()}
      <label>{t('cal.fTitle')}<input name="title" required maxLength={120} /></label>
      {/* key=date: QuickDate guarda la fecha en su estado y solo lee defaultValue al montarse; sin key, al pulsar otro día conservaba el anterior. */}
      <QuickDate key={date} name="start" mode="datetime" label={t('cal.fStart')} labels={ql} required defaultValue={`${date}T09:00`} />
      <label className="check"><input type="checkbox" name="allDay" />{t('cal.allDay')}</label>
      <label>{t('cal.category')}<select name="category" defaultValue={shownDefaults.includes('family') ? 'family' : 'other'}>{catOptions()}</select></label>
      <details><summary>{t('cal.participants')}</summary>
      <fieldset className="plain">
        {members.filter((m) => ['owner', 'administrator', 'adult', 'teen'].includes(m.role)).map((m) => (
          <label key={m.user_id} className="check"><input type="checkbox" name="participants" value={m.user_id} />{m.display_name}</label>
        ))}
        {managed.map((m) => <label key={m.id} className="check"><input type="checkbox" name="managed" value={m.id} />{m.name}</label>)}
      </fieldset>
      </details>
      <label className="check"><input type="checkbox" name="notify" />{t('cal.notifyHousehold')}</label>
      <ReminderPicker
        name="remind" label={t('cal.remindMe')} noneLabel={t('cal.rNone')} defaultValues={[60]}
        options={([[10, 'r10'], [30, 'r30'], [60, 'r60'], [120, 'r120'], [1440, 'r1440'], [2880, 'r2880']] as const).map(([m, k]) => ({ value: m, label: t(`cal.${k}`) }))}
      />
      <details>
        <summary>{t('cal.moreOptions')}</summary>
        <QuickDate name="end" mode="datetime" label={t('cal.fEnd')} labels={ql} defaultValue="" />
        <label>{t('cal.fLocation')}<input name="location" maxLength={200} /></label>
        <label>{t('cal.fVisibility')}
          <select name="visibility" defaultValue="household"><option value="household">{t('cal.household')}</option><option value="private">{t('cal.private')}</option></select>
        </label>
        <label>{t('cal.fRepeat')}
          <select name="freq" defaultValue="none">
            {(['none', 'daily', 'weekly', 'monthly', 'yearly'] as const).map((f) => <option key={f} value={f}>{t(`cal.freq.${f}`)}</option>)}
          </select>
        </label>
        <label>{t('cal.fInterval')}<input type="number" name="interval" min={1} max={52} defaultValue={1} /></label>
        <QuickDate name="until" label={t('cal.fUntil')} labels={ql} />
      </details>
      <button className="button" type="submit">{t('cal.create')}</button>
    </InstantCreate>
  );

  return (
    <>
      <HouseholdTabs id={id} current="calendario" role={myRole} overrides={overrides} />
      <section className="card cal-head">
        <h1>{t('cal.title')}</h1>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        <p className="inline seg">
          {VIEWS.map((v) => <Link key={v} href={nav(date, v)} aria-current={v === view ? 'page' : undefined} className="pill">{t(`cal.view.${v}`)}</Link>)}
          <Link href={nav(today)} className="pill">{t('cal.today')}</Link>
        </p>
        <p className="navrow"><Link href={nav(prev)} className="pill" aria-label={t('cal.prev')}>‹</Link><strong>{title}</strong><Link href={nav(next)} className="pill" aria-label={t('cal.next')}>›</Link></p>
      </section>

      {!canView ? null : view === 'mes' ? (
        <>
          <SwipeNav className="card month-card" prev={nav(prev)} next={nav(next)}>
            <div className="month">
              {Array.from({ length: 7 }, (_, i) => (
                <span key={`wd${i}`} className="wdh">{fmtWd.format(utcNoon(addDays(r.start, i)))}</span>
              ))}
              {Array.from({ length: r.days }, (_, i) => addDays(r.start, i)).map((k) => {
                const list = (byDay.get(k) ?? []).filter((o) => !o.cancelled);
                return (
                  <Link key={k} href={`${nav(k, 'mes')}#dia`} aria-label={fmtDay.format(utcNoon(k))} className={`cell${k === today ? ' today' : ''}${k === date ? ' sel' : ''}${k.slice(0, 7) === date.slice(0, 7) ? '' : ' out'}`}>
                    <b>{Number(k.slice(8))}</b>
                    <span className="chips">
                      {list.slice(0, 3).map((o) => (
                        <span key={o.key} className={`mini cat-${cat(o.ev.category)}${o.ev.visibility === 'private' ? ' priv' : ''}${o.conflicts.length ? ' warnchip' : ''}`}>
                          {!o.ev.all_day && <i>{fmtTime.format(o.start)}</i>} {o.ev.title}
                        </span>
                      ))}
                      {list.length > 3 && <span className="more more-d">+{list.length - 3}</span>}
                      {list.length > 2 && <span className="more more-m">+{list.length - 2}</span>}
                    </span>
                  </Link>
                );
              })}
            </div>
          </SwipeNav>
          {monthAgenda.length > 0 && (
            <section className="card month-agenda">
              <h2>{t('cal.monthAgenda')}</h2>
              <ul>
                {monthAgenda.map(([k, list]) => (
                  <li key={k}>
                    <Link href={`${nav(k, 'mes')}#dia`} className={`agenda-day${k === today ? ' today' : ''}`}>
                      <span className="date-chip"><small>{fmtWd.format(utcNoon(k))}</small><b>{Number(k.slice(8))}</b></span>
                      <span className="agenda-items">
                        {list.map((o) => (
                          <span key={o.key} className={`agenda-ev cat-${cat(o.ev.category)}`}>
                            <strong>{o.ev.title}</strong>
                            <small>{o.ev.all_day ? t('cal.allDay') : fmtTime.format(o.start)}{o.ev.location ? ` · ${o.ev.location}` : ''}</small>
                          </span>
                        ))}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="card" id="dia">
            <h2>{fmtDay.format(utcNoon(date))}</h2>
            <ul className="list pending-list" id="pending-events" />
            {dayList.length === 0 ? <p><small>{t('cal.none')}</small></p> : <ul className="list">{dayList.map(eventItem)}</ul>}
            {canCreate && (
              <HashDetails id="agregar" openOn="dia" openKey={date} className="addday">
                <summary className="button">+ {t('cal.addOn')}</summary>
                {createForm()}
              </HashDetails>
            )}
          </section>
        </>
      ) : (
        Array.from({ length: r.days }, (_, i) => addDays(r.start, i)).map((k) => (
          <section className="card" key={k}>
            <h2>{fmtDay.format(utcNoon(k))}</h2>
            {(byDay.get(k) ?? []).length === 0 ? <p><small>{t('cal.none')}</small></p> : <ul className="list">{(byDay.get(k) ?? []).map(eventItem)}</ul>}
          </section>
        ))
      )}
      
      {canEdit && (
        <section className="card cal-settings">
          <details className="section">
            <summary>{t('cal.catManage')}</summary>
            <p className="sub">{t('cal.catManageHelp')}</p>
            <form action={saveHiddenCategories}>
              {hidden()}
              <fieldset><legend>{t('cal.catShown')}</legend>
                {EVENT_CATEGORIES.filter((c) => c !== 'other').map((c) => (
                  <label key={c} className="check"><input type="checkbox" name="shown" value={c} defaultChecked={!hiddenCats.includes(c)} /> <span className={`dot cat-${c}`} aria-hidden="true" /> {t(`cal.cat.${c}`)}</label>
                ))}
              </fieldset>
              <button className="button" type="submit">{t('cal.catSave')}</button>
            </form>
            {customCats.length > 0 && (
              <>
                <h3>{t('cal.catMine')}</h3>
                <ul className="catlist">
                  {customCats.map((c) => (
                    <li key={c.id}>
                      <span className={`dot cat-${c.color}`} aria-hidden="true" /> <span>{c.name}</span>
                      <form action={deleteEventCategory}>
                        {hidden(c.id)}
                        <button className="button secondary" type="submit">{t('cal.catDelete')}</button>
                      </form>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>{t('cal.catNew')}</h3>
            <form action={createEventCategory}>
              {hidden()}
              <label>{t('cal.catName')}<input name="name" required maxLength={30} /></label>
              <fieldset className="colorpick"><legend>{t('cal.catColor')}</legend>
                {CUSTOM_COLORS.map((c, i) => (
                  <label key={c}><input type="radio" name="color" value={c} defaultChecked={i === 0} /> <span className={`dot cat-${c}`} aria-hidden="true" /></label>
                ))}
              </fieldset>
              <button className="button" type="submit">{t('cal.catAdd')}</button>
            </form>
          </details>
        </section>
      )}

      {linked.length > 0 && (
        <section className="card">
          <h2>{t('links.sharedWithYou')}</h2>
          <ul className="list">
            {linked.map((x) => (
              <li key={x.id} className={`cat-${cat(x.category)}`}>
                <div><span className={`dot cat-${cat(x.category)}`} aria-hidden="true" /> <strong>{x.title}</strong> <small>{fmtLinked.format(new Date(x.start_at))}{x.location ? ` · ${x.location}` : ''}</small></div>
                <small>{t('links.invitedBy', { name: x.host_name })}{x.my_response ? ` · ${t('links.answered', { r: x.my_response === 'accepted' ? t('links.goingN', { n: x.my_guests ?? 0 }) : t('links.notGoingShort') })}` : ''}</small>
                {canCreate && (
                  <form action={respondLinkedEvent} className="inline">
                    {hidden(x.id)}
                    <label>{t('links.guests')} <input type="number" name="guests" min={0} max={20} defaultValue={x.my_guests ?? 2} className="w-narrow" /></label>
                    <button className="button small" name="response" value="accepted" type="submit">{t('links.going')}</button>
                    <button className="button small danger" name="response" value="declined" type="submit">{t('links.notGoing')}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canCreate && view !== 'mes' && (
        <section className="card">
          <ul className="list pending-list" id="pending-events" />
          <HashDetails id="nuevo-evento" className="section"><summary>{t('cal.new')}</summary>
          {createForm()}
        </HashDetails>
        </section>
      )}

      <section className="card cal-settings">
        <details className="section">
          <summary>{t('cal.legend')}</summary>
        <p className="legend" aria-label={t('cal.legend')}>
          {shownDefaults.map((c) => <span key={c} className="legend-item"><span className={`dot cat-${c}`} aria-hidden="true" />{t(`cal.cat.${c}`)}</span>)}
          {customCats.map((c) => <span key={c.id} className="legend-item"><span className={`dot cat-${c.color}`} aria-hidden="true" />{c.name}</span>)}
        </p>
        </details>
      </section>

      <section className="card cal-settings">
      <details className="section">
        <summary>{t('cal.feedTitle')}</summary>
        <p><small>{t('cal.feedHelp')}</small></p>
        {feedUrl ? (
          <>
            <input readOnly aria-label={t('cal.feedTitle')} value={feedUrl} />
            <p className="inline quick">
              <CopyButton value={feedUrl} label={t('cal.feedCopy')} doneLabel={t('cal.feedCopied')} />
              <a className="button small" href={webcalUrl ?? feedUrl}>{t('cal.feedApple')}</a>
            </p>
            <p><small>{t('cal.feedGoogle')}</small></p>
            <form action={revokeCalendarFeed} className="inline">
              <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="calendario" />
              <button className="link" data-confirm={t('cal.feedStopConfirm')} type="submit">{t('cal.feedStop')}</button>
            </form>
          </>
        ) : (
          <form action={createCalendarFeed}>
            <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="calendario" />
            <button className="button small" type="submit">{t('cal.feedCreate')}</button>
          </form>
        )}
      </details>
      </section>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('cal.title') };
}
