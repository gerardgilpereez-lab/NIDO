'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import type { ZodType } from 'zod';
import { redirect } from '@/i18n/navigation';
import { endOfDayInTimezone, localInputToUtcISO, startOfDayInTimezone } from '@/lib/dates';
import { parseEuros } from '@/lib/balances';
import { parseSubject } from '@/lib/health';
import { errorCode } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import {
  eventRespondSchema, eventShareSchema, eventInviteSchema, linkedRsvpSchema, listShareSchema, eventSchema, eventUpdateSchema, idSchema, responsibilitySchema,
  responsibilityUpdateSchema, SECTIONS, taskReassignSchema, taskRespondSchema, taskSchema,
  taskStatusSchema, taskUpdateSchema, shoppingCheckSchema, shoppingItemSchema, shoppingListArchiveSchema,
  shoppingListRefSchema, shoppingListSchema, expenseSchema, expenseUpdateSchema, occurrenceSchema, settlementSchema,
  eventCategorySchema, eventCategoryDeleteSchema, householdOnlySchema, healthDoseSchema, healthGrantSchema, healthItemSchema, healthItemUpdateSchema, chatSchema, stockSchema, personCardSchema, checkinSchema,
  incomeSchema, incomeUpdateSchema, incomeStatusSchema, potPlanSchema, potMovementSchema,
} from '@/lib/validation';

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Result = { error: { message: string } | null };
const obj = (fd: FormData) => Object.fromEntries(fd.entries());

const PATHS: Record<(typeof SECTIONS)[number], string> = {
  hoy: '', calendario: '/calendario', tareas: '/tareas', responsabilidades: '/tareas', compra: '/compra', gastos: '/gastos', salud: '/salud', documentos: '/documentos', chat: '/chat',
};

async function back(fd: FormData, household: string, query: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  const section = SECTIONS.find((s) => s === fd.get('section')) ?? 'hoy';
  const keep = String(fd.get('keep') ?? '');
  const extra = /^[a-z]+=[\w-]+(&[a-z]+=[\w-]+)*$/.test(keep) ? Object.fromEntries(new URLSearchParams(keep)) : {};
  // Tras cualquier cambio, invalida la caché del navegador: si no, guardar dos veces seguidas
  // algo que vuelve a la misma dirección mostraba la página anterior (datos sin actualizar).
  revalidatePath('/', 'layout');
  return redirect({ href: { pathname: `/hogar/${household}${PATHS[section]}`, query: { ...extra, ...query } }, locale });
}

async function timezone(supabase: Supabase, household: string) {
  const { data } = await supabase.from('households').select('timezone').eq('id', household).maybeSingle();
  return (data?.timezone as string | undefined) ?? 'Europe/Madrid';
}

/** Valida, ejecuta una función SQL (que aplica los permisos) y vuelve a la pantalla de origen. */
async function run<T extends { household: string }>(
  fd: FormData, schema: ZodType<T>, ok: string,
  exec: (supabase: Supabase, v: T, tz: string) => PromiseLike<Result>,
) {
  const rawHousehold = String(fd.get('household') ?? '');
  const parsed = schema.safeParse(obj(fd));
  if (!parsed.success) return back(fd, rawHousehold, { error: 'invalid' });

  const supabase = await createClient();
  let result: Result;
  try {
    result = await exec(supabase, parsed.data, await timezone(supabase, parsed.data.household));
  } catch {
    return back(fd, parsed.data.household, { error: 'invalid' });
  }
  if (result.error) return back(fd, parsed.data.household, { error: errorCode(result.error.message) });
  return back(fd, parsed.data.household, { info: ok });
}

const recurrence = (v: { freq: string; interval: number; until?: string }) =>
  v.freq === 'none' ? null : { freq: v.freq, interval: v.interval, ...(v.until ? { until: v.until } : {}) };

/** Convierte las fechas del formulario a instantes UTC; «todo el día» ocupa del inicio al final del día. */
function eventTimes(v: { start: string; end?: string; allDay: boolean }, tz: string) {
  const day = (s: string) => s.slice(0, 10);
  if (v.allDay) {
    const last = v.end && day(v.end) >= day(v.start) ? day(v.end) : day(v.start);
    return { start: startOfDayInTimezone(day(v.start), tz), end: endOfDayInTimezone(last, tz) };
  }
  const start = localInputToUtcISO(v.start, tz);
  const end = v.end ? localInputToUtcISO(v.end, tz) : new Date(new Date(start).getTime() + 3600_000).toISOString();
  return { start, end };
}

