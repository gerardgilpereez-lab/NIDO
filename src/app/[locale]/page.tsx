import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import Logo from '@/components/Logo';
import { createClient } from '@/lib/supabase/server';

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) return redirect({ href: '/panel', locale });
  } catch (e) {
    // redirect() lanza una excepción interna que debe propagarse.
    if (e instanceof Error && 'digest' in e) throw e;
  }

  const t = await getTranslations();
  return (
    <section className="hero">
      <Logo />
      <h1>{t('app.name')}</h1>
      <p>{t('app.tagline')}</p>
      <div className="actions">
        <Link href="/registro" className="button">{t('nav.register')}</Link>
        <Link href="/login" className="button ghost">{t('nav.login')}</Link>
      </div>
    </section>
  );
}
