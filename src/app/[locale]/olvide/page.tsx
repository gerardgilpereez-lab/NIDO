import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ERROR_CODES, pick } from '@/lib/messages';
import { requestPasswordReset } from '../actions';

export default async function ForgotPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { error } = await searchParams;
  const t = await getTranslations();
  const err = pick(ERROR_CODES, error);

  return (
    <section className="card">
      <h1>{t('auth.forgotTitle')}</h1>
      {err && <p role="alert" className="error">{t(`errors.${err}`)}</p>}
      <p>{t('auth.forgotHint')}</p>
      <form action={requestPasswordReset}>
        <label>{t('auth.email')}<input name="email" type="email" autoComplete="email" required /></label>
        <button type="submit" className="button">{t('auth.sendLink')}</button>
      </form>
      <p><Link href="/login">{t('auth.backToLogin')}</Link></p>
    </section>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('auth.forgotTitle') };
}
