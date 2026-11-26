'use server';

import { cookies } from 'next/headers';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { DAYS_COOKIE, GYM_HIDE_COOKIE, PLAN_COOKIE, PLAN_KEYS, PLANS, planKey, type PlanKey } from '@/lib/training';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YEAR = 60 * 60 * 24 * 365;
const opts = { httpOnly: true, sameSite: 'lax', path: '/', maxAge: YEAR } as const;

async function back(household: string, query?: Record<string, string>): Promise<never> {
  const locale = await getLocale();
  if (!UUID.test(household)) return redirect({ href: '/panel', locale });
  return redirect({ href: { pathname: `/hogar/${household}/entrenamiento`, query }, locale });
}

/**
 * El plan y los días se guardan en este dispositivo (cookies), no en la base de datos:
 * el entrenamiento es personal y no hace falta compartirlo con el hogar.
 */
export async function choosePlan(fd: FormData) {
  const plan = String(fd.get('plan'));
  if (PLAN_KEYS.includes(plan as PlanKey)) {
    const jar = await cookies();
    jar.set(PLAN_COOKIE, plan, opts);
    jar.delete(DAYS_COOKIE); // los días de otro plan no encajan: vuelve a los de por defecto
  }
  return back(String(fd.get('household')));
}

export async function chooseDays(fd: FormData) {
  const jar = await cookies();
  const plan = planKey(jar.get(PLAN_COOKIE)?.value);
  const need = PLANS[plan].sessions.length;
  const days = [...new Set(fd.getAll('day').map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b);
  if (days.length !== need) return back(String(fd.get('household')), { dias: 'error' });
  jar.set(PLAN_COOKIE, plan, opts);
  jar.set(DAYS_COOKIE, days.join(','), opts);
  return back(String(fd.get('household')), { dias: 'ok' });
}

/** Oculta en Hoy la invitación a elegir plan (solo en este dispositivo). */
export async function hideGymInvite(fd: FormData) {
  (await cookies()).set(GYM_HIDE_COOKIE, '1', opts);
  const locale = await getLocale();
  const household = String(fd.get('household'));
  return redirect({ href: UUID.test(household) ? `/hogar/${household}` : '/panel', locale });
}
