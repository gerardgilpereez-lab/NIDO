import { getTranslations } from 'next-intl/server';
import { dayKeyOf } from '@/lib/dates';
import { csvCell, eurosCsv } from '@/lib/insights';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCALES = ['es', 'ca', 'en'];

/**
 * Exporta gastos e ingresos del mes o del año a CSV (separador «;», coma decimal, UTF-8 con BOM: se abre
 * directamente en Excel). La lectura va con la sesión de la persona, así que los permisos y la privacidad
 * de la base de datos (RLS) se aplican igual que en pantalla.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const household = q.get('household') ?? '';
  const locale = LOCALES.includes(q.get('locale') ?? '') ? (q.get('locale') as string) : 'es';
  const period = q.get('period') === 'year' ? 'year' : 'month';
  const view = q.get('view') === 'personal' || q.get('view') === 'shared' ? (q.get('view') as string) : 'global';
  if (!UUID.test(household)) return new Response('not found', { status: 404 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response('unauthorized', { status: 401 });

  const today = dayKeyOf(new Date(), 'Europe/Madrid');
  const from = period === 'year' ? `${today.slice(0, 4)}-01-01` : `${today.slice(0, 7)}-01`;
  const t = await getTranslations({ locale });

  let exp = supabase.from('expenses').select('description, amount_cents, category, spent_on, scope, kind')
    .eq('household_id', household).eq('status', 'active').gte('spent_on', from).order('spent_on').limit(5000);
  let inc = supabase.from('incomes').select('name, amount_cents, scope, frequency, expected_on, status')
    .eq('household_id', household).neq('status', 'cancelado').gte('expected_on', from).order('expected_on').limit(5000);
  if (view !== 'global') { exp = exp.eq('scope', view); inc = inc.eq('scope', view); }
  const [{ data: er, error: e1 }, { data: ir, error: e2 }] = await Promise.all([exp, inc]);
  if (e1 || e2) return new Response('error', { status: 500 });

  const head = ['type', 'date', 'concept', 'category', 'scope', 'detail', 'amount'].map((k) => t(`insights.csv.${k}`));
  const rows: string[][] = [head];
  for (const e of er ?? []) {
    rows.push([t('insights.csv.expense'), e.spent_on, e.description, t(`exp.cat.${e.category}`), t(`exp.scope.${e.scope}`), t(`exp.kind.${e.kind}`), eurosCsv(-Number(e.amount_cents))]);
  }
  for (const i of ir ?? []) {
    rows.push([t('insights.csv.income'), i.expected_on, i.name, '', t(`exp.scope.${i.scope}`), `${t(`inc.freq.${i.frequency}`)} · ${i.status}`, eurosCsv(Number(i.amount_cents))]);
  }
  const body = '﻿' + rows.map((r) => r.map((c) => csvCell(c)).join(';')).join('\r\n') + '\r\n';
  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="nido-economia-${period === 'year' ? today.slice(0, 4) : today.slice(0, 7)}.csv"`,
      'cache-control': 'private, no-store',
    },
  });
}
