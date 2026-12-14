import Toast from '@/components/Toast';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { HOUSEHOLD_ROLES, PUSH_GROUPS, type HouseholdRole } from '@/lib/validation';
import PushToggle from '@/components/PushToggle';
import HashDetails from '@/components/HashDetails';
import Logo from '@/components/Logo';
import { createHousehold, savePushPrefs, deleteAccount, signOut } from '../actions';
import ClearOfflineQueue from '@/components/ClearOfflineQueue';
import { joinHousehold } from '../hogar/actions';
import { addDays, dayKeyOf, nowMs, startOfDayInTimezone } from '@/lib/dates';
import { expandOccurrences } from '@/lib/recurrence';

type Row = { role: HouseholdRole; households: { id: string; name: string; timezone: string } | null };
type Summary = { tasks: number; events: number; shopping: number };

export default async function PanelPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; info?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { error, info } = await searchParams;
  const t = await getTranslations();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return redirect({ href: '/login', locale });

  // Las preferencias, el perfil y las pertenencias son independientes: se piden a la vez.
  const [{ data: prefRows }, { data: quietRows }, { data: digestRows }, { data: profile }, membershipPart] = await Promise.all([
    supabase.rpc('my_push_prefs'),
    supabase.rpc('my_push_quiet'),
    supabase.rpc('my_push_digest'),
    supabase.from('profiles').select('display_name').eq('id', auth.user.id).single(),
    (async () => {
      const { data: rows } = await supabase
        .from('household_members').select('role, households(id, name, timezone)').eq('user_id', auth.user.id).eq('status', 'active');
      const memberships = ((rows ?? []) as unknown as Row[]).filter((r) => r.households);
      // Quién hay en cada hogar, para enseñar sus iniciales en la tarjeta (como los grupos de una app de mensajería).
      const ids = memberships.map((m) => m.households!.id);
      const [peopleRes, taskRes, eventRes, shoppingRes] = await Promise.all([
        ids.length
          ? supabase.from('household_members').select('household_id, profiles(display_name)').in('household_id', ids).eq('status', 'active')
          : Promise.resolve({ data: [] }),
        ids.length
          ? supabase.from('tasks').select('household_id')
              .in('household_id', ids).in('status', ['pending', 'accepted', 'in_progress']).limit(2000)
          : Promise.resolve({ data: [] }),
        ids.length
          // Recurrentes (se expanden a hoy) y los de una ventana de ±2 días (cubre cualquier zona horaria).
          ? supabase.from('events').select('household_id, start_at, end_at, all_day, recurrence')
              .in('household_id', ids).eq('status', 'active')
              .or(`recurrence.not.is.null,and(start_at.lt.${new Date(nowMs() + 2 * 864e5).toISOString()},end_at.gte.${new Date(nowMs() - 2 * 864e5).toISOString()})`)
              .limit(1000)
          : Promise.resolve({ data: [] }),
        ids.length
          ? supabase.from('shopping_items').select('household_id')
              .in('household_id', ids).eq('checked', false).limit(5000)
          : Promise.resolve({ data: [] }),
      ]);
      return { memberships, peopleRows: peopleRes.data, taskRows: taskRes.data, eventRows: eventRes.data, shoppingRows: shoppingRes.data };
    })(),
  ]);
  const quiet = ((quietRows ?? []) as Array<{ enabled: boolean; start_hour: number; end_hour: number }>)[0] ?? { enabled: false, start_hour: 22, end_hour: 8 };
  const digest = ((digestRows ?? []) as Array<{ enabled: boolean; hour: number }>)[0] ?? { enabled: false, hour: 8 };
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const prefs = new Map(((prefRows ?? []) as Array<{ grp: string; enabled: boolean }>).map((r) => [r.grp, r.enabled]));
  const memberships = membershipPart.memberships;
  const peopleRows = membershipPart.peopleRows;
  const people = new Map<string, string[]>();
  for (const r of (peopleRows ?? []) as unknown as Array<{ household_id: string; profiles: { display_name: string } | null }>) {
    const list = people.get(r.household_id) ?? [];
    list.push(r.profiles?.display_name ?? '');
    people.set(r.household_id, list);
  }
  const initialsOf = (n: string) => n.trim().split(/\s+/).map((w) => w[0] ?? '').slice(0, 2).join('').toUpperCase() || '·';

  // Resúmenes por hogar: tres consultas acotadas para todos los hogares, no una por tarjeta.
  const summaries = new Map<string, Summary>();
  const summaryOf = (hid: string) => {
    const s = summaries.get(hid) ?? { tasks: 0, events: 0, shopping: 0 };
    summaries.set(hid, s);
    return s;
  };
  for (const r of (membershipPart.taskRows ?? []) as Array<{ household_id: string }>) summaryOf(r.household_id).tasks++;
  for (const r of (membershipPart.shoppingRows ?? []) as Array<{ household_id: string }>) summaryOf(r.household_id).shopping++;
  const tzOf = new Map(memberships.map((m) => [m.households!.id, m.households!.timezone || 'Europe/Madrid']));
  for (const r of (membershipPart.eventRows ?? []) as Array<{
    household_id: string; start_at: string; end_at: string; all_day: boolean; recurrence: Parameters<typeof expandOccurrences>[0]['recurrence'];
  }>) {
    const tz = tzOf.get(r.household_id) ?? 'Europe/Madrid';
    const today = dayKeyOf(new Date(), tz);
    const from = new Date(startOfDayInTimezone(today, tz));
    const to = new Date(startOfDayInTimezone(addDays(today, 1), tz));
    const n = expandOccurrences(
      { start_at: r.start_at, end_at: r.end_at, recurrence: r.recurrence }, from, to, tz,
    ).length;
    if (n > 0) summaryOf(r.household_id).events += n;
  }

  const err = pick(ERROR_CODES, error);
  const inf = pick(INFO_CODES, info);

  return (
    <section className="card panel-page">
      <h1>{t('panel.title')}</h1>
      <p>{t('panel.hello', { name: profile?.display_name ?? '' })}</p>
      {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
      {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}

      {memberships.length === 0 ? (
        <div className="onboarding">
          <h2>{t('panel.welcome')}</h2>
          <p>{t('panel.welcomeHelp')}</p>
          <div className="onboarding-options">
            <section>
              <p className="onboarding-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m4 11 8-7 8 7" /><path d="M7 10v10h10V10" /><path d="M10 20v-6h4v6" /></svg></p>
              <h3>{t('panel.newHousehold')}</h3>
              <form action={createHousehold}>
                <label>{t('panel.householdName')}<input name="name" required maxLength={80} autoFocus /></label>
                <button type="submit" className="button">{t('panel.create')}</button>
              </form>
            </section>
            <section>
              <p className="onboarding-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="8" cy="12" r="3.2" /><path d="M11.2 12H21m-4-4 4 4-4 4" /></svg></p>
              <h3>{t('join.title')}</h3>
              <p><small>{t('join.help')}</small></p>
              <form action={joinHousehold}>
                <label>{t('join.code')}<input name="code" autoComplete="off" required maxLength={30} placeholder="XXXX-XXXX-XXXX" /></label>
                <button type="submit" className="button ghost">{t('join.submit')}</button>
              </form>
            </section>
          </div>
          <p><small>{t('panel.welcomeNote')}</small></p>
        </div>
      ) : (
        <>
          <ul className="home-cards">
            {memberships.map((m) => {
              const hid = m.households!.id;
              const ppl = people.get(hid) ?? [];
              return (
                <li key={hid}>
                  <Link href={`/hogar/${hid}`} className="home-card">
                    <span className="home-mark" aria-hidden="true"><Logo /></span>
                    <span className="home-info">
                      <strong>{m.households!.name}</strong>
                      <small>{HOUSEHOLD_ROLES.includes(m.role) ? t(`panel.role.${m.role}`) : m.role}{ppl.length > 0 && ` · ${t('panel.people', { n: ppl.length })}`}</small>
                      <br />
                      <small>{t('panel.summary.tasks', { n: summaries.get(hid)?.tasks ?? 0 })} · {t('panel.summary.events', { n: summaries.get(hid)?.events ?? 0 })} · {t('panel.summary.shopping', { n: summaries.get(hid)?.shopping ?? 0 })}</small>
                    </span>
                    {ppl.length > 0 && (
                      <span className="home-avs" aria-hidden="true">
                        {ppl.slice(0, 3).map((n, i) => <span key={i} className="mini-av">{initialsOf(n)}</span>)}
                        {ppl.length > 3 && <span className="mini-av more">+{ppl.length - 3}</span>}
                      </span>
                    )}
                    <svg className="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                  </Link>
                </li>
              );
            })}
          </ul>

          <details className="section">
            <summary>{t('panel.addHousehold')}</summary>
            <h3>{t('panel.newHousehold')}</h3>
            <form action={createHousehold}>
              <label>{t('panel.householdName')}<input name="name" required maxLength={80} /></label>
              <button type="submit" className="button">{t('panel.create')}</button>
            </form>
            <h3>{t('join.title')}</h3>
            <form action={joinHousehold}>
              <label>{t('join.code')}<input name="code" autoComplete="off" required maxLength={30} placeholder="XXXX-XXXX-XXXX" /></label>
              <button type="submit" className="button">{t('join.submit')}</button>
            </form>
          </details>
        </>
      )}

      <HashDetails id="avisos" className="section">
        <summary>{t('push.title')}</summary>
        <PushToggle
          publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ''}
          labels={{ enable: t('push.enable'), disable: t('push.disable'), on: t('push.on'), unsupported: t('push.unsupported'), denied: t('push.denied'), iosHint: t('push.iosHint'), test: t('push.test'), testOk: t('push.testOk'), testNone: t('push.testNone'), testFail: t('push.testFail'), primingTitle: t('push.primingTitle'), primingText: t('push.primingText'), primingOk: t('push.primingOk'), primingCancel: t('push.primingCancel') }}
        />
        <form action={savePushPrefs}>
          <fieldset className="plain">
            <legend>{t('push.prefsTitle')}</legend>
            <small>{t('push.prefsHelp')}</small>
            <div className="rows">
              {PUSH_GROUPS.map((g) => (
                <label key={g} className="row">{t(`push.group.${g}`)}<input type="checkbox" className="switch" name="groups" value={g} defaultChecked={prefs.get(g) ?? g !== 'other'} /></label>
              ))}
            </div>
          </fieldset>
          <fieldset className="plain">
            <legend>{t('push.digestTitle')}</legend>
            <div className="rows">
              <label className="row">{t('push.digestOn')}<input type="checkbox" className="switch" name="digest" defaultChecked={digest.enabled} /></label>
            </div>
            <div className="quiet-range">
              <span>{t('push.digestAt')}</span>
              <select name="digest_hour" aria-label={t('push.digestAt')} defaultValue={digest.hour}>{[5, 6, 7, 8, 9, 10, 11].map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
            </div>
            <small>{t('push.digestHelp')}</small>
          </fieldset>
          <fieldset className="plain">
            <legend>{t('push.quietTitle')}</legend>
            <div className="rows">
              <label className="row">{t('push.quietOn')}<input type="checkbox" className="switch" name="quiet" defaultChecked={quiet.enabled} /></label>
            </div>
            <div className="quiet-range">
              <span>{t('push.quietFrom')}</span>
              <select name="quiet_from" aria-label={t('push.quietFrom')} defaultValue={quiet.start_hour}>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
              <span>{t('push.quietTo')}</span>
              <select name="quiet_to" aria-label={t('push.quietTo')} defaultValue={quiet.end_hour}>{hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
            </div>
            <small>{t('push.quietHelp')}</small>
          </fieldset>
          <button type="submit" className="button small">{t('cal.save')}</button>
        </form>
      </HashDetails>

      <details className="section">
        <summary>{t('account.title')}</summary>
        <p><a href="/privacidad.html">{t('account.privacy')}</a></p>
        <details>
          <summary>{t('account.delete')}</summary>
          <ClearOfflineQueue action={deleteAccount}>
            <p>{t('account.deleteHelp')}</p>
            <label>{t('account.confirmLabel')}<input name="confirm" autoComplete="off" required /></label>
            <button type="submit" className="button danger">{t('account.deleteBtn')}</button>
          </ClearOfflineQueue>
        </details>
      </details>

      {/* Cerrar sesión a la vista, fuera de los desplegables (en el menú ☰ pasaba desapercibido). */}
      <ClearOfflineQueue action={signOut} className="signout-row">
        <button type="submit" className="button ghost signout">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" /></svg>
          {t('nav.logout')}
        </button>
      </ClearOfflineQueue>
    </section>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('panel.title') };
}
