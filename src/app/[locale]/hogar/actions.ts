'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import type { ZodType } from 'zod';
import { redirect } from '@/i18n/navigation';
import { endOfDayInTimezone } from '@/lib/dates';
import { errorCode } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import {
  expirySchema, householdIdSchema, idSchema, linkCodeSchema, linkStatusSchema, invitationSchema, joinSchema, managedProfileSchema,
  memberRefSchema, overrideSchema, roleChangeSchema,
} from '@/lib/validation';

type Query = Record<string, string>;
const obj = (fd: FormData) => Object.fromEntries(fd.entries());

async function go(pathname: string, query: Query): Promise<never> {
  const locale = await getLocale();
  // Tras cualquier cambio, invalida la caché del navegador: si no, guardar dos veces seguidas
  // algo que vuelve a la misma dirección mostraba la página anterior (datos sin actualizar).
  revalidatePath('/', 'layout');
  return redirect({ href: { pathname, query }, locale });
}
const toHome = (household: string, query: Query) => go(`/hogar/${household}/miembros`, query);

/** Valida el formulario y ejecuta una función SQL; la seguridad real la aplica la base de datos. */
async function call<T extends { household: string }>(
  fd: FormData,
  schema: ZodType<T>,
  rpc: string,
  args: (v: T) => Record<string, unknown>,
  ok: string,
) {
  const rawHousehold = String(fd.get('household') ?? '');
  const parsed = schema.safeParse(obj(fd));
  if (!parsed.success) return rawHousehold ? toHome(rawHousehold, { error: 'invalid' }) : go('/panel', { error: 'invalid' });

  const supabase = await createClient();
  const { error } = await supabase.rpc(rpc, args(parsed.data));
  if (error) return toHome(parsed.data.household, { error: errorCode(error.message) });
  return toHome(parsed.data.household, { info: ok });
}

export async function createInvitation(fd: FormData) {
  const parsed = invitationSchema.safeParse(obj(fd));
  if (!parsed.success) return go('/panel', { error: 'invalid' });
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_invitation', {
    p_household: v.household,
    p_role: v.role,
    p_valid_hours: v.hours,
    p_member_expires_at: v.expiresOn ? endOfDayInTimezone(v.expiresOn) : null,
  });
  if (error) return toHome(v.household, { error: errorCode(error.message) });

  // El código se muestra una sola vez: cookie de vida corta, solo servidor.
  (await cookies()).set('nido_invite', String(data), {
    httpOnly: true, sameSite: 'lax', maxAge: 60, path: '/', secure: process.env.NODE_ENV === 'production',
  });
  return toHome(v.household, { info: 'invitation_created' });
}

export const revokeInvitation = async (fd: FormData) =>
  call(fd, idSchema, 'revoke_invitation', (v) => ({ p_invitation: v.id }), 'invitation_revoked');

export const changeRole = async (fd: FormData) =>
  call(fd, roleChangeSchema, 'set_member_role',
    (v) => ({ p_household: v.household, p_user: v.user, p_role: v.role }), 'role_changed');

export const changeExpiry = async (fd: FormData) =>
  call(fd, expirySchema, 'set_member_expiry',
    (v) => ({ p_household: v.household, p_user: v.user, p_expires: v.expiresOn ? endOfDayInTimezone(v.expiresOn) : null }),
    'expiry_changed');

export const revokeMember = async (fd: FormData) =>
  call(fd, memberRefSchema, 'revoke_member', (v) => ({ p_household: v.household, p_user: v.user }), 'member_revoked');

export const transferOwnership = async (fd: FormData) =>
  call(fd, memberRefSchema, 'transfer_ownership', (v) => ({ p_household: v.household, p_user: v.user }), 'ownership_transferred');

export async function leaveHousehold(fd: FormData) {
  const household = String(fd.get('household') ?? '');
  if (!householdIdSchema.safeParse(household).success) return go('/panel', { error: 'invalid' });
  const supabase = await createClient();
  const { error } = await supabase.rpc('leave_household', { p_household: household });
  if (error) return toHome(household, { error: errorCode(error.message) });
  return go('/panel', { info: 'left' });
}

export const setOverride = async (fd: FormData) =>
  call(fd, overrideSchema, 'set_permission_override',
    (v) => ({
      p_household: v.household, p_user: v.user, p_module: v.module, p_action: v.action,
      p_allowed: v.mode === 'grant' ? true : v.mode === 'deny' ? false : null,
    }), 'permission_saved');

export const addManagedProfile = async (fd: FormData) =>
  call(fd, managedProfileSchema, 'add_managed_profile',
    (v) => ({ p_household: v.household, p_name: v.name, p_kind: v.kind, p_birth_date: v.birthDate ?? null }),
    'profile_added');

export const archiveManagedProfile = async (fd: FormData) =>
  call(fd, idSchema, 'archive_managed_profile', (v) => ({ p_profile: v.id }), 'profile_archived');

export async function joinHousehold(fd: FormData) {
  const parsed = joinSchema.safeParse(obj(fd));
  if (!parsed.success) return go('/unirse', { error: 'invalid_invitation' });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_invitation', { p_code: parsed.data.code });
  if (error) return go('/unirse', { error: errorCode(error.message) });
  // Código no válido: la función lo registra como intento fallido y devuelve NULL (sin excepción).
  if (!data) return go('/unirse', { error: 'invalid_invitation' });
  return go(`/hogar/${data}`, { info: 'joined' }); // pantalla «Hoy»
}

export async function createLinkCode(fd: FormData) {
  const parsed = idSchema.pick({ household: true }).safeParse(obj(fd));
  if (!parsed.success) return toHome(String(fd.get('household') ?? ''), { error: 'invalid' });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_link_code', { p_household: parsed.data.household, p_valid_hours: 48 });
  if (error) return toHome(parsed.data.household, { error: errorCode(error.message) });
  (await cookies()).set('nido_link', String(data), {
    httpOnly: true, sameSite: 'lax', maxAge: 60, path: '/', secure: process.env.NODE_ENV === 'production',
  });
  return toHome(parsed.data.household, { info: 'link_code_created' });
}

export async function acceptLinkCode(fd: FormData) {
  const parsed = linkCodeSchema.safeParse(obj(fd));
  if (!parsed.success) {
    const household = String(fd.get('household') ?? '');
    return household ? toHome(household, { error: 'invalid' }) : go('/panel', { error: 'invalid' });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_link_code', {
    p_household: parsed.data.household, p_code: parsed.data.code,
  });
  if (error) return toHome(parsed.data.household, { error: errorCode(error.message) });
  // Código no válido: la función lo registra como intento fallido y devuelve NULL (sin excepción).
  if (!data) return toHome(parsed.data.household, { error: 'invalid_invitation' });
  return toHome(parsed.data.household, { info: 'link_created' });
}

export const setLinkStatus = async (fd: FormData) =>
  call(fd, linkStatusSchema, 'set_link_status', (v) => ({ p_link: v.id, p_status: v.status }), 'link_updated');
