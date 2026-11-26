import EmptyState from '@/components/EmptyState';
import { InstantChoice } from '@/components/Instant';
import { getTranslations } from 'next-intl/server';
import HashDetails from '@/components/HashDetails';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import { ASSIGNABLE_ROLES, type loadHouseholdContext } from '@/lib/context';
import { addDays, dayKeyOf } from '@/lib/dates';
import { earlyWindowDays } from '@/lib/routines';
import { streak, weekStart } from '@/lib/routine-stats';
import { can } from '@/lib/permissions';
import { createResponsibility, setTaskStatus, undoRoutineDone, updateResponsibility } from '@/app/[locale]/hogar/planner-actions';

type Ctx = Awaited<ReturnType<typeof loadHouseholdContext>>;
type Routine = { id: string; title: string; notes: string | null; assignee_id: string | null; backup_id: string | null; due_at: string | null; weekdays: number[]; recurrence: { freq?: string } | null; review_on: string | null };
const FREQS = ['ongoing', 'daily', 'weekly', 'monthly', 'yearly'] as const;

/** Rutinas del hogar: tareas recurrentes con responsable, suplente, días de la semana e historial de quién las hizo. */
export default async function RoutinesSection({ locale, id, ctx }: { locale: string; id: string; ctx: Ctx }) {
  const t = await getTranslations();
  const ql = quickLabels(t);
  const { supabase, me, members, myRole, overrides, tz } = ctx;
  const canCreate = can(myRole, 'tasks', 'create', overrides);
  const canEdit = can(myRole, 'tasks', 'edit', overrides);
  const canConfirm = can(myRole, 'tasks', 'confirm', overrides);
  const { data } = await supabase.from('tasks')
    .select('id, title, notes, assignee_id, backup_id, due_at, weekdays, recurrence, review_on')
    .eq('household_id', id).eq('routine', true).in('status', ['pending', 'accepted', 'in_progress']).order('title');
  const list = (data ?? []) as Routine[];
  const history = new Map<string, Array<{ completed_at: string; completed_by: string | null }>>();
  await Promise.all(list.map(async (r) => {
    const { data: hRows } = await supabase.rpc('routine_history', { p_task: r.id });
    history.set(r.id, (hRows ?? []) as Array<{ completed_at: string; completed_by: string | null }>);
  }));
  const assignable = members.filter((m) => ASSIGNABLE_ROLES.includes(m.role));
  const name = (uid: string | null) => members.find((m) => m.user_id === uid)?.display_name ?? '—';
  const h = (rid?: string) => (
    <>
      <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="responsabilidades" />
      {rid && <input type="hidden" name="id" value={rid} />}
    </>
  );
  const todayLocal = dayKeyOf(new Date(), tz);
  const wk = weekStart(todayLocal), wkEnd = addDays(wk, 6);
  const doneThisWeek = (r: Routine) => (history.get(r.id) ?? []).find((x) => dayKeyOf(new Date(x.completed_at), tz) >= wk);
  const weekItems = list.map((r) => {
    const d = doneThisWeek(r);
    const dueDay = r.due_at ? dayKeyOf(new Date(r.due_at), tz) : null;
    const relevant = !!d || (dueDay !== null && dueDay <= wkEnd);
    return { r, d, overdue: !d && dueDay !== null && dueDay < todayLocal, relevant };
  }).filter((x) => x.relevant);
  const weekDone = weekItems.filter((x) => x.d).length;
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: tz });
  // 1 = lunes ... 7 = domingo (el 1 de enero de 2024 fue lunes)
  const dayName = (n: number, style: 'short' | 'long') => new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, n)));
  const freqOf = (r: Routine) => (r.recurrence?.freq ?? 'ongoing');
  const dayBoxes = (selected: number[]) => (
    <fieldset><legend>{t('resp.weekdays')}</legend>
      {[1, 2, 3, 4, 5, 6, 7].map((n) => (
        <label key={n} className="check"><input type="checkbox" name="weekdays" value={n} defaultChecked={selected.includes(n)} />{dayName(n, 'short')}</label>
      ))}
    </fieldset>
  );

  return (
    <>
      {weekItems.length > 0 && (
        <section className="card" aria-label={t('resp.week')}>
          <h2>{t('resp.week')} <small>· {t('resp.weekSummary', { done: weekDone, total: weekItems.length })}</small></h2>
          <ul className="list">
            {weekItems.map(({ r, d, overdue }) => (
              <li key={r.id}>
                <strong>{r.title}</strong>{' '}
                {d ? <span className="badge">✓ {t('resp.doneWeek')} · {dateFmt.format(new Date(d.completed_at))} · {name(d.completed_by)}</span>
                  : overdue ? <span className="warn">{t('resp.overdue')}</span>
                  : <span className="badge">{t('resp.pendingWeek')}{r.due_at ? ` · ${dateFmt.format(new Date(r.due_at))}` : ''}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {canCreate && (
        <section className="card">
          <HashDetails id="nueva-rutina" className="section"><summary>{t('resp.new')}</summary>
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
          </HashDetails>
        </section>
      )}
      <section className="card" id="rutinas">
        <h2>{t('resp.title')}</h2>
        <p><small>{t('resp.intro')}</small></p>
        {list.length === 0 ? <EmptyState text={t('resp.none')} kind="tasks">{canCreate && <a href="#nueva-rutina" className="button">+ {t('resp.firstCta')}</a>}</EmptyState> : (
          <ul className="list">
            {list.map((r) => {
              const last = history.get(r.id)?.[0];
              const mineOrBackup = r.assignee_id === me || r.backup_id === me || canEdit;
              return (
                <li key={r.id}>
                  <div><strong>{r.title}</strong> <span className="badge">{r.weekdays.length ? r.weekdays.map((n) => dayName(n, 'long')).join(', ') : t(`resp.freq.${freqOf(r)}`)}</span></div>
                  <small>{t('resp.owner')}: {name(r.assignee_id)}{r.backup_id ? ` · ${t('resp.backup')}: ${name(r.backup_id)}` : ` · ${t('resp.noBackup')}`}{r.review_on ? ` · ${t('resp.review')}: ${r.review_on}` : ''}</small>
                  {r.due_at && <small>{t('resp.next')}: {dateFmt.format(new Date(r.due_at))}</small>}
                  {(() => { const n = streak((history.get(r.id) ?? []).map((x) => x.completed_at), r.recurrence, r.weekdays, todayLocal, tz); return n >= 2 ? <small className="streak">{t('resp.streak', { n })}</small> : null; })()}
                  {last && <small>{t('resp.lastDone', { name: name(last.completed_by), date: dateFmt.format(new Date(last.completed_at)) })}</small>}
                  {!r.backup_id && <span className="warn">{t('resp.noBackup')}</span>}
                  {r.review_on && r.review_on < todayLocal && <span className="warn">{t('resp.reviewDue')}</span>}
                  {r.notes && <p>{r.notes}</p>}
                  {canConfirm && mineOrBackup && r.due_at && dayKeyOf(new Date(r.due_at), tz) <= addDays(todayLocal, earlyWindowDays(r.recurrence, r.weekdays, dayKeyOf(new Date(r.due_at), tz))) && (
                    <InstantChoice action={setTaskStatus} name="status" choices={[{ value: 'done', label: t('resp.done'), done: t('resp.doneNow') }]}>{h(r.id)}</InstantChoice>
                  )}
                  {canConfirm && mineOrBackup && last && dayKeyOf(new Date(last.completed_at), tz) >= addDays(todayLocal, -7) && (
                    <form action={undoRoutineDone} className="inline">{h(r.id)}
                      <button className="button small secondary" type="submit">{t('resp.undo')}</button>
                    </form>
                  )}
                  {canEdit && (
                    <details>
                      <summary>{t('tasks.manage')}</summary>
                      <form action={updateResponsibility}>{h(r.id)}
                        <label>{t('resp.owner')}
                          <select name="owner" defaultValue={r.assignee_id ?? ''}>{assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                        </label>
                        <label>{t('resp.backup')}
                          <select name="backup" defaultValue={r.backup_id ?? ''}><option value="">—</option>{assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select>
                        </label>
                        {dayBoxes(r.weekdays)}
                        <label>{t('resp.review')}<input type="date" name="nextReview" defaultValue={r.review_on ?? ''} /></label>
                        <label className="check"><input type="checkbox" name="archived" />{t('resp.archive')}</label>
                        <button className="button small" type="submit">{t('cal.save')}</button>
                      </form>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
