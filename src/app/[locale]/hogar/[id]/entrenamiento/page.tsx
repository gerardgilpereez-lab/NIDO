import { getTranslations, setRequestLocale } from 'next-intl/server';
import HouseholdTabs from '@/components/HouseholdTabs';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { dayKeyOf } from '@/lib/dates';
import { exerciseName, planKey, PLANS, text, type PlanKey } from '@/lib/training';

export const dynamic = 'force-dynamic';

export default async function TrainingPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ plan?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const plan = planKey((await searchParams).plan);
  const t = await getTranslations('training');
  const { myRole, overrides, tz } = await loadHouseholdContext(locale, id);
  // 0 = lunes, en la zona horaria del hogar. El 1-1-2024 fue lunes.
  const today = (new Date(`${dayKeyOf(new Date(), tz)}T12:00:00Z`).getUTCDay() + 6) % 7;
  const dayName = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });

  return (
    <>
      <HouseholdTabs id={id} current="entrenamiento" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('title')}</h1>
        <p>{t('intro')}</p>
        <nav className="seg-mini" aria-label={t('choose')}>
          {(Object.keys(PLANS) as PlanKey[]).map((k) => (
            <Link key={k} href={`/hogar/${id}/entrenamiento?plan=${k}`} aria-current={k === plan ? 'page' : undefined}>{t(`plans.${k}`)}</Link>
          ))}
        </nav>
        <p>{t(`about.${plan}`)}</p>
      </section>
      <section className="card">
        <h2>{t('week')}</h2>
        <ul className="list">
          {PLANS[plan].map((session, i) => {
            const day = dayName.format(new Date(Date.UTC(2024, 0, 1 + i)));
            const head = (
              <>
                <strong>{day.charAt(0).toUpperCase() + day.slice(1)}</strong>
                {' · '}{session ? text(session.name, locale) : t('rest')}
                {i === today && <> <span className="badge">{t('today')}</span></>}
              </>
            );
            return (
              <li key={`${plan}-${i}`}>
                {session ? (
                  <details open={i === today}>
                    <summary>{head}</summary>
                    <ul>
                      {session.items.map(([ex, sets]) => <li key={ex}>{exerciseName(ex, locale)}: {sets}</li>)}
                    </ul>
                  </details>
                ) : <div>{head}</div>}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="card">
        <h2>{t('tipsTitle')}</h2>
        <p>{t('tips')}</p>
        <p><small>{t('disclaimer')}</small></p>
      </section>
    </>
  );
}
