import type { createClient } from '@/lib/supabase/server';
import { findConflicts } from './conflicts';
import { expandOccurrences, type Recurrence } from './recurrence';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type EventRow = {
  id: string; title: string; description: string | null; location: string | null;
  start_at: string; end_at: string; all_day: boolean; visibility: 'household' | 'private';
  recurrence: Recurrence | null; created_by: string | null; category: string;
};
export type Occ = {
  key: string; ev: EventRow; start: Date; end: Date;
  participants: Array<{ user_id: string; response: 'pending' | 'accepted' | 'declined' }>;
  managed: string[]; conflicts: string[]; cancelled?: boolean;
};

/** Ocurrencias (con recurrencia expandida), participantes y conflictos de la ventana [from, to). */
export async function loadOccurrences(supabase: Supabase, household: string, from: Date, to: Date, tz: string, opts: { includeCancelled?: boolean } = {}): Promise<Occ[]> {
  const { data } = await supabase
    .from('events')
    .select('id, title, description, location, start_at, end_at, all_day, visibility, recurrence, created_by, category')
    .eq('household_id', household).eq('status', 'active')
    .or(`recurrence.not.is.null,and(start_at.lt.${to.toISOString()},end_at.gte.${from.toISOString()})`)
    .order('start_at');
  const events = (data ?? []) as EventRow[];
  if (events.length === 0) return [];

  const evIds = events.map((e) => e.id);
  const [{ data: parts }, { data: mans }] = await Promise.all([
    supabase.from('event_participants').select('event_id, user_id, response').in('event_id', evIds),
    supabase.from('event_managed_participants').select('event_id, managed_profile_id').in('event_id', evIds),
  ]);
  const { data: exc } = await supabase.from('event_exceptions').select('event_id, occurrence_index').in('event_id', evIds);
  const skipped = new Set(((exc ?? []) as Array<{ event_id: string; occurrence_index: number }>).map((x) => `${x.event_id}:${x.occurrence_index}`));
  const partsBy = new Map<string, Occ['participants']>();
  for (const p of (parts ?? []) as Array<{ event_id: string; user_id: string; response: Occ['participants'][number]['response'] }>) {
    partsBy.set(p.event_id, [...(partsBy.get(p.event_id) ?? []), { user_id: p.user_id, response: p.response }]);
  }
  const manBy = new Map<string, string[]>();
  for (const m of (mans ?? []) as Array<{ event_id: string; managed_profile_id: string }>) {
    manBy.set(m.event_id, [...(manBy.get(m.event_id) ?? []), m.managed_profile_id]);
  }

  const occs: Occ[] = [];
  for (const ev of events) {
    for (const o of expandOccurrences(ev, from, to, tz)) {
      const isCancelled = skipped.has(`${ev.id}:${o.index}`);
      if (isCancelled && !opts.includeCancelled) continue;
      occs.push({
        key: `${ev.id}:${o.index}`, ev, start: o.start, end: o.end,
        participants: partsBy.get(ev.id) ?? [], managed: manBy.get(ev.id) ?? [], conflicts: [], cancelled: isCancelled || undefined,
      });
    }
  }
  occs.sort((a, b) => a.start.getTime() - b.start.getTime());

  const conflicts = findConflicts(occs.filter((o) => !o.cancelled).map((o) => ({
    key: o.key, start: o.start, end: o.end,
    people: o.ev.visibility === 'private' && o.ev.created_by
      ? [`user:${o.ev.created_by}`]
      : [...o.participants.map((p) => `user:${p.user_id}`), ...o.managed.map((m) => `managed:${m}`)],
  })));
  for (const o of occs) o.conflicts = conflicts.get(o.key) ?? [];
  return occs;
}
