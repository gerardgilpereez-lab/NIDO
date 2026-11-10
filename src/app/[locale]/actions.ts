'use server';

import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { householdSchema, loginSchema, passwordsMatch, signUpSchema } from '@/lib/validation';

type Query = Record<string, string>;

// Invitation code carried through login/register; strictly sanitized (no open redirect).
function codeOf(formData: FormData): string | undefined {
  const raw = formData.get('codigo');
  return typeof raw === 'string' && /^[A-Za-z0-9-]{1,30}$/.test(raw) ? raw : undefined;
}

async function go(pathname: string, query?: Query): Promise<never> {
  const locale = await getLocale();
  return redirect({ href: { pathname, query }, locale });
}

export async function signUp(formData: FormData) {
  const codigo = codeOf(formData);
  const withCode = (q: Query): Query => (codigo ? { ...q, codigo } : q);
  const locale = await getLocale();
  if (!passwordsMatch(formData.get('password'), formData.get('password2'))) {
    return go('/registro', withCode({ error: 'password_mismatch' }));
  }
  const parsed = signUpSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) return go('/registro', withCode({ error: 'invalid' }));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { data: { display_name: parsed.data.name, locale } },
  });
  if (error) return go('/registro', withCode({ error: 'signup_failed' }));
  if (!data.session) return go('/login', withCode({ info: 'check_email' }));
  return codigo ? go('/unirse', { codigo }) : go('/panel');
}

export async function signIn(formData: FormData) {
  const codigo = codeOf(formData);
  const withCode = (q: Query): Query => (codigo ? { ...q, codigo } : q);
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) return go('/login', withCode({ error: 'invalid' }));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return go('/login', withCode({ error: 'login_failed' }));
  return codigo ? go('/unirse', { codigo }) : go('/panel');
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
  const { error } = await supabase.rpc('create_household', { p_name: parsed.data.name });
  if (error) return go('/panel', { error: 'household_failed' });
  return go('/panel', { info: 'created' });
}