const ids = (fd: FormData, name: string) => fd.getAll(name).map(String).filter((s) => /^[0-9a-f-]{36}$/i.test(s));

/** Lee los importes personalizados de reparto (campos `share_<userId>`) para los participantes dados. */
function customShares(fd: FormData, users: string[]): number[] | null {
  const cents = users.map((u) => parseEuros(String(fd.get(`share_${u}`) ?? '')));
  return cents.every((c) => c !== null && c > 0) ? (cents as number[]) : null;
}

export async function createEvent(fd: FormData) {
  const users = ids(fd, 'participants'), managed = ids(fd, 'managed');
  const remind = fd.getAll('remind').map(Number).filter((n) => [10, 30, 60, 120, 1440, 2880].includes(n));
  return run(fd, eventSchema, 'event_created', async (s, v, tz) => {
    const { start, end } = eventTimes(v, tz);
    const r = await s.rpc('create_event', {
      p_household: v.household, p_title: v.title, p_description: v.description ?? null, p_location: v.location ?? null,
      p_start: start, p_end: end, p_all_day: v.allDay, p_visibility: v.visibility,
      p_recurrence: recurrence(v), p_participants: users, p_managed: managed,
    });
    if (!r.error && r.data) await s.rpc('set_event_category', { p_event: r.data, p_category: v.category });
    if (!r.error && r.data) await s.rpc('set_event_reminders', { p_event: r.data, p_minutes: remind });
    if (!r.error && v.notify && r.data && v.visibility === 'household') await s.rpc('notify_event', { p_event: r.data });
    return r;
  });
}

export const updateEvent = async (fd: FormData) =>
  run(fd, eventUpdateSchema, 'event_updated', async (s, v, tz) => {
    const { start, end } = eventTimes(v, tz);
    const r = await s.rpc('update_event', {
      p_event: v.id, p_title: v.title, p_description: v.description ?? null, p_location: v.location ?? null,
      p_start: start, p_end: end, p_all_day: v.allDay,
    });
    if (!r.error) await s.rpc('set_event_category', { p_event: v.id, p_category: v.category });
    return r;
  });

export const createEventCategory = async (fd: FormData) =>
  run(fd, eventCategorySchema, 'event_updated', (s, v) => s.rpc('create_event_category', { p_household: v.household, p_name: v.name, p_color: v.color }));

export const deleteEventCategory = async (fd: FormData) =>
  run(fd, eventCategoryDeleteSchema, 'event_updated', (s, v) => s.rpc('delete_event_category', { p_category: v.id }));

export const saveHiddenCategories = async (fd: FormData) => {
  // Las casillas marcadas son los tipos que se MUESTRAN; el resto se ocultan.
  const shown = new Set(fd.getAll('shown').map(String));
  const hidden = ['family', 'medical', 'school', 'party', 'sport', 'work'].filter((c) => !shown.has(c));
  return run(fd, householdOnlySchema, 'event_updated', (s, v) => s.rpc('set_hidden_categories', { p_household: v.household, p_hidden: hidden }));
};

export const cancelEvent = async (fd: FormData) =>
  run(fd, idSchema, 'event_cancelled', (s, v) => s.rpc('cancel_event', { p_event: v.id }));

export const cancelOccurrence = async (fd: FormData) =>
  run(fd, occurrenceSchema, 'occurrence_cancelled', (s, v) => s.rpc('cancel_occurrence', { p_event: v.id, p_index: v.index }));

export const restoreOccurrence = async (fd: FormData) =>
  run(fd, occurrenceSchema, 'occurrence_restored', (s, v) => s.rpc('restore_occurrence', { p_event: v.id, p_index: v.index }));

export const respondEvent = async (fd: FormData) =>
  run(fd, eventRespondSchema, 'event_responded', (s, v) => s.rpc('respond_event', { p_event: v.id, p_response: v.response }));

export const createTask = async (fd: FormData) =>
  run(fd, taskSchema, 'task_created', (s, v, tz) => s.rpc('create_task', {
    p_household: v.household, p_title: v.title, p_notes: v.notes ?? null, p_priority: v.priority,
    p_due: v.due ? localInputToUtcISO(v.due, tz) : null, p_assignee: v.assignee ?? null, p_recurrence: recurrence(v),
  }));

export const updateTask = async (fd: FormData) =>
  run(fd, taskUpdateSchema, 'task_updated', (s, v, tz) => s.rpc('update_task', {
    p_task: v.id, p_title: v.title, p_notes: v.notes ?? null, p_priority: v.priority,
    p_due: v.due ? localInputToUtcISO(v.due, tz) : null,
  }));

