import { createClient } from '@/lib/supabase/server';
import { can, type Override, type Role } from '@/lib/permissions';
import { householdIdSchema } from '@/lib/validation';
import { buildIcs, type FeedEvent } from '@/lib/ics';
import {
  toExpensesCsv, toJsonExport, type ExportMember, type ExportShoppingItem, type HouseholdExport,
} from '@/lib/export';
import type { Recurrence } from '@/lib/recurrence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Row = Record<string, unknown>;
const asRows = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);
const text = (v: unknown) => (v == null ? '' : String(v));
const recurrenceOf = (v: unknown) => (v as Recurrence | null) ?? null;
const slug = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'hogar';

/** Copia de seguridad del hogar: JSON completo, calendario .ics o gastos .csv (solo lectura). */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!householdIdSchema.safeParse(id).success) return new Response('Bad request', { status: 400 });
  const format = (new URL(request.url).searchParams.get('formato') ?? 'json').toLowerCase();
  if (format !== 'json' && format !== 'ics' && format !== 'csv') return new Response('Bad request', { status: 400 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response('Unauthorized', { status: 401 });

  const [{ data: household }, { data: member }, { data: ov }] = await Promise.all([
    supabase.from('households').select('id, name, timezone, locale').eq('id', id).maybeSingle(),
    supabase.from('household_members').select('role')
      .eq('household_id', id).eq('user_id', auth.user.id).eq('status', 'active').maybeSingle(),
    supabase.from('member_permission_overrides').select('module, action, allowed')
      .eq('household_id', id).eq('user_id', auth.user.id),
  ]);
  if (!household) return new Response('Not found', { status: 404 });
  if (!member) return new Response('Forbidden', { status: 403 });

  const role = member.role as Role;
  const overrides = (ov ?? []) as Override[];
  const allow = (mod: Parameters<typeof can>[1]) => can(role, mod, 'view', overrides);
  const tz = household.timezone as string;
  const name = household.name as string;
  const filename = `nido-${slug(name)}-${id.slice(0, 8)}`;

  const { data: memberRows } = await supabase.from('household_members')
    .select('user_id, role, profiles(display_name)')
    .eq('household_id', id).eq('status', 'active').order('joined_at');
  const members: ExportMember[] = (asRows(memberRows) as Array<{
    user_id: string; role: string; profiles: { display_name: string } | null;
  }>).map((m) => ({ user_id: m.user_id, display_name: m.profiles?.display_name ?? '—', role: m.role }));
  const memberNames = new Map(members.map((m) => [m.user_id, m.display_name]));
  const me = members.find((m) => m.user_id === auth.user!.id) ?? {
    user_id: auth.user.id, display_name: '—', role,
  };

  if (format === 'ics') {
    if (!allow('calendar')) return new Response('Forbidden', { status: 403 });
    const { data: rows, error } = await supabase.from('events')
      .select('id, title, description, location, start_at, end_at, all_day, recurrence, status')
      .eq('household_id', id).eq('status', 'active').order('start_at');
    if (error) return new Response('Error', { status: 500 });
    const events = asRows(rows);
    const ids = events.map((e) => text(e.id));
    const { data: ex } = ids.length
      ? await supabase.from('event_exceptions').select('event_id, occurrence_index').in('event_id', ids)
      : { data: [] };
    const cancelled = new Map<string, number[]>();
    for (const x of asRows(ex)) {
      const key = text(x.event_id);
      cancelled.set(key, [...(cancelled.get(key) ?? []), Number(x.occurrence_index)]);
    }
    const feed: FeedEvent[] = events.map((e) => ({
      id: text(e.id), title: text(e.title), description: (e.description as string | null) ?? null,
      location: (e.location as string | null) ?? null, start_at: text(e.start_at), end_at: text(e.end_at),
      all_day: Boolean(e.all_day), recurrence: recurrenceOf(e.recurrence),
      tz, household_name: name, cancelled: cancelled.get(text(e.id)) ?? null,
    }));
    return new Response(buildIcs(feed, new Date(), name), {
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}.ics"`,
        'cache-control': 'no-store',
      },
    });
  }

  if (format === 'csv') {
    if (!allow('expenses')) return new Response('Forbidden', { status: 403 });
    const { data: rows, error } = await supabase.from('expenses')
      .select('id, description, amount_cents, category, spent_on, paid_by, status, created_at')
      .eq('household_id', id).eq('status', 'active').order('spent_on', { ascending: false });
    if (error) return new Response('Error', { status: 500 });
    const expenses = asRows(rows).map((e) => ({
      id: text(e.id), description: text(e.description), amount_cents: Number(e.amount_cents),
      category: text(e.category), spent_on: text(e.spent_on), paid_by: text(e.paid_by),
      paid_by_name: memberNames.get(text(e.paid_by)) ?? null, status: text(e.status), created_at: text(e.created_at),
    }));
    return new Response(`\uFEFF${toExpensesCsv({ members, expenses })}`, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}-gastos.csv"`,
        'cache-control': 'no-store',
      },
    });
  }

  const empty = Promise.resolve({ data: [] as Row[], error: null });
  const [evRes, taskRes, listRes, itemRes, expRes, incRes] = await Promise.all([
    allow('calendar')
      ? supabase.from('events').select('id, title, description, location, start_at, end_at, all_day, recurrence, status, created_at')
        .eq('household_id', id).order('start_at')
      : empty,
    allow('tasks')
      ? supabase.from('tasks').select('id, title, notes, priority, due_at, assignee_id, status, recurrence, completed_at, created_at')
        .eq('household_id', id).order('created_at', { ascending: false }).limit(2000)
      : empty,
    allow('shopping')
      ? supabase.from('shopping_lists').select('id, name, status, created_at')
        .eq('household_id', id).order('created_at', { ascending: false }).limit(500)
      : empty,
    allow('shopping')
      ? supabase.from('shopping_items').select('id, list_id, name, quantity, checked, created_at')
        .eq('household_id', id).order('created_at').limit(5000)
      : empty,
    allow('expenses')
      ? supabase.from('expenses').select('id, description, amount_cents, category, spent_on, paid_by, status, created_at')
        .eq('household_id', id).eq('status', 'active').order('spent_on', { ascending: false }).limit(5000)
      : empty,
    allow('income')
      ? supabase.from('incomes').select('id, owner_id, name, amount_cents, scope, frequency, expected_on, status')
        .eq('household_id', id).order('expected_on', { ascending: false }).limit(2000)
      : empty,
  ]);
  for (const r of [evRes, taskRes, listRes, itemRes, expRes, incRes]) {
    if (r.error) return new Response('Error', { status: 500 });
  }

  const eventRows = asRows(evRes.data);
  const eventIds = eventRows.map((e) => text(e.id));
  const { data: ex } = eventIds.length
    ? await supabase.from('event_exceptions').select('event_id, occurrence_index').in('event_id', eventIds)
    : { data: [] };
  const cancelled = new Map<string, number[]>();
  for (const x of asRows(ex)) {
    const key = text(x.event_id);
    cancelled.set(key, [...(cancelled.get(key) ?? []), Number(x.occurrence_index)]);
  }

  const itemsByList = new Map<string, ExportShoppingItem[]>();
  for (const it of asRows(itemRes.data)) {
    const key = text(it.list_id);
    const list = itemsByList.get(key) ?? [];
    list.push({
      id: text(it.id), name: text(it.name), quantity: (it.quantity as string | null) ?? null,
      checked: Boolean(it.checked), created_at: text(it.created_at),
    });
    itemsByList.set(key, list);
  }

  const data: HouseholdExport = {
    household: { id, name, timezone: tz, locale: (household.locale as string | null) ?? null },
    exported_by: me,
    members,
    events: eventRows.map((e) => ({
      id: text(e.id), title: text(e.title), description: (e.description as string | null) ?? null,
      location: (e.location as string | null) ?? null, start_at: text(e.start_at), end_at: text(e.end_at),
      all_day: Boolean(e.all_day), recurrence: recurrenceOf(e.recurrence),
      status: text(e.status), cancelled: cancelled.get(text(e.id)) ?? [],
    })),
    tasks: asRows(taskRes.data).map((t) => ({
      id: text(t.id), title: text(t.title), notes: (t.notes as string | null) ?? null,
      priority: text(t.priority), due_at: (t.due_at as string | null) ?? null,
      assignee_id: (t.assignee_id as string | null) ?? null,
      assignee_name: memberNames.get(text(t.assignee_id)) ?? null,
      status: text(t.status), recurrence: recurrenceOf(t.recurrence),
      completed_at: (t.completed_at as string | null) ?? null, created_at: text(t.created_at),
    })),
    shopping_lists: allow('shopping') ? asRows(listRes.data).map((l) => ({
      id: text(l.id), name: text(l.name), status: text(l.status), created_at: text(l.created_at),
      items: itemsByList.get(text(l.id)) ?? [],
    })) : undefined,
    expenses: allow('expenses') ? asRows(expRes.data).map((e) => ({
      id: text(e.id), description: text(e.description), amount_cents: Number(e.amount_cents),
      category: text(e.category), spent_on: text(e.spent_on), paid_by: text(e.paid_by),
      paid_by_name: memberNames.get(text(e.paid_by)) ?? null, status: text(e.status), created_at: text(e.created_at),
    })) : undefined,
    incomes: allow('income') ? asRows(incRes.data).map((i) => ({
      id: text(i.id), owner_id: text(i.owner_id), owner_name: memberNames.get(text(i.owner_id)) ?? null,
      name: text(i.name), amount_cents: Number(i.amount_cents), scope: text(i.scope),
      frequency: text(i.frequency), expected_on: text(i.expected_on), status: text(i.status),
    })) : undefined,
  };

  return new Response(toJsonExport(data), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}.json"`,
      'cache-control': 'no-store',
    },
  });
}
