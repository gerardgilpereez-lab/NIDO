'use client';

import { useLocale } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

const NAMES: Record<string, string> = { ca: 'Català', es: 'Español', en: 'English' };

/** Cambia de idioma manteniéndose en la página actual (muestra los otros dos). */
export default function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <>
      {Object.keys(NAMES)
        .filter((l) => l !== locale)
        .map((l) => (
          <Link key={l} href={pathname} locale={l as 'es' | 'ca' | 'en'} lang={l} hrefLang={l}>
            {NAMES[l]}
          </Link>
        ))}
    </>
  );
}
