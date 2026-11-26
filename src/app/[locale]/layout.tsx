import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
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
import ScrollTitle from '@/components/ScrollTitle';
import SheetCloser from '@/components/SheetCloser';
import { signOut } from './actions';
import '../globals.css';

// La barra de estado del móvil toma el color del fondo de la app (claro u oscuro), como en una app nativa.
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8f9fc' },
    { media: '(prefers-color-scheme: dark)', color: '#101820' },
  ],
  viewportFit: 'cover',
};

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
  // Al navegador solo van los textos que usan componentes de cliente con useTranslations
  // (app, errorPage, pharm). Antes viajaban los ~58 KB de todos los textos en cada carga:
  // el resto se traduce en el servidor y llega ya escrito.
  const all = await getMessages();
  const clientMessages = { app: all.app, errorPage: all.errorPage, pharm: all.pharm };

  let signedIn = false;
  let initials = 'N';
  let displayName = '';
  let email = '';
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims.sub;
    signedIn = !!userId;
    email = typeof data?.claims.email === 'string' ? data.claims.email : '';
    if (userId) {
      // Recuerda el idioma con el que navega cada persona para que los avisos
      // push le lleguen en el mismo (0040_push_locale.sql). Se hace por RPC: desde
      // 0033_hardening.sql no hay política de UPDATE directo a profiles (0050_set_my_locale.sql).
      // Solo se escribe cuando cambia: antes era una escritura en cada página, antes de leer el perfil.
      const { data: profile } = await supabase.from('profiles').select('display_name, locale').eq('id', userId).maybeSingle();
      if (profile && profile.locale !== locale) await supabase.rpc('set_my_locale', { p_locale: locale });
      displayName = (profile?.display_name ?? '').trim();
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
        <NextIntlClientProvider messages={clientMessages}>
          <ConnectionNotice />
          <ConfirmGuard okLabel={ta('confirmOk')} cancelLabel={ta('confirmCancel')} />
          <a href="#main" className="skip">{ta('skipLink')}</a>
          <header className="bar">
            <Link href="/" className="brand"><Logo />Nido</Link>
            <ScrollTitle />
            <nav>
              {signedIn ? (
                <>
                  <Link href="/buscar" className="bar-link search-link" aria-label={t('search')}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 5 5" /></svg>
                    <span>{t('search')}</span>
                  </Link>
                  <Link href="/panel" className="bar-link households-link">{t('households')}</Link>
                  {/* Tu avatar abre tu perfil: en el móvil, como hoja que sube desde abajo. */}
                  <MenuDetails className="menu profile" summaryLabel={t('profile')} summary={<span className="avatar" aria-hidden="true">{initials}</span>}>
                    <div className="profile-sheet">
                      <div className="profile-head">
                        <span className="avatar lg" aria-hidden="true">{initials}</span>
                        <span><strong>{displayName || t('profile')}</strong>{email && <small>{email}</small>}</span>
                      </div>
                      <div className="sheet-group">
                        <Link href="/panel" className="menu-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7M6 10v9h12v-9" /></svg>{t('households')}</Link>
                        <Link href="/panel#avisos" className="menu-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 21h4" /></svg>{t('notifications')}</Link>
                        <ThemeToggle night={t('night')} day={t('day')} />
                        <div className="menu-item langs-row"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg><span className="langs-links"><LanguageSwitcher /></span></div>
                      </div>
                      <div className="sheet-group">
                        <a href={`/privacidad.html?lang=${locale}`} className="menu-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /></svg>{ta('footerPrivacy')}</a>
                        <a href={`/condiciones.html?lang=${locale}`} className="menu-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v5h4M10 13h5M10 17h5" /></svg>{ta('footerTerms')}</a>
                        <a href="mailto:soporte@nidohub.app" className="menu-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16v12H4zM4 7l8 6 8-6" /></svg>{ta('footerContact')}</a>
                      </div>
                      <ClearOfflineQueue action={signOut}><button type="submit" className="menu-item danger"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" /></svg>{t('logout')}</button></ClearOfflineQueue>
                    </div>
                  </MenuDetails>
                </>
              ) : (
                <>
                  <Link href="/login" className="bar-link">{t('login')}</Link>
                  <Link href="/registro" className="bar-link strong">{t('register')}</Link>
                  <MenuDetails
                    className="menu"
                    summaryLabel={t('menu')}
                    summary={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>}
                  >
                    <div className="menu-panel">
                      <ThemeToggle night={t('night')} day={t('day')} />
                      <LanguageSwitcher />
                    </div>
                  </MenuDetails>
                </>
              )}
            </nav>
          </header>
          <SheetCloser />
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
