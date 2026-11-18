import LandingPreview from '@/components/LandingPreview';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import Logo from '@/components/Logo';
import { createClient } from '@/lib/supabase/server';

const FEATURE_ICONS = [
  'M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  'M5 12l4 4L19 7',
  'M3 4h2l2.4 11h10.2L20 7H6.2M9 20h.01M17 20h.01',
  'M12 3v18M16.5 7.5c-.8-1.2-2.4-2-4.5-2-2.5 0-4 1.3-4 3s1.3 2.6 4 3.1c2.9.6 4.5 1.5 4.5 3.4s-1.8 3-4.5 3c-2.3 0-4-.9-4.8-2.3',
  'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 21h4',
];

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
    <>
      <div className="landing-top">
      <section className="hero">
        <Logo />
        <h1>{t('app.tagline')}</h1>
        <p>{t('landing.lead')}</p>
        <ul className="trust" aria-label={t('landing.trustTitle')}>
          {(['t1', 't2', 't3', 't4'] as const).map((k) => <li key={k}>{t(`landing.${k}`)}</li>)}
        </ul>
        <div className="actions">
          <Link href="/registro" className="button">{t('landing.cta')}</Link>
          <Link href="/login" className="button ghost">{t('nav.login')}</Link>
        </div>
      </section>
      <LandingPreview />
      </div>
      <section className="card">
        <h2>{t('landing.featuresTitle')}</h2>
        <ul className="features">
          {FEATURE_ICONS.map((d, i) => (
            <li key={d}>
              <span className="ficon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg></span>
              <span><strong>{t(`landing.f${i + 1}Title` as 'landing.f1Title')}</strong><br />{t(`landing.f${i + 1}Text` as 'landing.f1Text')}</span>
            </li>
          ))}
        </ul>
        <div className="actions">
          <Link href="/registro" className="button">{t('landing.cta')}</Link>
          <a href="/info.html" className="button ghost">{t('landing.more')}</a>
        </div>
      </section>
      <footer className="site-footer">
        <span>© {new Date().getFullYear()} Nido · {t('landing.footerMade')}</span>
        <nav aria-label={t('landing.footerNav')}>
          <a href="/info.html">{t('landing.more')}</a>
          <a href="/privacidad.html">{t('landing.footerPrivacy')}</a>
        </nav>
      </footer>
    </>
  );
}
