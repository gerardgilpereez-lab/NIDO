import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import type { Override, Role } from '@/lib/permissions';
import { householdIdSchema } from '@/lib/validation';

export type MemberRow = { user_id: string; role: Role; display_name: string };

/** Carga usuario, hogar, rol propio, permisos extra y miembros. Redirige o 404 si no hay acceso. */
export async function loadHouseholdContext(locale: string, id: string) {
  if (!householdIdSchema.safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return redirect({ href: '/login', locale });
  const me = auth.user.id;

  const { data: household } = await supabase.from('households').select('id, name, timezone').eq('id', id).maybeSingle();
  if (!household) notFound();

  const { data: rows } = await supabase
    .from('household_members').select('user_id, role, profiles(display_name)')
    .eq('household_id', id).eq('status', 'active').order('joined_at');
  const members: MemberRow[] = ((rows ?? []) as unknown as Array<{ user_id: string; role: Role; profiles: { display_name: string } | null }>)
    .map((r) => ({ user_id: r.user_id, role: r.role, display_name: r.profiles?.display_name ?? '—' }));
  const myRole = (members.find((m) => m.user_id === me)?.role ?? null) as Role | null;

  const { data: ov } = await supabase
    .from('member_permission_overrides').select('module, action, allowed').eq('household_id', id).eq('user_id', me);
  const overrides = (ov ?? []) as Override[];

  return { supabase, me, household: household as { id: string; name: string; timezone: string }, members, myRole, overrides, tz: household.timezone as string };
}

export const ASSIGNABLE_ROLES: Role[] = ['owner', 'administrator', 'adult', 'teen'];
