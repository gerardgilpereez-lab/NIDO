import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { ERROR_CODES, pick } from '@/lib/messages';
import { createClient } from '@/lib/supabase/server';
import { updatePassword } from '../actions';

export const dynamic = 'force-dynamic';

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { error } = await searchParams;

  // Solo se puede llegar aquí con la sesión temporal del enlace del correo.
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return redirect({ href: { pathname: '/olvide', query: { error: 'reset_link_invalid' } }, locale });

  const t = await getTranslations();
  const err = pick(ERROR_CODES, error);
  return (
    <section className="card">
      <h1>{t('auth.resetTitle')}</h1>
      {err && <p role="alert" className="error">{t(`errors.${err}`)}</p>}
      <form action={updatePassword}>
        <label>{t('auth.newPassword')}<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={72} /></label>
        <label>{t('auth.confirmPassword')}<input name="password2" type="password" autoComplete="new-password" required minLength={10} maxLength={72} /></label>
        <small>{t('auth.passwordHint')}</small>
        <button type="submit" className="button">{t('auth.savePassword')}</button>
      </form>
    </section>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('auth.resetTitle') };
}
