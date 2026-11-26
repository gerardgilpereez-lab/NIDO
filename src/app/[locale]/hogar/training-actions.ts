'use server';

import { cookies } from 'next/headers';
import { getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { PLAN_COOKIE, PLAN_KEYS, type PlanKey } from '@/lib/training';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Guarda en este dispositivo cuántos días por semana entrena la persona (no va a la base de datos). */
export async function choosePlan(fd: FormData) {
  const plan = String(fd.get('plan'));
  const household = String(fd.get('household'));
  const locale = await getLocale();
  if (!UUID.test(household)) return redirect({ href: '/panel', locale });
  if (PLAN_KEYS.includes(plan as PlanKey)) {
    (await cookies()).set(PLAN_COOKIE, plan, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 365 });
  }
  return redirect({ href: `/hogar/${household}/entrenamiento`, locale });
}
