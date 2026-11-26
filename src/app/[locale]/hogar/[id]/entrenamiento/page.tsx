import { cookies } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import HouseholdTabs from '@/components/HouseholdTabs';
import RestTimer from '@/components/RestTimer';
import Toast from '@/components/Toast';
import TrainingChecklist from '@/components/TrainingChecklist';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { dayKeyOf } from '@/lib/dates';
import { DAYS_COOKIE, exercise, minutes, muscles, parseDays, PLAN_COOKIE, PLAN_KEYS, planKey, PLANS, REST_SECONDS, text, weekFor } from '@/lib/training';
import { chooseDays, choosePlan } from '../../training-actions';

export const dynamic = 'force-dynamic';

export default async function TrainingPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ dia?: string; dias?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations('training');
  const { myRole, overrides, tz } = await loadHouseholdContext(locale, id);
  const jar = await cookies();
  const plan = planKey(jar.get(PLAN_COOKIE)?.value);
  const days = parseDays(jar.get(DAYS_COOKIE)?.value, plan);
  const week = weekFor(plan, days);
  const need = PLANS[plan].sessions.length;

  // Semana de lunes (0) a domingo (6) en la zona horaria del hogar.
  const todayDate = new Date(`${dayKeyOf(new Date(), tz)}T12:00:00Z`);
  const today = (todayDate.getUTCDay() + 6) % 7;
  const asked = Number(sp.dia);
  const day = sp.dia !== undefined && Number.isInteger(asked) && asked >= 0 && asked <= 6 ? asked : today;
  const dateOf = (i: number) => new Date(todayDate.getTime() + (i - today) * 86_400_000);
  const longFmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const narrowFmt = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const session = week[day];

  return (
    <>
      <HouseholdTabs id={id} current="entrenamiento" role={myRole} overrides={overrides} />

      <section className="card gym-hero">
        <h1>{t('title')}</h1>
        <p>{t('intro')}</p>
        <form action={choosePlan} className="gym-plans" aria-label={t('choose')}>
          <input type="hidden" name="household" value={id} />
          {PLAN_KEYS.map((k) => (
            <button key={k} type="submit" name="plan" value={k} aria-pressed={k === plan}>
              <strong>{t(`plans.${k}`)}</strong><small>{t(`level.${k}`)}</small>
            </button>
          ))}
        </form>
        <p className="gym-about">{t(`about.${plan}`)}</p>
        {sp.dias === 'error' && <Toast kind="error" text={t('daysError', { n: need })} close={t('close')} />}
        {sp.dias === 'ok' && <Toast kind="info" text={t('daysSaved')} close={t('close')} />}
        <details className="gym-days" open={sp.dias === 'error'}>
          <summary>{t('daysTitle')}</summary>
          <form action={chooseDays}>
            <input type="hidden" name="household" value={id} />
            <fieldset>
              <legend>{t('daysHelp', { n: need })}</legend>
              <div className="gym-day-picks">
                {week.map((_, i) => (
                  <label key={i}>
                    <input type="checkbox" name="day" value={i} defaultChecked={days.includes(i)} />
                    <span aria-hidden="true">{narrowFmt.format(dateOf(i)).replace('.', '').slice(0, 3)}</span>
                    <span className="sr-only">{dayFmt.format(dateOf(i))}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit" className="button small">{t('daysSave')}</button>
          </form>
        </details>
      </section>

      <nav className="gym-week" aria-label={t('week', { n: need })}>
        {week.map((s, i) => (
          <Link
            key={i}
            href={`/hogar/${id}/entrenamiento?dia=${i}`}
            aria-current={i === day ? 'date' : undefined}
            aria-label={`${cap(dayFmt.format(dateOf(i)))}: ${s ? text(s.name, locale) : t('rest')}${i === today ? ` (${t('today')})` : ''}`}
            className={`${s ? 'train' : 'rest'}${i === today ? ' today' : ''}`}
          >
            <span aria-hidden="true">{narrowFmt.format(dateOf(i)).replace('.', '').slice(0, 3).toUpperCase()}</span>
            <b aria-hidden="true">{dateOf(i).getUTCDate()}</b>
            <i aria-hidden="true" />
          </Link>
        ))}
      </nav>

      <section className="card gym-session" aria-labelledby="gym-title">
        <p className="gym-date">{cap(longFmt.format(dateOf(day)))}{day === today && <> · <span className="badge">{t('today')}</span></>}</p>
        {session ? (
          <>
            <h2 id="gym-title">{text(session.name, locale)}</h2>
            <ul className="gym-meta">
              <li>{t('minutes', { n: minutes(session) })}</li>
              <li>{t('exercises', { n: session.items.length })}</li>
              <li>{muscles(session).map((m) => t(`muscle.${m}`)).join(' · ')}</li>
            </ul>
            <p className="gym-warm">{t('warmup')}</p>
            <RestTimer
              options={REST_SECONDS}
              labels={{ title: t('timer'), stop: t('timerStop'), finished: t('timerDone'), started: t('timerStarted', { n: '{n}' }), seconds: t('timerSeconds', { n: '{n}' }) }}
            />
            <TrainingChecklist
              storageKey={`nido-gym:${plan}:${dateOf(day).toISOString().slice(0, 10)}`}
              rows={session.items.map(([k, sets, reps]) => ({
                key: k,
                name: text(exercise(k).name, locale),
                dose: `${sets} × ${reps}`,
                muscle: t(`muscle.${exercise(k).muscle}`),
                cue: text(exercise(k).cue, locale),
              }))}
              labels={{ progress: t('progress', { n: '{n}', total: '{total}' }), done: t('done'), how: t('how'), reset: t('reset') }}
            />
          </>
        ) : (
          <div className="gym-rest">
            <h2 id="gym-title">{t('rest')}</h2>
            <p>{t('restText')}</p>
          </div>
        )}
      </section>

      <section className="card">
        <details className="section">
          <summary>{t('tipsTitle')}</summary>
          <ul className="gym-tips">
            {(['tip1', 'tip2', 'tip3', 'tip4'] as const).map((k) => <li key={k}>{t(k)}</li>)}
          </ul>
          <p><small>{t('disclaimer')}</small></p>
        </details>
      </section>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'training' });
  return { title: t('title') };
}
