import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import ConfirmGuard from '@/components/ConfirmGuard';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import ThemeToggle from '@/components/ThemeToggle';
import Logo from '@/components/Logo';
import { signOut } from './actions';
import '../globals.css';

export const viewport: Viewport = { themeColor: '#144238' };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('app');
  return { title: t('name'), description: t('tagline'), icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' }, robots: { index: false, follow: false } };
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

  const t = await getTranslations('nav');

  let signedIn = false;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    signedIn = !!data.user;
  } catch {
    // Supabase sin configurar: la app se muestra igualmente (ver README).
  }

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{var v=localStorage.getItem('nido-theme');if(v)document.documentElement.setAttribute('data-theme',v)}catch(e){}" }} />
      </head>
      <body>
        <NextIntlClientProvider>
          <ConfirmGuard />
          <header className="bar">
            <Link href="/" className="brand"><Logo />Nido</Link>
            <nav>
              <ThemeToggle night={t('night')} day={t('day')} />
              <LanguageSwitcher />
              {signedIn ? (
                <form action={signOut}><button type="submit" className="link">{t('logout')}</button></form>
              ) : (
                <>
                  <Link href="/login">{t('login')}</Link>
                  <Link href="/registro">{t('register')}</Link>
                </>
              )}
            </nav>
          </header>
          <main>{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
