import Toast from '@/components/Toast';
import { InstantCreate, InstantTick } from '@/components/Instant';
import EmptyState from '@/components/EmptyState';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import { Link } from '@/i18n/navigation';
import { ASSIGNABLE_ROLES, loadHouseholdContext } from '@/lib/context';
import { dayKeyOf, nowMs, utcToLocalInput } from '@/lib/dates';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { cursorList, uniqueBy } from '@/lib/pagination';
import { can } from '@/lib/permissions';
import RoutinesSection from '@/components/RoutinesSection';
import { cancelTask, createTask, reassignTask, respondTask, setTaskStatus, updateTask } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Task = { id: string; title: string; notes: string | null; status: string; priority: string; due_at: string | null; assignee_id: string | null; recurrence: unknown };

export default async function TasksPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string; ver?: string; antes?: string | string[] }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const ctx = await loadHouseholdContext(locale, id);
  const { supabase, me, members, myRole, overrides, tz } = ctx;
  const canCreate = can(myRole, 'tasks', 'create', overrides);
  const canEdit = can(myRole, 'tasks', 'edit', overrides);
  const canConfirm = can(myRole, 'tasks', 'confirm', overrides);
  const showAll = sp.ver === 'todas';
  // Cursor `due_at|id`: las tareas van por fecha límite (las sin fecha al final) y el id desempata.
  const parseCursor = (v: string): { due: string | null; id: string } | null => {
    const i = v.lastIndexOf('|');
    if (i < 0) return null;
    const due = v.slice(0, i) || null;
    const tid = v.slice(i + 1);
    if (!/^[0-9a-f-]{36}$/i.test(tid) || (due && Number.isNaN(Date.parse(due)))) return null;
    return { due: due ? new Date(due).toISOString() : null, id: tid };
  };
  const cursors = cursorList(sp.antes).map(parseCursor).filter((c): c is { due: string | null; id: string } => c !== null);
  const statuses = showAll
    ? ['pending', 'accepted', 'in_progress', 'done', 'rejected', 'cancelled']
    : ['pending', 'accepted', 'in_progress', 'rejected'];
  const pageQuery = (cursor?: { due: string | null; id: string }) => {
    let query = supabase.from('tasks')
      .select('id, title, notes, status, priority, due_at, assignee_id, recurrence').eq('household_id', id).eq('routine', false)
      .in('status', statuses);
    if (cursor?.due) {
      query = query.or(`due_at.gt.${cursor.due},and(due_at.eq.${cursor.due},id.gt.${cursor.id}),due_at.is.null`);
    } else if (cursor) {
      query = query.is('due_at', null).gt('id', cursor.id);
    }
    return query.order('due_at', { nullsFirst: false }).order('id').limit(200);
  };
  const pages = await Promise.all([pageQuery(), ...cursors.map((c) => pageQuery(c))]);
  const tasks = uniqueBy(pages.flatMap((p) => (p.data ?? []) as Task[]), (k) => k.id);
  const hasMore = pages.some((p) => (p.data?.length ?? 0) === 200);
  const lastTask = tasks[tasks.length - 1];
  const moreParams = new URLSearchParams();
  if (showAll) moreParams.set('ver', 'todas');
  for (const c of [...cursors.map((x) => `${x.due ?? ''}|${x.id}`), lastTask ? `${lastTask.due_at ? new Date(lastTask.due_at).toISOString() : ''}|${lastTask.id}` : ''].filter(Boolean)) {
    moreParams.append('antes', c);
  }
  const moreHref = `/hogar/${id}/tareas?${moreParams.toString()}`;
  // «Crear la primera tarea» solo si de verdad no hay ninguna (ni hechas ni rutinas).
  const { count: everCount } = tasks.length === 0
    ? await supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('household_id', id)
    : { count: tasks.length };
  const brandNew = (everCount ?? 0) === 0;
  const assignable = members.filter((m) => ASSIGNABLE_ROLES.includes(m.role));
  const name = (uid: string | null) => (uid ? members.find((m) => m.user_id === uid)?.display_name ?? '—' : t('tasks.unassigned'));
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz });
  // Fechas en lenguaje natural («mañana · 20:00»), como en «Hoy».
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: tz });
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const todayKey = dayKeyOf(new Date(), tz);
  const when = (iso: string) => {
    const days = Math.round((Date.parse(dayKeyOf(iso, tz)) - Date.parse(todayKey)) / 86400000);
    return Math.abs(days) <= 14 ? `${rel.format(days, 'day')} · ${time.format(new Date(iso))}` : fmt.format(new Date(iso));
  };
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const now = nowMs();
  const keep = showAll ? 'ver=todas' : '';
  const h = (tid?: string) => (
    <>
      <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="tareas" />
      <input type="hidden" name="keep" value={keep} />{tid && <input type="hidden" name="id" value={tid} />}
    </>
  );

  return (
    <>
      <HouseholdTabs id={id} current="tareas" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('tasks.title')}</h1>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {/* Filtros como en una app: pendientes / con terminadas, y acceso a las rutinas. */}
        <nav className="seg-mini" aria-label={t('tasks.title')}>
          <Link href={`/hogar/${id}/tareas`} aria-current={showAll ? undefined : 'page'}>{t('tasks.filterOpen')}</Link>
          <Link href={`/hogar/${id}/tareas?ver=todas`} aria-current={showAll ? 'page' : undefined}>{t('tasks.filterAll')}</Link>
          <a href="#rutinas">{t('resp.title')}</a>
        </nav>
        <ul className="list pending-list" id="pending-tasks" />
        {tasks.length === 0 ? (brandNew
          ? <EmptyState text={t('tasks.none')} kind="tasks">{canCreate && <a href="#nueva" className="button">+ {t('tasks.firstCta')}</a>}</EmptyState>
          : <p className="all-clear">{t('tasks.allClear')}</p>) : (
          <ul className="list task-list">
            {tasks.map((k) => {
              const mine = k.assignee_id === me;
              const open = ['pending', 'accepted', 'in_progress'].includes(k.status);
              const canTick = open && canConfirm && (mine || canEdit);
              const late = open && k.due_at && new Date(k.due_at).getTime() < now;
              return (
                <li key={k.id} className={`task-row${k.status === 'done' ? ' done' : ''}`}>
                  {/* Un toque en el círculo y la tarea queda hecha. */}
                  {canTick ? (
                    <InstantTick action={setTaskStatus} label={`${t('tasks.complete')}: ${k.title}`}>{h(k.id)}</InstantTick>
                  ) : <span className={`tick static${k.status === 'done' ? ' on' : ''}`} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m7 12.5 3.2 3.2L17 9" /></svg></span>}
                  <div className="task-body">
                    <strong className={k.status === 'done' ? 'struck' : undefined}>{k.title}</strong>
                    <small>
                      {name(k.assignee_id)}{k.due_at ? ` · ${when(k.due_at)}` : ''}
                      {k.status !== 'accepted' && k.status !== 'done' && <span className="badge">{t(`tasks.status.${k.status}`)}</span>}
                      {k.priority !== 'normal' && <span className={`badge prio-${k.priority}`}>{t(`tasks.priority.${k.priority}`)}</span>}
                      {k.recurrence ? <span className="badge">{t('cal.repeats')}</span> : null}
                    </small>
                    {late && <span className="warn">{t('tasks.overdue')}</span>}
                    {k.status === 'rejected' && <span className="warn">{t('tasks.rejectedHint')}</span>}
                    {k.notes && <p className="task-notes">{k.notes}</p>}
                    {mine && k.status === 'pending' && (
                      <form action={respondTask} className="inline">{h(k.id)}
                        <button className="button small" name="accept" value="yes" type="submit">{t('tasks.accept')}</button>
                        <button className="button small danger" name="accept" value="no" type="submit">{t('tasks.reject')}</button>
                      </form>
                    )}
                    {mine && canConfirm && k.status === 'accepted' && (
                      <form action={setTaskStatus} className="inline">{h(k.id)}
                        <button className="link small-link" name="status" value="in_progress" type="submit">{t('tasks.start')}</button>
                      </form>
                    )}
                  {canEdit && open && (
                    <details>
                      <summary>{t('tasks.manage')}</summary>
                      <form action={updateTask}>{h(k.id)}
                        <label>{t('tasks.fTitle')}<input name="title" defaultValue={k.title} required maxLength={120} /></label>
                        <label>{t('tasks.fNotes')}<input name="notes" defaultValue={k.notes ?? ''} maxLength={2000} /></label>
                        <label>{t('tasks.fPriority')}
                          <select name="priority" defaultValue={k.priority}>{(['low', 'normal', 'high', 'urgent'] as const).map((p) => <option key={p} value={p}>{t(`tasks.priority.${p}`)}</option>)}</select>
                        </label>
                        <QuickDate name="due" mode="datetime" label={t('tasks.fDue')} labels={ql} defaultTime="20:00" defaultValue={k.due_at ? utcToLocalInput(k.due_at, tz).slice(0, 16) : ''} />
                        <button className="button small" type="submit">{t('cal.save')}</button>
                      </form>
                      <form action={reassignTask} className="inline">{h(k.id)}
                        <select name="assignee" defaultValue={k.assignee_id ?? ''} aria-label={t('tasks.fAssignee')}>
                          <option value="">{t('tasks.unassigned')}</option>
                          {assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
                        </select>
                        <button className="button small" type="submit">{t('tasks.reassign')}</button>
                      </form>
                      <form action={cancelTask} className="inline">{h(k.id)}
                        <button data-confirm={t('confirm.sure')} className="button small danger" type="submit">{t('tasks.cancelTask')}</button>
                      </form>
                    </details>
                  )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {hasMore && (
          <p className="inline quick"><Link className="button small ghost" href={moreHref}>{t('app.loadMore')}</Link></p>
        )}
      </section>

      {canCreate && (
        <section className="card create-card">
          <HashDetails id="nueva" className="section"><summary>{t('tasks.new')}</summary>
          <InstantCreate action={createTask} pendingInto="pending-tasks" savingLabel={t('app.saving')}>{h()}
            <label>{t('tasks.fTitle')}<input name="title" required maxLength={120} /></label>
            <QuickDate name="due" mode="datetime" label={t('tasks.fDue')} labels={ql} defaultTime="20:00" />
            <label>{t('tasks.fAssignee')}
              <select name="assignee" defaultValue="">
                <option value="">{t('tasks.unassigned')}</option>
                {assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
              </select>
            </label>
            <details>
              <summary>{t('tasks.moreOptions')}</summary>
              <label>{t('tasks.fNotes')}<input name="notes" maxLength={2000} /></label>
              <label>{t('tasks.fPriority')}
                <select name="priority" defaultValue="normal">{(['low', 'normal', 'high', 'urgent'] as const).map((p) => <option key={p} value={p}>{t(`tasks.priority.${p}`)}</option>)}</select>
              </label>
              <label>{t('cal.fRepeat')}
                <select name="freq" defaultValue="none">{(['none', 'daily', 'weekly', 'monthly', 'yearly'] as const).map((f) => <option key={f} value={f}>{t(`cal.freq.${f}`)}</option>)}</select>
              </label>
              <label>{t('cal.fInterval')}<input type="number" name="interval" min={1} max={52} defaultValue={1} /></label>
              <QuickDate name="until" label={t('cal.fUntil')} labels={ql} />
            </details>
            <button className="button" type="submit">{t('tasks.create')}</button>
          </InstantCreate>
        </HashDetails>
        </section>
      )}
      <RoutinesSection locale={locale} id={id} ctx={ctx} />
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('tasks.title') };
}
