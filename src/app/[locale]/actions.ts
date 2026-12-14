'use server';

import { cookies } from 'next/headers';
import { siteOrigin } from '@/lib/site-url';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  householdSchema, loginSchema, PUSH_GROUPS, newPasswordSchema, passwordsMatch, resetRequestSchema, signUpSchema,
} from '@/lib/validation';

type Query = Record<string, string>;

// Invitation code carried through login/register; strictly sanitized (no open redirect).
function codeOf(formData: FormData): string | undefined {
  const raw = formData.get('codigo');
  return typeof raw === 'string' && /^[A-Za-z0-9-]{1,30}$/.test(raw) ? raw : undefined;
}

// Conserva nombre y correo (nunca la contraseña) un minuto para no vaciar el formulario si algo falla.
async function keepForm(formData: FormData, fields: string[]) {
  const data: Record<string, string> = {};
  for (const f of fields) { const v = formData.get(f); if (typeof v === 'string') data[f] = v.slice(0, 254); }
  (await cookies()).set('nido_form', JSON.stringify(data), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 });
}

function signUpError(code?: string): string {
  if (code === 'weak_password') return 'weak_password';
  if (code === 'user_already_exists' || code === 'email_exists') return 'email_taken';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') return 'email_rate_limit';
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'invalid';
  return 'signup_failed';
}

async function go(pathname: string, query?: Query): Promise<never> {
  const locale = await getLocale();
  return redirect({ href: { pathname, query }, locale });
}

export async function signUp(formData: FormData) {
  const codigo = codeOf(formData);
  const withCode = (q: Query): Query => (codigo ? { ...q, codigo } : q);
  const locale = await getLocale();
  await keepForm(formData, ['name', 'email']);
  if (!passwordsMatch(formData.get('password'), formData.get('password2'))) {
    return go('/registro', withCode({ error: 'password_mismatch' }));
  }
  const parsed = signUpSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) return go('/registro', withCode({ error: 'invalid' }));

  const origin = await siteOrigin();
  const supabase = await createClient();
  // El código de invitación viaja también en el enlace del correo: si la persona confirma
  // desde otro dispositivo, al volver a la app sigue teniendo delante el hogar al que unirse.
  const callback = `${origin}/${locale}/auth/callback?tipo=registro${codigo ? `&codigo=${encodeURIComponent(codigo)}` : ''}`;
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { data: { display_name: parsed.data.name, locale }, ...(origin ? { emailRedirectTo: callback } : {}) },
  });
  if (error) return go('/registro', withCode({ error: signUpError(error.code) }));
  if (!data.session) return go('/login', withCode({ info: 'check_email' }));
  return codigo ? go('/unirse', { codigo }) : go('/panel');
}

export async function signIn(formData: FormData) {
  const codigo = codeOf(formData);
  const withCode = (q: Query): Query => (codigo ? { ...q, codigo } : q);
  await keepForm(formData, ['email']);
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) return go('/login', withCode({ error: 'invalid' }));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return go('/login', withCode({ error: error.code === 'email_not_confirmed' ? 'email_not_confirmed' : 'login_failed' }));
  return codigo ? go('/unirse', { codigo }) : go('/panel');
}

// Reenvía el correo de confirmación. Responde siempre igual (exista o no la cuenta) para no revelar quién tiene cuenta.
export async function resendConfirmation(formData: FormData) {
  const codigo = codeOf(formData);
  const parsed = resetRequestSchema.safeParse({ email: formData.get('email') });
  if (!parsed.success) return go('/login', codigo ? { error: 'invalid', codigo } : { error: 'invalid' });
  const locale = await getLocale();
  const origin = await siteOrigin();
  const supabase = await createClient();
  const callback = `${origin}/${locale}/auth/callback?tipo=registro${codigo ? `&codigo=${encodeURIComponent(codigo)}` : ''}`;
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: parsed.data.email,
    ...(origin ? { options: { emailRedirectTo: callback } } : {}),
  });
  const q = (info: string): Query => (codigo ? { info, codigo } : { info });
  if (error?.code === 'over_email_send_rate_limit' || error?.status === 429) return go('/login', { error: 'email_rate_limit' });
  return go('/login', q('check_email'));
}