export const respondTask = async (fd: FormData) =>
  run(fd, taskRespondSchema, 'task_updated', (s, v) => s.rpc('respond_task', { p_task: v.id, p_accept: v.accept === 'yes' }));

export const setTaskStatus = async (fd: FormData) =>
  run(fd, taskStatusSchema, 'task_updated', (s, v) => s.rpc('set_task_status', { p_task: v.id, p_status: v.status }));

export const undoRoutineDone = async (fd: FormData) =>
  run(fd, idSchema, 'task_updated', (s, v) => s.rpc('undo_routine_done', { p_task: v.id }));

export const reassignTask = async (fd: FormData) =>
  run(fd, taskReassignSchema, 'task_updated', (s, v) => s.rpc('reassign_task', { p_task: v.id, p_assignee: v.assignee ?? null }));

export const cancelTask = async (fd: FormData) =>
  run(fd, idSchema, 'task_cancelled', (s, v) => s.rpc('cancel_task', { p_task: v.id }));

const weekdays = (fd: FormData) => fd.getAll('weekdays').map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7);

export const createResponsibility = async (fd: FormData) => {
  const days = weekdays(fd);
  return run(fd, responsibilitySchema, 'responsibility_saved', (s, v) => s.rpc('create_routine', {
    p_household: v.household, p_title: v.title, p_notes: v.notes ?? null, p_owner: v.owner,
    p_backup: v.backup ?? null, p_days: days, p_frequency: v.frequency, p_review: v.nextReview ?? null,
  }));
};

export const updateResponsibility = async (fd: FormData) => {
  const days = weekdays(fd);
  return run(fd, responsibilityUpdateSchema, 'responsibility_saved', (s, v) => s.rpc('update_routine', {
    p_task: v.id, p_owner: v.owner, p_backup: v.backup ?? null, p_days: days, p_review: v.nextReview ?? null, p_archive: v.archived,
  }));
};

export async function markNotificationsRead(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  const supabase = await createClient();
  await supabase.rpc('mark_notifications_read', { p_household: household });
  return back(fd, household, {});
}


export const createShoppingList = async (fd: FormData) =>
  run(fd, shoppingListSchema, 'list_created', (s, v) => s.rpc('create_shopping_list', { p_household: v.household, p_name: v.name }));
export const archiveShoppingList = async (fd: FormData) =>
  run(fd, shoppingListArchiveSchema, 'list_updated', (s, v) => s.rpc('archive_shopping_list', { p_list: v.id, p_archived: v.archived === 'yes' }));
export const addShoppingItem = async (fd: FormData) =>
  run(fd, shoppingItemSchema, 'item_added', (s, v) => s.rpc('add_shopping_item', { p_list: v.list, p_name: v.name, p_quantity: v.quantity ?? null }));
export const checkShoppingItem = async (fd: FormData) =>
  run(fd, shoppingCheckSchema, 'item_updated', (s, v) => s.rpc('set_shopping_item_checked', { p_item: v.id, p_checked: v.checked === 'yes' }));
export const deleteShoppingItem = async (fd: FormData) =>
  run(fd, shoppingListRefSchema, 'item_updated', (s, v) => s.rpc('delete_shopping_item', { p_item: v.id }));
export const clearCheckedItems = async (fd: FormData) =>
  run(fd, shoppingListRefSchema, 'item_updated', (s, v) => s.rpc('clear_checked_items', { p_list: v.id }));

/**
 * «Pagado desde la cuenta común» (paidBy = 'pot') solo vale para gastos del hogar. La base de datos
 * sigue guardando una persona en paid_by (quien lo apunta), pero el gasto queda marcado como de la
 * cuenta común y no entra en las deudas entre miembros.
 */
async function paidFrom(s: Supabase, paidBy: string, scope: string): Promise<{ payer: string; from: 'pot' | 'member' }> {
  if (paidBy !== 'pot') return { payer: paidBy, from: 'member' };
  const { data } = await s.auth.getUser();
  const me = data.user?.id ?? '';
  return { payer: me, from: scope === 'shared' ? 'pot' : 'member' };
}

