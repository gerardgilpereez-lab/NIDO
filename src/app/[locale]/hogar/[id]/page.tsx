import { cookies } from 'next/headers';
import Toast from '@/components/Toast';
import { InstantTick } from '@/components/Instant';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HouseholdTabs from '@/components/HouseholdTabs';
import Logo from '@/components/Logo';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { addDays, dayKeyOf, nowMs, startOfDayInTimezone, utcToWall } from '@/lib/dates';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { loadOccurrences } from '@/lib/planner-data';
import { FEATURES } from '@/lib/features';
import { can } from '@/lib/permissions';
import { DAYS_COOKIE, GYM_HIDE_COOKIE, minutes, parseDays, PLAN_COOKIE, planKey, text as trText, weekFor } from '@/lib/training';
import { hideGymInvite } from '../training-actions';
import { markNotificationsRead, respondTask, setTaskStatus } from '../planner-actions';

type Task = { id: string; title: string; status: string; priority: string; due_at: string | null; assignee_id: string | null };
type Notif = { id: string; type: string; ref_id: string | null; created_at: string; payload: { title?: string; detail?: string; events?: number; tasks?: number; doses?: number } | null };

export const dynamic = 'force-dynamic';

export default async function TodayPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { error, info } = await searchParams;
  const t = await getTranslations();
  const ctx = await loadHouseholdContext(locale, id);
  const { supabase, me, myRole, overrides, tz, members } = ctx;
  const name = (uid: string | null) => members.find((m) => m.user_id === uid)?.display_name ?? '—';
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: tz });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz });

  const today = dayKeyOf(new Date(), tz);
  const from = new Date(startOfDayInTimezone(today, tz));
  const to = new Date(startOfDayInTimezone(addDays(today, 7), tz));
  const canCal = can(myRole, 'calendar', 'view', overrides);
  const canTasks = can(myRole, 'tasks', 'view', overrides);

  const showDocs = FEATURES.documents && can(myRole, 'documents', 'view', overrides);
  const canEditTasks = canTasks && can(myRole, 'tasks', 'edit', overrides);
  const [weekOccs, { data: myTasksRaw }, { data: attentionRaw }, { data: respRaw }, { data: notifRaw }, { data: expRaw }] = await Promise.all([
    canCal ? loadOccurrences(supabase, id, from, to, tz) : Promise.resolve([]),
    canTasks
      ? supabase.from('tasks').select('id, title, status, priority, due_at, assignee_id')
          .eq('household_id', id).eq('assignee_id', me).in('status', ['pending', 'accepted', 'in_progress']).order('due_at', { nullsFirst: false })
      : Promise.resolve({ data: [] }),
    canEditTasks
      ? supabase.from('tasks').select('id, title, status, priority, due_at, assignee_id')
          .eq('household_id', id).or('status.eq.rejected,and(assignee_id.is.null,status.eq.pending)')
      : Promise.resolve({ data: [] }),
    canTasks
      ? supabase.from('tasks').select('id, title, assignee_id, backup_id')
          .eq('household_id', id).eq('routine', true).in('status', ['pending', 'accepted', 'in_progress']).eq('backup_id', me)
      : Promise.resolve({ data: [] }),
    supabase.from('notifications').select('id, type, ref_id, created_at, payload')
      .eq('household_id', id).is('read_at', null).order('created_at', { ascending: false }).limit(20),
    showDocs
      ? supabase.from('documents').select('id, title, expires_on').eq('household_id', id).eq('status', 'active')
          .not('expires_on', 'is', null).lte('expires_on', addDays(today, 30)).order('expires_on')
      : Promise.resolve({ data: [] }),
  ]);
  const occs = weekOccs.filter((o) => dayKeyOf(o.start, tz) <= today);
  const upcoming = weekOccs.filter((o) => dayKeyOf(o.start, tz) > today);
  const fmtUpcoming = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short', timeZone: tz });
  const canNewEvent = can(myRole, 'calendar', 'create', overrides);
  const canNewTask = can(myRole, 'tasks', 'create', overrides);
  const canShop = can(myRole, 'shopping', 'create', overrides);
  const myTasksAll = (myTasksRaw ?? []) as Task[];
  // «Hoy» enseña lo que toca ya: atrasado, hoy, mañana o sin fecha. Lo que vence más adelante
  // está en Tareas (y cuenta en la tira semanal).
  const horizon = startOfDayInTimezone(addDays(today, 2), tz);
  const myTasks = myTasksAll.filter((k) => !k.due_at || new Date(k.due_at).getTime() < new Date(horizon).getTime());
  const laterTasks = myTasksAll.length - myTasks.length;
  const attention = (attentionRaw ?? []) as Task[];
  const resp = (respRaw ?? []) as Array<{ id: string; title: string; assignee_id: string | null; backup_id: string | null }>;

  const notifs = (notifRaw ?? []) as Notif[];
  const refs = notifs.map((n) => n.ref_id).filter(Boolean) as string[];
  const titles = new Map<string, string>();
  if (refs.length) {
    const [e, tk, dc] = await Promise.all([
      supabase.from('events').select('id, title').in('id', refs),
      supabase.from('tasks').select('id, title').in('id', refs),
      supabase.from('documents').select('id, title').in('id', refs),
    ]);
    for (const row of [...(e.data ?? []), ...(tk.data ?? []), ...(dc.data ?? [])] as Array<{ id: string; title: string }>) titles.set(row.id, row.title);
  }

  const expiring = (expRaw ?? []) as Array<{ id: string; title: string; expires_on: string }>;
  const err = pick(ERROR_CODES, error);
  const inf = pick(INFO_CODES, info);
  const now = nowMs();
  // Saludo según la hora del hogar y fechas de tareas en lenguaje natural («mañana · 20:00»).
  const hour = utcToWall(now, tz).h;
  const myName = (members.find((m) => m.user_id === me)?.display_name ?? '').trim().split(/\s+/)[0];
  const greetKey = hour >= 6 && hour < 14 ? 'greetMorning' : hour >= 14 && hour < 21 ? 'greetAfternoon' : 'greetEvening';
  // Marcas de la tira semanal: cuántos eventos y tareas mías caen cada día.
  const marks = new Map<string, { ev: number; tk: number }>();
  const bump = (key: string, k: 'ev' | 'tk') => { const m = marks.get(key) ?? { ev: 0, tk: 0 }; m[k] += 1; marks.set(key, m); };
  for (const o of weekOccs) bump(dayKeyOf(o.start, tz), 'ev');
  for (const k of myTasksAll) if (k.due_at) bump(dayKeyOf(k.due_at, tz), 'tk');
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const when = (iso: string) => {
    const days = Math.round((Date.parse(dayKeyOf(iso, tz)) - Date.parse(today)) / 86400000);
    const label = Math.abs(days) <= 14 ? rel.format(days, 'day') : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: tz }).format(new Date(iso));
    return `${label} · ${time.format(new Date(iso))}`;
  };
  // Un tipo de aviso nuevo sin traducción cae en el texto genérico, nunca en la clave cruda (BUG-10).
  const notifLabel = (n: Notif): string => {
    if (n.type === 'health.dose_due' && n.payload?.detail) {
      return n.payload.title
        ? t('notif.health_dose_due_give', { title: n.payload.title, detail: n.payload.detail })
        : t('notif.health_dose_due_take', { detail: n.payload.detail });
    }
    if (n.type === 'health.dose_due' && n.payload?.title) return t('notif.health_dose_due_for', { title: n.payload.title });
    if (n.type === 'health.stock_low' && n.payload?.title) return t('notif.health_stock_low', { title: n.payload.title });
    if (n.type === 'chat.message') return t('notif.chat_message', { title: n.payload?.title || '…', detail: n.payload?.detail || '' });
    if (n.type === 'digest.morning') return t('notif.digest_morning', { events: n.payload?.events ?? 0, tasks: n.payload?.tasks ?? 0, doses: n.payload?.doses ?? 0 });
    const key = `notif.${n.type.replace('.', '_')}`;
    return t.has(key) ? t(key, { title: (n.ref_id && titles.get(n.ref_id)) || '…' }) : t('notif.generic_default');
  };
  // Cada aviso lleva al módulo del elemento afectado (UX-01); sin referencia, queda como texto.
  const notifHref = (n: Notif): string | null => {
    if (!n.ref_id) return null;
    const base = `/hogar/${id}`;
    if (n.type.startsWith('event.')) return `${base}/calendario`;
    if (/^(task|routine|responsibility)\./.test(n.type)) return `${base}/tareas`;
    if (n.type.startsWith('health.')) return `${base}/salud`;
    if (n.type.startsWith('chat.')) return `${base}/chat`;
    if (/^(expense|settlement|income|budget)\./.test(n.type)) return `${base}/gastos`;
    if (n.type.startsWith('document.')) return `${base}/documentos`;
    return null;
  };

  // Entreno de hoy: solo para quien ya ha elegido un plan en este dispositivo.
  const jar = await cookies();
  const gymPlan = jar.get(PLAN_COOKIE)?.value;
  const gymInvite = !gymPlan && jar.get(GYM_HIDE_COOKIE)?.value !== '1';
  const gymToday = gymPlan
    ? weekFor(planKey(gymPlan), parseDays(jar.get(DAYS_COOKIE)?.value, planKey(gymPlan)))[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7]
    : undefined;

  return (
    <>
      <HouseholdTabs id={id} current="hoy" role={myRole} overrides={overrides} />
      <section className="card today-hero">
        <h1>{myName ? t(`today.${greetKey}`, { name: myName }) : t('today.title')}</h1>
        <p className="sub today-date">{new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }).format(new Date())}</p>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {(canNewEvent || canNewTask || canShop) && (
          <p className="inline quick">
            {canNewEvent && <Link href={`/hogar/${id}/calendario?vista=mes&fecha=${today}#dia`} className="pill">+ {t('today.qEvent')}</Link>}
            {canNewTask && <Link href={`/hogar/${id}/tareas#nueva`} className="pill">+ {t('today.qTask')}</Link>}
            {canShop && <Link href={`/hogar/${id}/compra`} className="pill">+ {t('today.qShop')}</Link>}
          </p>
        )}
        <div className="week-strip" role="group" aria-label={t('today.week')}>
          {Array.from({ length: 7 }, (_, i) => {
            const key = addDays(today, i);
            const d = new Date(startOfDayInTimezone(key, tz));
            return (
              <Link key={key} href={`/hogar/${id}/calendario?vista=mes&fecha=${key}#dia`} className={i === 0 ? 'active' : undefined} aria-current={i === 0 ? 'date' : undefined}>
                <small>{new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: tz }).format(d)}</small>
                {/* El número sale de la clave del día: getDate() en el servidor (UTC) daba el día anterior. */}
                <strong>{Number(key.slice(8))}</strong>
                {(() => {
                  const m = marks.get(key);
                  if (!m) return <span className="day-marks" aria-hidden="true" />;
                  const dots = [...Array(Math.min(m.ev, 3)).fill('ev'), ...Array(Math.min(m.tk, 3 - Math.min(m.ev, 3))).fill('tk')] as string[];
                  return (
                    <>
                      <span className="day-marks" aria-hidden="true">{dots.map((c, j) => <i key={j} className={c} />)}</span>
                      <span className="sr-only">{t('today.dayMarks', { events: m.ev, tasks: m.tk })}</span>
                    </>
                  );
                })()}
              </Link>
            );
          })}
        </div>
      </section>
      {gymPlan && (
        <Link href={`/hogar/${id}/entrenamiento`} className="card gym-today">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M3 10v4M6 7v10M6 12h12M18 7v10M21 10v4" /></svg>
          <span>
            <small>{gymToday ? t('training.todayCard') : t('training.title')}</small>
            <strong>{gymToday ? `${trText(gymToday.name, locale)} · ${t('training.minutes', { n: minutes(gymToday) })}` : t('training.todayRest')}</strong>
          </span>
          <span className="gym-today-go">{t('training.todayOpen')} →</span>
        </Link>
      )}
      {gymInvite && (
        <div className="card gym-today gym-invite">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M3 10v4M6 7v10M6 12h12M18 7v10M21 10v4" /></svg>
          <Link href={`/hogar/${id}/entrenamiento`}>
            <small>{t('training.title')}</small>
            <strong>{t('training.invite')}</strong>
          </Link>
          <form action={hideGymInvite}>
            <input type="hidden" name="household" value={id} />
            <button type="submit" className="gym-invite-x" aria-label={t('training.inviteHide')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </form>
        </div>
      )}



      {(() => {
        // Solo bloques con contenido; en escritorio se reparten en dos columnas.
        const blocks: Array<{ side?: boolean; show: boolean; has: boolean; node: ReactNode }> = [
          { side: true, show: true, has: notifs.length > 0, node: (
      <section key="notices" id="notices" className="card">
        <h2>{t('today.notices')}</h2>
        {notifs.length === 0 ? <p>{t('today.noNotices')}</p> : (
          <>
            <ul className="list">
              {notifs.map((n) => {
                const href = notifHref(n);
                const label = notifLabel(n);
                return (
                  <li key={n.id}>
                    {href ? <Link href={href}>{label}</Link> : label}
                    <small> · {dateTime.format(new Date(n.created_at))}</small>
                  </li>
                );
              })}
            </ul>
            <form action={markNotificationsRead}>
              <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="hoy" />
              <button className="link" type="submit">{t('today.markRead')}</button>
            </form>
          </>
        )}
      </section>
          ) },
          { side: true, show: canCal, has: occs.length > 0, node: (
        <section key="events" className="card">
          <h2>{t('today.events')}</h2>
          {occs.length === 0 ? <p>{t('today.noEvents')}</p> : (
            <ul className="list">
              {occs.map((o) => (
                <li key={o.key}>
                  <strong>{o.ev.title}</strong>{' '}
                  <small>{o.ev.all_day ? t('cal.allDay') : `${time.format(o.start)}–${time.format(o.end)}`}{o.ev.location ? ` · ${o.ev.location}` : ''}</small>
                  {o.conflicts.length > 0 && <span className="warn">{t('cal.conflict')}</span>}
                </li>
              ))}
            </ul>
          )}
          <p><Link href={`/hogar/${id}/calendario`}>{t('today.openCalendar')}</Link></p>
        </section>
          ) },
          { show: canTasks, has: myTasks.length > 0 || attention.length > 0, node: (
        <section key="tasks" className="card today-tasks">
          <h2>{t('today.myTasks')}</h2>
          {myTasks.length === 0 ? <p>{t('today.noTasks')}</p> : (
            <ul className="list task-list">
              {myTasks.map((k) => (
                <li key={k.id} className="task-row">
                  {can(myRole, 'tasks', 'confirm', overrides) ? (
                    <InstantTick action={setTaskStatus} label={`${t('tasks.complete')}: ${k.title}`}>
                      <input type="hidden" name="household" value={id} /><input type="hidden" name="id" value={k.id} /><input type="hidden" name="section" value="hoy" />
                    </InstantTick>
                  ) : <span className="tick static" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m7 12.5 3.2 3.2L17 9" /></svg></span>}
                  <div className="task-body">
                    <strong>{k.title}</strong>
                    <small>
                      {k.due_at && when(k.due_at)}
                      {k.priority !== 'normal' && <span className={`badge prio-${k.priority}`}>{t(`tasks.priority.${k.priority}`)}</span>}
                    </small>
                    {k.due_at && new Date(k.due_at).getTime() < now && <span className="warn">{t('tasks.overdue')}</span>}
                    {k.status === 'pending' && (
                      <form action={respondTask} className="inline">
                        <input type="hidden" name="household" value={id} /><input type="hidden" name="id" value={k.id} /><input type="hidden" name="section" value="hoy" />
                        <button className="button small" name="accept" value="yes" type="submit">{t('tasks.accept')}</button>
                        <button className="button small danger" name="accept" value="no" type="submit">{t('tasks.reject')}</button>
                      </form>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {laterTasks > 0 && <p><small>{t('today.laterTasks', { n: laterTasks })}</small></p>}
          {attention.length > 0 && (
            <p className="warn">{t('today.attention', { n: attention.length })} <Link href={`/hogar/${id}/tareas`}>{t('today.review')}</Link></p>
          )}
          <p><Link href={`/hogar/${id}/tareas`}>{t('today.openTasks')}</Link></p>
        </section>
          ) },
          { show: canTasks && resp.length > 0, has: true, node: (
        <section key="resp" className="card">
          <h2>{t('today.myResponsibilities')}</h2>
          <ul className="list">
            {resp.map((r) => (
              <li key={r.id}>
                <strong>{r.title}</strong>{' '}
                <small>{t('resp.youBackup', { name: name(r.assignee_id) })}</small>
              </li>
            ))}
          </ul>
        </section>
          ) },
          { show: expiring.length > 0, has: true, node: (
        <section key="expiring" className="card">
          <h2>{t('today.docsExpiring')}</h2>
          <ul className="list">
            {expiring.map((d) => <li key={d.id}><strong>{d.title}</strong> <span className="warn">{d.expires_on < today ? t('docs.expired') : t('docs.expires', { date: d.expires_on })}</span></li>)}
          </ul>
          <p><Link href={`/hogar/${id}/documentos`}>{t('docs.title')}</Link></p>
        </section>
          ) },
          { side: true, show: canCal, has: upcoming.length > 0, node: (
        <section key="upcoming" className="card">
          <h2>{t('today.upcoming')}</h2>
          {upcoming.length === 0 ? <p>{t('today.noUpcoming')}</p> : (
            <ul className="list">
              {upcoming.map((o) => (
                <li key={o.key} className="dated">
                  <span className="date-chip" aria-hidden="true">
                    <b>{Number(dayKeyOf(o.start, tz).slice(8))}</b>
                    <small>{new Intl.DateTimeFormat(locale, { month: 'short', timeZone: tz }).format(o.start)}</small>
                  </span>
                  <span>
                    <strong>{o.ev.title}</strong>
                    <small>{fmtUpcoming.format(o.start)}{o.ev.all_day ? '' : ` · ${time.format(o.start)}`}</small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
          ) },
        ];
        // Escritorio: columna principal (lo que hay que hacer) y lateral (resumen y agenda).
        // En el móvil las dos columnas se funden en una sola lista (ver .today-grid en globals.css).
        // Los bloques vacíos no se muestran: el resumen del día ya dice «0 eventos», «0 avisos»…
        const shown = blocks.filter((b) => b.show && b.has);
        const main = shown.filter((b) => !b.side);
        const side = shown.filter((b) => b.side);
        return (
          <div className="today-grid">
            <div className="today-col">
                  {(() => {
                    const isAdminRole = myRole === 'owner' || myRole === 'administrator';
                    const steps = [
                      { done: members.length > 1, href: `/hogar/${id}/miembros`, label: t('today.stepInvite'), show: isAdminRole },
                      { done: weekOccs.length > 0, href: `/hogar/${id}/calendario`, label: t('today.stepEvent'), show: canNewEvent },
                      { done: myTasksAll.length > 0 || attention.length > 0, href: `/hogar/${id}/tareas#nueva`, label: t('today.stepTask'), show: canNewTask },
                      { done: false, href: '/panel', label: t('today.stepPush'), show: true },
                    ].filter((x) => x.show);
                    const pending = steps.filter((x) => !x.done).length;
                    const done = steps.length - pending;
                    const pct = Math.max(5, Math.round((done / steps.length) * 20) * 5);
                    if (steps.length < 2 || (members.length > 1 && weekOccs.length > 0 && (myTasksAll.length > 0 || attention.length > 0))) return null;
                    return (
                      <section className="card first-steps">
                        <div className="steps-head">
                          <div>
                            <h2>{t('today.firstSteps')}</h2>
                            <p><small>{t('today.firstStepsHelp', { n: pending })}</small></p>
                          </div>
                          <span className="steps-count">{done}/{steps.length}</span>
                        </div>
                        <div className="meter steps-meter" aria-hidden="true"><span className={`w${pct}`} /></div>
                        <ol className="list step-list">
                          {steps.map((x, i) => (
                            <li key={x.href + x.label} className={x.done ? 'done' : undefined}>
                              <span className="step-n" aria-hidden="true">{x.done ? '✓' : i + 1}</span>
                              <Link href={x.href}>{x.label}</Link>
                            </li>
                          ))}
                        </ol>
                      </section>
                    );
                  })()}
              {main.map((b) => b.node)}
            </div>
            <aside className="today-col today-side">
            <section className="card summary-card" aria-label={t('today.summary')}>
              <h2>{t('today.summary')}</h2>
              <div className="summary-grid">
                <Link href={`/hogar/${id}/calendario`}><strong>{occs.length}</strong><span>{t('today.sumEvents')}</span></Link>
                <Link href={`/hogar/${id}/tareas`}><strong>{myTasks.length + attention.length}</strong><span>{t('today.sumTasks')}</span></Link>
                <Link href="#notices"><strong>{notifs.length}</strong><span>{t('today.sumNotices')}</span></Link>
                <Link href={`/hogar/${id}/calendario`}><strong>{upcoming.length}</strong><span>{t('today.sumUpcoming')}</span></Link>
              </div>
            </section>
              {side.map((b) => b.node)}
            </aside>
          </div>
        );
      })()}





      <section className="card studio-note">
        <span className="studio-mark"><Logo /></span>
        <div>
          <h2>{t('studio.note')}</h2>
          <p><small>{t('app.tagline')}</small></p>
        </div>
        <span className="studio-rule" aria-hidden="true"></span>
      </section>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('today.title') };
}