// Pide el correo de recuperación. Responde siempre igual (exista o no la cuenta) para no revelar quién tiene cuenta.
export async function requestPasswordReset(formData: FormData) {
  const parsed = resetRequestSchema.safeParse({ email: formData.get('email') });
  if (!parsed.success) return go('/olvide', { error: 'invalid' });
  const locale = await getLocale();
  const origin = await siteOrigin();
  if (origin) {
    const supabase = await createClient();
    // Supabase solo redirige a las direcciones permitidas en su configuración (Redirect URLs).
    await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo: `${origin}/${locale}/auth/callback` });
  }
  return go('/login', { info: 'reset_sent' });
}

// Guarda la contraseña nueva; exige la sesión temporal que crea el enlace del correo.
export async function updatePassword(formData: FormData) {
  if (!passwordsMatch(formData.get('password'), formData.get('password2'))) {
    return go('/restablecer', { error: 'password_mismatch' });
  }
  const parsed = newPasswordSchema.safeParse({ password: formData.get('password') });
  if (!parsed.success) return go('/restablecer', { error: 'invalid' });
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return go('/olvide', { error: 'reset_link_invalid' });
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return go('/restablecer', { error: 'generic' });
  await supabase.auth.signOut({ scope: 'others' }); // cierra la sesión en otros dispositivos
  return go('/panel', { info: 'password_changed' });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return go('/');
}

export async function createHousehold(formData: FormData) {
  const parsed = householdSchema.safeParse({ name: formData.get('name') });
  if (!parsed.success) return go('/panel', { error: 'invalid' });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_household', { p_name: parsed.data.name });
  if (error || typeof data !== 'string') return go('/panel', { error: error && /duplicate name/.test(error.message) ? 'duplicate_household' : 'household_failed' });
  // Directo al hogar recién creado: allí están los primeros pasos y el aviso para invitar.
  return go(`/hogar/${data}`, { info: 'created' });
}

export async function savePushPrefs(formData: FormData) {
  const supabase = await createClient();
  const on = new Set(formData.getAll('groups').map(String));
  for (const g of PUSH_GROUPS) await supabase.rpc('set_push_pref', { p_group: g, p_enabled: on.has(g) });
  const hour = (k: string, d: number) => { const n = Number(formData.get(k)); return Number.isInteger(n) && n >= 0 && n <= 23 ? n : d; };
  await supabase.rpc('set_push_quiet', { p_enabled: formData.get('quiet') === 'on', p_start: hour('quiet_from', 22), p_end: hour('quiet_to', 8) });
  const dh = Number(formData.get('digest_hour'));
  await supabase.rpc('set_push_digest', { p_enabled: formData.get('digest') === 'on', p_hour: Number.isInteger(dh) && dh >= 5 && dh <= 11 ? dh : 8 });
  return go('/panel', { info: 'push_prefs_saved' });
}

export async function deleteAccount(formData: FormData) {
  if (String(formData.get('confirm') ?? '').trim().toUpperCase() !== 'ELIMINAR') return go('/panel', { error: 'confirm_delete' });
  const supabase = await createClient();
  // Archivos de documentos: se borran con la API de Storage (por SQL no se puede en Supabase) antes de
  // eliminar la cuenta. La función falla con transfer_ownership antes de borrar nada si aún hay que traspasar.
  const { data: paths, error: pathsError } = await supabase.rpc('my_account_document_paths');
  if (pathsError) return go('/panel', { error: /transfer_ownership/.test(pathsError.message) ? 'transfer_ownership' : 'generic' });
  const files = ((paths ?? []) as string[]).filter((p) => typeof p === 'string');
  if (files.length) await supabase.storage.from('documents').remove(files);
  const { error } = await supabase.rpc('delete_my_account');
  if (error) return go('/panel', { error: /transfer_ownership/.test(error.message) ? 'transfer_ownership' : 'generic' });
  await supabase.auth.signOut();
  return go('/');
}
