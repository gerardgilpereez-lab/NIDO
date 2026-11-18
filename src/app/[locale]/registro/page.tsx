import PasswordField from '@/components/PasswordField';
import { cookies } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import SubmitButton from '@/components/SubmitButton';
import { Link } from '@/i18n/navigation';
import Logo from '@/components/Logo';
import { ERROR_CODES, pick } from '@/lib/messages';
import { signUp } from '../actions';

export default async function RegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; codigo?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { error, codigo } = await searchParams;
  const t = await getTranslations();
  const err = pick(ERROR_CODES, error);
  let kept: { name?: string; email?: string } = {};
  try { if (err) kept = JSON.parse((await cookies()).get('nido_form')?.value ?? '{}'); } catch { /* sin datos guardados */ }

  return (
    <section className="card auth-card">
      <Logo />
      <h1>{t('auth.registerTitle')}</h1>
      <p className="sub">{t('auth.registerSub')}</p>
      {err && <p role="alert" className="error">{t(`errors.${err}`)}</p>}
      <form action={signUp}>
        {codigo && <input type="hidden" name="codigo" value={codigo} />}
        <label>{t('auth.name')}<input name="name" defaultValue={kept.name ?? ''} autoComplete="name" required maxLength={80} /></label>
        <label>{t('auth.email')}<input name="email" type="email" defaultValue={kept.email ?? ''} autoComplete="email" required /></label>
        <PasswordField label={t('auth.password')} show={t('auth.showPassword')} hide={t('auth.hidePassword')} mirror />
        <small id="pw-hint">{t('auth.passwordHint')}</small>
        <SubmitButton>{t('auth.submitRegister')}</SubmitButton>
        <small>{t('auth.spamNote')}</small>
      </form>
      <p>{t('auth.haveAccount')} <Link href={codigo ? { pathname: '/login', query: { codigo } } : '/login'}>{t('nav.login')}</Link></p>
    </section>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('auth.registerTitle') };
}