export async function createExpense(fd: FormData) {
  const users = ids(fd, 'participants');
  return run(fd, expenseSchema, 'expense_created', async (s, v) => {
    const cents = parseEuros(v.amount);
    if (cents === null) return { error: { message: 'invalid amount' } };
    const shares = v.splitMode === 'custom' ? customShares(fd, users) : null;
    const pot = await paidFrom(s, v.paidBy, v.scope);
    const r = await s.rpc('create_expense', {
      p_household: v.household, p_description: v.description, p_amount_cents: cents, p_category: v.category,
      p_spent_on: v.date, p_paid_by: pot.payer, p_participants: users, p_scope: v.scope, p_kind: v.kind,
      p_split_mode: shares ? 'custom' : 'equal', p_shares_cents: shares,
    });
    if (r.error || pot.from === 'member') return r;
    return s.rpc('set_expense_paid_from', { p_expense: r.data as string, p_from: 'pot' });
  });
}
export async function updateExpense(fd: FormData) {
  const users = ids(fd, 'participants');
  return run(fd, expenseUpdateSchema, 'expense_updated', async (s, v) => {
    const cents = parseEuros(v.amount);
    if (cents === null) return { error: { message: 'invalid amount' } };
    const shares = v.splitMode === 'custom' ? customShares(fd, users) : null;
    const pot = await paidFrom(s, v.paidBy, v.scope);
    const r = await s.rpc('update_expense', {
      p_expense: v.id, p_description: v.description, p_amount_cents: cents, p_category: v.category,
      p_spent_on: v.date, p_paid_by: pot.payer, p_participants: users, p_scope: v.scope, p_kind: v.kind,
      p_split_mode: shares ? 'custom' : 'equal', p_shares_cents: shares,
    });
    if (r.error) return r;
    return s.rpc('set_expense_paid_from', { p_expense: v.id, p_from: pot.from });
  });
}

export async function createIncome(fd: FormData) {
  return run(fd, incomeSchema, 'income_created', async (s, v) => {
    const cents = parseEuros(v.amount);
    if (cents === null) return { error: { message: 'invalid amount' } };
    return s.rpc('create_income', {
      p_household: v.household, p_owner: v.owner, p_name: v.name, p_amount_cents: cents,
      p_scope: v.scope, p_frequency: v.frequency, p_expected_on: v.date,
    });
  });
}
export async function updateIncome(fd: FormData) {
  return run(fd, incomeUpdateSchema, 'income_updated', async (s, v) => {
    const cents = parseEuros(v.amount);
    if (cents === null) return { error: { message: 'invalid amount' } };
    return s.rpc('update_income', {
      p_income: v.id, p_name: v.name, p_amount_cents: cents, p_scope: v.scope, p_frequency: v.frequency, p_expected_on: v.date,
    });
  });
}
export const setIncomeStatus = async (fd: FormData) =>
  run(fd, incomeStatusSchema, 'income_status_set', (s, v) => s.rpc('set_income_status', { p_income: v.id, p_status: v.status }));
export const deleteIncome = async (fd: FormData) =>
  run(fd, idSchema, 'income_deleted', (s, v) => s.rpc('set_income_status', { p_income: v.id, p_status: 'cancelado' }));
export const deleteExpense = async (fd: FormData) =>
  run(fd, shoppingListRefSchema, 'expense_deleted', (s, v) => s.rpc('delete_expense', { p_expense: v.id }));
export async function createSettlement(fd: FormData) {
  return run(fd, settlementSchema, 'settlement_created', async (s, v) => {
    const cents = parseEuros(v.amount);
    if (cents === null) return { error: { message: 'invalid amount' } };
    return s.rpc('create_settlement', { p_household: v.household, p_from: v.from, p_to: v.to, p_amount_cents: cents });
  });
}

export const updateHealthItem = async (fd: FormData) =>
  run(fd, healthItemUpdateSchema, 'health_saved', (s, v) =>
    s.rpc('update_health_item', {
      p_item: v.id, p_title: v.title, p_detail: v.detail ?? null, p_dose: v.dose ?? null,
      p_times: v.timesList, p_start: v.start ?? null, p_end: v.end ?? null,
    }));

export const addHealthItem = async (fd: FormData) =>
  run(fd, healthItemSchema, 'health_saved', (s, v) => {
    const sub = parseSubject(v.subject)!;
    return s.rpc('add_health_item', {
      p_household: v.household, p_subject_user: sub.user, p_subject_managed: sub.managed, p_kind: v.kind, p_title: v.title,
      p_detail: v.detail ?? null, p_dose: v.dose ?? null, p_times: v.timesList, p_start: v.start ?? null, p_end: v.end ?? null,
    });
  });
export const stopHealthItem = async (fd: FormData) =>
  run(fd, shoppingListRefSchema, 'health_saved', (s, v) => s.rpc('stop_health_item', { p_item: v.id }));
export const logDose = async (fd: FormData) =>
  run(fd, healthDoseSchema, 'dose_logged', (s, v) => s.rpc('log_dose', { p_item: v.id, p_date: v.date, p_slot: v.slot, p_status: v.status, p_note: null }));
