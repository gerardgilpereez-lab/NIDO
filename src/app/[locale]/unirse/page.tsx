import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ERROR_CODES, pick } from '@/lib/messages';
import { createClient } from '@/lib/supabase/server';
import { joinHousehold } from '../hogar/actions';

export default async function JoinPage({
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

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const err = pick(ERROR_CODES, error);

  if (!data.user) {
    return (
      <section className="card">
        <h1>{t('join.title')}</h1>
        <p>{t('join.loginFirst')}</p>
        <p>
          <Link href={codigo ? { pathname: '/registro', query: { codigo } } : '/registro'} className="button">{t('nav.register')}</Link>{' '}
          <Link href={codigo ? { pathname: '/login', query: { codigo } } : '/login'}>{t('nav.login')}</Link>
        </p>
      </section>
    );
  }

  return (
    <section className="card">
      <h1>{t('join.title')}</h1>
      <p>{t('join.help')}</p>
      {err && <p role="alert" className="error">{t(`errors.${err}`)}</p>}
      <form action={joinHousehold}>
        <label>{t('join.code')}
          <input name="code" defaultValue={codigo ?? ''} autoComplete="off" required maxLength={30} placeholder="XXXX-XXXX-XXXX" />
        </label>
        <button type="submit" className="button">{t('join.submit')}</button>
      </form>
    </section>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('join.title') };
}
