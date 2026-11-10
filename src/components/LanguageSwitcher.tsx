'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

/** Cambia de idioma manteniéndose en la página actual. */
export default function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations('nav');
  const other = locale === 'es' ? 'en' : 'es';
  return (
    <Link href={pathname} locale={other}>
      {t('language')}
    </Link>
  );
}
