import { cookies } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import SubmitButton from '@/components/SubmitButton';
import { Link, redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import Logo from '@/components/Logo';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { resendConfirmation, signIn } from '../actions';

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; info?: string; codigo?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { error, info, codigo } = await searchParams;
  // Con la sesión ya iniciada (p. ej. al pulsar «Entrar» en la web informativa) no se vuelve
  // a pedir la contraseña: se va al panel, o a unirse al hogar si se traía un código.
  let signedIn = false;
  try {
    const { data } = await (await createClient()).auth.getClaims();
    signedIn = !!data?.claims.sub;
  } catch { /* Supabase sin configurar: se muestra el formulario */ }
  if (signedIn) redirect({ href: codigo ? { pathname: '/unirse', query: { codigo } } : '/panel', locale });
  const t = await getTranslations();
  const err = pick(ERROR_CODES, error);
  const inf = pick(INFO_CODES, info);
  let kept: { email?: string } = {};
  try { if (err) kept = JSON.parse((await cookies()).get('nido_form')?.value ?? '{}'); } catch { /* sin datos guardados */ }

  return (
    <section className="card auth-card">
      <Logo />
      <h1>{t('auth.loginTitle')}</h1>
      <p className="sub">{t('auth.loginSub')}</p>
      {err && <p role="alert" className="error">{t(`errors.${err}`)}</p>}
      {inf && <p role="status" className="info">{t(`messages.${inf}`)}</p>}
      {(err === 'login_failed' || err === 'email_not_confirmed') && kept.email && (
        <form action={resendConfirmation}>
          <input type="hidden" name="email" value={kept.email} />
          {codigo && <input type="hidden" name="codigo" value={codigo} />}
          <SubmitButton className="button ghost small">{t('auth.resendConfirm')}</SubmitButton>
        </form>
      )}
      <form action={signIn}>
        {codigo && <input type="hidden" name="codigo" value={codigo} />}
        <label>{t('auth.email')}<input name="email" type="email" defaultValue={kept.email ?? ''} autoComplete="email" required /></label>
        <label>{t('auth.password')}<input name="password" type="password" autoComplete="current-password" required /></label>
        <SubmitButton>{t('auth.submitLogin')}</SubmitButton>
      </form>
      <p><Link href="/olvide">{t('auth.forgot')}</Link></p>
      <p>{t('auth.noAccount')} <Link href={codigo ? { pathname: '/registro', query: { codigo } } : '/registro'}>{t('nav.register')}</Link></p>
    </section>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('auth.loginTitle') };
}
