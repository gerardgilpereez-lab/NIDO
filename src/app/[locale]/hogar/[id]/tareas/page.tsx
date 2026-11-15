import Toast from '@/components/Toast';
import EmptyState from '@/components/EmptyState';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import { Link } from '@/i18n/navigation';
import { ASSIGNABLE_ROLES, loadHouseholdContext } from '@/lib/context';
import { nowMs, utcToLocalInput } from '@/lib/dates';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import RoutinesSection from '@/components/RoutinesSection';
import { cancelTask, createTask, reassignTask, respondTask, setTaskStatus, updateTask } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Task = { id: string; title: string; notes: string | null; status: string; priority: string; due_at: string | null; assignee_id: string | null; recurrence: unknown };

export default async function TasksPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string; ver?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);
  const ctx = await loadHouseholdContext(locale, id);
  const { supabase, me, members, myRole, overrides, tz, household } = ctx;
  const canCreate = can(myRole, 'tasks', 'create', overrides);
  const canEdit = can(myRole, 'tasks', 'edit', overrides);
  const canConfirm = can(myRole, 'tasks', 'confirm', overrides);
  const showAll = sp.ver === 'todas';
  const { data } = await supabase.from('tasks')
    .select('id, title, notes, status, priority, due_at, assignee_id, recurrence').eq('household_id', id).eq('routine', false)
    .in('status', showAll ? ['pending', 'accepted', 'in_progress', 'done', 'rejected', 'cancelled'] : ['pending', 'accepted', 'in_progress', 'rejected'])
    .order('due_at', { nullsFirst: false }).limit(200);
  const tasks = (data ?? []) as Task[];
  const assignable = members.filter((m) => ASSIGNABLE_ROLES.includes(m.role));
  const name = (uid: string | null) => (uid ? members.find((m) => m.user_id === uid)?.display_name ?? '—' : t('tasks.unassigned'));
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz });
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
      <p className="backlink"><Link href="/panel">← {t('hogar.back')}</Link></p>
      <HouseholdTabs id={id} current="tareas" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('tasks.title')}</h1>
        <p className="sub">{household.name}</p>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        <p><a href="#rutinas">{t('resp.title')} ↓</a> · <Link href={`/hogar/${id}/tareas${showAll ? '' : '?ver=todas'}`}>{showAll ? t('tasks.hideDone') : t('tasks.showDone')}</Link></p>
        {tasks.length === 0 ? <EmptyState text={t('tasks.none')}>{canCreate && <a href="#nueva" className="button">+ {t('tasks.firstCta')}</a>}</EmptyState> : (
          <ul className="list">
            {tasks.map((k) => {
              const mine = k.assignee_id === me;
              const open = ['pending', 'accepted', 'in_progress'].includes(k.status);
              return (
                <li key={k.id}>
                  <div>
                    <strong>{k.title}</strong> <span className={`badge prio-${k.priority}`}>{t(`tasks.priority.${k.priority}`)}</span>{' '}
                    <span className="badge">{t(`tasks.status.${k.status}`)}</span>
                    {k.recurrence ? <span className="badge">{t('cal.repeats')}</span> : null}
                  </div>
                  <small>{name(k.assignee_id)}{k.due_at ? ` · ${fmt.format(new Date(k.due_at))}` : ''}</small>
                  {open && k.due_at && new Date(k.due_at).getTime() < now && <span className="warn">⚠ {t('tasks.overdue')}</span>}
                  {k.status === 'rejected' && <span className="warn">⚠ {t('tasks.rejectedHint')}</span>}
                  {k.notes && <p>{k.notes}</p>}
                  {mine && k.status === 'pending' && (
                    <form action={respondTask} className="inline">{h(k.id)}
                      <button className="button small" name="accept" value="yes" type="submit">{t('tasks.accept')}</button>
                      <button className="button small danger" name="accept" value="no" type="submit">{t('tasks.reject')}</button>
                    </form>
                  )}
                  {mine && canConfirm && ['accepted', 'in_progress'].includes(k.status) && (
                    <form action={setTaskStatus} className="inline">{h(k.id)}
                      {k.status === 'accepted' && <button className="button small ghost" name="status" value="in_progress" type="submit">{t('tasks.start')}</button>}
                      <button className="button small" name="status" value="done" type="submit">{t('tasks.complete')}</button>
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
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {canCreate && (
        <section className="card">
          <HashDetails id="nueva" className="section"><summary>{t('tasks.new')}</summary>
          <form action={createTask}>{h()}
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
          </form>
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