export const grantHealth = async (fd: FormData) =>
  run(fd, healthGrantSchema, 'health_saved', (s, v) => {
    const sub = parseSubject(v.subject)!;
    return s.rpc('grant_health_access', { p_household: v.household, p_grantee: v.grantee, p_subject_user: sub.user, p_subject_managed: sub.managed, p_level: v.level });
  });
export const revokeHealth = async (fd: FormData) =>
  run(fd, shoppingListRefSchema, 'health_saved', (s, v) => s.rpc('revoke_health_access', { p_grant: v.id }));

export const sendMessage = async (fd: FormData) =>
  run(fd, chatSchema, 'sent', (s, v) => s.rpc('send_message', { p_household: v.household, p_body: v.body }));
export const deleteMessage = async (fd: FormData) =>
  run(fd, shoppingListRefSchema, 'sent', (s, v) => s.rpc('delete_message', { p_message: v.id }));

export const setEventShared = async (fd: FormData) =>
  run(fd, eventShareSchema, 'event_shared', (s, v) => s.rpc('set_event_shared', { p_event: v.id, p_shared: v.shared === 'true' }));

export const inviteLinkedEvent = async (fd: FormData) =>
  run(fd, eventInviteSchema, 'event_invited', (s, v) => s.rpc('invite_linked_event', { p_event: v.id }));

export const respondLinkedEvent = async (fd: FormData) =>
  run(fd, linkedRsvpSchema, 'rsvp_saved', (s, v) => s.rpc('respond_linked_event', {
    p_event: v.id, p_household: v.household, p_response: v.response, p_guests: v.response === 'accepted' ? v.guests : 0,
  }));

export const setListShared = async (fd: FormData) =>
  run(fd, listShareSchema, 'list_updated', (s, v) => s.rpc('set_list_shared', { p_list: v.id, p_shared: v.shared === 'true' }));

export const setMedStock = async (fd: FormData) =>
  run(fd, stockSchema, 'stock_saved', (s, v) => s.rpc('set_med_stock', { p_item: v.id, p_units: v.unitsNum }));
export const savePersonCard = async (fd: FormData) =>
  run(fd, personCardSchema, 'card_saved', (s, v) => {
    const sub = parseSubject(v.subject)!;
    return s.rpc('save_person_card', {
      p_household: v.household, p_subject_user: sub.user, p_subject_managed: sub.managed,
      p_contacts: v.contacts ?? null, p_doctor: v.doctor ?? null, p_insurance: v.insurance ?? null, p_emergency: v.emergency ?? null,
    });
  });
export const checkinPerson = async (fd: FormData) =>
  run(fd, checkinSchema, 'checked_in', (s, v) => {
    const sub = parseSubject(v.subject)!;
    return s.rpc('checkin_person', { p_household: v.household, p_subject_user: sub.user, p_subject_managed: sub.managed, p_note: v.note ?? null });
  });
export const createCalendarFeed = async (fd: FormData) =>
  run(fd, householdOnlySchema, 'feed_saved', (s, v) => s.rpc('create_calendar_feed', { p_household: v.household }));
export const revokeCalendarFeed = async (fd: FormData) =>
  run(fd, householdOnlySchema, 'feed_removed', (s, v) => s.rpc('revoke_calendar_feed', { p_household: v.household }));

// Cuenta común: aportación fija mensual por persona y movimientos sueltos.
export async function setPotPlan(fd: FormData) {
  return run(fd, potPlanSchema, 'pot_saved', async (s, v) => {
    const cents = v.amount.trim() === '' ? 0 : parseEuros(v.amount);
    if (cents === null) return { error: { message: 'invalid amount' } };
    return s.rpc('set_pot_plan', { p_household: v.household, p_member: v.member, p_monthly_cents: cents, p_starts_on: v.start });
  });
}
export async function addPotMovement(fd: FormData) {
  return run(fd, potMovementSchema, 'pot_movement_added', async (s, v) => {
    const cents = parseEuros(v.amount);
    if (cents === null) return { error: { message: 'invalid amount' } };
    return s.rpc('add_pot_movement', {
      p_household: v.household, p_member: v.member, p_amount_cents: cents, p_kind: v.kind, p_on_date: v.date, p_note: v.note ?? null,
    });
  });
}
export const deletePotMovement = async (fd: FormData) =>
  run(fd, idSchema, 'pot_movement_deleted', (s, v) => s.rpc('delete_pot_movement', { p_movement: v.id }));
