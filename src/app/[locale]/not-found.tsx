import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export default async function NotFoundPage() {
  const t = await getTranslations('notFoundPage');
  return (
    <section className="card">
      <h1>{t('title')}</h1>
      <p><Link href="/panel" className="button">{t('back')}</Link></p>
    </section>
  );
}
