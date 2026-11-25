import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { routing } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import ConfirmGuard from '@/components/ConfirmGuard';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import ThemeToggle from '@/components/ThemeToggle';
import Logo from '@/components/Logo';
import MenuDetails from '@/components/MenuDetails';
import ClearOfflineQueue from '@/components/ClearOfflineQueue';
import ConnectionNotice from '@/components/ConnectionNotice';
import RegisterServiceWorker from '@/components/RegisterServiceWorker';
import { signOut } from './actions';
import '../globals.css';

export const viewport: Viewport = { themeColor: '#3b4d61' };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('app');
  return {
    title: { default: t('name'), template: `%s · ${t('name')}` },
    description: t('tagline'),
    applicationName: 'Nido',
    appleWebApp: { capable: true, title: 'Nido', statusBarStyle: 'default' },
    icons: {
      icon: [
        { url: '/icon.svg', type: 'image/svg+xml' },
        { url: '/favicon.ico', sizes: '192x192', type: 'image/x-icon' },
      ],
      apple: '/apple-touch-icon.png',
    },
    robots: { index: false, follow: false },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  // El proxy pone un nonce por petición en la CSP; sin él, el navegador bloquea el script
  // que recupera el modo día/noche guardado y siempre se aplicaba el del sistema.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const t = await getTranslations('nav');
  const ta = await getTranslations('app');

  let signedIn = false;
  let initials = 'N';
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims.sub;
    signedIn = !!userId;
    if (userId) {
      // Recuerda el idioma con el que navega cada persona para que los avisos
      // push le lleguen en el mismo (0040_push_locale.sql). Se hace por RPC: desde
      // 0033_hardening.sql no hay política de UPDATE directo a profiles (0050_set_my_locale.sql).
      await supabase.rpc('set_my_locale', { p_locale: locale });
      const { data: profile } = await supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle();
      const letters = (profile?.display_name ?? '').trim().split(/\s+/).map((w: string) => w[0] ?? '').slice(0, 2).join('').toUpperCase();
      if (letters) initials = letters;
    }
  } catch {
    // Supabase sin configurar: la app se muestra igualmente (ver README).
  }

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <link rel="preload" href="/fonts/newsreader-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/jakarta-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "try{var v=localStorage.getItem('nido-theme');if(v)document.documentElement.setAttribute('data-theme',v)}catch(e){}" }} />
      </head>
      <body>
        <RegisterServiceWorker />
        <NextIntlClientProvider>
          <ConnectionNotice />
          <ConfirmGuard okLabel={ta('confirmOk')} cancelLabel={ta('confirmCancel')} />
          <a href="#main" className="skip">{ta('skipLink')}</a>
          <header className="bar">
            <Link href="/" className="brand"><Logo />Nido</Link>
            <nav>
              {signedIn ? (
                <>
                  <Link href="/buscar" className="bar-link search-link" aria-label={t('search')}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 5 5" /></svg>
                    <span>{t('search')}</span>
                  </Link>
                  <Link href="/panel" className="bar-link households-link">{t('households')}</Link>
                  <span className="avatar" aria-hidden="true">{initials}</span>
                </>
              ) : (
                <>
                  <Link href="/login" className="bar-link">{t('login')}</Link>
                  <Link href="/registro" className="bar-link strong">{t('register')}</Link>
                </>
              )}
              <MenuDetails
                className="menu"
                summaryLabel={t('menu')}
                summary={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>}
              >
                <div className="menu-panel">
                  <ThemeToggle night={t('night')} day={t('day')} />
                  <LanguageSwitcher />
                  {signedIn && <ClearOfflineQueue action={signOut}><button type="submit" className="menu-item danger">{t('logout')}</button></ClearOfflineQueue>}
                </div>
              </MenuDetails>
            </nav>
          </header>
          <main id="main" tabIndex={-1}>{children}</main>
          <footer className="app-footer">
            <nav aria-label={ta('footerLegal')}>
              <a href={`/privacidad.html?lang=${locale}`}>{ta('footerPrivacy')}</a>
              <a href={`/condiciones.html?lang=${locale}`}>{ta('footerTerms')}</a>
              <a href={`/privacidad.html?lang=${locale}#cookies`}>{ta('footerCookies')}</a>
              <a href="mailto:soporte@nidohub.app">{ta('footerContact')}</a>
            </nav>
            <small>© {new Date().getFullYear()} Nido</small>
          </footer>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
